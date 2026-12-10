import type { On } from 'claude-code'
import { describe, expect, mock, test, type TestBody } from 'claude-code/testing'

import type { FlightBandInput, FlightBandState } from '../types'
import { bandState } from '../hooks/model'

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
