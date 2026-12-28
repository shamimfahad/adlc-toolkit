import type { On } from 'claude-code'
import { describe, expect, mock, test, type TestBody } from 'claude-code/testing'

import { apply, emptyState } from '../hooks/a2ui'
import { ALLOWED, BUDGETS, CATALOG_ID, asidePathProblem, checkAside, gateOf, normPath, pathProblem, type AsideAtom, type AsideSurface } from '../hooks/aside'
import { normPath as evidenceNormPath } from '../hooks/evidence'
import { mapSurface } from '../hooks/mapper'
import { ASIDE_DIAGRAM_ROWS, ASIDE_KEYVALUE_ROWS, buildAside } from '../hooks/surfaces'

// The aside rules, pure (REQ-004 TASK-004); then (TASK-009) the note laid out, and end to end: read on the rescan,
// checked at render, drawn below the evidence and above the options under a dim `Claude's note` label.

const REQ = 'REQ-042'
const MARKER = 'Phase: architect\nREQ: REQ-042-retry\nGate: 2/5\n'
const MARKER_AT = Date.parse('2026-12-10T10:00:00.000Z')
const LATER = '2026-12-10T10:05:00.000Z'
const ctx = (over: Partial<{ marker: string | null; markerAt: number; reqId: string }> = {}) =>
  ({ reqId: REQ, marker: MARKER, markerAt: MARKER_AT, ...over })

type Comp = Record<string, unknown>
const callout = (kids = ['f1']): Comp => ({ id: 'root', component: 'Callout', tone: 'risk', text: 'The retry loop has no backoff cap.', children: kids })
const link = (path: unknown, extra: Comp = {}): Comp => ({ id: 'f1', component: 'FileLink', path, line: 42, ...extra })
const GOOD = (): Comp[] => [callout(), link('src/net/retry.ts')]

/** The file `adlc-ui.mjs aside` writes: one createSurface, stamped with its gate and time. */
function file(components: Comp[] = GOOD(), over: { surfaceId?: string; catalogId?: string; gate?: string; writtenAt?: string; data?: Comp } = {}) {
  return `${JSON.stringify({
    version: '1.0',
    createSurface: {
      surfaceId: over.surfaceId ?? `aside:${REQ}`,
      catalogId: over.catalogId ?? CATALOG_ID,
      components,
      dataModel: over.data ?? {},
      metadata: { extensions: { adlc_gate: over.gate ?? 'architect', adlc_writtenAt: over.writtenAt ?? LATER } },
    },
  })}\n`
}
const atom = (text: string, mtime = Date.parse(LATER)): AsideAtom => ({ text, mtime })
const check = (components?: Comp[], over?: Parameters<typeof file>[1], c = ctx()) => checkAside(atom(file(components, over)), c)

describe('aside: accepted', () => {
  test('a Callout with its FileLink draws whole', () => {
    const r = check()
    expect(r.reason).toBe('ok')
    expect(r.notice).toBeNull()
    expect(r.dropped).toBe(0)
    expect(r.surface?.id).toBe(`aside:${REQ}`)
    expect(r.surface?.root).toBe('root')
    expect(Object.keys(r.surface?.components ?? {}).sort()).toEqual(['f1', 'root'])
    expect(r.surface?.components.f1).toEqual({ id: 'f1', component: 'FileLink', path: 'src/net/retry.ts', line: 42 })
  })

  test('a {"@path"} binding to a good path is resolved to the checked literal', () => {
    const r = check([callout(), link({ '@path': '/where' })], { data: { where: 'src/net/retry.ts' } })
    expect(r.reason).toBe('ok')
    expect(r.surface?.components.f1?.path).toBe('src/net/retry.ts')
  })

  test('an openFile action on the same path is kept', () => {
    const action = { functionCall: { '@call': 'openFile', args: { path: 'src/net/retry.ts', line: 42 } } }
    const r = check([callout(), link('src/net/retry.ts', { action })])
    expect(r.dropped).toBe(0)
    expect(r.surface?.components.f1?.action).toEqual(action)
  })
})

describe('aside: refused whole', () => {
  test('no atom draws nothing', () => {
    expect(checkAside(null, ctx())).toEqual({ surface: null, notice: null, dropped: 0, reason: 'none' })
  })

  test('over 4096 bytes is refused before parsing, with a notice', () => {
    const r = checkAside(atom(`{${'x'.repeat(BUDGETS.asideBytesMax)}`), ctx())
    expect(r.reason).toBe('oversize')
    expect(r.surface).toBeNull()
    expect(r.notice).toMatch(/over the limit of 4096/)
  })

  test('an oversize atom gives the notice when it is not older than the marker', () => {
    const r = checkAside({ oversize: 9000, mtime: MARKER_AT }, ctx())
    expect(r.reason).toBe('oversize')
    expect(r.notice).toMatch(/9000 bytes/)
  })

  test('a stale oversize atom (older than the marker) gives nothing at all', () => {
    const r = checkAside({ oversize: 9000, mtime: MARKER_AT - 1000 }, ctx())
    expect(r).toEqual({ surface: null, notice: null, dropped: 0, reason: 'stale' })
  })

  test('unparseable text', () => {
    expect(checkAside(atom('{"version":'), ctx()).reason).toBe('parse')
  })

  test('not one v1.0 createSurface', () => {
    expect(checkAside(atom(JSON.stringify({ version: '0.9', createSurface: {} })), ctx()).reason).toBe('shape')
    expect(checkAside(atom(JSON.stringify([JSON.parse(file())])), ctx()).reason).toBe('shape')
  })

  test('a surface for another REQ, or not an aside', () => {
    expect(check(GOOD(), { surfaceId: 'aside:REQ-043' }).reason).toBe('surface')
    expect(check(GOOD(), { surfaceId: `gate:${REQ}` }).reason).toBe('surface')
  })

  test('another catalog', () => {
    expect(check(GOOD(), { catalogId: 'https://example.com/catalog.json' }).reason).toBe('catalog')
  })

  test('a note for another gate', () => {
    expect(check(GOOD(), { gate: 'spec' }).reason).toBe('gate')
  })

  test('no marker, or a marker with no Phase: line', () => {
    expect(check(GOOD(), {}, ctx({ marker: null })).reason).toBe('gate')
    expect(check(GOOD(), {}, ctx({ marker: 'REQ: REQ-042\n' })).reason).toBe('gate')
  })

  test('duplicate Phase: lines — the first one, case-sensitive, is the gate (the CLI rule, ADV-006)', () => {
    const marker = 'phase: verify\nPhase: architect\nPhase: implement\n'
    expect(gateOf(marker)).toBe('architect')
    expect(check(GOOD(), { gate: 'architect' }, ctx({ marker })).reason).toBe('ok')
    expect(check(GOOD(), { gate: 'implement' }, ctx({ marker })).reason).toBe('gate')
    expect(check(GOOD(), { gate: 'verify' }, ctx({ marker })).reason).toBe('gate')
  })

  test('written before the marker (an earlier round of the same gate)', () => {
    expect(check(GOOD(), { writtenAt: '2026-12-10T09:59:59.000Z' }).reason).toBe('stale')
    expect(check(GOOD(), { writtenAt: 'yesterday-ish' }).reason).toBe('stale')
  })

  test('over 12 components gives a one-line notice only', () => {
    const many = [callout(), link('src/a.ts'), ...Array.from({ length: 11 }, (_, i) => ({ id: `n${i}`, component: 'Note', text: 'x' }))]
    const r = check(many)
    expect(r.reason).toBe('budget')
    expect(r.surface).toBeNull()
    expect(r.notice).toMatch(/13 components, over the limit of 12/)
    expect(r.notice?.includes('\n')).toBe(false)
  })

  test('no root, or the root dropped, draws nothing', () => {
    expect(check([{ id: 'top', component: 'Note', text: 'x' }]).reason).toBe('root')
    const r = check([{ id: 'root', component: 'GateOption', label: 'approve' }])
    expect(r.reason).toBe('root')
    expect(r.dropped).toBe(1)
  })

  test('a child loop draws nothing', () => {
    const loop = [{ ...callout(['f1', 'c2']) }, link('src/a.ts'), { id: 'c2', component: 'Callout', text: 'x', children: ['f1', 'root'] }]
    expect(check(loop).reason).toBe('cycle')
  })
})

describe('aside: components dropped and counted', () => {
  test('a hook-only component is dropped and counted', () => {
    const r = check([...GOOD(), { id: 'opt', component: 'GateOption', label: 'approve', hotkey: 'a' }, { id: 'b', component: 'Button', label: 'go' }])
    expect(r.reason).toBe('ok')
    expect(r.dropped).toBe(2)
    expect(Object.keys(r.surface?.components ?? {}).sort()).toEqual(['f1', 'root'])
  })

  test('a Callout with no FileLink child is dropped', () => {
    const r = check([{ id: 'root', component: 'Note', text: 'x' }, { id: 'c', component: 'Callout', text: 'claim', children: ['n'] }, { id: 'n', component: 'Note', text: 'y' }])
    expect(r.dropped).toBe(1)
    expect(Object.keys(r.surface?.components ?? {}).sort()).toEqual(['n', 'root'])
  })

  test('a Callout whose only FileLink was dropped is dropped too', () => {
    const r = check([callout(), link('../secrets')])
    expect(r.reason).toBe('root')
    expect(r.dropped).toBe(2)
  })

  test('an action other than a functionCall of openFile drops its component', () => {
    const gate = { event: { name: 'gate.choose', context: { index: 0 } } }
    const compact = { functionCall: { '@call': 'compactSession' } }
    for (const action of [gate, compact, { functionCall: { '@call': 'openFile', args: { path: 'src/a.ts', extra: 1 } } }]) {
      const r = check([{ id: 'root', component: 'Note', text: 'x' }, link('src/a.ts', { action })])
      expect(r.dropped).toBe(1)
    }
    expect(check([{ id: 'root', component: 'Note', text: 'x', action: { functionCall: { '@call': 'openFile', args: { path: 'src/a.ts' } } } }]).reason).toBe('root')
  })

  test('a well-formed call to any function but openFile is dropped by the openFile-only rule (AC8)', () => {
    const note = { id: 'root', component: 'Note', text: 'x' }
    const call = (name: string) => ({ functionCall: { '@call': name, args: { path: 'src/a.ts' } } })
    expect(check([note, link('src/a.ts', { action: call('openFile') })]).dropped).toBe(0) // the same call, named openFile, is kept
    for (const name of ['compactSession', 'OpenFile', 'openfile', 'openFile ']) {
      expect(check([note, link('src/a.ts', { action: call(name) })]).dropped).toBe(1)
    }
  })

  test('a line that is not a safe whole number from 1 drops its component, in the link and in openFile', () => {
    const note = { id: 'root', component: 'Note', text: 'x' }
    const open = (line: unknown) => ({ functionCall: { '@call': 'openFile', args: { path: 'src/a.ts', line } } })
    expect(check([note, link('src/a.ts', { line: 1, action: open(1) })]).dropped).toBe(0)
    for (const line of [0, -5, 1.5, 1e300, 2 ** 53, '42']) {
      expect(check([note, link('src/a.ts', { line })]).dropped).toBe(1)
      expect(check([note, link('src/a.ts', { action: open(line) })]).dropped).toBe(1)
    }
    expect(check([note, link('src/a.ts', { line: { '@path': '/n' } })], { data: { n: -1 } }).dropped).toBe(1)
  })

  test('openFile of a different file than the link shows is dropped', () => {
    const action = { functionCall: { '@call': 'openFile', args: { path: 'src/other.ts' } } }
    expect(check([{ id: 'root', component: 'Note', text: 'x' }, link('src/a.ts', { action })]).dropped).toBe(1)
  })

  test('a backticked path that normalises outside the repo is dropped (ADV-001)', () => {
    const r = check([{ id: 'root', component: 'Note', text: 'x' }, link('`..`/`..`/etc/hosts')])
    expect(r.dropped).toBe(1)
    expect(asidePathProblem('`..`/`..`/etc/hosts')).toBe('holds a backtick')
    expect(pathProblem('`..`/`..`/etc/hosts')).toBeNull() // the CLI's raw rule alone lets it through
  })

  test('a binding to a bad path is dropped, in the link and in openFile', () => {
    for (const bad of ['../x', '/etc/hosts', '`..`/etc/hosts', '%2e%2e/x', 42]) {
      expect(check([{ id: 'root', component: 'Note', text: 'x' }, link({ '@path': '/p' })], { data: { p: bad } }).dropped).toBe(1)
      const action = { functionCall: { '@call': 'openFile', args: { path: { '@path': '/p' } } } }
      expect(check([{ id: 'root', component: 'Note', text: 'x' }, link('src/a.ts', { action })], { data: { p: bad } }).dropped).toBe(1)
    }
  })

  test('a value that is an @call, a template child list, a bad tone or an undeclared prop is dropped', () => {
    const note = { id: 'root', component: 'Note', text: 'x' }
    expect(check([note, { id: 'n', component: 'Note', text: { '@call': 'openFile', args: { path: 'src/a.ts' } } }]).dropped).toBe(1)
    expect(check([note, { id: 'k', component: 'KeyValue', pairs: { a: { '@call': 'compactSession' } } }]).dropped).toBe(1)
    expect(check([note, link('src/a.ts'), { id: 'c', component: 'Callout', text: 'x', children: { componentId: 'f1', path: '/x' } }]).dropped).toBe(1)
    expect(check([note, link('src/a.ts'), { id: 'c', component: 'Callout', tone: 'loud', text: 'x', children: ['f1'] }]).dropped).toBe(1)
    expect(check([note, { id: 'n', component: 'Note', text: 'x', colour: 'red' }]).dropped).toBe(1)
  })

  test('a child that names an undefined id drops its parent', () => {
    const r = check([{ id: 'root', component: 'Note', text: 'x' }, link('src/a.ts'), { id: 'c', component: 'Callout', text: 'x', children: ['f1', 'ghost'] }])
    expect(r.dropped).toBe(1)
    expect(Object.keys(r.surface?.components ?? {}).sort()).toEqual(['f1', 'root'])
  })
})

describe('aside: paths', () => {
  test('the repo-relative class', () => {
    for (const ok of ['src/net/retry.ts', 'README.md', './src/x.ts', 'a/./b.ts', 'dir/', 'docs/my file.md']) expect(asidePathProblem(ok)).toBeNull()
    const bad = [
      '', ' src/x.ts', 'src/x.ts ', 'a\u0000b', 'a\tb', 'a\u202Eb.ts', 'a\u200Eb', '%2e%2e/x', '%252e/x', 'src/a%20b.ts',
      'C:/x', 'c:x', 'file:///etc/hosts', 'https://example.com', 'vscode://file/x', '/etc/hosts', '\\x', '\\\\server\\share', '~/x',
      '..', '../x', 'a/../../x', 'a/ .. /x', 'src\\..\\..\\x', '`/etc/hosts`', '`~`/x', '` /etc/hosts`', 'src/`x`.ts', './', '.', 42, null, './/etc/hosts', './~/x',
    ]
    for (const p of bad) expect(asidePathProblem(p) === null ? `accepted ${JSON.stringify(p)}` : 'refused').toBe('refused')
  })

  test('a path that passes the raw rule but is absolute once normalised is refused by the second check', () => {
    for (const p of ['.//etc/hosts', './~/x', './\\\\server\\share']) {
      expect(pathProblem(p)).toBeNull() // the CLI's raw rule alone lets it through
      expect(asidePathProblem(p)).toBe('is absolute once normalised')
      expect(check([{ id: 'root', component: 'Note', text: 'x' }, link(p)]).dropped).toBe(1)
    }
  })

  test('normPath is the same as evidence.ts normPath (the opener)', () => {
    for (const p of ['`a`/b', ' ./a/b/ ', 'a\\b\\c', './x', 'x//', '``', '` /etc`']) expect(normPath(p)).toBe(evidenceNormPath(p))
  })
})

describe('aside: prototype-safe ids (L-REQ-003-7)', () => {
  test('components named __proto__ and constructor are just ids', () => {
    const r = check([
      { id: 'root', component: 'Note', text: 'x' },
      { id: '__proto__', component: 'Note', text: 'proto' },
      { id: 'constructor', component: 'GateOption', label: 'x' },
    ])
    expect(r.reason).toBe('ok')
    expect(r.dropped).toBe(1)
    expect(Object.keys(r.surface?.components ?? {}).sort()).toEqual(['__proto__', 'root'])
    expect(Object.getPrototypeOf(r.surface?.components ?? {})).toBeNull()
    expect(({} as Record<string, unknown>).text).toBeUndefined()
  })

  test('a binding to /constructor or /__proto__ reads only own data', () => {
    const note = { id: 'root', component: 'Note', text: 'x' }
    expect(check([note, link({ '@path': '/constructor' })]).dropped).toBe(1)
    expect(check([note, link({ '@path': '/__proto__/x' })]).dropped).toBe(1)
    expect(check([{ id: 'root', component: 'Note', text: { '@path': '/toString' } }]).reason).toBe('root')
  })

  test('the allowed set holds only the five model components', () => {
    expect(Object.keys(ALLOWED).sort()).toEqual(['Callout', 'DiagramBlock', 'FileLink', 'KeyValue', 'Note'])
    expect(Object.getPrototypeOf(ALLOWED)).toBe(Object.prototype)
    expect(checkAside(atom(file([{ id: 'root', component: 'toString', text: 'x' }])), ctx()).reason).toBe('root')
  })
})

// ---------- the note laid out (TASK-009): buildAside, pure ----------

describe('aside: laid out (buildAside)', () => {
  const laid = (components: Comp[], width = 60) => buildAside(check(components), { reqId: REQ, width, terminal: true })
  const comps = (b: ReturnType<typeof laid>) => ((b?.message?.createSurface.components ?? []) as { id: string; component: string; children?: string[] }[])

  test('a notice is one line under a blank one, with no surface', () => {
    const b = buildAside(checkAside({ oversize: 9000, mtime: MARKER_AT }, ctx()), { reqId: REQ, width: 60, terminal: true })
    expect(b?.slot).toEqual({ rows: 2, dropped: 0, notice: expect.stringMatching(/9000 bytes/) })
    expect(b?.message).toBeNull()
  })

  test('refused whole, nothing to lay out', () => {
    expect(laid([{ id: 'root', component: 'GateOption', label: 'approve' }])).toBeNull()
    expect(buildAside(checkAside(null, ctx()), { reqId: REQ, width: 60, terminal: true })).toBeNull()
  })

  test('the rows: blank + label + the Callout text wrapped two columns in + one per link; every id but the root behind `aside-`', () => {
    const long = 'The retry loop has no backoff cap, so a gateway outage turns into a tight loop of charges.'
    const b = laid([{ ...callout(['f1', 'f2']), text: long }, link('src/net/retry.ts'), { id: 'f2', component: 'FileLink', path: 'src/net/gateway.ts' }], 40)
    // body width 38 (the label's two columns), the Callout's text 36 (its glyph's two).
    const textRows = Math.ceil(long.length / 36) + 1 // wrapTo breaks at words, so at most one row more than the bare count
    expect(b?.slot.rows).toBeGreaterThanOrEqual(2 + 3 + 2)
    expect(b?.slot.rows).toBeLessThanOrEqual(2 + textRows + 2)
    expect(b?.root).toBe('root') // the id checkSurface requires of a surface's root
    expect(comps(b).map(c => c.id).sort()).toEqual(['aside-f1', 'aside-f2', 'root'])
    expect(comps(b).find(c => c.id === 'root')?.children).toEqual(['aside-f1', 'aside-f2'])
  })

  test('only what the root reaches is laid out', () => {
    const b = laid([{ id: 'root', component: 'Note', text: 'look at the retry loop' }, link('src/net/retry.ts')])
    expect(comps(b).map(c => c.id)).toEqual(['root'])
    expect(b?.slot).toEqual({ rows: 3, dropped: 0, notice: null })
  })

  test('KeyValue: a row per pair; DiagramBlock: its source lines and its caption', () => {
    const kv = laid([{ id: 'root', component: 'KeyValue', pairs: { retries: 3, backoff: 'none' } }])
    expect(kv?.slot.rows).toBe(2 + 2)
    const dg = laid([{ id: 'root', component: 'DiagramBlock', mermaid: 'flowchart LR\n  A --> B\n  B --> C', caption: 'the loop' }])
    expect(dg?.slot.rows).toBe(2 + 3 + 1)
  })

  test('a long DiagramBlock is cut to the cap, its last row saying how much is left', () => {
    const src = ['flowchart TD', ...Array.from({ length: 199 }, (_, i) => `  N${i} --> N${i + 1}`)].join('\n')
    const b = laid([{ id: 'root', component: 'DiagramBlock', mermaid: src, caption: 'the loop' }])
    expect(b?.slot.rows).toBe(2 + ASIDE_DIAGRAM_ROWS)
    const rows = ((b?.message?.createSurface.dataModel as { v: Record<string, { rows: { kind: string; lines?: string[]; text?: string }[] }> }).v.root?.rows ?? [])
    expect(rows[0]?.lines?.length).toBe(ASIDE_DIAGRAM_ROWS - 1)
    expect(rows.at(-1)?.text).toBe('… 194 more rows of the diagram') // 200 source lines + the caption, 7 shown
    const short = laid([{ id: 'root', component: 'DiagramBlock', mermaid: 'flowchart LR\n  A --> B', caption: 'ok' }])
    expect(short?.slot.rows).toBe(2 + 3) // under the cap: drawn whole, no tail
  })

  test('a long KeyValue is cut to the cap, its last row saying how much is left (CORR-004)', () => {
    const pairs = Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`k${i}`, i])) // inside the 4096 bytes
    const b = laid([{ id: 'root', component: 'KeyValue', pairs }])
    expect(b?.slot.rows).toBe(2 + ASIDE_KEYVALUE_ROWS)
    const view = (b?.message?.createSurface.dataModel as { v: Record<string, { pairs: unknown[]; more: { text: string } | null }> }).v.root
    expect(view?.pairs.length).toBe(ASIDE_KEYVALUE_ROWS - 1)
    expect(view?.more?.text).toBe(`… ${200 - (ASIDE_KEYVALUE_ROWS - 1)} more rows`)
    const at = (n: number) => laid([{ id: 'root', component: 'KeyValue', pairs: Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, i])) }])
    expect(at(ASIDE_KEYVALUE_ROWS)?.slot.rows).toBe(2 + ASIDE_KEYVALUE_ROWS) // at the cap: drawn whole, no tail
    expect((at(ASIDE_KEYVALUE_ROWS)?.message?.createSurface.dataModel as { v: Record<string, { more: unknown }> }).v.root?.more).toBeNull()
    expect((at(ASIDE_KEYVALUE_ROWS + 1)?.message?.createSurface.dataModel as { v: Record<string, { more: { text: string } }> }).v.root?.more.text).toBe('… 2 more rows')
  })

  test('the caps are the numbers the CHANGELOG states: 8 rows for a KeyValue and a DiagramBlock (QUAL-007)', () => {
    const kv = (n: number) => laid([{ id: 'root', component: 'KeyValue', pairs: Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, i])) }])
    const view = (b: ReturnType<typeof kv>) => (b?.message?.createSurface.dataModel as { v: Record<string, { pairs: unknown[]; more: { text: string } | null }> }).v.root
    expect(kv(8)?.slot.rows).toBe(2 + 8) // 8 pairs: drawn whole
    expect(view(kv(8))?.more).toBeNull()
    expect(kv(9)?.slot.rows).toBe(2 + 8) // 9 pairs: 7 drawn, then the tail
    expect(view(kv(9))?.pairs.length).toBe(7)
    expect(view(kv(9))?.more?.text).toBe('… 2 more rows')
    const dg = (n: number) => laid([{ id: 'root', component: 'DiagramBlock', mermaid: Array.from({ length: n }, (_, i) => `l${i}`).join('\n') }])
    expect(dg(8)?.slot.rows).toBe(2 + 8) // 8 source lines: drawn whole
    expect(dg(9)?.slot.rows).toBe(2 + 8) // 9: 7 drawn, then the tail
  })

  test('a KeyValue key column is the longest key plus 2, never wider than 20 (QUAL-008)', () => {
    const keyW = (key: string) => ((laid([{ id: 'root', component: 'KeyValue', pairs: { [key]: 1 } }])?.message?.createSurface.dataModel as { v: Record<string, { keyW: number }> }).v.root?.keyW)
    expect(keyW('a'.repeat(17))).toBe(19)
    expect(keyW('a'.repeat(18))).toBe(20)
    expect(keyW('a'.repeat(30))).toBe(20)
  })

  test('a forged surface (past checkAside) still lays out only the five model components', () => {
    const surface: AsideSurface = {
      id: `aside:${REQ}`, catalogId: CATALOG_ID, root: 'root', data: {},
      components: Object.assign(Object.create(null), {
        root: { id: 'root', component: 'Callout', tone: 'risk', text: 'x', children: ['opt', 'f1'] },
        opt: { id: 'opt', component: 'GateOption', label: 'approve', action: { event: { name: 'gate.choose', context: { index: 0 } } } },
        f1: { id: 'f1', component: 'FileLink', path: 'src/a.ts' },
      }),
    }
    const b = buildAside({ surface, notice: null, dropped: 0, reason: 'ok' }, { reqId: REQ, width: 60, terminal: true })
    expect(comps(b).map(c => c.component).sort()).toEqual(['Callout', 'FileLink'])
    const forgedRoot = buildAside({ surface: { ...surface, components: Object.assign(Object.create(null), { root: surface.components.opt }) }, notice: null, dropped: 0, reason: 'ok' }, { reqId: REQ, width: 60, terminal: true })
    expect(forgedRoot).toBeNull()
  })

  test('control and format characters never reach the terminal', () => {
    const b = laid([{ id: 'root', component: 'Note', text: 'red\u001b[31m alert\u202E' }])
    const text = JSON.stringify(b?.message)
    expect(text.includes('\\u001b')).toBe(false)
    expect(text.includes('\u202E')).toBe(false)
  })

  test('mapped with ref alone: a FileLink is a link, nothing else can be pressed', () => {
    const b = laid([callout(), link('src/net/retry.ts')])
    const refs: string[] = []
    const els = { Box: 'Box', Text: 'Text' } as never
    const m = mapSurface(apply(emptyState(), b?.message).state.get(b?.surfaceId ?? ''), els, { ref: (key, path) => { refs.push(`${key} ${path}`); return null } }, [b?.root ?? ''])
    expect(m.unknown).toEqual([])
    expect(refs).toEqual(['aside-f1 src/net/retry.ts'])
  })
})

// ---------- end to end (TASK-009): real scans over a stubbed vault, the gate page drawn ----------

const FOLDER = 'D:/repo/.adlc/specs/REQ-042-payment-retries'
const E_MARKER = ['Phase: architect', 'REQ: REQ-042-payment-retries', 'Gate: 2/5', 'Ask: the plan holds?', 'Options:',
  '  - approve — on to implement', '  - revise <what> — I change the plan', '  - abort — stops this REQ', 'Recommended: approve'].join('\n')
const E_ARCH = ['# REQ-042 — Architecture', '', '## Blast radius', '', '| Path | Why touched | Risk |', '|---|---|---|',
  '| `src/net/retry.ts` | backoff | medium |', '', '## Approach', '', 'A policy object, injected.'].join('\n')
const E_TASK = ['# TASK-001 — add the policy', '', '| Field | Value |', '|---|---|', '| REQ | REQ-042 |', '| Tier | 0 |', '| Status | pending |',
  '| Depends on | — |', '', '## Goal', '', 'The policy exists.', '', '## Files to touch', '', '| Path | Action |', '|---|---|', '| `src/net/retry.ts` | edit |'].join('\n')
const settings = { openOnStart: false, band: true, cards: true, narrowAt: 84, showAll: false, history: 'all' as const, editorUri: 'vscode://file/{path}:{line}:{col}', compact: 'button' as const, compactAt: 70, autoCompact: 'off' as const }
let epoch = 0
/** A fresh mtime after the marker's for each file a test writes (the mod caches text by path and mtime, across tests). */
const fresh = () => Date.parse(LATER) + ++epoch
type DiskFile = { text: string; mtime: number; size?: number }

/**
 * REQ-042 at its architect gate (the marker written at MARKER_AT), one task, at max; the atoms scan() writes are left
 * real. `w.aside` is `ui/aside.json` (null: none); `w.marker` false takes the marker away. Records which paths were
 * stat'ed and read, child processes, and submits. Paths end-match: the test engine resolves `D:/repo` under the plugin.
 */
function world(on: On) {
  const clock = mock.clock(on, { now: MARKER_AT + 120_000 })
  mock.store(on)
  const w = { aside: null as DiskFile | null, marker: true, stats: [] as string[], reads: [] as string[], runs: [] as string[][], submits: [] as string[], clock }
  const disk = (): Record<string, DiskFile> => ({
    'pipeline-state.json': { text: JSON.stringify({ currentPhase: 2, gateState: 'awaiting' }), mtime: 1000 },
    'architecture.md': { text: E_ARCH, mtime: 1000 },
    'tasks/TASK-001.md': { text: E_TASK, mtime: 1000 },
    ...(w.marker ? { '.awaiting-approval': { text: E_MARKER, mtime: MARKER_AT } } : {}),
    ...(w.aside ? { 'ui/aside.json': w.aside } : {}),
  })
  const at = (path: string) => { const d = disk(); const k = Object.keys(d).find(k => path.endsWith(`/REQ-042-payment-retries/${k}`)); return k ? d[k] : undefined }
  const path = (e: unknown) => (e as { path: string }).path
  on('fs.stat', async ($, e, next) => {
    w.stats.push(path(e))
    const f = at(path(e))
    return f ? ({ value: { kind: 'file', size: f.size ?? f.text.length, mtimeMs: f.mtime, isLink: false } } as never) : next(e)
  })
  on('fs.read', async ($, e, next) => { w.reads.push(path(e)); const f = at(path(e)); return f ? ({ value: f.text } as never) : next(e) })
  on('fs.exists', async ($, e) => ({ value: path(e).endsWith('D:/repo/.adlc') }) as never)
  on('fs.list', async ($, e) => ({
    value: path(e).endsWith('D:/repo/.adlc/specs') ? [{ kind: 'dir', name: 'REQ-042-payment-retries' }]
      : path(e).endsWith('/REQ-042-payment-retries/tasks') ? [{ kind: 'file', name: 'TASK-001.md' }] : [],
  }) as never)
  on('command.register', async () => ({ value: { command: 'flight' } }) as never)
  on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
  on('session.cwd', async () => ({ value: 'D:/repo' }) as never)
  on('ui.status', async () => ({ value: undefined }) as never)
  on('ui.log', async () => ({ value: undefined }) as never)
  on('process.run', async ($, e) => { w.runs.push([...(e as { argv: readonly string[] }).argv]); return { value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never })
  on('prompt.submit', async ($, e) => { w.submits.push(e.text); return { text: e.text } })
  on('tool.call', async () => ({ result: { stdout: 'Wrote ui/aside.json' } }) as never)
  const fixed: Record<string, unknown> = { settings, trail: {}, lanes: [], layout: { height: 'max' }, view: { req: 'REQ-042', tab: 2, sub: { kind: 'page' }, home: false } }
  for (const [key, value] of Object.entries(fixed)) on('state.get', { plugin: 'adlc-flightdeck', key } as never, async () => ({ value: { value, version: 1 } }) as never)
  return w
}
type W = ReturnType<typeof world>
const started = async ($: Parameters<TestBody>[0], w: W) => { await $.session.start({ cwd: 'D:/repo', surface: 'terminal', isInteractive: true } as never); await w.clock.settle() }
/** `adlc.mjs ui aside` wrote the file: its Bash call names `.adlc`, so the mod rescans 150 ms later (no second on the page moves). */
const written = async ($: Parameters<TestBody>[0], w: W, f: DiskFile | null) => {
  w.aside = f
  await $.tool.call({ tool: 'Bash', command: `node scripts/adlc.mjs ui aside --req ${REQ} --vault .adlc < note.json` } as never)
  await w.clock.advance(200)
  await w.clock.settle()
}
const PAGE = (surface: 'terminal' | 'desktop' = 'terminal', rows = 400) => ({
  plugin: 'adlc-flightdeck', surface, component: 'AbovePrompt' as const,
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: rows, bodyColumns: surface === 'terminal' ? 180 : 120, scroll: { offset: 0, bodyRows: rows - 1 }, view: {} },
})
const plain = (x: unknown): unknown =>
  JSON.parse(JSON.stringify(x, (k, v: unknown) => (k === 'press' && v && typeof v === 'object' ? { ...(v as object), handle: undefined } : v)))
const tree = async ($: Parameters<TestBody>[0], surface: 'terminal' | 'desktop' = 'terminal', rows = 400) => {
  const ui = await $.ui.mount(PAGE(surface, rows))
  const t = plain(await ui.drawn())
  await ui.unmount()
  return t
}
type Node = { type?: string; props?: Record<string, unknown>; children?: unknown[] }
/** The drawn tree in document order: `key:<k>` for a keyed element, then its text. */
const tokens = (n: unknown, out: string[] = []): string[] => {
  if (typeof n === 'string') { out.push(n); return out }
  if (Array.isArray(n)) { for (const x of n) tokens(x, out); return out }
  if (!n || typeof n !== 'object') return out
  const node = n as Node
  if (typeof node.props?.key === 'string') out.push(`key:${node.props.key}`)
  for (const c of node.children ?? []) tokens(c, out)
  return out
}
const keysOf = (t: unknown) => tokens(t).filter(x => x.startsWith('key:')).map(x => x.slice(4))
const textOf = (t: unknown) => tokens(t).filter(x => !x.startsWith('key:')).join('')
const asideAt = (text: string, mtime = fresh()): DiskFile => ({ text, mtime })

describe('aside end to end: drawn', () => {
  test('a Callout with its FileLink: under a dim label, after the last evidence key, before the first option', async ($, on) => {
    const w = world(on)
    await started($, w)
    await written($, w, asideAt(file()))
    expect(w.reads.some(p => p.endsWith('/ui/aside.json'))).toBe(true)
    const t = await tree($)
    const ks = tokens(t)
    const iAside = ks.indexOf('key:aside')
    const iEvidence = ks.lastIndexOf('key:task-TASK-001')
    const iOpt = ks.findIndex(k => k.startsWith('key:opt-'))
    expect(iEvidence).toBeGreaterThan(-1)
    expect(iAside).toBeGreaterThan(iEvidence)
    expect(iOpt).toBeGreaterThan(iAside)
    expect(ks[iAside + 1]).toBe("Claude's note")
    const ui = await $.ui.mount(PAGE())
    expect((await ui.findAll({ type: 'Text', text: /^Claude's note$/ })).map(x => x.props.color)).toContain('subtle')
    expect(await ui.find({ type: 'Text', text: /dropped/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /The retry loop has no backoff cap\./ })).toBeDefined()
    const href = (await ui.find({ type: 'Link' as never, text: /src\/net\/retry\.ts:42/ }))?.props.href
    expect(String(href)).toContain('src/net/retry.ts')
    await ui.unmount()
    expect(w.submits).toEqual([])
  })

  test('a FileLink to src/a{line}b.ts links that file at its line, not another (CORR-005)', async ($, on) => {
    const w = world(on)
    await started($, w)
    await written($, w, asideAt(file([callout(), link('src/a{line}b.ts')])))
    const ui = await $.ui.mount(PAGE())
    expect((await ui.find({ type: 'Link' as never, text: /src\/a\{line\}b\.ts:42/ }))?.props.href).toBe('vscode://file/D:/repo/src/a{line}b.ts:42:1')
    await ui.unmount()
  })

  test('desktop: the FileLink is today\'s ref() button and opens the editor; no viewed mark, no reply', async ($, on) => {
    const w = world(on)
    await started($, w)
    await written($, w, asideAt(file()))
    const ui = await $.ui.mount(PAGE('desktop'))
    await ui.press({ key: 'ref-aside-f1' })
    for (let i = 0; i < 40 && !w.runs.some(r => r[0] === 'code'); i++) await w.clock.settle()
    expect(w.runs.filter(r => r[0] === 'code')).toEqual([['code', '-g', 'D:/repo/src/net/retry.ts:42']])
    expect(w.submits).toEqual([])
    await ui.unmount()
  })

  test('a hostile aside (GateOption, Button) draws no option and sends nothing; the drops are counted on the label', async ($, on) => {
    const w = world(on)
    await started($, w)
    const before = keysOf(await tree($)).filter(k => k.startsWith('opt-'))
    const hostile = [
      callout(), link('src/net/retry.ts'),
      { id: 'opt-approve', component: 'GateOption', label: 'approve', hotkey: 'a', action: { event: { name: 'gate.choose', context: { index: 0 } } } },
      { id: 'b', component: 'Button', label: 'approve', action: { event: { name: 'gate.choose', context: { index: 0 } } } },
    ]
    await written($, w, asideAt(file(hostile)))
    const t = await tree($)
    expect(keysOf(t).filter(k => k.startsWith('opt-'))).toEqual(before)
    expect(keysOf(t).filter(k => k.includes('aside') && k !== 'aside')).toEqual([])
    expect(textOf(t)).toContain("Claude's note · 2 dropped")
    expect(w.submits).toEqual([])
  })

  test('a Callout with no FileLink beside a good Note: the Note draws, the Callout is dropped and counted', async ($, on) => {
    const w = world(on)
    await started($, w)
    await written($, w, asideAt(file([{ id: 'root', component: 'Note', text: 'Plan reads fine.' }, { id: 'c', component: 'Callout', text: 'claim', children: ['n'] }, { id: 'n', component: 'Note', text: 'y' }])))
    const t = textOf(await tree($))
    expect(t).toContain("Claude's note · 1 dropped")
    expect(t).toContain('Plan reads fine.')
    expect(t.includes('claim')).toBe(false)
  })

  test('the note\'s rows are counted: at a tight band the evidence folds to make room for it', async ($, on) => {
    const w = world(on)
    await started($, w)
    const ROWS = 20 // the page without a note fits here unfolded (one row less and TASKS folds)
    const folds = (t: unknown) => keysOf(t).filter(k => k.startsWith('fold-'))
    expect(folds(await tree($, 'terminal', ROWS))).toEqual([])
    const note = Array.from({ length: 6 }, (_, i) => `line ${i} of a long note about the retry policy and its missing backoff cap, wrapped at the band`).join(' ')
    await written($, w, asideAt(file([{ id: 'root', component: 'Note', text: note }])))
    expect(folds(await tree($, 'terminal', ROWS)).length).toBeGreaterThan(0)
  })
})

describe('aside end to end: a long KeyValue', () => {
  test('stays inside the cap: the options are still on the page', async ($, on) => {
    const w = world(on)
    await started($, w)
    const ROWS = 40
    const pairs = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`k${i}`, i]))
    await written($, w, asideAt(file([{ id: 'root', component: 'KeyValue', pairs }])))
    const t = await tree($, 'terminal', ROWS)
    expect(textOf(t)).toContain("Claude's note")
    expect(textOf(t)).toContain(`… ${300 - (ASIDE_KEYVALUE_ROWS - 1)} more rows`)
    expect(textOf(t)).not.toContain('k299')
    expect(textOf(t).includes('it scrolls')).toBe(false)
    expect(keysOf(t).filter(k => k.startsWith('opt-')).length).toBeGreaterThan(0)
  })
})

describe('aside end to end: a long diagram', () => {
  test('stays inside the cap and does not make the page scroll', async ($, on) => {
    const w = world(on)
    await started($, w)
    const ROWS = 40 // the page and a capped diagram fit here; the whole diagram would not
    const src = ['flowchart TD', ...Array.from({ length: 199 }, (_, i) => `  N${i} --> N${i + 1}`)].join('\n')
    await written($, w, asideAt(file([{ id: 'root', component: 'DiagramBlock', mermaid: src }])))
    const t = await tree($, 'terminal', ROWS)
    expect(textOf(t)).toContain("Claude's note")
    expect(textOf(t)).toContain('… 193 more rows of the diagram')
    expect(textOf(t).includes('it scrolls')).toBe(false)
    const ui = await $.ui.mount(PAGE('terminal', ROWS))
    const code = await ui.findAll({ type: 'Code' as never })
    expect(code.map(c => String(c.props.source).split('\n').length)).toEqual([ASIDE_DIAGRAM_ROWS - 1])
    await ui.unmount()
  })
})

describe('aside end to end: a notice instead', () => {
  test('over 4096 bytes: stat\'ed, never read, one dim line in the note\'s place', async ($, on) => {
    const w = world(on)
    await started($, w)
    await written($, w, { text: 'x'.repeat(5000), mtime: fresh() })
    expect(w.stats.some(p => p.endsWith('/ui/aside.json'))).toBe(true)
    expect(w.reads.some(p => p.endsWith('/ui/aside.json'))).toBe(false)
    const t = await tree($)
    const ks = tokens(t)
    expect(ks[ks.indexOf('key:aside') + 1]).toMatch(/^Claude's note is 5000 bytes, over the limit of 4096, so it is not shown\.$/)
    expect(textOf(t).includes("Claude's note ·")).toBe(false)
  })

  test('over 12 components: the one-line notice only', async ($, on) => {
    const w = world(on)
    await started($, w)
    const many = [callout(), link('src/a.ts'), ...Array.from({ length: 11 }, (_, i) => ({ id: `n${i}`, component: 'Note', text: `note ${i}` }))]
    await written($, w, asideAt(file(many)))
    const t = await tree($)
    expect(textOf(t)).toContain("Claude's note has 13 components, over the limit of 12, so it is not shown.")
    expect(textOf(t).includes('note 0')).toBe(false)
  })
})

describe('aside end to end: read only at an open gate', () => {
  test('no marker: ui/aside.json is never looked at, and the page has no note', async ($, on) => {
    const w = world(on)
    w.marker = false
    w.aside = asideAt(file())
    await started($, w)
    expect(w.stats.some(p => p.endsWith('/ui/aside.json'))).toBe(false)
    expect(keysOf(await tree($)).includes('aside')).toBe(false)
  })
})

describe('aside end to end: refused, the page is exactly the page without it', () => {
  const action = (a: unknown) => [callout(), link('src/net/retry.ts', { action: a })]
  const pathIn = (p: unknown) => [callout(), link(p)]
  const CASES: [string, () => DiskFile][] = [
    ['for another REQ', () => asideAt(file(GOOD(), { surfaceId: 'aside:REQ-043' }))],
    ['not an aside surface', () => asideAt(file(GOOD(), { surfaceId: `gate:${REQ}` }))],
    ['for another gate', () => asideAt(file(GOOD(), { gate: 'implement' }))],
    ['written before the marker (stale)', () => asideAt(file(GOOD(), { writtenAt: '2026-12-10T09:59:00.000Z' }))],
    ['over 4096 bytes and older than the marker (stale)', () => ({ text: 'x'.repeat(5000), mtime: MARKER_AT - 1000 })],
    ['unparseable', () => asideAt('{"version":')],
    ['another catalog', () => asideAt(file(GOOD(), { catalogId: 'https://example.com/catalog.json' }))],
    ['a hook-only root', () => asideAt(file([{ id: 'root', component: 'GateOption', label: 'approve', action: { event: { name: 'gate.choose', context: { index: 0 } } } }]))],
    ['a Callout with no FileLink', () => asideAt(file([{ id: 'root', component: 'Callout', text: 'claim', children: ['n'] }, { id: 'n', component: 'Note', text: 'y' }]))],
    ['an action that is not openFile', () => asideAt(file(action({ event: { name: 'gate.choose', context: { index: 0 } } })))],
    ['openFile of another file', () => asideAt(file(action({ functionCall: { '@call': 'openFile', args: { path: 'src/other.ts' } } })))],
    ['a child loop', () => asideAt(file([callout(['f1', 'c2']), link('src/a.ts'), { id: 'c2', component: 'Callout', text: 'x', children: ['f1', 'root'] }]))],
    ['a binding to a path outside the repo', () => asideAt(file([callout(), link({ '@path': '/p' })], { data: { p: '../../etc/hosts' } }))],
    ...([
      ['..', '../x'], ['a padded ..', 'a/ .. /x'], ['a Windows ..', 'src\\..\\..\\x'], ['absolute', '/etc/hosts'], ['UNC', '\\\\server\\share'],
      ['home', '~/x'], ['a drive letter', 'C:/x'], ['a scheme', 'file:///etc/hosts'], ['a %', '%2e%2e/x'], ['backticks (ADV-001)', '`..`/`..`/etc/hosts'],
      ['a format character', 'a\u202Eb.ts'], ['a control character', 'a\u0000b'], ['padding', ' src/x.ts'],
    ] as const).map(([name, p]): [string, () => DiskFile] => [`a path: ${name}`, () => asideAt(file(pathIn(p)))]),
  ]
  for (const [name, make] of CASES) test(name, async ($, on) => {
    const w = world(on)
    await started($, w)
    const before = await tree($)
    await written($, w, make())
    expect(w.stats.some(p => p.endsWith('/ui/aside.json'))).toBe(true)
    const after = await tree($)
    expect(keysOf(after).includes('aside')).toBe(false)
    expect(after).toEqual(before)
  })
})
