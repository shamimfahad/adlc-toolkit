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
 * `porcelain` may be a function of the run number (1, 2, …): a string answers, `null` fails (exit 1), `'hang'` never
 * settles. The tree and mtimes stay live (`w.tree`, `w.mtimes`); `w.lists` holds every folder listed, `w.logs` the mod's
 * debug-log lines (the band's state, as `drawn` reads it); while `w.hold`
 * is set, the next read of that path waits for `w.release()` and then answers with the text it had when asked.
 */
type Porcelain = string | ((run: number) => string | null | 'hang')
function treeWorld(on: On, tree: Record<string, string>, porcelain: Porcelain, mtimes: Record<string, number> = {}, cwd = 'D:/repo') {
  const clock = mock.clock(on, { now: 10_000_000 })
  mock.store(on)
  const w = { worktreeRuns: 0, clock, tree, mtimes, lists: [] as string[], logs: [] as string[], hold: null as string | null, release: () => {} }
  const keyOf = (e: unknown) => { const p = (e as { path: string }).path.replace(/\\/g, '/'); const i = p.indexOf('D:/repo'); return i < 0 ? null : p.slice(i).replace(/\/+$/, '') }
  const dirsOf = () => {
    const dirs = new Map<string, Map<string, 'dir' | 'file'>>()
    for (const file of Object.keys(tree)) {
      const segs = file.split('/')
      for (let i = 1; i < segs.length; i++) {
        const dir = segs.slice(0, i).join('/')
        if (!dirs.has(dir)) dirs.set(dir, new Map())
        dirs.get(dir)?.set(segs[i] ?? '', i === segs.length - 1 ? 'file' : 'dir')
      }
    }
    return dirs
  }
  on('ui.log', async ($, e) => { if ((e as { to?: string }).to === 'debug') w.logs.push((e as { text: string }).text); return { value: undefined } as never })
  on('ui.status', async () => ({ value: undefined }) as never)
  on('command.register', async () => ({ value: { command: 'flight' } }) as never)
  on('session.start', async ($, e) => ({ cwd: e.cwd }) as never)
  on('session.cwd', async () => ({ value: cwd }) as never)
  on('fs.exists', async ($, e) => { const k = keyOf(e); return { value: !!k && (k in tree || dirsOf().has(k)) } as never })
  on('fs.list', async ($, e) => {
    const k = keyOf(e)
    if (k) w.lists.push(k)
    return { value: [...(k ? dirsOf().get(k) ?? [] : [])].map(([name, kind]) => ({ kind, name })) } as never
  })
  on('fs.stat', async ($, e, next) => {
    const k = keyOf(e)
    if (k && k in tree) return { value: { kind: 'file', size: (tree[k] ?? '').length, mtimeMs: mtimes[k] ?? 1, isLink: false } } as never
    if (k && dirsOf().has(k)) return { value: { kind: 'dir', size: 0, mtimeMs: 1, isLink: false } } as never
    return next(e)
  })
  on('fs.read', async ($, e, next) => {
    const k = keyOf(e)
    if (!k || !(k in tree)) return next(e)
    const text = tree[k]
    if (w.hold === k) { w.hold = null; await new Promise<void>(res => { w.release = res }) }
    return { value: text } as never
  })
  on('process.run', async ($, e) => {
    const argv = (e as { argv: readonly string[] }).argv
    const list = argv.includes('worktree') && argv.includes('list') && argv.includes('--porcelain')
    if (list) w.worktreeRuns += 1
    const out = !list ? null : typeof porcelain === 'string' ? porcelain : porcelain(w.worktreeRuns)
    if (out === 'hang') return new Promise<never>(() => {})
    return { value: { exitCode: out !== null ? 0 : 1, stdout: out ?? '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } } as never
  })
  on('tool.call', async () => ({ result: { stdout: '' } }) as never)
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

/** Every `deck` and `items` atom write, newest last: which copy of an id the scan kept. */
const watchAtoms = (on: On) => {
  const items: { id: string; state: string }[][] = []
  const decks: { reqs: { id: string; phase: number }[] }[] = []
  on('state.set', async ($, e, next) => {
    const { key, value } = e as { key: string; value: unknown }
    if (key === 'items') items.push(value as { id: string; state: string }[])
    if (key === 'deck') decks.push(value as { reqs: { id: string; phase: number }[] })
    return next(e)
  })
  return {
    /** REQ-sf-036's phase on the deck (in flight), once per copy kept. */
    phases: (id = 'REQ-sf-036') => decks.at(-1)?.reqs.filter(r => r.id === id).map(r => r.phase),
    /** REQ-sf-036's history row state, once per row. */
    states: (id = 'REQ-sf-036') => items.at(-1)?.filter(i => i.id === id).map(i => i.state),
  }
}
const rowNow = async ($: Parameters<TestBody>[0]) => {
  const ui = await $.ui.mount({ plugin: 'adlc-flightdeck', surface: 'terminal', ...BAND })
  const text = (await ui.find({ key: 'band-open' }))?.text ?? ''
  await ui.unmount()
  return text
}
const later = async (w: ReturnType<typeof treeWorld>, ms: number) => { await w.clock.advance(ms); await w.clock.settle() }

describe('BUG-001 round 1: one copy per id, both sides compared (C1, C2)', () => {
  const MAIN_036 = 'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry'
  const ARCH_036 = 'D:/repo/.adlc/specs/_archive/2026-12/sf/REQ-sf-036-module-registry'
  const RECORD_036 = 'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry.md'
  const shipped = { currentPhase: 5, currentPhaseGate: 'ship', gateState: 'cleared', status: 'shipped' }
  const atGate = { [`${WT_036}/pipeline-state.json`]: JSON.stringify(owned036), [`${WT_036}/.awaiting-approval`]: MARKER_036 }
  const cases: [string, Record<string, string>, Record<string, number>, number[], string[]][] = [
    // [name, tree beside MAIN_034, mtimes, REQ-sf-036 on the deck (phases), its history row]
    ['both live, main newer (phase 4): main stays, the older worktree gate is not shown',
      { [`${MAIN_036}/pipeline-state.json`]: JSON.stringify({ currentPhase: 4 }), ...atGate }, { [`${MAIN_036}/pipeline-state.json`]: 9, [`${WT_036}/pipeline-state.json`]: 5 }, [4], ['flying']],
    ['both live, the worktree newer: its gate shows',
      { [`${MAIN_036}/pipeline-state.json`]: JSON.stringify({ currentPhase: 1 }), ...atGate }, { [`${MAIN_036}/pipeline-state.json`]: 3, [`${WT_036}/pipeline-state.json`]: 5 }, [2], ['gate']],
    ['main shipped, newer than a live worktree copy: history',
      { [`${MAIN_036}/pipeline-state.json`]: JSON.stringify(shipped), ...atGate }, { [`${MAIN_036}/pipeline-state.json`]: 9, [`${WT_036}/pipeline-state.json`]: 5 }, [], ['merged']],
    ['main merged (prState), newer than a live worktree copy: history',
      { [`${MAIN_036}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3, prState: 'merged' }), ...atGate }, { [`${MAIN_036}/pipeline-state.json`]: 9, [`${WT_036}/pipeline-state.json`]: 5 }, [], ['merged']],
    ['main aborted, newer than a live worktree copy: cancelled',
      { [`${MAIN_036}/pipeline-state.json`]: JSON.stringify({ currentPhase: 2, aborted: true }), ...atGate }, { [`${MAIN_036}/pipeline-state.json`]: 9, [`${WT_036}/pipeline-state.json`]: 5 }, [], ['cancelled']],
    ['main shipped, the worktree copy moved after it (reopened): the worktree\'s gate shows',
      { [`${MAIN_036}/pipeline-state.json`]: JSON.stringify(shipped), ...atGate }, { [`${MAIN_036}/pipeline-state.json`]: 3, [`${WT_036}/pipeline-state.json`]: 5 }, [2], ['gate']],
    ['main archived, as new as a live worktree copy: main\'s archived copy stays',
      { [`${ARCH_036}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }), ...atGate }, {}, [], ['archived']],
    ['only a record in main, newer than a live worktree copy: history',
      { [RECORD_036]: '# REQ-sf-036 — module registry\n\n| Status | shipped |\n', ...atGate }, { [RECORD_036]: 9, [`${WT_036}/pipeline-state.json`]: 5 }, [], ['merged']],
    ['only a record in main, the worktree copy newer: the worktree\'s gate shows, once',
      { [RECORD_036]: '# REQ-sf-036 — module registry\n\n| Status | shipped |\n', ...atGate }, { [RECORD_036]: 3, [`${WT_036}/pipeline-state.json`]: 5 }, [2], ['gate']],
    ['C2: a shipped worktree copy older than a live main copy: main stays in flight',
      { [`${MAIN_036}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }), [`${WT_036}/pipeline-state.json`]: JSON.stringify({ ...owned036, ...shipped }) }, { [`${MAIN_036}/pipeline-state.json`]: 9, [`${WT_036}/pipeline-state.json`]: 5 }, [3], ['flying']],
  ]
  for (const [name, more, mtimes, phases, states] of cases) test(name, async ($, on) => {
    const seen = watchAtoms(on)
    const w = treeWorld(on, { [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }), ...more }, porcelainOf(MAIN_ENTRY, WT_ENTRY), mtimes)
    const row = await rowAfterScans($, w)
    expect(seen.phases()).toEqual(phases)
    expect(seen.states()).toEqual(states)
    expect(row).toMatch(new RegExp(`${1 + phases.length} in flight`))
  })

  const WT2 = 'D:/repo/.worktrees/REQ-sf-036-take-two'
  const WT2_ENTRY = [`worktree ${WT2}`, 'HEAD 3333333333333333333333333333333333333333', 'branch refs/heads/feat/REQ-sf-036-take-two']
  const WT2_036 = `${WT2}/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry`
  const owned2 = { currentPhase: 3, worktree: WT2, workPath: WT2 }
  for (const [first, second, phase] of [[5, 9, 3], [9, 5, 2]] as const) {
    test(`two worktrees own a live copy: the newer state wins (${first} vs ${second} → phase ${phase})`, async ($, on) => {
      const seen = watchAtoms(on)
      const w = treeWorld(on, { [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }), ...atGate, [`${WT2_036}/pipeline-state.json`]: JSON.stringify(owned2) },
        porcelainOf(MAIN_ENTRY, WT_ENTRY, WT2_ENTRY), { [`${WT_036}/pipeline-state.json`]: first, [`${WT2_036}/pipeline-state.json`]: second })
      await rowAfterScans($, w)
      expect(seen.phases()).toEqual([phase])
    })
  }
  test('a worktree\'s `_archive/` copy, though newer, loses to another worktree\'s live copy', async ($, on) => {
    const seen = watchAtoms(on)
    const ARCH2 = `${WT2}/.adlc/specs/_archive/2026-12/sf/REQ-sf-036-module-registry`
    const w = treeWorld(on, { [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }), ...atGate, [`${ARCH2}/pipeline-state.json`]: JSON.stringify(owned2) },
      porcelainOf(MAIN_ENTRY, WT_ENTRY, WT2_ENTRY), { [`${WT_036}/pipeline-state.json`]: 5, [`${ARCH2}/pipeline-state.json`]: 9 })
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
    expect(seen.phases()).toEqual([2])
  })
})

describe('BUG-001 round 1: the worktree list off the scan\'s path (C4, R2)', () => {
  const base = () => ({ [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }), [`${WT_036}/pipeline-state.json`]: JSON.stringify(owned036), [`${WT_036}/.awaiting-approval`]: MARKER_036 })

  test('a `git worktree list` that never answers holds no scan: the main vault still shows', async ($, on) => {
    const w = treeWorld(on, base(), () => 'hang')
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-034 · implement · .*1 in flight$/)
    await later(w, 16_000) // the heartbeat's scan runs too
    expect(await rowNow($)).toMatch(/REQ-sf-034 · implement · .*1 in flight$/)
  })

  test('a failed second `worktree list` keeps the last list: the worktree REQ stays', async ($, on) => {
    const w = treeWorld(on, base(), run => (run === 1 ? porcelainOf(MAIN_ENTRY, WT_ENTRY) : null))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-036 · architect · gate/)
    await later(w, 61_000)
    await later(w, 16_000)
    expect(w.worktreeRuns).toBe(2)
    expect(await rowNow($)).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
  })

  test('a scan never walks a worktree: owned folders come from the refresh, and the heartbeat lists none', async ($, on) => {
    const w = treeWorld(on, base(), porcelainOf(MAIN_ENTRY, WT_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-036 · architect · gate/)
    const inWorktree = () => w.lists.filter(k => k.startsWith(`${WT}/`)).length
    const n = inWorktree()
    expect(n).toBeGreaterThan(0) // the refresh walked it
    await later(w, 16_000) // a heartbeat scan inside the 60 s
    expect(inWorktree()).toBe(n)
    expect(await rowNow($)).toMatch(/REQ-sf-036 · architect · gate/)
  })

  test('a write into a worktree\'s vault brings a new folder within 5 s, not 60', async ($, on) => {
    const tree: Record<string, string> = { [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }), [`${WT}/.adlc/config.yml`]: '' }
    const w = treeWorld(on, tree, porcelainOf(MAIN_ENTRY, WT_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/1 in flight$/)
    Object.assign(tree, base())
    await later(w, 6000)
    await $.tool.call({ tool: 'Write', file_path: `${WT_036}/.awaiting-approval`, content: MARKER_036 } as never)
    await later(w, 200) // the scan the write queued; its refresh finds the folder and queues another
    await later(w, 200)
    expect(w.worktreeRuns).toBe(2)
    expect(await rowNow($)).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
  })

  test('two scans overlap: the older one, finishing last, does not write over the newer one', async ($, on) => {
    const state034 = `${MAIN_034}/pipeline-state.json`
    const tree: Record<string, string> = { [state034]: JSON.stringify({ currentPhase: 3 }) }
    const w = treeWorld(on, tree, porcelainOf(MAIN_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-034 · implement/)
    w.hold = state034 // the next scan reads phase 3, then waits
    await $.tool.call({ tool: 'Bash', command: 'cat .adlc/now.md' } as never)
    await later(w, 200)
    tree[state034] = JSON.stringify({ currentPhase: 4 })
    w.mtimes[state034] = 2
    await $.tool.call({ tool: 'Bash', command: 'cat .adlc/now.md' } as never)
    await later(w, 200) // the newer scan reads phase 4 and writes
    expect(await rowNow($)).toMatch(/REQ-sf-034 · review/)
    w.release() // the older scan finishes
    await w.clock.settle()
    expect(await rowNow($)).toMatch(/REQ-sf-034 · review/)
  })
})

describe('BUG-001 round 1: case and a session inside a worktree (C5, C6)', () => {
  test('C5: the state names the worktree in another letter case: still its own', async ($, on) => {
    const w = treeWorld(on, {
      [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3 }),
      [`${WT_036}/pipeline-state.json`]: JSON.stringify({ ...owned036, worktree: 'D:/Repo/.Worktrees/REQ-SF-036-Module-Registry', workPath: 'D:/Repo/.Worktrees/REQ-SF-036-Module-Registry' }),
      [`${WT_036}/.awaiting-approval`]: MARKER_036,
    }, porcelainOf(MAIN_ENTRY, WT_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
  })

  test('C6: a session inside a worktree reads its own vault plus the main checkout\'s owned (branch-mode) folders, nothing else', async ($, on) => {
    const seen = watchAtoms(on)
    const w = treeWorld(on, {
      [`${WT_036}/pipeline-state.json`]: JSON.stringify(owned036),
      [`${WT_036}/.awaiting-approval`]: MARKER_036,
      [`${WT}/.adlc/specs/2026-12/sf/REQ-sf-034-gate-turn/pipeline-state.json`]: JSON.stringify({ currentPhase: 1, workPath: 'D:/repo' }), // the branch's old copy
      [`${MAIN_034}/pipeline-state.json`]: JSON.stringify({ currentPhase: 3, workPath: 'D:/repo' }), // branch mode: the main checkout owns it
      'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-040-elsewhere/pipeline-state.json': JSON.stringify({ currentPhase: 2, workPath: 'D:/repo/.worktrees/REQ-sf-040-elsewhere' }),
      'D:/repo/.adlc/specs/2026-12/sf/REQ-sf-041-done.md': '# REQ-sf-041 — done\n',
    }, porcelainOf(MAIN_ENTRY, WT_ENTRY), { [`${MAIN_034}/pipeline-state.json`]: 5 }, WT)
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
    expect(seen.phases('REQ-sf-034')).toEqual([3]) // the main checkout's, newer than the worktree's old copy
    expect(seen.states('REQ-sf-040')).toEqual([])
    expect(seen.states('REQ-sf-041')).toEqual([])
  })
})

/**
 * Every atom write, by key, newest last. `g.holdAfter = key`: the next write of that key is stored, then waits for
 * `g.release()` (the scan that made it is held between two groups of writes). A hook that throws is skipped by the
 * engine, so a scan is made to fail through the disk instead (a sprint file whose `reqs` is not a list).
 */
const atomGate = (on: On) => {
  const writes = new Map<string, unknown[]>()
  const g = {
    holdAfter: null as string | null, release: () => {},
    last: <T,>(key: string) => writes.get(key)?.at(-1) as T | undefined,
  }
  on('state.set', async ($, e, next) => {
    const { key, value } = e as { key: string; value: unknown }
    const out = await next(e)
    writes.set(key, [...(writes.get(key) ?? []), value])
    if (g.holdAfter === key) { g.holdAfter = null; await new Promise<void>(res => { g.release = res }) }
    return out
  })
  return g
}

describe('BUG-001 round 2: an overtaken scan changes nothing; the rediscovery triggers (CN1, CN2)', () => {
  const S034 = `${MAIN_034}/pipeline-state.json`
  const S036 = `${WT_036}/pipeline-state.json`
  const owned = () => ({ [S036]: JSON.stringify(owned036), [`${WT_036}/.awaiting-approval`]: MARKER_036 })
  const poke = ($: Parameters<TestBody>[0]) => $.tool.call({ tool: 'Bash', command: 'cat .adlc/now.md' } as never)
  const stripNow = (g: ReturnType<typeof atomGate>) => g.last<{ id: string; phase: number }[]>('strip')?.map(s => `${s.id}:${s.phase}`)
  const itemsNow = (g: ReturnType<typeof atomGate>) => g.last<{ id: string; phase: number }[]>('items')?.map(s => `${s.id}:${s.phase}`)
  /** Scan A reads phase 3 and is held after its write of `key`; scan B then reads phase 4 and runs through. */
  const overlap = async ($: Parameters<TestBody>[0], w: ReturnType<typeof treeWorld>, g: ReturnType<typeof atomGate>, key: string) => {
    g.holdAfter = key
    await poke($)
    await later(w, 200)
    w.tree[S034] = JSON.stringify({ currentPhase: 4 })
    w.mtimes[S034] = 2
    await poke($)
    await later(w, 200)
  }

  test('CN1: an overtaken scan leaves the phase age alone: the next scan keeps the newer phase\'s start', async ($, on) => {
    const g = atomGate(on)
    const tree: Record<string, string> = { [S034]: JSON.stringify({ currentPhase: 3 }) }
    const w = treeWorld(on, tree, porcelainOf(MAIN_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-034 · implement/)
    const age = () => g.last<{ reqs: { id: string; phaseSince: number }[] }>('deck')?.reqs.find(r => r.id === 'REQ-sf-034')?.phaseSince
    w.hold = S034 // scan A reads phase 3, then waits
    await poke($)
    await later(w, 200)
    tree[S034] = JSON.stringify({ currentPhase: 4 })
    w.mtimes[S034] = 2
    await poke($)
    await later(w, 200) // scan B reads phase 4: review starts now
    const reviewSince = age()
    expect(reviewSince).toBeGreaterThan(1)
    w.release() // A finishes last and writes nothing, not even its phase age
    await w.clock.settle()
    await later(w, 16_000) // the heartbeat's scan: still review, still since B
    expect(age()).toBe(reviewSince)
    expect(await rowNow($)).toMatch(/REQ-sf-034 · review/)
  })

  test('CN1 (CR3-4): an overtaken scan leaves the read state alone: the band reads the newer scan\'s state, not the older one\'s', async ($, on) => {
    const tree: Record<string, string> = { [S034]: JSON.stringify({ currentPhase: 3, gateState: 'cleared' }) }
    const w = treeWorld(on, tree, porcelainOf(MAIN_ENTRY))
    await rowAfterScans($, w)
    await rowNow($)
    expect(w.logs.filter(l => l.startsWith('band:')).at(-1)).toBe('band: boundary') // the state as read: gate 3 cleared
    w.hold = S034 // scan A reads gate 3 cleared, then waits
    await poke($)
    await later(w, 200)
    tree[S034] = JSON.stringify({ currentPhase: 4 })
    w.mtimes[S034] = 2
    await poke($)
    await later(w, 200) // scan B reads phase 4, no gate cleared
    w.release() // A finishes last: its read of the state must not replace B's
    await w.clock.settle()
    await rowNow($)
    expect(w.logs.filter(l => l.startsWith('band:')).at(-1)).not.toBe('band: boundary')
  })

  test('CN2: overtaken after its deck write, an older scan leaves the newer strip and history', async ($, on) => {
    const g = atomGate(on)
    const w = treeWorld(on, { [S034]: JSON.stringify({ currentPhase: 3 }) }, porcelainOf(MAIN_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-034 · implement/)
    await overlap($, w, g, 'deck')
    expect(stripNow(g)).toEqual(['REQ-sf-034:4'])
    g.release()
    await w.clock.settle()
    expect(stripNow(g)).toEqual(['REQ-sf-034:4'])
    expect(itemsNow(g)).toEqual(['REQ-sf-034:4'])
  })

  test('CR3-2: overtaken after its deck write, an older scan leaves the newer gate options', async ($, on) => {
    const g = atomGate(on)
    const M034 = `${MAIN_034}/.awaiting-approval`
    const w = treeWorld(on, { [S034]: JSON.stringify({ currentPhase: 3, gateState: 'awaiting' }), [M034]: MARKER_036 }, porcelainOf(MAIN_ENTRY))
    await rowAfterScans($, w)
    expect(Object.keys(g.last<Record<string, unknown>>('gate') ?? {})).toEqual(['REQ-sf-034']) // scan A will read this gate
    g.holdAfter = 'deck'
    await poke($)
    await later(w, 200)
    delete w.tree[M034] // the gate is answered: the marker goes, phase 4 starts
    w.tree[S034] = JSON.stringify({ currentPhase: 4 })
    w.mtimes[S034] = 2
    await poke($)
    await later(w, 200)
    expect(g.last('gate')).toEqual({})
    g.release() // A was held after its deck write: it must not bring the answered gate back
    await w.clock.settle()
    expect(g.last('gate')).toEqual({})
  })

  test('CN2: overtaken after its strip write, an older scan leaves the newer history', async ($, on) => {
    const g = atomGate(on)
    const w = treeWorld(on, { [S034]: JSON.stringify({ currentPhase: 3 }) }, porcelainOf(MAIN_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-034 · implement/)
    await overlap($, w, g, 'strip')
    expect(itemsNow(g)).toEqual(['REQ-sf-034:4'])
    g.release()
    await w.clock.settle()
    expect(itemsNow(g)).toEqual(['REQ-sf-034:4'])
  })

  test('CN2: the newer scan fails after its deck write; the older one, overtaken, does not clear the block', async ($, on) => {
    const g = atomGate(on)
    const w = treeWorld(on, { [S034]: JSON.stringify({ currentPhase: 3 }) }, porcelainOf(MAIN_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-034 · implement/)
    g.holdAfter = 'deck' // scan A: held after its deck write
    await poke($)
    await later(w, 200)
    const sprint = 'D:/repo/.adlc/sprints/SPRINT-001.json'
    w.tree[sprint] = '{"reqs": 1}' // scan B: writes its deck, then throws on this sprint file
    await poke($)
    await later(w, 200)
    await rowNow($)
    expect(w.logs.at(-1)).toBe('band: blocked (scan)')
    delete w.tree[sprint] // so A, released, gets past the sprints and stops at its next check
    g.release() // A finishes, overtaken: it says nothing about the scan's health
    await w.clock.settle()
    await rowNow($)
    expect(w.logs.at(-1)).toBe('band: blocked (scan)')
  })

  test('CN2: `git worktree add` brings the new worktree\'s folder within 5 s, not 60', async ($, on) => {
    const tree: Record<string, string> = { [S034]: JSON.stringify({ currentPhase: 3 }) }
    const w = treeWorld(on, tree, run => (run === 1 ? porcelainOf(MAIN_ENTRY) : porcelainOf(MAIN_ENTRY, WT_ENTRY)))
    expect(await rowAfterScans($, w)).toMatch(/1 in flight$/)
    Object.assign(tree, owned())
    await later(w, 6000)
    await $.tool.call({ tool: 'Bash', command: `git worktree add ${WT} -b feat/REQ-sf-036-module-registry` } as never)
    await later(w, 200) // the scan the command queued; its refresh finds the worktree and queues another
    await later(w, 200)
    expect(w.worktreeRuns).toBe(2)
    expect(await rowNow($)).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
  })

  test('CN2: a shell command naming a path in a worktree\'s vault brings its new folder within 5 s', async ($, on) => {
    const tree: Record<string, string> = { [S034]: JSON.stringify({ currentPhase: 3 }), [`${WT}/.adlc/config.yml`]: '' }
    const w = treeWorld(on, tree, porcelainOf(MAIN_ENTRY, WT_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/1 in flight$/)
    Object.assign(tree, owned())
    await later(w, 6000)
    await $.tool.call({ tool: 'Bash', command: `node scripts/adlc.mjs gate open > ${WT_036}/.awaiting-approval` } as never)
    await later(w, 200)
    await later(w, 200)
    expect(w.worktreeRuns).toBe(2)
    expect(await rowNow($)).toMatch(/REQ-sf-036 · architect · gate: approve\? · 2 in flight · 1 at gate/)
  })

  test('CN2: a folder whose state stops naming its worktree drops out at the next scan, before the next refresh', async ($, on) => {
    const tree: Record<string, string> = { [S034]: JSON.stringify({ currentPhase: 3 }), ...owned() }
    const w = treeWorld(on, tree, porcelainOf(MAIN_ENTRY, WT_ENTRY))
    expect(await rowAfterScans($, w)).toMatch(/REQ-sf-036 · architect · gate/)
    const other = 'D:/repo/.worktrees/REQ-sf-099-other'
    tree[S036] = JSON.stringify({ ...owned036, worktree: other, workPath: other })
    w.mtimes[S036] = 7
    await later(w, 16_000) // the heartbeat's scan, inside the 60 s: no refresh
    expect(w.worktreeRuns).toBe(1)
    expect(await rowNow($)).toMatch(/REQ-sf-034 · implement · .*1 in flight$/)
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
    }, porcelainOf(MAIN_ENTRY, WT_ENTRY), { [`${WT_036}/pipeline-state.json`]: 5 }) // the worktree's state moved after main's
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
  test('C5: letter case does not matter (macOS and Windows paths ignore it); a different worktree still never matches', () => {
    expect(ownsWorktree({ workPath: '/Users/Me/Code/Relay/.worktrees/REQ-sf-036-module-registry' }, '/users/me/code/relay/.worktrees/req-sf-036-module-registry')).toBe(true)
    expect(ownsWorktree({ worktree: 'D:/Repo/.worktrees/a' }, 'd:/repo/.worktrees/a')).toBe(true)
    expect(ownsWorktree({ worktree: 'D:\\REPO\\.worktrees\\A\\' }, 'd:/repo/.worktrees/a')).toBe(true)
    expect(ownsWorktree({ workPath: '/Users/Me/Code/Relay/.worktrees/a' }, '/users/me/code/relay/.worktrees/b')).toBe(false)
    expect(ownsWorktree({ workPath: '/Users/Me/Code/Relay' }, '/users/me/code/relay/.worktrees/a')).toBe(false)
    expect(worktreeRoots(porcelainOf(['worktree D:/repo', 'HEAD 1'], ['worktree D:/repo/.worktrees/a', 'HEAD 2']), 'D:/Repo')).toEqual(['D:/repo/.worktrees/a'])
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
  test('a folder in a worktree: printed once, absolute, its files listed under it; never `.adlc/<abs>`', () => {
    const folder = '/repo/.worktrees/REQ-sf-036-module-registry/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry'
    const s = compactBrief(r, undefined, ask, folder, '/repo/.adlc')
    expect(s).toContain(`\n  Folder: ${folder}\n    pipeline-state.json\n    .awaiting-approval\n    architecture.md`)
    expect(s.split(folder).length).toBe(2) // once
    expect(s).toContain('Resuming REQ-sf-036 (in its own worktree, folder below)')
    expect(s).not.toContain('.adlc//')
    expect(s).not.toMatch(/\n {2}\.adlc\/\/?repo/)
  })
  test('a marker file outside the worktree folder is named under that worktree\'s checkout', () => {
    const folder = '/repo/.worktrees/REQ-sf-036-module-registry/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry'
    const two = parseMarker(`${MARKER_036}\nFiles:\n  - specs/2026-12/sf/REQ-sf-036-module-registry/architecture.md\n  - .adlc/context/conventions.md`)
    const s = compactBrief(r, undefined, two, folder, '/repo/.adlc')
    expect(s.endsWith('\n    architecture.md\n  /repo/.worktrees/REQ-sf-036-module-registry/.adlc/context/conventions.md')).toBe(true)
  })

  // C3: Relay's real lengths, everything at its cap: 12 open findings, 12 tasks, three quoted notes, four marker files.
  const RELAY = '/Users/shamimfahad/code/Relay/.worktrees/REQ-sf-036-module-registry/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry'
  const full = {
    currentPhase: 4, currentPhaseGate: 'verify',
    taskStatus: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`TASK-${String(i + 1).padStart(2, '0')}`, 'complete'])),
    phases: { '4': {
      findings: Array.from({ length: 12 }, (_, i) => ({ id: `CORR-${String(i + 1).padStart(3, '0')}`, decision: 'fix' })),
      gates: ['fix the registry lookup so a missing module never throws at boot, then rerun', 'keep the old loader path for one release', 'approve once the suite is green'].map(note => ({ note })),
    } },
  } as never
  const r4 = buildReq('REQ-sf-036-module-registry', { currentPhase: 4, gateState: 'awaiting' }, true, 1_700_000_000_000, 0)
  const files4 = ['verification.md', 'review-log.md', 'architecture.md', 'tasks/TASK-12-registry-boot.md']
  const ask4 = parseMarker(`${MARKER_036}\nFiles:\n${files4.map(f => `  - specs/2026-12/sf/REQ-sf-036-module-registry/${f}`).join('\n')}`)
  test('a worktree folder at Relay\'s length, every list full: ≤1,200 characters and the re-read list whole', () => {
    const s = compactBrief(r4, full, ask4, RELAY, '/Users/shamimfahad/code/Relay/.adlc')
    expect(s.length).toBeLessThanOrEqual(1200)
    const reread = ['  $TOOLKIT_PATH/core/skills/review.md', '  $TOOLKIT_PATH/core/GATE-PROTOCOL.md', `  Folder: ${RELAY}`, '    pipeline-state.json', '    .awaiting-approval', ...files4.map(f => `    ${f}`)]
    expect(s.endsWith(`After compaction, re-read in full before acting:\n${reread.join('\n')}`)).toBe(true)
  })
  test('a vault folder at the same lengths prints as it did before the worktree change', () => {
    const s = compactBrief(r4, full, ask4, '/Users/shamimfahad/code/Relay/.adlc/specs/2026-12/sf/REQ-sf-036-module-registry', '/Users/shamimfahad/code/Relay/.adlc')
    expect(s).toBe(BRIEF_IN_VAULT.replace('{since}', new Date(1_700_000_000_000).toTimeString().slice(0, 5)))
  })
})

/** compactBrief's output for a vault folder, captured from 0.12.2's vault.ts (before C3); `{since}` is local time. */
const BRIEF_IN_VAULT = [
  'ADLC gate compaction. Resuming REQ-sf-036 (specs/2026-12/sf/REQ-sf-036-module-registry) at phase 4 review, gate verify, waiting since {since}. The vault is the record; the summary is not.',
  'Keep verbatim: the gate\'s options and MY READ; open finding ids (CORR-001, CORR-002, CORR-003, CORR-004, CORR-005, CORR-006, CORR-007, CORR-008, CORR-009, CORR-010, CORR-011, CORR-012); the task list and status (TASK-01 complete, TASK-02 complete, TASK-03 complete, TASK-04 complete, …); the user\'s own words from this phase\'s rounds.',
  'Drop: tool output, file contents, reviewer narratives — all on disk.',
  'After compaction, re-read in full before acting:',
  '  $TOOLKIT_PATH/core/skills/review.md',
  '  $TOOLKIT_PATH/core/GATE-PROTOCOL.md',
  '  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/pipeline-state.json',
  '  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/.awaiting-approval',
  '  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/verification.md',
  '  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/review-log.md',
  '  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/architecture.md',
  '  .adlc/specs/2026-12/sf/REQ-sf-036-module-registry/tasks/TASK-12-registry-boot.md',
].join('\n')
