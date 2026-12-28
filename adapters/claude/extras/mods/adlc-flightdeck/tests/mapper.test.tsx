import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import type { FlightDeck, FlightGit, FlightItem, FlightLane } from '../types'
import { apply, emptyState } from '../hooks/a2ui'
import { acCheckOf, blastRadius, findingsOf, parseTask, planVsActual } from '../hooks/evidence'
import { ADAPTERS, C, mapSurface } from '../hooks/mapper'
import { buildReq, parseDebrief } from '../hooks/model'
import { BAND_SURFACE, buildBandHead, buildBandRow, buildPage, storySections, type BuiltPage, type CardView, type PageView } from '../hooks/surfaces'
import { inFlight, parseMarker, stripOf } from '../hooks/vault'

// The mapper's band adapters (REQ-004 TASK-006): Band, StatusLine, ContextMeter, ReqStrip and PhaseStrip. What they draw
// is held to 0.11.0 by the parity goldens; here each one's presses are proven, through the mod as the engine draws it
// (a Button a test hook draws is not the mod's to press). Every band, chip and tab key the goldens hold is pressed by a
// literal `press({ key })` below, which tests/golden/buttons.test.mjs reads (ADV-008).

// ---------- the builder and mapSurface, pure ----------

const common = { state: 'idle' as const, blocked: null, pct: null, compactAt: 70 }

describe('builder: the band surface folds cleanly', () => {
  test('the one row: Band › StatusLine + ContextMeter, its data bound', () => {
    const msg = buildBandRow({ ...common, id: 'REQ-042', phaseName: 'implement', waiting: true, status: 'gate: approve?', flying: 1, atGate: 1, resume: '/proceed REQ-042' })
    const { state, error } = apply(emptyState(), msg)
    expect(error).toBeNull()
    const s = state.get(BAND_SURFACE)
    expect([...(s?.components.values() ?? [])].map(c => c.component)).toEqual(['Band', 'StatusLine', 'ContextMeter'])
    expect(s?.components.get('root')?.state).toBe('idle')
    expect(s?.data.resume).toBe('/proceed REQ-042')
  })

  test('the head: the chips that fit, the selected one always among them, then +n', () => {
    const reqs = Array.from({ length: 30 }, (_, i) => buildReq(`REQ-sf-0${10 + i}-x`, { currentPhase: 2 }, false, null, i))
    const strip = stripOf(reqs, [], () => null)
    const msg = buildBandHead({ ...common, height: 'max', width: 118, narrow: false, strip, reqId: 'REQ-sf-034', tab: 3, phaseForm: 'tabs', phases: [], current: 3, onPage: true, statusLines: true })
    const s = apply(emptyState(), msg).state.get(BAND_SURFACE)
    const chips = s?.data.chips as { id: string; cur: boolean }[]
    expect(chips.length).toBeLessThan(30)
    expect(chips.filter(c => c.cur).map(c => c.id)).toEqual(['REQ-sf-034'])
    expect(s?.data.hidden).toBe(30 - chips.length)
    expect([...(s?.components.values() ?? [])].map(c => c.component)).toEqual(['Band', 'ReqStrip', 'ContextMeter', 'PhaseStrip'])
  })

  test('a fixed tab or a narrow phase page has no PhaseStrip', () => {
    const msg = buildBandHead({ ...common, height: 'open', width: 78, narrow: true, strip: [], reqId: null, tab: 'history', phaseForm: null, phases: [], current: 0, onPage: true, statusLines: false })
    const s = apply(emptyState(), msg).state.get(BAND_SURFACE)
    expect(s?.components.get('root')?.children).toEqual(['strip', 'meter'])
    expect(s?.data.empty).toBe(true)
  })
})

describe('mapSurface', () => {
  const surface = (components: Record<string, unknown>[]) =>
    apply(emptyState(), { version: '1.0', createSurface: { surfaceId: 's', components } }).state.get('s')

  test('an unknown component draws nothing and is counted, prototype names included (L-REQ-003-7)', () => {
    for (const name of ['Mystery', '__proto__', 'constructor', 'toString']) {
      const m = mapSurface(surface([{ id: 'root', component: name }]), {} as never, {})
      expect(m.nodes).toEqual([])
      expect(m.unknown).toEqual([name])
    }
    expect(ADAPTERS.has('__proto__')).toBe(false)
  })

  test('no surface, or no root: nothing drawn', () => {
    expect(mapSurface(undefined, {} as never, {})).toEqual({ nodes: [], unknown: [] })
    expect(mapSurface(surface([{ id: 'other', component: 'Mystery' }]), {} as never, {})).toEqual({ nodes: [], unknown: ['Mystery', 'root'] })
  })
})

// ---------- the adapters, mounted ----------

type Key = 'deck' | 'lanes' | 'focus' | 'now' | 'view' | 'items' | 'settings' | 'trail' | 'git' | 'viewed' | 'picks' | 'gate' | 'strip' | 'layout' | 'pending'
const state = (on: On, key: Key, value: unknown) =>
  on('state.get', { plugin: 'adlc-flightdeck', key } as never, async () => ({ value: { value, version: 1 } }) as never)
const settings = { openOnStart: false, band: true, cards: true, narrowAt: 84, showAll: false, history: 'all' as const, editorUri: 'vscode://file/{path}:{line}:{col}', compact: 'button' as const, compactAt: 70, autoCompact: 'off' as const }
const items: FlightItem[] = [
  { id: 'REQ-042', title: 'payment retries', kind: 'req', state: 'gate', phase: 3, phaseName: 'implement', author: 'sf', month: '2026-10', touchedAt: 1000, folder: 'D:/repo/.adlc/specs/REQ-042-payment-retries', record: null },
  { id: 'BUG-016', title: 'old thing', kind: 'bug', state: 'flying', phase: 4, phaseName: 'verify', author: 'jd', month: '2026-09', touchedAt: 500, folder: 'D:/repo/.adlc/bugs/BUG-016-old-thing', record: null },
  { id: 'REQ-077', title: 'tiny fix', kind: 'req', state: 'flying', phase: 1, phaseName: 'spec', author: 'sf', month: '2026-12', touchedAt: 800, folder: 'D:/repo/.adlc/specs/REQ-077-tiny-fix', record: null },
]
const MARKER = ['Phase: implement', 'REQ: REQ-042-payment-retries', 'Gate: 3/5', 'Ask: 7/7 tasks landed. Run the commits?', 'Options:',
  '  - approve — run the commits', '  - revise <what> — I change the code', '  - abort — discards the code', 'Recommended: approve'].join('\n')
const DECK: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [
  buildReq('REQ-042-payment-retries', { currentPhase: 3, gateState: 'awaiting', taskStatus: { 'TASK-001': 'complete' } }, true, 0, 0),
  buildReq('BUG-016-old-thing', { currentPhase: 4 }, false, null, 0),
  buildReq('REQ-077-tiny-fix', { currentPhase: 1 }, false, null, 0),
] }

/**
 * REQ-042 at the implement gate (no card seen here: `resume` shows), BUG-016 and REQ-077 flying. `view` and `layout`
 * are left to the real state unless given, so a press that writes them lands. The context ring shows `pct`.
 */
const world = (on: On, o: { layout?: unknown; view?: unknown; pct?: number } = {}) => {
  on('clock.now', async () => ({ value: 5000 }))
  const fixed: Partial<Record<Key, unknown>> = {
    deck: DECK, focus: 'REQ-042', lanes: [], items, trail: {}, settings, git: {}, viewed: {}, picks: {}, pending: null,
    gate: { 'REQ-042': parseMarker(MARKER) }, strip: stripOf(inFlight(DECK.reqs), [], () => null), layout: o.layout, view: o.view,
  }
  for (const [k, v] of Object.entries(fixed)) if (v !== undefined) state(on, k as Key, v)
  on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000, percent: o.pct ?? 42 }, rateLimits: [] } }) as never)
  const w = { submits: [] as string[], briefs: [] as string[], toasts: [] as string[] }
  on('prompt.submit', async ($, e) => { w.submits.push((e as { text: string }).text); return {} as never })
  on('session.compact', async ($, e) => { w.briefs.push(e.instructions ?? ''); return { messages: [{ role: 'user', text: 'summary', toolUses: [] }] } })
  on('ui.toast', async ($, e) => { w.toasts.push(e.text); return { value: undefined } as never })
  return w
}
const at = (cols: number, rows = 400) => ({
  plugin: 'adlc-flightdeck', surface: 'terminal' as const, component: 'AbovePrompt' as const,
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: rows, bodyColumns: cols, scroll: { offset: 0, bodyRows: rows - 1 }, view: {} },
})
// The test host runs hooks off the press; give them a few ticks (setTimeout is there at run time, not in the hooks' lib types).
const tick = (globalThis as unknown as { setTimeout: (f: () => void, ms: number) => unknown }).setTimeout
const settle = async (until: () => boolean | Promise<boolean>) => { for (let i = 0; i < 40 && !(await until()); i++) await new Promise<void>(r => { tick(() => r(), 5) }) }
/** What these helpers read of a mounted drawing. */
type Mounted = { find: (q: { key?: string }) => Promise<{ props: Record<string, unknown> } | undefined> }
const has = (ui: Mounted, key: string) => async () => (await ui.find({ key })) !== undefined
const selected = async (ui: Mounted, key: string) => (await ui.find({ key }))?.props.dimColor === false
/** What the wide pane shows, read off its navigator's props (REQ-005): the REQ and the tab. */
const navSel = async (ui: { find: (q: { type?: string }) => Promise<{ props: Record<string, unknown> } | undefined> }) =>
  ((await ui.find({ type: 'Client' }))?.props.props as { sel?: { req: string | null; tab: number } } | undefined)?.sel

describe('Band adapter: the one row', () => {
  test('band-open opens the cockpit on the gate', async ($, on) => {
    world(on)
    const ui = await $.ui.mount(at(120, 24))
    expect((await ui.find({ key: 'band-open' }))?.text).toBe('✈ REQ-042 · implement · gate: approve? · 3 in flight · 1 at gate')
    await ui.press({ key: 'band-open' })
    await settle(async () => (await navSel(ui))?.tab === 3)
    expect(await navSel(ui)).toEqual({ req: 'REQ-042', tab: 3 }) // REQ-005: the wide pane's navigator on the gate's phase
    expect(await ui.find({ key: 'band-open' })).toBeUndefined()
    await ui.unmount()
  })

  test('resume, pressed, runs /proceed REQ-042 once, as a command and not a prompt', async ($, on) => {
    const w = world(on)
    const runs: string[] = []
    on('command.run', { command: 'proceed' } as never, async ($, e) => { runs.push(`${e.command} ${e.args}`); return { text: '' } })
    const ui = await $.ui.mount(at(120, 24))
    await ui.press({ key: 'resume-REQ-042' })
    await settle(() => runs.length > 0)
    await settle(() => false) // and no second run behind it
    expect(runs).toEqual(['proceed REQ-042'])
    expect(w.submits).toEqual([])
    expect(w.toasts).toEqual([])
    await ui.unmount()
  })

  test('resume pressed twice while the first is in flight runs /proceed once (CORR-001)', async ($, on) => {
    const w = world(on)
    const runs: string[] = []
    let release = () => {}
    on('command.run', { command: 'proceed' } as never, async ($, e) => {
      runs.push(`${e.command} ${e.args}`)
      await new Promise<void>(r => { release = r }) // queued until the session is idle
      return { text: '' }
    })
    const ui = await $.ui.mount(at(120, 24))
    await ui.press({ key: 'resume-REQ-042' })
    await settle(() => runs.length > 0)
    await ui.press({ key: 'resume-REQ-042' })
    await settle(() => false)
    expect(runs).toEqual(['proceed REQ-042'])
    release()
    await settle(() => false)
    await ui.press({ key: 'resume-REQ-042' }) // once it has run, a new press runs again
    await settle(() => runs.length > 1)
    release()
    expect(runs).toEqual(['proceed REQ-042', 'proceed REQ-042'])
    expect(w.toasts).toEqual([])
    await ui.unmount()
  })

  test('resume, refused (no /proceed in this session): said in a toast, nothing left unhandled', async ($, on) => {
    const w = world(on)
    const ui = await $.ui.mount(at(120, 24))
    await ui.press({ key: 'resume-REQ-042' })
    await settle(() => w.toasts.length > 0)
    expect(w.toasts).toEqual(['/proceed REQ-042 did not run — type it in the prompt'])
    expect(w.submits).toEqual([])
    await ui.unmount()
  })

  test('⤢ opens it too', async ($, on) => {
    world(on)
    const ui = await $.ui.mount(at(120, 24))
    await ui.press({ key: 'expand' })
    await settle(has(ui, 'size'))
    expect(await ui.find({ key: 'size' })).toBeDefined()
    await ui.unmount()
  })

  test('while the engine works, no resume; the row is one row high', async ($, on) => {
    world(on)
    const ui = await $.ui.mount({ ...at(120, 24), props: { ...at(120, 24).props, isWorking: true } })
    expect(await ui.find({ key: 'resume-REQ-042' })).toBeUndefined()
    const tree = (await ui.drawn()) as unknown as { children: { props: Record<string, unknown> }[] }
    expect(tree.children[0]?.props.height).toBe(1) // the row, then what the engine draws beneath it
    await ui.unmount()
  })
})

describe('StatusLine adapter', () => {
  test('at a gate: the id and status in warning; in progress: dim status, the accent id', async ($, on) => {
    world(on)
    const ui = await $.ui.mount(at(120, 24))
    expect((await ui.find({ type: 'Text', text: /^✈ REQ-042$/ }))?.props.color).toBe('warning')
    expect((await ui.find({ type: 'Text', text: /gate: approve\?/ }))?.props.dimColor).toBe(false)
    expect(await ui.find({ type: 'Text', text: / · 1 at gate$/ })).toBeDefined()
    await ui.unmount()
  })

  test('not at a gate: the accent id, and no `at gate` part', async ($, on) => {
    on('clock.now', async () => ({ value: 5000 }))
    const deck: FlightDeck = { ...DECK, reqs: [buildReq('REQ-042-payment-retries', { currentPhase: 3, taskStatus: { 'TASK-001': 'complete', 'TASK-002': 'pending' } }, false, null, 0)] }
    for (const [k, v] of Object.entries({ deck, focus: 'REQ-042', lanes: [], trail: {}, settings, gate: {}, strip: stripOf(deck.reqs, [], () => null), pending: null })) state(on, k as Key, v)
    const ui = await $.ui.mount(at(120, 24))
    expect((await ui.find({ key: 'band-open' }))?.text).toBe('✈ REQ-042 · implement · 1/2 tasks · 1 in flight')
    expect((await ui.find({ type: 'Text', text: /^✈ REQ-042$/ }))?.props.color).toBe('autoAccept')
    expect((await ui.find({ type: 'Text', text: /1\/2 tasks/ }))?.props.dimColor).toBe(true)
    await ui.unmount()
  })
})

describe('ContextMeter adapter: the ring', () => {
  test('pressed on the row and in the head, it compacts exactly as the ring does: the same REQ brief', async ($, on) => {
    const w = world(on, { pct: 81 })
    const row = await $.ui.mount(at(120, 24))
    expect((await row.find({ key: 'ring' }))?.text).toBe('◕ 81%')
    expect((await row.find({ type: 'Text', text: '◕ 81%' }))?.props.color).toBe('warning') // at or past compact at
    await row.press({ key: 'ring' })
    await settle(() => w.briefs.length > 0)
    await row.unmount()
    const head = await $.ui.mount({ ...at(120), props: { ...at(120).props } })
    await head.press({ key: 'band-open' }).catch(() => {}) // the row's opener: absent once open, harmless
    await settle(has(head, 'tab-history'))
    await head.press({ key: 'ring' })
    await settle(() => w.briefs.length > 1)
    await head.unmount()
    expect(w.briefs.length).toBe(2)
    expect(w.briefs[0]).toMatch(/Resuming REQ-042/)
    expect(w.briefs[1]).toBe(w.briefs[0])
  })

  test('mid-turn: the same toast as the ring, no compaction', async ($, on) => {
    const w = world(on, { layout: { height: 'max' } })
    on('turn.start', async () => ({ turnId: 't1' }))
    await $.turn.start({ text: 'x', turnId: 't1' } as never)
    const ui = await $.ui.mount(at(120))
    await ui.press({ key: 'ring' })
    await settle(() => w.toasts.length > 0)
    await ui.unmount()
    expect(w.toasts).toEqual(['Claude is working — compact when the turn ends'])
    expect(w.briefs).toEqual([])
  })
})

describe('ReqStrip adapter: the chips', () => {
  test('a chip pressed opens that REQ on its live phase', async ($, on) => {
    // REQ-005: the chips ride only the full-width head of history and settings; both panes list the REQs vertically
    // (TASK-007). A chip pressed there opens that REQ in the stacked pane (here, below narrowAt): its row marked, its phase.
    world(on, { layout: { height: 'max' } })
    const ui = await $.ui.mount(at(80))
    expect(await selected(ui, 'reqs-REQ-042')).toBe(true) // the one at a gate, first
    const pick = async (id: string) => {
      await ui.press({ key: 'tab-history' })
      await settle(has(ui, `strip-${id}`))
      await ui.press({ key: `strip-${id}` })
      await settle(async () => selected(ui, `reqs-${id}`))
    }
    await pick('BUG-016')
    expect((await ui.find({ key: 'home-1' }))?.text).toMatch(/^1 report/)
    expect(await selected(ui, 'home-4')).toBe(true)
    await pick('REQ-077')
    expect((await ui.find({ key: 'home-1' }))?.text).toMatch(/^1 spec/)
    expect(await selected(ui, 'home-1')).toBe(true)
    await pick('REQ-042')
    expect(await selected(ui, 'home-3')).toBe(true)
    await ui.unmount()
  })
})

describe('PhaseStrip adapter: the tabs, and the stacked pane\'s list', () => {
  test('the tabs form draws each tab and presses `go` (the cockpit no longer draws it: REQ-005\'s wide pane has the navigator)', () => {
    const phases = [1, 2, 3, 4, 5].map(n => ({ n, name: `p${n}`, state: n < 3 ? 'done' : n === 3 ? 'gate' : 'todo', status: '' }))
    const msg = buildBandHead({ ...common, height: 'max', width: 100, narrow: false, strip: [], reqId: 'REQ-042', tab: 3, phaseForm: 'tabs', phases, current: 3, onPage: true, statusLines: false })
    const gone: number[] = []
    const m = mapSurface(apply(emptyState(), msg).state.get(BAND_SURFACE), { Box: 'Box', Text: 'Text', Button: 'Button' } as never, { go: n => gone.push(n) })
    type El = { type?: unknown; key?: unknown; props?: Record<string, unknown>; children?: unknown }
    const buttons: El[] = []
    const walk = (n: unknown) => {
      if (Array.isArray(n)) { n.forEach(walk); return }
      if (!n || typeof n !== 'object') return
      const x = n as El
      if (x.type === 'Button') buttons.push(x)
      for (const k of [x.children, x.props?.children]) if (k !== undefined) walk(k)
    }
    walk(m.nodes)
    const tabs = buttons.filter(b => /^tab-\d$/.test(String(b.key ?? b.props?.key)))
    expect(tabs.map(b => String(b.key ?? b.props?.key))).toEqual(['tab-1', 'tab-2', 'tab-3', 'tab-4', 'tab-5'])
    for (const b of tabs) (b as { onPress: () => void }).onPress() // a drawn Button keeps its handler beside its props
    expect(gone).toEqual([1, 2, 3, 4, 5])
    expect(tabs.map(b => b.props?.dimColor)).toEqual([true, true, false, true, true]) // the tab in view
  })

  test('history and settings open their tab; pressed again, back to the phases', async ($, on) => {
    world(on, { layout: { height: 'max' } })
    const ui = await $.ui.mount(at(120))
    await ui.press({ key: 'tab-history' })
    await settle(has(ui, 'hist-REQ-042'))
    expect(await ui.find({ key: 'tab-3' })).toBeUndefined()
    expect(await selected(ui, 'tab-history')).toBe(true)
    await ui.press({ key: 'tab-history' })
    await settle(async () => (await navSel(ui))?.tab === 3) // back to the phases: the wide pane's navigator, on the live one
    expect(await ui.find({ key: 'hist-REQ-042' })).toBeUndefined()
    await ui.press({ key: 'tab-settings' })
    await settle(has(ui, 'set-forget'))
    expect(await selected(ui, 'tab-settings')).toBe(true)
    await ui.press({ key: 'tab-settings' })
    await settle(async () => (await navSel(ui))?.tab === 3)
    expect(await ui.find({ key: 'set-forget' })).toBeUndefined()
    await ui.unmount()
  })

  test('the stacked list wraps a long result under its name, nothing cut (REQ-005 TASK-004)', () => {
    const W = 40
    const long = 'gate: 7/7 tasks landed · 2 findings · 3 rounds · viewed 4/9 · waiting 2h 14m since the last reply'
    const phases = [{ n: 1, name: 'spec', state: 'done', status: 'cleared' }, { n: 3, name: 'implement', state: 'gate', status: long }, { n: 4, name: 'review', state: 'todo', status: '' }]
    const msg = buildBandHead({ ...common, height: 'max', width: W, narrow: true, strip: [], reqId: 'REQ-042', tab: 3, phaseForm: 'list', phases, current: 3, onPage: false, statusLines: false })
    const els = { Box: 'Box', Text: 'Text', Button: 'Button' } as never
    const m = mapSurface(apply(emptyState(), msg).state.get(BAND_SURFACE), els, {})
    type El = { type?: unknown; props?: Record<string, unknown>; children?: unknown }
    const kids = (x: El): unknown[] => [x.children, x.props?.children].flatMap(k => (k === undefined ? [] : Array.isArray(k) ? k.flat(9) : [k]))
    const texts: { text: string; props: Record<string, unknown> }[] = []
    const walk = (n: unknown) => {
      if (Array.isArray(n)) { n.forEach(walk); return }
      if (!n || typeof n !== 'object') return
      const x = n as El
      if (x.type === 'Text') texts.push({ text: kids(x).filter(k => typeof k === 'string' || typeof k === 'number').join(''), props: x.props ?? {} })
      else kids(x).forEach(walk)
    }
    walk(m.nodes)
    // The faint results only: not the rule, the head's ` · ` separators, or a todo phase's ○.
    const faint = texts.filter(t => t.props.color === C.faint && !/^[─\s·○]*$/.test(t.text))
    const rows = faint.filter(t => t.text !== 'cleared')
    expect(rows.length).toBeGreaterThan(1) // the long result takes several rows
    expect(rows.map(t => t.text).join(' ')).toBe(long) // every word, in order
    for (const t of rows) expect(t.text.length).toBeLessThanOrEqual(W - 4)
    expect(faint.some(t => t.props.wrap === 'truncate' || t.text.includes('…'))).toBe(false)
    expect(faint.map(t => t.text)).toContain('cleared')
    expect(faint.length).toBe(rows.length + 1) // an empty result draws no row
  })

  test('stacked (REQ-005 TASK-007): a phase row opens that phase\'s details below the list, which stays', async ($, on) => {
    world(on, { layout: { height: 'max' } })
    const ui = await $.ui.mount(at(80))
    const opens = async (n: number, details: RegExp) => {
      await settle(async () => selected(ui, `home-${n}`))
      expect(await selected(ui, `home-${n}`)).toBe(true) // the row marked, every row still there
      for (const k of [1, 2, 3, 4, 5]) expect(await ui.find({ key: `home-${k}` })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: details })).toBeDefined() // that phase's details, below
      expect(await ui.find({ key: 'home' })).toBeUndefined() // no ‹ back
    }
    await settle(has(ui, 'home-1'))
    expect((await ui.find({ key: 'home-3' }))?.props.autoFocus).toBe(true) // the gate's row takes the focus
    await ui.press({ key: 'home-1' })
    await opens(1, /cleared/)
    await ui.press({ key: 'home-4' })
    await opens(4, /fills in when implement clears/)
    await ui.press({ key: 'home-5' })
    await opens(5, /fills in when review clears/)
    await ui.press({ key: 'home-2' })
    await opens(2, /cleared/)
    await ui.unmount()
  })
})

// ---------- the phase page's evidence (REQ-004 TASK-007) ----------
// Section, Markdown, Checklist, DiffStat, FindingsGrid, PlanVsActual, KeyValue, FileLink, AgentCard and DiagramBlock.
// What they draw is held to 0.11.0 by the parity goldens; here the builder's folds and its card-rows bridge (ADV-004)
// are checked as data, each adapter is found where a page draws it, and every evidence key the goldens hold (fold and
// story heads, viewed marks, diff cells and bars, desktop links, tasks, picks, compose) is pressed by a literal
// `press({ key })` (ADV-008). The fixtures are parity.test.tsx's (that file exports nothing).

const EV_DEBRIEF = [
  'DEBRIEF · REQ-002-debrief · for: lead · reader: cold — viewed 2/7 at review · 3 days since the last gate · written 2026-11-08T10:02Z at 9fa7fc2',
  'IN ONE BREATH', 'The pane tells the story of a REQ.', 'One file, eight sections.', '',
  'WHY', 'today → nothing · after → debrief.md — requirement.md',
  'WHAT CHANGED', '```mermaid', 'flowchart LR', '  A --> B', '```',
  '◆ core/skills/debrief.md:12 — the new skill — AC1',
  '◆ hooks/model.ts — parseDebrief — the mod reads the file — never recomputes',
  '◇ README.md — skill count — the list grew (unplanned)',
  'HOW', 'T1,T2 → T3 · 3 agents — ADR-003',
  'WHAT WAS CHECKED', '✓ tests 41/41 — verify-output.md:14',
  'WHAT TO WATCH', '⚠ the pin is not verified live — README · Debrief',
  'SAY IT TO YOUR LEAD', '"I added a debrief."',
  'QUESTIONS YOU MAY GET', 'Q why not a dialog? → ADR-003',
].join('\n')
const evStoryAt = (gate: string) => EV_DEBRIEF.replace(' · for: lead', ` · gate: ${gate} · for: lead`)
const EV_ARCH = [
  '# REQ-042 — Architecture', '', '## Blast radius', '',
  '| Path | Why touched | Risk |', '|---|---|---|',
  '| `src/pay/RetryPolicy.cs` | new backoff | medium |', '| `src/pay/Gateway.cs` | call the policy | low |',
  '| `tests/pay/RetryPolicyTests.cs` | cover it | low |', '| `docs/retries.md` | document the default | low |', '',
  '## Approach', '', 'A policy object, injected.',
].join('\n')
const EV_TASK = (id: string, dep: string, files: string) => [
  `# ${id} — ${id === 'TASK-001' ? 'add the policy' : 'wire it in'}`, '',
  '| Field | Value |', '|---|---|', '| REQ | REQ-042 |', '| Tier | 0 |', '| Status | complete |', `| Depends on | ${dep} |`, '',
  '## Goal', '', 'The policy exists.', '', '## Files to touch', '', '| Path | Action |', '|---|---|', ...files.split(',').map(f => `| \`${f}\` | edit |`),
].join('\n')
const EV_VER = [
  '# REQ-042 — Verification', '', '## Findings at a glance', '',
  '| ID | Severity | Finding (one line) | Where | Effort | Fix | Disagreement |', '|----|----------|---|---|---|---|---|',
  '| C1 | critical | double-charge path on retry | src/pay/RetryPolicy.cs:88 | small | yes | |',
  '| M1 | major | duplicated retry helper | src/pay/RetryPolicy.cs | small | yes | quality: minor |',
  '| m1 | minor | ADR-009 conflict | src/pay/Gateway.cs:12 | — | your call | |', '',
  '## Acceptance criteria check', '', '| Criterion | Status | Evidence |', '|---|---|---|',
  '| retries back off | ✓ | tests/pay/RetryPolicyTests.cs:40 |', '| jitter applied | ✗ missing | |',
].join('\n')
const EV_REQ = [
  '# REQ-042 — retry with backoff', '', '## Behaviour', '', '### Today', '', '- a failed call is retried at once', '', '### After', '', '- retries wait, longer each time', '',
  '## Acceptance criteria', '', '- [ ] retries back off', '- [x] jitter applied',
].join('\n')
const EV_FOLDER = 'D:/repo/.adlc/specs/REQ-042-payment-retries'
const EV_NAMES = ['spec', 'architect', 'implement', 'review', 'ship']
const evMarker = (n: number) => [`Phase: ${EV_NAMES[n - 1]}`, 'REQ: REQ-042-payment-retries', `Gate: ${n}/5`, 'Ask: go on?', 'Options:',
  '  - approve — clears the gate', '  - revise <what> — I change it', '  - abort — stops this REQ', 'Recommended: approve'].join('\n')
const EV_GIT: Record<string, FlightGit> = {
  'REQ-042': {
    at: 0, cwd: 'D:/repo', base: 'abc', baseName: 'main', branch: 'feat/REQ-042', me: 'sf', error: null, tip: 'feat/REQ-042', checkedOut: true,
    touched: [
      { path: 'src/pay/RetryPolicy.cs', status: 'M', add: 12, del: 3 },
      { path: 'src/pay/Startup.cs', status: 'M', add: 1, del: 0 },
      { path: 'core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx', status: 'M', add: 88, del: 12 },
    ],
    hashes: { 'src/pay/retrypolicy.cs': 'h1', 'src/pay/startup.cs': 'h2' }, authors: {},
  },
}
const EV_LANE: FlightLane = {
  id: 'a1', agent: 'task-implementer', label: 'retry policy', req: 'REQ-042', task: 'TASK-002', phase: 'implement',
  startedAt: 1000, doing: 'Edit RetryPolicy.cs', trail: [], endedAt: null, tokens: null, wrote: 0, isFailed: false,
}
const EV_ITEMS: FlightItem[] = [{ id: 'REQ-042', title: 'payment retries', kind: 'req', state: 'flying', phase: 3, phaseName: 'implement', author: 'sf', month: '2026-10', touchedAt: 1000, folder: EV_FOLDER, record: null }]
const evDisk: Record<string, string> = {
  [`${EV_FOLDER}/requirement.md`]: EV_REQ, [`${EV_FOLDER}/architecture.md`]: EV_ARCH, [`${EV_FOLDER}/verification.md`]: EV_VER,
  [`${EV_FOLDER}/tasks/TASK-001.md`]: EV_TASK('TASK-001', '—', 'src/pay/RetryPolicy.cs'),
  [`${EV_FOLDER}/tasks/TASK-002.md`]: EV_TASK('TASK-002', 'TASK-001', 'src/pay/Gateway.cs'),
}
let evEpoch = 0
/** Files the mod reads, by path suffix (a fresh mtime per world, so the mod's cache never serves another test's text). */
const evFiles = (on: On, map: Record<string, string>) => {
  const mtimeMs = ++evEpoch
  const at = (path: string) => Object.entries(map).find(([k]) => path === k || path.endsWith(`/${k}`))?.[1]
  on('fs.stat', async ($, e, next) => { const t = at((e as { path: string }).path); return t === undefined ? next(e) : ({ value: { kind: 'file', size: t.length, mtimeMs, isLink: false } } as never) })
  on('fs.read', async ($, e, next) => { const t = at((e as { path: string }).path); return t === undefined ? next(e) : ({ value: t } as never) })
  on('fs.list', async ($, e, next) => {
    const dir = (e as { path: string }).path.replace(/\/+$/, '')
    const dirOf = (k: string) => k.slice(0, k.lastIndexOf('/'))
    const names = Object.keys(map).filter(k => dir === dirOf(k) || dir.endsWith(`/${dirOf(k)}`)).map(k => k.slice(k.lastIndexOf('/') + 1))
    return names.length ? ({ value: names.map(name => ({ name, kind: 'file' })) } as never) : next(e)
  })
}

/**
 * REQ-042 at gate `n` (its story written for that gate), at max. `view`, `viewed`, `picks` and `pending` are the real
 * state, so presses land: a test opens its tab with a `tab-<n>` press. Records child processes, prompt fills and submits.
 */
const evWorld = (on: On, n: number, o: { waiting?: boolean; lanes?: FlightLane[]; story?: boolean; layout?: unknown; marker?: string; pending?: unknown } = {}) => {
  on('clock.now', async () => ({ value: 5000 }))
  const waiting = o.waiting ?? true
  const req = buildReq('REQ-042-payment-retries', { currentPhase: n, gateState: waiting ? 'awaiting' : undefined, taskStatus: { 'TASK-001': 'complete', 'TASK-002': 'pending' } } as never, waiting, waiting ? 0 : null, 0)
  const deck: FlightDeck = { vault: 'D:/repo/.adlc', scannedAt: 0, reqs: [req] }
  const fixed: Partial<Record<Key, unknown>> = {
    deck, focus: 'REQ-042', lanes: o.lanes ?? [], items: EV_ITEMS, trail: {}, settings, git: EV_GIT,
    layout: o.layout === undefined ? { height: 'max' } : o.layout ?? undefined,
    gate: waiting ? { 'REQ-042': parseMarker(o.marker ?? evMarker(n)) } : {}, strip: stripOf(inFlight(deck.reqs), [], () => null), pending: o.pending,
  }
  for (const [k, v] of Object.entries(fixed)) if (v !== undefined) state(on, k as Key, v)
  evFiles(on, { ...evDisk, ...(o.story === false ? {} : { [`${EV_FOLDER}/debrief.md`]: evStoryAt(EV_NAMES[n - 1] ?? 'ship') }) })
  const w = { runs: [] as string[][], fills: [] as string[], cursors: [] as (number | undefined)[], submits: [] as string[], sent: [] as { text: string; asUser: boolean }[], sets: [] as { key: string; value: unknown }[] }
  on('process.run', async ($, e) => {
    const argv = [...(e as { argv: readonly string[] }).argv]
    w.runs.push(argv)
    const stdout = argv.includes('diff') ? 'diff --git a/x b/x\n@@ -1 +1 @@\n-a\n+b\n' : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  on('prompt.fill', async ($, e) => { w.fills.push(e.text); w.cursors.push(e.cursor); return { isFilled: true } as never })
  on('prompt.submit', async ($, e) => {
    w.submits.push(e.text)
    w.sent.push({ text: e.text, asUser: e.origin.kind === 'plugin' && e.origin.asUser === true })
    return { text: e.text }
  })
  on('state.set', async ($, e, next) => { const { key, value } = e as { key: string; value: unknown }; w.sets.push({ key, value }); return next(e) })
  return w
}
const evAt = (cols: number, rows = 400, surface: 'terminal' | 'desktop' = 'terminal') => ({ ...at(cols, rows), surface })
// REQ-005: from narrowAt up the page is the details column of the wide pane, beside the navigator, so its width is the
// column's (paneWidths), not the band's. From 140 columns the navigator is 28 + 30 wide with its two gaps, so a band
// 60 wider than a test's old width gives the details exactly the width the page had there: D120 → 118, D100 → 98.
const D120 = 180
const D100 = 160
/** A phase tab opened as the navigator opens it: its post (a `tab-<n>` Button is no longer drawn in the wide pane). */
const tab = async (ui: { post: (data: { kind: 'tab'; tab: number }, scope: { in: string }) => Promise<void>; find: Mounted['find'] }, n: number) => {
  await ui.post({ kind: 'tab', tab: n }, { in: 'nav' })
}
type EvUi = Mounted & { press: (q: { key: string }) => Promise<unknown> }
const textOf = async (ui: EvUi, key: string) => ((await ui.find({ key })) as { text?: string } | undefined)?.text ?? ''
/** A diff view is open: its back control, and git was asked for the diff. */
const diffOpen = (ui: EvUi, w: { runs: string[][] }) => async () => (await ui.find({ key: 'back' })) !== undefined && w.runs.some(r => r.includes('diff'))

// ----- the builder, pure -----

const evSecs = (gateN: number, wide = true) => storySections(parseDebrief(evStoryAt(EV_NAMES[gateN - 1] ?? 'ship')), gateN, [], { done: false },
  { W: 118, wideStory: wide, storyW: wide ? 100 : 116, foldAt: 110, art: () => undefined }, null)
/**
 * The review gate's card at 118 columns: a one-row summary, three long options on two rows, the recommended one's
 * consequence, the standard-options note and the compact row: 6 rows as drawn, 5 without the compact row, 4 without
 * the summary too.
 */
const EV_CARD: CardView = {
  options: [
    { label: 'fix all the findings, then ask the reviewers to look again', consequence: 'reviewers re-run', needsArg: false, recommended: true },
    { label: 'approve the findings as they stand and move on to wrapup', consequence: 'wrapup next', needsArg: false, recommended: false },
    { label: 'abort', consequence: 'halts this REQ', needsArg: false, recommended: false },
  ],
  source: 'standard', summary: '3 findings · 2 need a call', mode: 'button', pct: 42, hotCtx: false, compactFirst: false, busy: false, pending: false, hotkeys: true,
}
const evPage = (o: Partial<PageView> = {}): PageView => {
  const tasks = Object.entries(evDisk).filter(([k]) => k.includes('/tasks/')).map(([k, t]) => parseTask(t, k.slice(k.lastIndexOf('/') + 1, -3)))
  return {
    reqId: 'REQ-042', n: 4, kind: 'req', line: { glyph: '●', color: 'warning', text: 'awaiting — review · round 1', current: true }, gate: true, height: 'max', width: 118, narrow: false, wideStory: true, storyW: 100, foldAt: 110, terminal: true, now: 5000,
    git: EV_GIT['REQ-042'], marks: { 'src/pay/retrypolicy.cs': 'h1' }, budget: 399, chromeRows: 5, topRows: 1, storyHere: true, openRow: false, sent: false,
    card: EV_CARD, secs: evSecs(4), pins: [], so: null,
    evidence: {
      n: 4, findings: findingsOf(EV_VER), picks: { C1: 'fix' }, hasVerification: true, ac: acCheckOf(EV_VER),
      rows: planVsActual(blastRadius(EV_ARCH), tasks, EV_GIT['REQ-042']?.touched ?? []), composeDim: false, composeKey: 'c',
    },
    ...o,
  }
}
const evSurface = (p: BuiltPage) => apply(emptyState(), p.message).state.get(p.surfaceId)

describe('builder: the phase page as Sections', () => {
  test('the open gate is gate:<REQ>, any other tab phase:<REQ>:<n>; every component has an adapter', () => {
    const g = buildPage(evPage())
    expect(g.surfaceId).toBe('gate:REQ-042')
    const s = evSurface(g)
    expect(s).toBeDefined()
    const names = new Set([...(s?.components.values() ?? [])].map(c => c.component))
    expect([...names].filter(n => !ADAPTERS.has(n))).toEqual([])
    for (const n of ['GateCard', 'GateOption', 'Section', 'Markdown', 'Checklist', 'FindingsGrid', 'PlanVsActual', 'DiagramBlock']) expect(names.has(n)).toBe(true)
    expect(buildPage(evPage({ gate: false, n: 2 })).surfaceId).toBe('phase:REQ-042:2')
  })

  test('one Section per block in page order: the story, then FINDINGS · ACCEPTANCE CRITERIA · PLAN VS ACTUAL', () => {
    const p = buildPage(evPage())
    const s = evSurface(p)
    const title = (id: string) => s?.components.get(id)?.title
    expect(p.roots.story.map(title)).toEqual(evSecs(4).map(x => x.shown))
    expect(p.roots.story.length).toBe(8)
    expect(p.roots.blocks.map(title)).toEqual(['FINDINGS', 'ACCEPTANCE CRITERIA', 'PLAN VS ACTUAL'])
    expect(p.roots.blocks.map(id => s?.components.get(id)?.folded)).toEqual([false, false, false])
  })

  test('the card\'s rows, counted by the builder (ADV-004): the floor rule drops the compact row, then the summary, then collapses the story', () => {
    expect(buildPage(evPage()).fold).toEqual({ card: 0, collapsed: false, scrolls: false })
    // Fixed: chrome 5, the story's head 1, the rule over the options 1; one row per fold: 8 sections + 3 blocks.
    // The card is 6 rows as drawn, 5 without the compact row, 4 without the summary too.
    const fixed = 5 + 1 + 1, folds = 8 + 3
    expect(buildPage(evPage({ budget: fixed + folds + 6 })).fold).toEqual({ card: 0, collapsed: false, scrolls: false })
    expect(buildPage(evPage({ budget: fixed + folds + 5 })).fold).toEqual({ card: 1, collapsed: false, scrolls: false })
    expect(buildPage(evPage({ budget: fixed + folds + 4 })).fold).toEqual({ card: 2, collapsed: false, scrolls: false })
    // One row less: the story collapses to its one STORY row, and beside it the whole card fits again.
    const col = buildPage(evPage({ budget: fixed + folds + 3 }))
    expect(col.fold).toEqual({ card: 0, collapsed: true, scrolls: false })
    expect(col.roots.story).toEqual([])
    expect(buildPage(evPage({ budget: 3 })).fold).toEqual({ card: 2, collapsed: true, scrolls: true })
    // A reply on its way: no card, one row says so; not the open gate: no card, no rule.
    expect(buildPage(evPage({ sent: true })).fold.card).toBeNull()
    expect(buildPage(evPage({ gate: false, card: null })).fold.card).toBeNull()
  })

  test('folds are data: a folded block keeps no children and its gist row; the reader\'s newest unfold wins the compact row back', () => {
    const p = buildPage(evPage({ budget: 7 + 6 + 10 + 4, pins: ['block:FINDINGS'] }))
    const s = evSurface(p)
    const findings = s?.components.get(p.roots.blocks[0] ?? '')
    expect(findings?.folded).toBe(false)
    expect(p.fold.card).toBe(1)
    const folded = p.roots.blocks.map(id => s?.components.get(id)).filter(c => c?.folded === true)
    expect(folded.length).toBeGreaterThan(0)
    for (const c of folded) expect(c?.children).toEqual([])
  })

  test('a page build is timed: build, fold and apply the review gate page', () => {
    const v = evPage({ budget: 30, pins: ['WHY'] })
    const N = 200
    const t0 = Date.now()
    for (let i = 0; i < N; i++) evSurface(buildPage(v))
    const perBuild = (Date.now() - t0) / N
    expect(perBuild).toBeLessThan(10) // ms; the 250 ms heartbeat redraws with room to spare
  })
})

describe('FileLink adapter', () => {
  test('draws ctx.ref exactly, its path and line bound from the data model; no path, nothing', () => {
    const s = apply(emptyState(), { version: '1.0', createSurface: { surfaceId: 's', components: [
      { id: 'root', component: 'FileLink', path: { '@path': '/p' }, line: 88, label: 'RetryPolicy.cs:88' },
      { id: 'empty', component: 'FileLink', path: '' },
    ], dataModel: { p: 'src/pay/RetryPolicy.cs' } } }).state.get('s')
    const calls: unknown[][] = []
    const m = mapSurface(s, {} as never, { ref: (...args: unknown[]) => { calls.push(args); return 'LINK' } })
    expect(m.nodes).toEqual(['LINK'])
    expect(calls).toEqual([['root', 'src/pay/RetryPolicy.cs', 88, 'RetryPolicy.cs:88']])
    expect(mapSurface(s, {} as never, {}, ['empty']).nodes).toEqual([])
  })
})

describe('Section, KeyValue and Checklist adapters: the spec page', () => {
  test('BEHAVIOUR as key/value rows, ACCEPTANCE CRITERIA numbered; narrow, each block folds to a row that unfolds', async ($, on) => {
    evWorld(on, 1)
    const wide = await $.ui.mount(evAt(D120))
    await tab(wide, 1)
    await settle(async () => (await wide.find({ type: 'Text', text: /^BEHAVIOUR$/ })) !== undefined)
    expect((await wide.findAll({ type: 'Text', text: /^BEHAVIOUR$/ })).some(t => t.props.bold === true && t.props.color === 'subtle')).toBe(true)
    expect((await wide.findAll({ type: 'Text', text: /^today$/ })).map(t => t.props.color)).toEqual(['inactive'])
    expect(await wide.find({ type: 'Text', text: 'a failed call is retried at once' })).toBeDefined()
    expect(await wide.find({ type: 'Text', text: 'retries back off' })).toBeDefined()
    await wide.unmount()
    const ui = await $.ui.mount(evAt(D100))
    await tab(ui, 1)
    await settle(has(ui, 'fold-behaviour'))
    expect(await textOf(ui, 'fold-behaviour')).toMatch(/^BEHAVIOUR +today → after ›$/)
    await ui.press({ key: 'fold-behaviour' })
    await settle(async () => !(await has(ui, 'fold-behaviour')()))
    expect(await ui.find({ type: 'Text', text: 'BEHAVIOUR' })).toBeDefined()
    await ui.press({ key: 'fold-acceptance-criteria' })
    await settle(async () => !(await has(ui, 'fold-acceptance-criteria')()))
    expect(await ui.find({ type: 'Text', text: 'retries back off' })).toBeDefined()
    await ui.unmount()
  })
})

describe('Section, Markdown and Checklist (tasks): the architect page', () => {
  test('CLAUDE FOUND stands alone; a task pressed opens its file', async ($, on) => {
    evWorld(on, 2)
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 2)
    await settle(has(ui, 'task-TASK-001'))
    expect(await ui.find({ type: 'Text', text: /YOU SAID/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: 'CLAUDE FOUND' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'A policy object, injected.' })).toBeDefined()
    await ui.press({ key: 'task-TASK-001' })
    await settle(has(ui, 'back'))
    expect(await ui.find({ type: 'Text', text: 'TASK-001' })).toBeDefined()
    await ui.press({ key: 'back' })
    await settle(has(ui, 'task-TASK-002'))
    await ui.press({ key: 'task-TASK-002' })
    await settle(has(ui, 'back'))
    expect(await ui.find({ type: 'Text', text: 'TASK-002' })).toBeDefined()
    await ui.unmount()
  })

  test('below 110 each is its own block, folded until pressed', async ($, on) => {
    evWorld(on, 2)
    const ui = await $.ui.mount(evAt(D100))
    await tab(ui, 2)
    await settle(has(ui, 'fold-claude-found'))
    expect(await ui.find({ key: 'fold-you-said' })).toBeUndefined()
    await ui.press({ key: 'fold-claude-found' })
    await settle(async () => !(await has(ui, 'fold-claude-found')()))
    expect(await ui.find({ type: 'Text', text: 'A policy object, injected.' })).toBeDefined()
    await ui.press({ key: 'fold-tasks' })
    await settle(has(ui, 'task-TASK-001'))
    await ui.unmount()
  })
})

describe('DiffStat adapter (FILES): viewed marks and diff cells', () => {
  test('a mark pressed marks the file viewed at its blob, pressed again unmarks it; with no blob it reads changed-since', async ($, on) => {
    evWorld(on, 3)
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 3)
    await settle(has(ui, 'seen-src/pay/retrypolicy.cs'))
    expect(await textOf(ui, 'seen-src/pay/retrypolicy.cs')).toBe('○')
    await ui.press({ key: 'seen-src/pay/retrypolicy.cs' })
    await settle(async () => (await textOf(ui, 'seen-src/pay/retrypolicy.cs')) === '◉')
    expect(await textOf(ui, 'seen-src/pay/retrypolicy.cs')).toBe('◉')
    await ui.press({ key: 'seen-src/pay/retrypolicy.cs' })
    await settle(async () => (await textOf(ui, 'seen-src/pay/retrypolicy.cs')) === '○')
    expect(await textOf(ui, 'seen-src/pay/retrypolicy.cs')).toBe('○')
    await ui.press({ key: 'seen-src/pay/startup.cs' })
    await settle(async () => (await textOf(ui, 'seen-src/pay/startup.cs')) === '◉')
    expect(await textOf(ui, 'seen-src/pay/startup.cs')).toBe('◉')
    await ui.press({ key: 'seen-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx' })
    await settle(async () => (await textOf(ui, 'seen-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx')) === '~')
    expect(await textOf(ui, 'seen-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx')).toBe('~')
    expect((await ui.find({ type: 'Text', text: /^◉ viewed {2}○ not yet/ }))?.props.color).toBe('inactive')
    await ui.unmount()
  })

  test('a diff cell pressed opens that file\'s diff', async ($, on) => {
    const w = evWorld(on, 3)
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 3)
    await settle(has(ui, 'diff-src/pay/retrypolicy.cs'))
    expect(await textOf(ui, 'diff-src/pay/retrypolicy.cs')).toBe('+12 −3')
    await ui.press({ key: 'diff-src/pay/retrypolicy.cs' })
    await settle(diffOpen(ui, w))
    expect(w.runs.filter(r => r.includes('diff')).length).toBe(1)
    await ui.press({ key: 'back' })
    await settle(has(ui, 'diff-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx'))
    await ui.press({ key: 'diff-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx' })
    await settle(async () => w.runs.filter(r => r.includes('diff')).length === 2)
    expect(w.runs.filter(r => r.includes('diff')).length).toBe(2)
    await ui.unmount()
  })

  test('narrow, FILES folds to its row until pressed', async ($, on) => {
    evWorld(on, 3)
    const ui = await $.ui.mount(evAt(D100))
    await tab(ui, 3)
    await settle(has(ui, 'fold-files'))
    await ui.press({ key: 'fold-files' })
    await settle(has(ui, 'seen-src/pay/retrypolicy.cs'))
    expect(await ui.find({ key: 'fold-files' })).toBeUndefined()
    await ui.unmount()
  })
})

describe('FindingsGrid, PlanVsActual and Checklist adapters: the review page', () => {
  test('a pick cycles fix → accept → defer; the compose row sends the picks or fills the prompt with them', async ($, on) => {
    const w = evWorld(on, 4)
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'pick-C1'))
    expect(await textOf(ui, 'pick-C1')).toBe('[fix ▾]')
    expect(await textOf(ui, 'pick-m1')).toBe('[call ▾]')
    expect(await ui.find({ key: 'compose' })).toBeUndefined()
    await ui.press({ key: 'pick-C1' })
    await settle(has(ui, 'compose'))
    await ui.press({ key: 'pick-C1' })
    await settle(async () => (await textOf(ui, 'pick-C1')) === '[accept ▾]')
    await ui.press({ key: 'pick-m1' })
    await settle(async () => (await textOf(ui, 'pick-m1')) === '[fix ▾]')
    await ui.press({ key: 'pick-M1' })
    await settle(async () => (await textOf(ui, 'pick-M1')) === '[fix ▾]')
    expect((await ui.find({ key: 'compose' }))?.props.label).toBe('send “fix m1,M1 · accept C1”')
    await ui.press({ key: 'compose-edit' })
    await settle(() => w.fills.length > 0)
    const addressed = 'fix m1,M1 · accept C1\n\n[flightdeck] REQ-042 · review gate · round 1 · viewed 0/3 files'
    expect(w.fills).toEqual([addressed])
    expect(w.cursors).toEqual(['fix m1,M1 · accept C1'.length])
    await ui.press({ key: 'compose' })
    await settle(() => w.submits.length > 0)
    expect(w.submits).toEqual([addressed])
    await ui.unmount()
  })

  test('plan vs actual: a surprise in warning, its marks and diff cells pressed; the AC check glyphs', async ($, on) => {
    const w = evWorld(on, 4)
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'plan-seen-src/pay/startup.cs'))
    expect((await ui.find({ type: 'Text', text: /^surprise$/ }))?.props.color).toBe('warning')
    expect((await ui.find({ type: 'Text', text: /^✗$/ }))?.props.color).toBe('error')
    await ui.press({ key: 'plan-seen-src/pay/retrypolicy.cs' })
    await settle(async () => (await textOf(ui, 'plan-seen-src/pay/retrypolicy.cs')) === '◉')
    await ui.press({ key: 'plan-seen-src/pay/startup.cs' })
    await settle(async () => (await textOf(ui, 'plan-seen-src/pay/startup.cs')) === '◉')
    await ui.press({ key: 'plan-seen-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx' })
    await settle(async () => (await textOf(ui, 'plan-seen-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx')) === '~')
    expect(await textOf(ui, 'plan-seen-src/pay/startup.cs')).toBe('◉')
    await ui.press({ key: 'plan-diff-src/pay/retrypolicy.cs' })
    await settle(diffOpen(ui, w))
    await ui.press({ key: 'back' })
    await settle(has(ui, 'plan-diff-src/pay/startup.cs'))
    await ui.press({ key: 'plan-diff-src/pay/startup.cs' })
    await settle(async () => w.runs.filter(r => r.includes('diff')).length === 2)
    await ui.press({ key: 'back' })
    await settle(has(ui, 'plan-diff-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx'))
    await ui.press({ key: 'plan-diff-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx' })
    await settle(async () => w.runs.filter(r => r.includes('diff')).length === 3)
    expect(w.runs.filter(r => r.includes('diff')).length).toBe(3)
    await ui.unmount()
  })

  test('narrow: FINDINGS, ACCEPTANCE CRITERIA and PLAN VS ACTUAL fold to rows that unfold', async ($, on) => {
    evWorld(on, 4)
    const ui = await $.ui.mount(evAt(D100))
    await tab(ui, 4)
    await settle(has(ui, 'fold-findings'))
    await ui.press({ key: 'fold-findings' })
    await settle(has(ui, 'pick-C1'))
    await ui.press({ key: 'fold-acceptance-criteria' })
    await settle(async () => !(await has(ui, 'fold-acceptance-criteria')()))
    await ui.press({ key: 'fold-plan-vs-actual' })
    await settle(has(ui, 'plan-seen-src/pay/startup.cs'))
    expect(await ui.find({ key: 'fold-plan-vs-actual' })).toBeUndefined()
    await ui.unmount()
  })

  test('REQ-005 at 84: beside the navigator the details are 42 wide — the findings fold, a pick and compose press, ⤢ presses', async ($, on) => {
    evWorld(on, 4)
    const ui = await $.ui.mount(evAt(84))
    await tab(ui, 4)
    await settle(has(ui, 'fold-findings'))
    expect(await ui.find({ type: 'Client' })).toBeDefined() // the wide pane, not the stacked one
    await ui.press({ key: 'fold-findings' })
    await settle(has(ui, 'pick-C1'))
    await ui.press({ key: 'pick-C1' })
    await settle(has(ui, 'compose'))
    expect(await ui.find({ key: 'compose' })).toBeDefined()
    expect((await ui.find({ key: 'size' }))?.text).toBe('⤡')
    await ui.unmount()
  })
})

describe('DiffStat (DIFFSTAT), Checklist (consequences), Section (story), Markdown and DiagramBlock: the ship page', () => {
  for (const cols of [84, 120]) test(`REQ-005 at ${cols}: the story's diagram draws in the wide pane's details column`, async ($, on) => {
    evWorld(on, 5)
    const ui = await $.ui.mount(evAt(cols))
    await tab(ui, 5)
    await settle(has(ui, 'story-what-changed')) // below 110 the story's sections fold; the fence is in WHAT CHANGED
    await ui.press({ key: 'story-what-changed' })
    await settle(async () => (await ui.find({ type: 'Code' })) !== undefined)
    expect(await ui.find({ type: 'Client' })).toBeDefined()
    expect((await ui.find({ type: 'Code' }))?.props.language).toBe('mermaid')
    await ui.unmount()
  })

  test('a bar pressed opens its diff; the story\'s prose, its fence as source, its files', async ($, on) => {
    const w = evWorld(on, 5)
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 5)
    await settle(has(ui, 'bar-src/pay/retrypolicy.cs'))
    expect(await ui.find({ type: 'Text', text: 'The pane tells the story of a REQ.' })).toBeDefined()
    expect((await ui.find({ type: 'Code' }))?.props.language).toBe('mermaid') // no mermaid-ascii drawing cached: the source
    expect(await ui.find({ type: 'Text', text: '◇' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'WHAT APPROVING SETS IN MOTION' })).toBeDefined()
    for (const key of ['bar-src/pay/retrypolicy.cs', 'bar-src/pay/startup.cs', 'bar-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx']) expect(await ui.find({ key })).toBeDefined()
    await ui.press({ key: 'bar-src/pay/retrypolicy.cs' })
    await settle(diffOpen(ui, w))
    await ui.press({ key: 'back' })
    await settle(has(ui, 'bar-src/pay/startup.cs'))
    await ui.press({ key: 'bar-src/pay/startup.cs' })
    await settle(async () => w.runs.filter(r => r.includes('diff')).length === 2)
    await ui.press({ key: 'back' })
    await settle(has(ui, 'bar-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx'))
    await ui.press({ key: 'bar-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx' })
    await settle(async () => w.runs.filter(r => r.includes('diff')).length === 3)
    expect(w.runs.filter(r => r.includes('diff')).length).toBe(3)
    await ui.unmount()
  })

  test('narrow: each story head unfolds its section (one at a time); the consequences block unfolds', async ($, on) => {
    evWorld(on, 5)
    const ui = await $.ui.mount(evAt(D100))
    await tab(ui, 5)
    await settle(has(ui, 'story-why'))
    const unfolded = async (key: string) => { await settle(async () => /×$/.test(await textOf(ui, key))); expect(await textOf(ui, key)).toMatch(/×$/) }
    expect(await textOf(ui, 'story-why')).toMatch(/›$/)
    await ui.press({ key: 'story-why' })
    await unfolded('story-why')
    expect(await textOf(ui, 'story-in-one-breath')).toMatch(/›$/)
    await ui.press({ key: 'story-what-changed' })
    await unfolded('story-what-changed')
    await ui.press({ key: 'story-what-was-checked' })
    await unfolded('story-what-was-checked')
    await ui.press({ key: 'story-what-to-watch' })
    await unfolded('story-what-to-watch')
    await ui.press({ key: 'story-say-it-to-your-lead' })
    await unfolded('story-say-it-to-your-lead')
    await ui.press({ key: 'story-questions-you-may-get' })
    await unfolded('story-questions-you-may-get')
    await ui.press({ key: 'story-in-one-breath' })
    await unfolded('story-in-one-breath')
    await ui.press({ key: 'story-in-one-breath' }) // its × folds it again
    await settle(async () => /›$/.test(await textOf(ui, 'story-in-one-breath')))
    expect(await textOf(ui, 'story-in-one-breath')).toMatch(/›$/)
    await ui.press({ key: 'fold-what-approving-sets-in-motion' })
    await settle(async () => !(await has(ui, 'fold-what-approving-sets-in-motion')()))
    expect(await ui.find({ key: 'fold-what-approving-sets-in-motion' })).toBeUndefined()
    await ui.unmount()
  })
})

describe('FileLink parity on the desktop: every evidence path is a `code -g` button', () => {
  test('FILES paths (implement)', async ($, on) => {
    const w = evWorld(on, 3)
    const ui = await $.ui.mount(evAt(120, 400, 'desktop')) // the desktop stacks (REQ-005): the phase opens from its row
    await settle(has(ui, 'home-3'))
    await ui.press({ key: 'home-3' })
    await settle(has(ui, 'ref-files-src/pay/retrypolicy.cs'))
    await ui.press({ key: 'ref-files-src/pay/retrypolicy.cs' })
    await ui.press({ key: 'ref-files-src/pay/startup.cs' })
    await ui.press({ key: 'ref-files-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx' })
    await settle(() => w.runs.filter(r => r[0] === 'code').length === 3)
    expect(w.runs.filter(r => r[0] === 'code')).toEqual([
      ['code', '-g', 'D:/repo/src/pay/RetryPolicy.cs:1'], ['code', '-g', 'D:/repo/src/pay/Startup.cs:1'],
      ['code', '-g', 'D:/repo/core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx:1'],
    ])
    expect(await ui.find({ key: 'ref-files-src/pay/retrypolicy.cs' })).toBeDefined() // a link never marks a file viewed or leaves the page
    expect(await textOf(ui, 'seen-src/pay/retrypolicy.cs')).toBe('○')
    await ui.unmount()
  })

  test('DIFFSTAT and the story\'s files (ship), at their line', async ($, on) => {
    const w = evWorld(on, 5)
    const ui = await $.ui.mount(evAt(120, 400, 'desktop'))
    await settle(has(ui, 'home-5'))
    await ui.press({ key: 'home-5' })
    await settle(has(ui, 'ref-stat-src/pay/retrypolicy.cs'))
    await ui.press({ key: 'ref-stat-src/pay/retrypolicy.cs' })
    await ui.press({ key: 'ref-stat-src/pay/startup.cs' })
    await ui.press({ key: 'ref-stat-core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx' })
    await ui.press({ key: 'ref-story-core/skills/debrief.md:12' })
    await ui.press({ key: 'ref-story-hooks/model.ts' })
    await ui.press({ key: 'ref-story-readme.md' })
    await settle(() => w.runs.filter(r => r[0] === 'code').length === 6)
    expect(w.runs.filter(r => r[0] === 'code').map(r => r[2])).toEqual([
      'D:/repo/src/pay/RetryPolicy.cs:1', 'D:/repo/src/pay/Startup.cs:1', 'D:/repo/core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx:1',
      'D:/repo/core/skills/debrief.md:12', 'D:/repo/hooks/model.ts:1', 'D:/repo/README.md:1',
    ])
    await ui.unmount()
  })
})

describe('AgentCard adapter (compact): SO FAR', () => {
  test('in progress, each lane flying for the phase: spinner, agent · task, how long, what it is doing', async ($, on) => {
    evWorld(on, 3, { waiting: false, lanes: [EV_LANE], story: false })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 3)
    await settle(async () => (await ui.find({ type: 'Text', text: 'SO FAR' })) !== undefined)
    const card = await ui.find({ type: 'Text', text: /task-implementer · TASK-002 · 0:04 · Edit RetryPolicy\.cs$/ })
    expect(card?.props.wrap).toBe('truncate-end')
    expect(await ui.find({ type: 'Text', text: /^1\/2 tasks$|· 1\/2 tasks/ })).toBeDefined()
    await ui.unmount()
  })
})

describe('the evidence row at open', () => {
  test('pressed, the band goes to max and the evidence is drawn', async ($, on) => {
    evWorld(on, 3, { layout: null })
    const ui = await $.ui.mount(evAt(120, 24))
    await ui.press({ key: 'band-open' })
    await settle(has(ui, 'evidence'))
    expect(await textOf(ui, 'evidence')).toBe('⤢ the story · FILES')
    await ui.press({ key: 'evidence' })
    await settle(async () => (await textOf(ui, 'size')) === '⤡')
    expect(await textOf(ui, 'size')).toBe('⤡')
    expect(await ui.find({ key: 'evidence' })).toBeUndefined()
    await ui.unmount()
  })
})

// ---------- the gate (TASK-008): GateCard and GateOption, and every press is today's press ----------

/** A marker at gate `n` offering `opts` (`label — consequence`), `rec` recommended. */
const pressMarker = (n: number, opts: string[], rec = 'approve') => [`Phase: ${EV_NAMES[n - 1]}`, 'REQ: REQ-042-payment-retries', `Gate: ${n}/5`, 'Ask: go on?', 'Options:',
  ...opts.map(x => `  - ${x}`), `Recommended: ${rec}`].join('\n')
const REVIEW_OPTS = ['fix all — every finding fixed', 'fix <ids|all-major> — the findings you name', 'approve — on to wrapup', 'revise <what> — change the review', 'abort — halts this REQ']
/** What a press wrote: the pending stamps and the rounds the trail recorded at `phase`. */
const pendings = (w: { sets: { key: string; value: unknown }[] }) => w.sets.filter(x => x.key === 'pending').map(x => x.value as { req: string } | null)
const roundsAt = (w: { sets: { key: string; value: unknown }[] }, phase: string) =>
  ((w.sets.filter(x => x.key === 'trail').at(-1)?.value as Record<string, Record<string, { rounds: { decision: string; via: string }[] }>> | undefined)?.['REQ-042']?.[phase]?.rounds ?? [])
    .map(r => `${r.decision}:${r.via}`)

describe('GateCard and GateOption adapters: the card', () => {
  test('the GATE line first, the options last with their letters, the consequence row, the note and compact first', async ($, on) => {
    evWorld(on, 4, { marker: pressMarker(4, REVIEW_OPTS, 'fix all').replace(/Options:[\s\S]*$/, 'Recommended: fix all') })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'opt-fix all'))
    expect(await ui.find({ type: 'Text', text: /^GATE ● awaiting — review · round 1/ })).toBeDefined()
    const opts = (await ui.findAll({ type: 'Button' })).filter(b => /^opt-/.test(b.key ?? ''))
    expect(opts.map(b => b.key)).toEqual(['opt-fix all', 'opt-fix', 'opt-approve', 'opt-revise', 'opt-abort']) // the standard review options
    expect(opts.map(b => b.props.hotkey)).toEqual(['a', 'b', 'd', 'e', 'f'])
    expect(await ui.find({ type: 'Text', text: 'the phase’s standard options — this gate’s marker lists none' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^a →/ })).toBeDefined() // the recommended one's consequence, with its letter
    expect(await ui.find({ key: 'compact-first' })).toBeDefined()
    await ui.unmount()
  })

  // REQ-005 TASK-007: no list home now; the stacked pane opens on phase 1, whose details hold no option.
  test('stacked: another phase\'s details draw no option; the gate\'s phase, opened from its row, letters them', async ($, on) => {
    evWorld(on, 3, { layout: { height: 'max' } })
    const ui = await $.ui.mount(evAt(80))
    await settle(has(ui, 'home-3'))
    expect(await ui.find({ key: 'opt-approve' })).toBeUndefined()
    await ui.press({ key: 'home-3' })
    await settle(has(ui, 'opt-approve'))
    expect((await ui.find({ key: 'opt-approve' }))?.props.hotkey).toBe('a') // the gate's page on screen: lettered
    await ui.unmount()
  })
})

describe('GateOption press parity: ctx.choose is 0.11.0\'s choose', () => {
  test('a pressed option: one submit with its address, as the user, the pending stamp, one round', async ($, on) => {
    const w = evWorld(on, 4, { marker: pressMarker(4, REVIEW_OPTS, 'fix all') })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'opt-abort'))
    await ui.press({ key: 'opt-abort' })
    await settle(() => roundsAt(w, 'review').length > 0)
    expect(w.sent).toEqual([{ text: 'abort\n\n[flightdeck] REQ-042 · review gate · round 1 · viewed 0/3 files', asUser: true }])
    expect(pendings(w).map(p => p?.req ?? null)).toEqual(['REQ-042'])
    expect(roundsAt(w, 'review')).toEqual(['abort:pane'])
    expect(w.fills).toEqual([])
    await ui.unmount()
  })

  test('fix all at review', async ($, on) => {
    const w = evWorld(on, 4, { marker: pressMarker(4, REVIEW_OPTS, 'fix all') })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'opt-fix all'))
    await ui.press({ key: 'opt-fix all' })
    await settle(() => w.sent.length > 0)
    expect(w.sent).toEqual([{ text: 'fix all\n\n[flightdeck] REQ-042 · review gate · round 1 · viewed 0/3 files', asUser: true }])
    await ui.unmount()
  })

  test('merged at ship: an older toolkit\'s marker still offers it, and it is sent', async ($, on) => {
    const w = evWorld(on, 5, { marker: pressMarker(5, ['approve — run the merge checklist', 'merged — finalize state', 'abort — halt'], 'merged') })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 5)
    await settle(has(ui, 'opt-merged'))
    await ui.press({ key: 'opt-merged' })
    await settle(() => roundsAt(w, 'ship').length > 0)
    expect(w.sent).toEqual([{ text: 'merged\n\n[flightdeck] REQ-042 · ship gate · round 1 · pane', asUser: true }])
    expect(roundsAt(w, 'ship')).toEqual(['merged:pane'])
    await ui.unmount()
  })

  test('escalate', async ($, on) => {
    const w = evWorld(on, 1, { marker: pressMarker(1, ['approve — clear the gate', 'escalate — hands this REQ to /proceed at architect', 'abort — discard the REQ']) })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 1)
    await settle(has(ui, 'opt-escalate'))
    await ui.press({ key: 'opt-escalate' })
    await settle(() => w.sent.length > 0)
    expect(w.sent).toEqual([{ text: 'escalate\n\n[flightdeck] REQ-042 · spec gate · round 1 · pane', asUser: true }])
    await ui.unmount()
  })

  test('an option that takes an argument fills the prompt with its head, the address under it, and sends nothing', async ($, on) => {
    const w = evWorld(on, 4, { marker: pressMarker(4, REVIEW_OPTS, 'fix all') })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'opt-fix'))
    await ui.press({ key: 'opt-fix' })
    await settle(() => w.fills.length > 0)
    expect(w.fills).toEqual(['fix \n\n[flightdeck] REQ-042 · review gate · round 1 · viewed 0/3 files'])
    expect(w.cursors).toEqual(['fix '.length]) // you type the argument above the address
    expect(w.sent).toEqual([])
    expect(pendings(w)).toEqual([])
    await ui.unmount()
  })

  test('a press while a reply is pending sends nothing and fills nothing', async ($, on) => {
    const w = evWorld(on, 4, { marker: pressMarker(4, REVIEW_OPTS, 'fix all'), pending: { req: 'REQ-077', at: 1 } })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'opt-abort'))
    expect((await ui.find({ key: 'opt-abort' }))?.props.dimColor).toBe(true)
    await ui.press({ key: 'opt-abort' })
    await ui.press({ key: 'opt-fix' })
    await settle(() => w.sent.length > 0 || w.fills.length > 0)
    expect(w.sent).toEqual([])
    expect(w.fills).toEqual([])
    await ui.unmount()
  })

  test('compact first, pressed: the toggle flips, nothing compacts yet', async ($, on) => {
    const log: string[] = []
    on('session.compact', async () => { log.push('compact'); return { messages: [{ role: 'user', text: 'summary', toolUses: [] }] } })
    const off = evWorld(on, 4, { marker: pressMarker(4, REVIEW_OPTS, 'fix all') })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'compact-first'))
    await ui.press({ key: 'compact-first' })
    await settle(() => off.sets.some(x => x.key === 'layout'))
    expect((off.sets.find(x => x.key === 'layout')?.value as { compactFirst?: boolean }).compactFirst).toBe(true)
    expect(log).toEqual([])
    await ui.unmount()
  })

  test('compact first on: the pressed option goes through compactThenSend, compacts, then sends once', async ($, on) => {
    const log: string[] = []
    on('session.compact', async () => { log.push('compact'); return { messages: [{ role: 'user', text: 'summary', toolUses: [] }] } })
    const w = evWorld(on, 4, { marker: pressMarker(4, REVIEW_OPTS, 'fix all'), layout: { height: 'max', compactFirst: true } })
    const ui = await $.ui.mount(evAt(D120))
    await tab(ui, 4)
    await settle(has(ui, 'opt-abort'))
    await ui.press({ key: 'opt-abort' })
    await settle(() => w.sent.length > 0)
    expect(log).toEqual(['compact'])
    expect(w.sent).toEqual([{ text: 'abort\n\n[flightdeck] REQ-042 · review gate · round 1 · viewed 0/3 files', asUser: true }])
    await ui.unmount()
  })
})
