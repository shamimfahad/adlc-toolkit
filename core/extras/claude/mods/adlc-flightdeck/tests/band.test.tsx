import type { On } from 'claude-code'
import { describe, expect, mock, test, type TestBody } from 'claude-code/testing'

import type { FlightBandInput, FlightBandState } from '../types'
import { bandState, buildReq, isActive } from '../hooks/model'
import { compactBrief, ownsWorktree, parseMarker, parseWorktreeList, pathSame, worktreeRoots } from '../hooks/vault'

// The band's state (REQ-004 TASK-006, plan v1.17 §3): the precedence table, and the `blocked` causes wired to the events
// that set and clear them (ADV-007). The row draws the same in every state (the parity goldens hold it), so the wiring
// is read from the one debug-log line the mod writes when the state changes. `ui.fault` is not driven here: the test
// kit's `$` has no `ui.fault`, and only a `Client` this mod drew can raise one (it draws none).

const IDLE: FlightBandInput = { blocked: false, gate: false, findings: false, lanesLive: 0, busy: false, boundary: false }
const at = (over: Partial<FlightBandInput>) => bandState({ ...IDLE, ...over })

describe('band state: one per state', () => {
  const cases: [FlightBandState, Partial<FlightBandInput>][] = [
    ['idle', {}],
    ['running', { busy: true }],
    ['running', { lanesLive: 1 }],
    ['fanout', { lanesLive: 2 }],
    ['gate', { gate: true }],
    ['findings', { findings: true }],
    ['boundary', { boundary: true }],
    ['blocked', { blocked: true }],
  ]
  for (const [want, over] of cases) test(`${want}: ${JSON.stringify(over)}`, () => {
    expect(at(over)).toBe(want)
  })
})

describe('band state: each colliding pair, the higher one wins', () => {
  const pairs: [FlightBandState, Partial<FlightBandInput>][] = [
    ['blocked', { blocked: true, gate: true }],
    ['gate', { gate: true, findings: true }],
    ['findings', { findings: true, lanesLive: 3 }],
    ['fanout', { lanesLive: 2, busy: true }],
    ['running', { busy: true, boundary: true }],
    ['running', { lanesLive: 1, boundary: true }],
    ['blocked', { blocked: true, gate: true, findings: true, lanesLive: 4, busy: true, boundary: true }],
  ]
  for (const [want, over] of pairs) test(`${want} over ${Object.keys(over).filter(k => k !== want).join(', ')}`, () => {
    expect(at(over)).toBe(want)
  })
})

// ---------- the causes of `blocked`, end to end: real scans over a stubbed vault ----------

const settings = { openOnStart: false, band: true, cards: true, narrowAt: 84, showAll: false, history: 'all' as const, editorUri: 'vscode://file/{path}:{line}:{col}', compact: 'button' as const, compactAt: 70, autoCompact: 'off' as const }
const BAND = {
  component: 'AbovePrompt' as const,
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 24, bodyColumns: 120, scroll: { offset: 0, bodyRows: 23 }, view: {} },
}
const state = (on: On, key: string, value: unknown) =>
  on('state.get', { plugin: 'adlc-flightdeck', key } as never, async () => ({ value: { value, version: 1 } }) as never)

/**
 * A real scan over a stubbed vault: one REQ folder, REQ-042 in implement, no gate; the atoms scan() writes are left
 * real. `w.scans` counts scans (each lists the specs folder once). While `w.broken` is set, pipeline-state.json lists
 * its completed phases as a number, and buildReq throws on it: the scan fails, the deck it last wrote stays.
 * `w.logs` holds the mod's debug-log lines. Paths end-match: the test engine resolves `D:/repo` under the plugin folder.
 */
function world(on: On) {
  const clock = mock.clock(on, { now: 10_000_000 })
  mock.store(on)
  const w = { logs: [] as string[], scans: 0, clock, broken: false }
  const st = () => JSON.stringify(w.broken ? { currentPhase: 3, completedPhases: 2 } : { currentPhase: 3 })
  const isState = (e: unknown) => (e as { path: string }).path.endsWith('/REQ-042-payment-retries/pipeline-state.json')
  on('ui.log', async ($, e) => { if ((e as { to?: string }).to === 'debug') w.logs.push((e as { text: string }).text); return { value: undefined } as never })
  on('ui.status', async () => ({ value: undefined }) as never)
  on('command.register', async () => ({ value: { command: 'flight' } }) as never)
  on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
  on('session.cwd', async () => ({ value: 'D:/repo' }) as never)
  on('fs.exists', async ($, e) => ({ value: (e as { path: string }).path.endsWith('D:/repo/.adlc') }) as never)
  on('fs.list', async ($, e) => {
    const isSpecs = (e as { path: string }).path.endsWith('D:/repo/.adlc/specs')
    if (isSpecs) w.scans += 1
    return { value: isSpecs ? [{ kind: 'dir', name: 'REQ-042-payment-retries' }] : [] } as never
  })
  on('fs.stat', async ($, e, next) => (isState(e) ? ({ value: { kind: 'file', size: st().length, mtimeMs: 1, isLink: false } } as never) : next(e)))
  on('fs.read', async ($, e, next) => (isState(e) ? ({ value: st() } as never) : next(e)))
  on('process.run', async () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }) as never)
  on('turn.complete', async () => ({ text: '' }))
  for (const [k, v] of Object.entries({ settings, trail: {}, lanes: [], layout: { height: 'band' } })) state(on, k, v)
  return w
}

/** Draws the band once and says the state it logged, or `unchanged` when it logged none (the state did not move). */
const drawn = async ($: Parameters<TestBody>[0], w: ReturnType<typeof world>) => {
  const from = w.logs.length
  const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...BAND })
  expect(await ui.find({ key: 'band-open' })).toBeDefined()
  await ui.unmount()
  return w.logs.slice(from).at(-1) ?? 'unchanged'
}
const turnEnds = ($: Parameters<TestBody>[0], reason: 'answer' | 'error' | 'aborted') =>
  $.turn.complete({ turnId: 't1', usage: {}, reason, isAborted: reason === 'aborted', answer: '' } as never)
const started = ($: Parameters<TestBody>[0]) => $.session.start({ cwd: 'D:/repo', surface: 'terminal', isInteractive: true } as never)

describe('band state: blocked, its causes and their clears (ADV-007)', () => {
  test('a failed turn stays blocked through the scan that turn queued; the next answered turn clears it', async ($, on) => {
    const w = world(on)
    /** The scan a turn's end queued (150 ms), run: proves one ran, and was good. */
    const scanRuns = async () => { const n = w.scans; await w.clock.advance(200); await w.clock.settle(); expect(w.scans).toBe(n + 1) }
    await started($)
    await w.clock.settle()
    expect(await drawn($, w)).toBe('band: idle')
    for (const reason of ['error', 'aborted'] as const) {
      await turnEnds($, reason)
      await scanRuns() // between the failed turn and the next one
      expect(await drawn($, w)).toBe('band: blocked (turn)')
      await w.clock.advance(16_000) // the heartbeat's rescan: still blocked
      await w.clock.settle()
      expect(await drawn($, w)).toBe('unchanged')
      await turnEnds($, 'answer')
      await scanRuns()
      expect(await drawn($, w)).toBe('band: idle')
    }
  })

  test('a scan that throws blocks until the next good scan, which no turn has to bring', async ($, on) => {
    const w = world(on)
    await started($)
    await w.clock.settle()
    expect(await drawn($, w)).toBe('band: idle')
    w.broken = true
    const n = w.scans
    await w.clock.advance(16_000) // the heartbeat's rescan throws
    await w.clock.settle()
    expect(w.scans).toBe(n + 1)
    expect(await drawn($, w)).toBe('band: blocked (scan)')
    w.broken = false
    await w.clock.advance(16_000) // the next one is good
    await w.clock.settle()
    expect(w.scans).toBe(n + 2)
    expect(await drawn($, w)).toBe('band: idle')
  })

  test('a failed turn outranks a failed scan, and each cause clears on its own', async ($, on) => {
    const w = world(on)
    await started($)
    await w.clock.settle()
    w.broken = true
    await turnEnds($, 'error')
    await w.clock.advance(200) // the scan it queued fails too
    await w.clock.settle()
    expect(await drawn($, w)).toBe('band: blocked (turn)')
    await turnEnds($, 'answer') // the turn's cause clears; the scan's holds
    await w.clock.advance(200)
    await w.clock.settle()
    expect(await drawn($, w)).toBe('band: blocked (scan)')
    w.broken = false
    await w.clock.advance(16_000)
    await w.clock.settle()
    expect(await drawn($, w)).toBe('band: idle')
  })
})

// ---------- BUG-001: a REQ whose folder lives only in its worktree ----------

const WT = 'D:/repo/.worktrees/REQ-sf-036-module-registry'
const MAIN_034 = 'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-034-gate-turn'
const WT_036 = `${WT}/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry`
const MARKER_036 = [
  'Phase: architect', 'REQ: REQ-sf-036-module-registry', 'Gate: 2/5', 'Ask: Approve the plan?',
  'Options:', '  - approve — start implement', '  - revise <what> — I change the plan, ask again', 'Recommended: approve',
].join('\n')
const owned036 = { currentPhase: 2, gateState: 'awaiting', isolation: 'worktree', worktree: WT, workPath: WT }
const porcelainOf = (...blocks: string[][]) => blocks.map(b => b.join('\n')).join('\n\n') + '\n'
const MAIN_ENTRY = ['worktree D:/repo', 'HEAD 1111111111111111111111111111111111111111', 'branch refs/heads/main']
const WT_ENTRY = [`worktree ${WT}`, 'HEAD 2222222222222222222222222222222222222222', 'branch refs/heads/feat/REQ-sf-036-module-registry']

/**
 * A real scan over a stubbed tree of files (keys are fixture paths, values their text) and a stubbed
 * `git worktree list --porcelain`. The engine resolves `D:/repo` under the plugin folder, so each path is cut at
 * `D:/repo` and looked up whole: no suffix match, so the main vault and a worktree's vault never answer for each other.
 */
function treeWorld(on: On, tree: Record<string, string>, porcelain: string, mtimes: Record<string, number> = {}) {
  const clock = mock.clock(on, { now: 10_000_000 })
  mock.store(on)
  const w = { worktreeRuns: 0, clock }
  const keyOf = (e: unknown) => { const p = (e as { path: string }).path.replace(/\\/g, '/'); const i = p.indexOf('D:/repo'); return i < 0 ? null : p.slice(i).replace(/\/+$/, '') }
  const dirs = new Map<string, Map<string, 'dir' | 'file'>>()
  for (const file of Object.keys(tree)) {
    const segs = file.split('/')
    for (let i = 1; i < segs.length; i++) {
      const dir = segs.slice(0, i).join('/')
      if (!dirs.has(dir)) dirs.set(dir, new Map())
      dirs.get(dir)?.set(segs[i] ?? '', i === segs.length - 1 ? 'file' : 'dir')
    }
  }
  on('ui.log', async () => ({ value: undefined }) as never)
  on('ui.status', async () => ({ value: undefined }) as never)
  on('command.register', async () => ({ value: { command: 'flight' } }) as never)
  on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
  on('session.cwd', async () => ({ value: 'D:/repo' }) as never)
  on('fs.exists', async ($, e) => { const k = keyOf(e); return { value: !!k && (k in tree || dirs.has(k)) } as never })
  on('fs.list', async ($, e) => {
    const k = keyOf(e)
    return { value: [...(k ? dirs.get(k) ?? [] : [])].map(([name, kind]) => ({ kind, name })) } as never
  })
  on('fs.stat', async ($, e, next) => {
    const k = keyOf(e)
    if (k && k in tree) return { value: { kind: 'file', size: (tree[k] ?? '').length, mtimeMs: mtimes[k] ?? 1, isLink: false } } as never
    if (k && dirs.has(k)) return { value: { kind: 'dir', size: 0, mtimeMs: 1, isLink: false } } as never
    return next(e)
  })
  on('fs.read', async ($, e, next) => { const k = keyOf(e); return k && k in tree ? ({ value: tree[k] } as never) : next(e) })
  on('process.run', async ($, e) => {
    const argv = (e as { argv: readonly string[] }).argv
    const list = argv.includes('worktree') && argv.includes('list') && argv.includes('--porcelain')
    if (list) w.worktreeRuns += 1
    return { value: { exitCode: list ? 0 : 1, stdout: list ? porcelain : '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  on('turn.complete', async () => ({ text: '' }))
  for (const [k, v] of Object.entries({ settings, trail: {}, lanes: [], layout: { height: 'band' } })) state(on, k, v)
  return w
}

/** session.start's scan, then the rescan the worktree list queued once it came back; returns the band row's text. */
const rowAfterScans = async ($: Parameters<TestBody>[0], w: ReturnType<typeof treeWorld>) => {
  await started($)
  await w.clock.settle()
  await w.clock.advance(200)
  await w.clock.settle()
  const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...BAND })
  const text = (await ui.find({ key: 'band-open' }))?.text ?? ''
  await ui.unmount()
  return text
}

describe('BUG-001: worktree REQs reach the deck', () => {
  test('a REQ only in its own worktree, at its gate, is in flight and the band row picks it over a main-checkout REQ', async ($, on) => {
    const w = treeWorld(on, {
      [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3, prState: 'open' }),
      [`${WT_036}/pipeline-state.json`]: JSON.stringify(owned036),
      [`${WT_036}/.awaiting-approval`]: MARKER_036,
    }, porcelainOf(MAIN_ENTRY, WT_ENTRY), { [`${WT_036}/.awaiting-approval`]: 5 })
    const row = await rowAfterScans($, w)
    expect(row).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
    await w.clock.advance(16_000) // the heartbeat rescans; the worktree list is not asked again inside 60 s
    await w.clock.settle()
    expect(w.worktreeRuns).toBe(1)
  })

  test('a stale copy of another REQ in a worktree (its state names a different worktree) is not shown; records there are ignored', async ($, on) => {
    const w = treeWorld(on, {
      [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }),
      [`${WT}/.adlc/specs/2026-12/sf/REQ-sf-020-old/pipeline-state.json`]: JSON.stringify({ currentPhase: 2, gateState: 'awaiting', worktree: 'D:/repo/.worktrees/REQ-sf-020-old', workPath: 'D:/repo/.worktrees/REQ-sf-020-old' }),
      [`${WT}/.adlc/specs/2026-12/sf/REQ-sf-020-old/.awaiting-approval`]: MARKER_036.replace(/036-module-registry/, '020-old'),
      [`${WT}/.adlc/specs/2026-12/sf/REQ-sf-021-done.md`]: '# REQ-sf-021 — done\n',
    }, porcelainOf(MAIN_ENTRY, WT_ENTRY))
    const row = await rowAfterScans($, w)
    expect(row).toMatch(/REQ-sf-034 · implement · .*1 in flight/)
    expect(row).not.toMatch(/REQ-sf-020|at gate/)
  })

  test('a same-id pair shows once: the active worktree copy wins over the main checkout\'s', async ($, on) => {
    const w = treeWorld(on, {
      [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }),
      'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry/pipeline-state.json': JSON.stringify({ currentPhase: 1 }),
      [`${WT_036}/pipeline-state.json`]: JSON.stringify(owned036),
      [`${WT_036}/.awaiting-approval`]: MARKER_036,
    }, porcelainOf(MAIN_ENTRY, WT_ENTRY), { [`${WT_036}/.awaiting-approval`]: 5 })
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
  })

  test('a same-id pair whose worktree copy is no longer active keeps the main checkout\'s copy, once', async ($, on) => {
    const w = treeWorld(on, {
      [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }),
      'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry/pipeline-state.json': JSON.stringify({ currentPhase: 1 }),
      [`${WT_036}/pipeline-state.json`]: JSON.stringify({ ...owned036, prState: 'merged' }),
      [`${WT_036}/.awaiting-approval`]: MARKER_036,
    }, porcelainOf(MAIN_ENTRY, WT_ENTRY))
    const row = await rowAfterScans($, w)
    expect(row).toMatch(/2 in flight/)
    expect(row).not.toMatch(/gate:|at gate/)
  })

  test('a prunable worktree is skipped', async ($, on) => {
    const w = treeWorld(on, {
      [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }),
      [`${WT_036}/pipeline-state.json`]: JSON.stringify(owned036),
      [`${WT_036}/.awaiting-approval`]: MARKER_036,
    }, porcelainOf(MAIN_ENTRY, [...WT_ENTRY, 'prunable gitdir file points to non-existent location']))
    const row = await rowAfterScans($, w)
    expect(row).toMatch(/REQ-sf-034 · implement · .*1 in flight/)
    expect(row).not.toMatch(/REQ-sf-036/)
  })
})

describe('0.12.2: the run ends at ship approve', () => {
  test('isActive: shipped, merged, aborted and a cleared ship gate are finished; a ship gate still open is not', () => {
    const ship = { currentPhase: 5, currentPhaseGate: 'ship' }
    expect(isActive({ ...ship, gateState: 'cleared', status: 'shipped' })).toBe(false)
    expect(isActive({ ...ship, gateState: 'awaiting', status: 'shipped' }, true)).toBe(false) // a leftover marker does not bring it back
    expect(isActive({ ...ship, gateState: 'cleared', prState: 'awaiting-user-action' })).toBe(false) // approved under an older toolkit
    expect(isActive({ currentPhase: 5, gateState: 'cleared' })).toBe(false)
    expect(isActive({ ...ship, gateState: 'awaiting' })).toBe(true)
    expect(isActive({ ...ship, gateState: 'cleared' }, true)).toBe(true) // the marker wins over a gateState that lags it
    expect(isActive({ currentPhase: 5, currentPhaseGate: 'verify', gateState: 'cleared' })).toBe(true) // ship under way: the cleared gate is the last one
    expect(isActive({ currentPhase: 4, currentPhaseGate: 'verify', gateState: 'cleared' })).toBe(true)
    expect(isActive({ currentPhase: 5, prState: 'merged' })).toBe(false)
    expect(isActive({ currentPhase: 3, aborted: true })).toBe(false)
    // `/task` ends at its own phase 3; a full REQ whose implement gate cleared goes on to review.
    expect(isActive({ kind: 'task', currentPhase: 3, currentPhaseGate: 'ship', gateState: 'cleared' })).toBe(false)
    expect(isActive({ kind: 'task', currentPhase: 3, currentPhaseGate: 'ship', gateState: 'awaiting' })).toBe(true)
    expect(isActive({ kind: 'task', currentPhase: 1, currentPhaseGate: 'plan', gateState: 'cleared' })).toBe(true)
    expect(isActive({ currentPhase: 3, currentPhaseGate: 'implement', gateState: 'cleared' })).toBe(true)
  })

  const BUG = 'D:/repo/.adlc/bugs/2026-12/sf/BUG-sf-007-null-ref'
  const SHIP = (id: string) => `Phase: ship\nREQ: ${id}\nGate: 5/5\nAsk: Ship it?\nOptions:\n  - approve — run the merge checklist`
  const main = { [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }) }
  for (const [name, folder, id, kind] of [
    ['a REQ', 'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry', 'REQ-sf-036', undefined], ['a BUG', BUG, 'BUG-sf-007', 'bugfix'],
  ] as const) {
    const st = { ...(kind ? { kind } : {}), currentPhase: 5, currentPhaseGate: 'ship' }
    for (const [how, more] of [['shipped', { gateState: 'cleared', status: 'shipped', shippedAt: '2026-12-24T10:00Z' }], ['approved under an older toolkit', { gateState: 'cleared', prState: 'awaiting-user-action' }]] as const) {
      test(`${name} ${how} is history, not in flight, even with every unshipped item shown`, async ($, on) => {
        const items: { id: string; state: string }[][] = []
        const decks: { reqs: { id: string }[] }[] = []
        on('state.set', async ($, e, next) => { const { key, value } = e as { key: string; value: unknown }; if (key === 'items') items.push(value as { id: string; state: string }[]); if (key === 'deck') decks.push(value as { reqs: { id: string }[] }); return next(e) })
        const w = treeWorld(on, { ...main, [`${folder}/pipeline-state.json`]: JSON.stringify({ ...st, ...more }) }, porcelainOf(MAIN_ENTRY))
        expect(await rowAfterScans($, w)).toMatch(/REQ-sf-034 · implement · .*1 in flight/)
        expect(decks.at(-1)?.reqs.map(r => r.id)).toEqual(['REQ-sf-034'])
        expect(items.at(-1)?.find(i => i.id === id)?.state).toBe('merged')
      })
    }
    for (const gateState of ['awaiting', 'cleared']) test(`${name} at the ship gate, its marker there (gateState ${gateState}), stays in flight`, async ($, on) => {
      const w = treeWorld(on, { ...main, [`${folder}/pipeline-state.json`]: JSON.stringify({ ...st, gateState }), [`${folder}/.awaiting-approval`]: SHIP(id) }, porcelainOf(MAIN_ENTRY))
      expect(await rowAfterScans($, w)).toMatch(new RegExp(`${id} · ship · gate: .*2 in flight · 1 at gate`))
    })
  }

  for (const [how, more, marker, want] of [
    ['shipped is history: the main checkout\'s stale copy does not bring it back', { gateState: 'cleared', status: 'shipped' }, false, /REQ-sf-034 · implement · .*1 in flight$/],
    ['approved under an older toolkit is history too', { gateState: 'cleared', prState: 'awaiting-user-action' }, false, /REQ-sf-034 · implement · .*1 in flight$/],
    ['at the ship gate with a lagging gateState: the worktree\'s copy shows', { gateState: 'cleared' }, true, /REQ-sf-036 · ship · gate: .*1 at gate/],
  ] as const) test(`a worktree REQ ${how}`, async ($, on) => {
    const w = treeWorld(on, {
      ...main,
      'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry/pipeline-state.json': JSON.stringify({ currentPhase: 1 }),
      [`${WT_036}/pipeline-state.json`]: JSON.stringify({ ...owned036, currentPhase: 5, currentPhaseGate: 'ship', ...more }),
      ...(marker ? { [`${WT_036}/.awaiting-approval`]: SHIP('REQ-sf-036') } : {}),
    }, porcelainOf(MAIN_ENTRY, WT_ENTRY))
    const items: { id: string; state: string }[][] = []
    on('state.set', async ($, e, next) => { const { key, value } = e as { key: string; value: unknown }; if (key === 'items') items.push(value as { id: string; state: string }[]); return next(e) })
    expect(await rowAfterScans($, w)).toMatch(want)
    expect(items.at(-1)?.filter(i => i.id === 'REQ-sf-036').map(i => i.state)).toEqual([marker ? 'gate' : 'merged']) // once, never the main copy's `flying`
  })
})

describe('BUG-001: the worktree list, read', () => {
  const text = porcelainOf(
    ['worktree /private/var/folders/x/repo', 'HEAD 1111', 'branch refs/heads/main'],
    ['worktree /private/var/folders/x/repo/.worktrees/a', 'HEAD 2222', 'branch refs/heads/feat/a', 'locked reason here'],
    ['worktree /tmp/b/', 'HEAD 3333', 'detached'],
    ['worktree /tmp/c', 'HEAD 4444', 'branch refs/heads/c', 'prunable gitdir file points to non-existent location'],
    ['worktree /srv/bare.git', 'bare'],
  )
  test('each block: path, branch, detached, bare, locked, prunable', () => {
    expect(parseWorktreeList(text)).toEqual([
      { path: '/private/var/folders/x/repo', branch: 'main', detached: false, bare: false, locked: false, prunable: false },
      { path: '/private/var/folders/x/repo/.worktrees/a', branch: 'feat/a', detached: false, bare: false, locked: true, prunable: false },
      { path: '/tmp/b/', branch: null, detached: true, bare: false, locked: false, prunable: false },
      { path: '/tmp/c', branch: 'c', detached: false, bare: false, locked: false, prunable: true },
      { path: '/srv/bare.git', branch: null, detached: false, bare: true, locked: false, prunable: false },
    ])
    expect(parseWorktreeList('')).toEqual([])
    expect(parseWorktreeList('HEAD 1\nbranch refs/heads/x\n')).toEqual([]) // no `worktree` line opens no entry
  })
  test('the roots read: not the vault\'s checkout (/var ≡ /private/var), not prunable, not bare, trailing slash gone', () => {
    expect(worktreeRoots(text, '/var/folders/x/repo')).toEqual(['/private/var/folders/x/repo/.worktrees/a', '/tmp/b'])
    expect(worktreeRoots(text.replace(/\n/g, '\r\n'), '/private/var/folders/x/repo/')).toEqual(['/private/var/folders/x/repo/.worktrees/a', '/tmp/b'])
  })
  test('ownership: the state names that worktree, by `worktree` or `workPath`, paths compared normalised', () => {
    expect(pathSame('/private/tmp/b/')).toBe('/tmp/b')
    expect(pathSame('/private/tmpx/b')).toBe('/private/tmpx/b')
    expect(ownsWorktree({ worktree: '/private/tmp/b' }, '/tmp/b/')).toBe(true)
    expect(ownsWorktree({ workPath: 'D:\\repo\\.worktrees\\a' }, 'D:/repo/.worktrees/a')).toBe(true)
    expect(ownsWorktree({ workPath: '/tmp/a' }, '/tmp/b')).toBe(false)
    expect(ownsWorktree({ currentPhase: 2 }, '/tmp/b')).toBe(false)
    expect(ownsWorktree(null, '/tmp/b')).toBe(false)
  })
})

describe('BUG-001: the compact brief names the owning checkout', () => {
  const r = buildReq('REQ-sf-036-module-registry', { currentPhase: 2, gateState: 'awaiting' }, true, null, 0)
  const ask = parseMarker(`${MARKER_036}\nFiles:\n  - specs/2026-12/sf/REQ-sf-036-module-registry/architecture.md`)
  test('a folder in the vault: `.adlc/<rel>`, as before', () => {
    const s = compactBrief(r, undefined, ask, '/repo/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry', '/repo/.adlc')
    expect(s).toContain('\n  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/pipeline-state.json')
    expect(s).toContain('\n  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/.awaiting-approval')
    expect(s).toContain('\n  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/architecture.md')
  })
  test('a folder in a worktree: absolute paths under that worktree, never `.adlc/<abs>`', () => {
    const folder = '/repo/.worktrees/REQ-sf-036-module-registry/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry'
    const s = compactBrief(r, undefined, ask, folder, '/repo/.adlc')
    expect(s).toContain(`\n  ${folder}/pipeline-state.json`)
    expect(s).toContain(`\n  ${folder}/.awaiting-approval`)
    expect(s).toContain(`\n  ${folder}/architecture.md`)
    expect(s).not.toContain('.adlc//')
    expect(s).not.toMatch(/\n {2}\.adlc\/\/?repo/)
  })
})
