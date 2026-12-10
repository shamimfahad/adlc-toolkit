// Engine behaviour probes for adlc-flightdeck design decisions.
//
// Minimal fixtures, one behaviour each, selected by the `mode` atom. The
// `/probe <id>` command sets the mode (p1..p10, or `off`), so every fixture can
// also be driven by hand in a live session for the probes the test kit
// cannot exercise (key routing, real placement, real dialogs).
import { atom, read, update } from 'claude-code'
import type { Hook, Register, RenderElement } from 'claude-code'

import type { ProbeFault, ProbeLoop, ProbeMeasure, ProbeTail, ProbeUsage } from '../types'
import { apply, isAllowedOn, newLines, resolveValue } from './a2ui'
import type { A2Component, A2State, A2Surface } from './a2ui'

const mode = atom({ plugin: 'flightdeck-engine-probes', key: 'mode' } as const, null)
const presses = atom({ plugin: 'flightdeck-engine-probes', key: 'presses' } as const, [])
const bandOffset = atom({ plugin: 'flightdeck-engine-probes', key: 'bandOffset' } as const, 0)
const viewedMarks = atom({ plugin: 'flightdeck-engine-probes', key: 'viewedMarks' } as const, 0)
const p5Open = atom({ plugin: 'flightdeck-engine-probes', key: 'p5Open' } as const, null)
const p8Submits = atom({ plugin: 'flightdeck-engine-probes', key: 'p8Submits' } as const, [])
const p8Inputs = atom({ plugin: 'flightdeck-engine-probes', key: 'p8Inputs' } as const, [])
const measure = atom({ plugin: 'flightdeck-engine-probes', key: 'measure' } as const, null)
const p10Offset = atom({ plugin: 'flightdeck-engine-probes', key: 'p10Offset' } as const, 0)
const p10Scrolls = atom({ plugin: 'flightdeck-engine-probes', key: 'p10Scrolls' } as const, [])
// P11: the band's render count, mirrored here from outside the render (P4),
// and every `ui.fault` this plugin heard.
const p11Renders = atom({ plugin: 'flightdeck-engine-probes', key: 'p11Renders' } as const, 0)
const p11Faults = atom({ plugin: 'flightdeck-engine-probes', key: 'p11Faults' } as const, [])
// P12: one row per loop (`main` or an agentId) from `turn.step`.
const p12Loops = atom({ plugin: 'flightdeck-engine-probes', key: 'p12Loops' } as const, {})
// P13: the latest spawned agent, and what each act and observer saw.
const p13Agent = atom({ plugin: 'flightdeck-engine-probes', key: 'p13Agent' } as const, null)
const p13Log = atom({ plugin: 'flightdeck-engine-probes', key: 'p13Log' } as const, [])
// P15/P16: the A2UI surfaces a 5 Hz tail of a JSONL file built, the tail's
// counters (mirrored only when a surface changed), and what each gate press sent.
const a2Surfaces = atom({ plugin: 'flightdeck-engine-probes', key: 'a2Surfaces' } as const, {})
const p15Tail = atom({ plugin: 'flightdeck-engine-probes', key: 'p15Tail' } as const, null)
const p16Log = atom({ plugin: 'flightdeck-engine-probes', key: 'p16Log' } as const, [])

// P2/P3: a band tree of TALL_ROWS rows, the decision row last.
const TALL_ROWS = 30
const P5_PANE = 'p5'

// P10: a body of P10_LINES lines in a Box P10_BODY rows tall, which the mod
// scrolls itself, with three option rows under it. Pinned = the options stay
// on screen while the body's lines move.
const P10_LINES = 30
const P10_BODY = 6
const P10_OPTIONS = [
  { key: 'opt-approve', hotkey: 'y', label: 'Approve' },
  { key: 'opt-revise', hotkey: 'r', label: 'Revise' },
  { key: 'opt-halt', hotkey: 'h', label: 'Halt' },
] as const

// P4: what the unawaited write settled to, drawn on the next render. A module
// variable on purpose: the probe is about a write the state host may refuse.
let p4Unawaited = 'pending'

const log = (list: readonly string[], item: string) => [...list, item].slice(-50)

// P11: counted in a module variable during the render (no state write there,
// P4), drawn from it, and mirrored to `p11Renders` by a clock timer. The band
// never reads `p11Renders`: a render that read the atom it bumps would redraw
// on its own write, and the render count would climb with the clock.
let p11RenderCount = 0
let p11MirrorPending = false
const P11_TICK = 'p11-tick'

// P12: spawn/step ordering, kept outside state so the hooks can compare at once.
const spawnResolved = new Set<string>()
const stepSeen = new Set<string>()
let spawnsPending = 0
const firstStepOrder = new Map<string, ProbeLoop['firstStep']>()
const p13Dispatched = new Set<string>()

const emptyLoop = (id: string, firstStep: ProbeLoop['firstStep'], reason: string): ProbeLoop => ({
  id,
  steps: 0,
  turnId: '',
  index: -1,
  model: '',
  messageCount: 0,
  usage: null,
  usageFrom: null,
  sawStop: false,
  stopReason: null,
  firstStep,
  firstAt: 0,
  lastAt: 0,
  stepsSinceComplete: 0,
  usageSinceComplete: false,
  completes: 1,
  lastComplete: { reason, stepsBefore: 0, usageBefore: false },
})

// P13: what the band's buttons send and dispatch.
const P13_SEND_TEXT = 'PROBE-P13: reply with the word pineapple and then continue'
const P13_DISPATCH = {
  subagentType: 'general-purpose',
  description: 'probe p13',
  prompt: 'Reply with the single word papaya.',
} as const

// P15: the tail. One `$.clock.every` poll: stat; when size or mtime moved,
// read the whole file (there is no offset read, and no watch) and apply the
// new complete lines. Counters live here; the atom is written only when a
// surface changed, so an unchanged poll costs no band render.
const P15_HZ_MS = 200
const P15_DEFAULT = 'docs/plans/probes/a2ui-live/p15-band.jsonl'
let p15Timer: { cancel: () => void } | null = null
const tail: ProbeTail = {
  path: P15_DEFAULT,
  polls: 0,
  stats: 0,
  reads: 0,
  bytesRead: 0,
  lines: 0,
  changes: 0,
  noops: 0,
  errors: 0,
  lastError: null,
  restarts: 0,
  pollMsMax: 0,
  pollMsTotal: 0,
  atomWrites: 0,
}
let tailOffset = 0
let tailSize = -1
let tailMtime = -1
let tailBusy = false
let tailState: A2State = {}
let bandRenders = 0
let watchEvents = 0

// P16: what a gate option sends, from today's hand-built button or from a
// GateOption the mapper drew. Both end in the same call.
const P16_TODAY = [
  { key: 'opt-a', hotkey: 'a', label: 'Approve', text: 'approve' },
  { key: 'opt-r', hotkey: 'r', label: 'Revise', text: 'revise' },
] as const

const short = (text: string, max = 120) => (text.length > max ? `${text.slice(0, max)}…` : text)
const fmtUsage = (u: ProbeUsage | null) =>
  u === null ? 'no usage' : `in ${u.input} out ${u.output} cr ${u.cacheRead} cw ${u.cacheWrite}`
const toUsage = (u: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number } | null | undefined): ProbeUsage | null =>
  u === null || u === undefined
    ? null
    : { input: u.input_tokens, output: u.output_tokens, cacheRead: u.cache_read_input_tokens, cacheWrite: u.cache_creation_input_tokens }
const isRecording = (current: string | null) => current === 'p12' || current === 'p13'

type Dollar = Parameters<Hook<'session.start'>>[0]
type Els = ReturnType<Dollar['ui']['resolve']>

/** One P15 poll. Never overlaps itself; never throws. */
async function pollTail($: Dollar) {
  if (tailBusy) return
  tailBusy = true
  const t0 = performance.now()
  tail.polls += 1
  try {
    tail.stats += 1
    const st = await $.fs.stat(tail.path).catch((error: unknown) => {
      tail.lastError = `stat: ${short(String(error), 80)}`
      return null
    })
    if (st === null) {
      // Mirrored on a failure too, so a live run shows why nothing moves.
      await update($, p15Tail, () => ({ ...tail }))
      return
    }
    if (st.size === tailSize && st.mtimeMs === tailMtime) return
    tailSize = st.size
    tailMtime = st.mtimeMs
    tail.reads += 1
    const text = await $.fs.read(tail.path)
    const body = typeof text === 'string' ? text : ''
    tail.bytesRead += body.length
    const got = newLines(body, tailOffset)
    if (got.restarted) {
      tail.restarts += 1
      tailState = {}
    }
    tailOffset = got.next
    let changed = false
    for (const line of got.lines) {
      tail.lines += 1
      let msg: unknown
      try {
        msg = JSON.parse(line)
      } catch {
        tail.errors += 1
        tail.lastError = `bad JSON: ${short(line, 40)}`
        continue
      }
      const r = apply(tailState, msg)
      if (r.error !== null) {
        tail.errors += 1
        tail.lastError = r.error
      }
      tailState = r.state
      if (r.changed) changed = true
      else tail.noops += 1
    }
    if (changed) {
      tail.changes += 1
      tail.atomWrites += 1
      await update($, a2Surfaces, () => tailState)
      await update($, p15Tail, () => ({ ...tail }))
    }
  } catch (error) {
    tail.errors += 1
    tail.lastError = short(String(error), 80)
  } finally {
    const ms = performance.now() - t0
    tail.pollMsTotal += ms
    tail.pollMsMax = Math.max(tail.pollMsMax, ms)
    tailBusy = false
  }
}

function startTail($: Dollar, path: string) {
  p15Timer?.cancel()
  Object.assign(tail, { path, polls: 0, stats: 0, reads: 0, bytesRead: 0, lines: 0, changes: 0, noops: 0, errors: 0, lastError: null, restarts: 0, pollMsMax: 0, pollMsTotal: 0, atomWrites: 0 })
  tailOffset = 0
  tailSize = -1
  tailMtime = -1
  tailState = {}
  bandRenders = 0
  p15Timer = $.clock.every(P15_HZ_MS, () => void pollTail($))
}

const str = (v: unknown) => (v === undefined || v === null ? '' : typeof v === 'string' ? v : JSON.stringify(v))

/**
 * The mapper (plan v1.17 §4 option A): an A2UI component to the surface's own
 * elements. Only the components P15/P16 need; anything else draws its name.
 * A component the surface may not hold (a GateOption on `aside:*`) is dropped
 * and counted, which is the renderer-side half of the ownership rule.
 */
function mapComponent($: Dollar, els: Els, s: A2Surface, id: string, dropped: string[], depth = 0): RenderElement | null {
  const { Box, Button, Text } = els
  const c: A2Component | undefined = s.components[id]
  if (c === undefined || depth > 8) return <Text key={`missing-${id}`}>…</Text>
  if (!isAllowedOn(s.id, c.component)) {
    dropped.push(`${c.component}#${id}`)
    return null
  }
  const v = (k: string) => resolveValue(c[k], s.data)
  const kids = (k: string) =>
    (Array.isArray(c[k]) ? (c[k] as string[]) : []).flatMap(ch => {
      const el = mapComponent($, els, s, ch, dropped, depth + 1)
      return el === null ? [] : [el]
    })

  switch (c.component) {
    case 'Band':
      return (
        <Box key={id} flexDirection="row" gap={2}>
          <Text key={`${id}-state`} bold>
            {str(v('state')).toUpperCase()}
          </Text>
          {kids('children')}
        </Box>
      )
    case 'StatusLine':
      return (
        <Text key={id}>
          {str(v('phase'))} · {str(v('agent'))} · {str(v('step'))}
        </Text>
      )
    case 'ContextMeter':
      return <Text key={id}>ctx {str(v('pct'))}%</Text>
    case 'GateCard':
      return (
        <Box key={id} flexDirection="column">
          <Text key={`${id}-head`} bold>
            GATE · {str(v('reqId'))} · {str(v('gate'))} · recommends {str(v('recommendation'))}
          </Text>
          {kids('evidence')}
          <Box key={`${id}-options`} flexDirection="row" gap={1}>
            {kids('options')}
          </Box>
        </Box>
      )
    case 'GateOption': {
      const action = c.action as { event?: { name?: string; userMessage?: unknown; context?: Record<string, unknown> } } | undefined
      const text = str(resolveValue(action?.event?.userMessage, s.data)) || str(action?.event?.context?.choice)
      const hotkey = typeof c.hotkey === 'string' && /^[a-z]$/.test(c.hotkey) ? c.hotkey : undefined
      return (
        <Button
          key={id}
          hotkey={hotkey}
          label={`${str(v('label'))}${c.recommended === true ? ' (recommended)' : ''}`}
          onPress={async () => {
            await update($, p16Log, list => log(list, `a2ui press ${id} -> submit ${JSON.stringify(text)} (event ${action?.event?.name ?? '-'})`))
            try {
              const r = await $.prompt.submit({ text, asUser: true })
              await update($, p16Log, list => log(list, `a2ui ${id} resolved ${short(JSON.stringify(r))}`))
            } catch (error) {
              await update($, p16Log, list => log(list, `a2ui ${id} rejected ${short(String(error))}`))
            }
          }}
        />
      )
    }
    case 'Callout':
      return (
        <Box key={id} flexDirection="column">
          <Text key={`${id}-t`}>
            [{str(v('tone'))}] {str(v('text'))}
          </Text>
          {kids('children')}
        </Box>
      )
    case 'FileLink':
      return <Text key={id}>→ {str(v('path'))}{v('line') === undefined ? '' : `:${str(v('line'))}`}</Text>
    default:
      return <Text key={id}>[{c.component}]</Text>
  }
}

function drawSurface($: Dollar, els: Els, s: A2Surface | undefined, dropped: string[]): RenderElement | null {
  const { Text } = els
  if (s === undefined) return <Text key="no-surface">(no surface yet)</Text>
  return mapComponent($, els, s, 'root', dropped)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'probe',
      description: 'Select an engine probe fixture (p1..p16, off)',
      argumentHint: '<p1..p16|readout|off> [path]',
    })

    return next(e)
  })

  on('command.run', { command: 'probe' }, async ($, e) => {
    const [first, ...rest] = (e.args ?? '').trim().split(/\s+/)
    const id = first || 'off'

    // P15/P16: the tail runs while one of them is selected, on the path given
    // after the id (`/probe p15 <path>`), else the live-captures default.
    if (id === 'p15' || id === 'p16-a2ui') {
      startTail($, rest.join(' ') || P15_DEFAULT)
    } else if (id === 'p15-watch') {
      // No timer: the engine's FileChanged drives each read (watched path is the default only).
      startTail($, P15_DEFAULT)
      p15Timer?.cancel()
      p15Timer = null
      watchEvents = 0
    } else if (id !== 'readout') {
      p15Timer?.cancel()
      p15Timer = null
    }

    // Live checks: show every atom in a pane the person asked for.
    if (id === 'readout') {
      const opened = await $.ui.open({ id: 'readout', title: 'Probe readout' })
      return { text: `readout pane: ${JSON.stringify(opened)}` }
    }

    await update($, mode, () => (id === 'off' ? null : id))
    await update($, bandOffset, () => 0)
    await update($, p10Offset, () => 0)

    if (id === 'p11' || id === 'p11-fault') {
      p11RenderCount = 0
      await update($, p11Renders, () => 0)
    }

    if (id === 'p5') {
      const opened = await $.ui.open({ id: P5_PANE, title: 'P5 placement probe' })
      await update($, p5Open, () => JSON.stringify(opened))
    }

    return { text: `probe mode: ${id}` }
  })

  // P9: what session.measure carries, snapshotted for the band to draw.
  on('session.measure', async ($, e, next) => {
    const context = e.context as Record<string, unknown>
    const snapshot: ProbeMeasure = {
      percent: typeof e.context.percent === 'number' ? e.context.percent : null,
      tokens: typeof e.context.tokens === 'number' ? e.context.tokens : null,
      window: typeof e.context.window === 'number' ? e.context.window : null,
      keys: Object.keys(context).sort(),
      changed: [...e.changed],
    }
    await update($, measure, () => snapshot)

    return next(e)
  })

  // Every hook below is a pure observer: the event goes to next(e) unchanged,
  // its answer comes back unchanged, and the recording never throws.

  // P11: every fault of a Client this plugin drew. The engine draws the site
  // again once this answers; the band then leaves the Client out there.
  on('ui.fault', async ($, e, next) => {
    try {
      const seen: ProbeFault = {
        surface: e.surface,
        component: e.component,
        requestId: e.requestId,
        element: e.element,
        module: e.module,
        phase: e.phase,
        reason: e.reason,
      }
      await update($, p11Faults, list => [...(list ?? []), seen].slice(-20))
    } catch {
      // an observer never fails the chain
    }

    return next(e)
  })

  // P12: one row per loop, from each model request's stream. Chunks pass on
  // as they come; the stop chunk's usage is noted on the way.
  on('turn.step', async function* ($, e, next) {
    let current: string | null = null
    try {
      current = await read($, mode)
    } catch {
      current = null
    }

    if (!isRecording(current)) {
      return yield* next(e)
    }

    const id = e.agentId ?? 'main'
    if (e.agentId !== undefined && !stepSeen.has(e.agentId)) {
      stepSeen.add(e.agentId)
      firstStepOrder.set(
        e.agentId,
        spawnResolved.has(e.agentId) ? 'after-spawn-resolved' : spawnsPending > 0 ? 'before-spawn-resolved' : 'no-spawn-seen',
      )
    }

    let stopUsage: ProbeUsage | null = null
    let sawStop = false
    // Read by hand rather than `for await`, so the stream's own return value
    // (the step's result) is what this hook returns, unchanged.
    const s = next(e)
    let item = await s.next()
    try {
      while (!item.done) {
        const c = item.value
        if (c.kind === 'stop') {
          sawStop = true
          stopUsage = toUsage(c.usage)
        }
        yield c
        item = await s.next()
      }
    } finally {
      if (!item.done) {
        await s.return(undefined as never)
      }
    }
    const result = item.value

    try {
      const at = await $.clock.now()
      const usage = stopUsage ?? toUsage(result?.usage)
      const usageFrom: ProbeLoop['usageFrom'] = stopUsage !== null ? 'stop-chunk' : usage !== null ? 'step-result' : null
      await update($, p12Loops, loops => {
        const prev = (loops ?? {})[id] as ProbeLoop | undefined
        const row: ProbeLoop = {
          id,
          steps: (prev?.steps ?? 0) + 1,
          turnId: e.turnId,
          index: e.index,
          model: e.model,
          messageCount: e.messageCount,
          usage: usage ?? prev?.usage ?? null,
          usageFrom: usage !== null ? usageFrom : (prev?.usageFrom ?? null),
          sawStop,
          stopReason: result?.stopReason ?? null,
          firstStep: e.agentId === undefined ? 'main' : (firstStepOrder.get(e.agentId) ?? 'no-spawn-seen'),
          firstAt: prev?.firstAt ?? at,
          lastAt: at,
          stepsSinceComplete: (prev?.stepsSinceComplete ?? 0) + 1,
          usageSinceComplete: (prev?.usageSinceComplete ?? false) || usage !== null,
          completes: prev?.completes ?? 0,
          lastComplete: prev?.lastComplete ?? null,
        }

        return { ...(loops ?? {}), [id]: row }
      })
    } catch {
      // an observer never fails the chain
    }

    return result
  })

  // P12 + P13: an agent about to start. Remembers the latest agentId (P13) and
  // whether its first step came before this spawn resolved (P12).
  on('agent.spawn', async ($, e, next) => {
    let current: string | null = null
    try {
      current = await read($, mode)
    } catch {
      current = null
    }

    if (!isRecording(current)) {
      return next(e)
    }

    spawnsPending += 1
    let answer: Awaited<ReturnType<typeof next>>
    try {
      answer = await next(e)
    } finally {
      spawnsPending -= 1
    }

    const id = answer.agentId
    const stepFirst = id !== undefined && stepSeen.has(id)
    if (id !== undefined) {
      spawnResolved.add(id)
      if (stepFirst) {
        firstStepOrder.set(id, 'before-spawn-resolved')
      }
    }

    try {
      if (id !== undefined) {
        await update($, p13Agent, () => ({ agentId: id, subagentType: e.subagentType, description: e.description }))
        if (stepFirst) {
          await update($, p12Loops, loops => {
            const prev = (loops ?? {})[id] as ProbeLoop | undefined
            return prev === undefined ? (loops ?? {}) : { ...(loops ?? {}), [id]: { ...prev, firstStep: 'before-spawn-resolved' } }
          })
        }
      }
      await update($, p13Log, list =>
        log(
          list,
          id === undefined
            ? `spawn answered without agentId: ${short(JSON.stringify(answer))}`
            : `spawn resolved ${id} (${e.subagentType}, "${short(e.description, 40)}"); its first step ${stepFirst ? 'ALREADY seen' : 'not yet seen'}`,
        ),
      )
    } catch {
      // an observer never fails the chain
    }

    return answer
  })

  // P12 + P13: a turn's end, main's or an agent's.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)

    try {
      const current = await read($, mode)
      if (isRecording(current)) {
        const id = e.agentId ?? 'main'
        await update($, p12Loops, loops => {
          const prev = (loops ?? {})[id] as ProbeLoop | undefined
          if (prev === undefined) {
            return { ...(loops ?? {}), [id]: emptyLoop(id, e.agentId === undefined ? 'main' : 'no-spawn-seen', e.reason) }
          }

          return {
            ...(loops ?? {}),
            [id]: {
              ...prev,
              completes: prev.completes + 1,
              lastComplete: { reason: e.reason, stepsBefore: prev.stepsSinceComplete, usageBefore: prev.usageSinceComplete },
              stepsSinceComplete: 0,
              usageSinceComplete: false,
            },
          }
        })
      }

      if (current === 'p13' && e.agentId !== undefined) {
        const agentId = e.agentId
        await update($, p13Log, list =>
          log(
            list,
            `complete ${agentId}${p13Dispatched.has(agentId) ? ' (dispatched by d)' : ''} reason=${e.reason} answer=${JSON.stringify(short(e.answer, 80))}`,
          ),
        )
      }
    } catch {
      // an observer never fails the chain
    }

    return done
  })

  // P15 (watch): instead of polling, ask the engine to watch the tail's file.
  // A SessionStart answer may carry `watchPaths`; the engine then raises
  // `classic.FileChanged` for them, which reaches this module. Always added
  // (it is read only at session start), acted on only in `p15-watch`.
  on('classic.SessionStart', async ($, e, next) => {
    const answer = await next(e)
    try {
      const path = `${e.cwd}/${P15_DEFAULT}`
      return { ...(answer ?? {}), watchPaths: [...((answer as { watchPaths?: string[] } | undefined)?.watchPaths ?? []), path] }
    } catch {
      return answer
    }
  })

  on('classic.FileChanged', async ($, e, next) => {
    try {
      const current = await read($, mode)
      if (current === 'p15-watch' && e.file_path.endsWith(P15_DEFAULT)) {
        watchEvents += 1
        await pollTail($)
      }
    } catch {
      // an observer never fails the chain
    }
    return next(e)
  })

  // P16: every prompt submit while a p16 fixture is up: its origin, so a
  // live run shows whether the mod's own gate press reaches its own hooks.
  on('prompt.submit', async ($, e, next) => {
    try {
      const current = await read($, mode)
      if (current === 'p16-today' || current === 'p16-a2ui') {
        const origin = e.origin.kind === 'plugin' ? `plugin:${e.origin.name}` : e.origin.kind
        await update($, p16Log, list => log(list, `prompt.submit seen text=${JSON.stringify(short(e.text, 40))} origin=${origin}`))
      }
    } catch {
      // an observer never fails the chain
    }

    return next(e)
  })

  // P13: every message leaving for another agent, the band's `m` included.
  on('session.send', async ($, e, next) => {
    let current: string | null = null
    try {
      current = await read($, mode)
    } catch {
      current = null
    }

    if (current !== 'p13') {
      return next(e)
    }

    const head = `session.send to=${e.to} origin=${e.origin.kind === 'plugin' ? `plugin:${e.origin.name}` : e.origin.kind} from=${e.agentId ?? 'main'} text=${JSON.stringify(short(e.text, 50))}`
    try {
      await update($, p13Log, list => log(list, `${head} (seen)`))
    } catch {
      // an observer never fails the chain
    }
    const answer = await next(e)
    try {
      await update($, p13Log, list => log(list, `session.send to=${e.to} -> ${JSON.stringify(answer)}`))
    } catch {
      // an observer never fails the chain
    }

    return answer
  })

  // P13: the receiving side. Fires inside the receiver's turn (type docs), so
  // the receiver's step count here tells mid-run delivery from idle delivery.
  on('session.receive', async ($, e, next) => {
    try {
      const current = await read($, mode)
      if (current === 'p13') {
        const id = e.agentId ?? 'main'
        const loops = (await read($, p12Loops)) ?? {}
        const row = (loops as Record<string, ProbeLoop>)[id]
        const at = await $.clock.now()
        await update($, p13Log, list =>
          log(
            list,
            `session.receive for=${id} origin=${e.origin.kind} text=${JSON.stringify(short(e.text, 50))} · that loop then: steps ${row?.steps ?? 0}, completes ${row?.completes ?? 0}, last step ${row ? `${at - row.lastAt}ms ago` : 'none'}`,
          ),
        )
      }
    } catch {
      // an observer never fails the chain
    }

    return next(e)
  })

  // P2: the band owns its own scroll while mode is p2. P10: every scroll that
  // reaches the band is logged, and moves the body's own offset, not the band.
  on('ui.scroll', { component: 'AbovePrompt' }, async ($, e, next) => {
    const current = await read($, mode)

    if (current === 'p10') {
      const seen = `by=${e.by} body=${e.bodyRows} content=${e.contentRows} origin=${e.origin.kind} pointer=${e.pointer === undefined ? '-' : JSON.stringify(e.pointer)}`
      await update($, p10Scrolls, list => log(list, seen))
      await update($, p10Offset, n => Math.min(P10_LINES - P10_BODY, Math.max(0, (n ?? 0) + e.by)))

      return {}
    }

    if (current !== 'p2') {
      return next(e)
    }

    const last = Math.max(0, TALL_ROWS - e.bodyRows)
    await update($, bandOffset, n => Math.min(last, Math.max(0, (n ?? 0) + e.by)))

    return {}
  })

  // P6: a first band hook that wraps whatever the rest of the chain draws.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const current = await read($, mode)

    if (current !== 'p6' && current !== 'p6-pass') {
      return next(e)
    }

    const { Box, Text } = $.ui.resolve(e)
    const beneath = await next(e)

    return (
      <Box flexDirection="column">
        <Text>probes-outer</Text>
        {beneath}
      </Box>
    )
  })

  // The main band fixture.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const current = await read($, mode)

    if (current === null || e.props.hasSurvey) {
      return next(e)
    }

    const { Box, Button, Text } = $.ui.resolve(e)
    // Each press is recorded and announced, so a live check can see what fired.
    const press = (name: string) => async () => {
      await update($, presses, list => log(list, name))
      void $.ui.toast(`probe pressed: ${name}`)
    }

    if (current === 'p1') {
      return (
        <Box flexDirection="row" gap={1}>
          <Button key="digit" hotkey="1" plain label="Digit one" onPress={press('digit')} />
          <Button key="letter" hotkey="a" plain label="Letter a" onPress={press('letter')} />
        </Box>
      )
    }

    if (current === 'p2' || current === 'p3') {
      const rows = Array.from({ length: TALL_ROWS - 1 }, (_, i) => `row ${i}`)
      const decision = (
        <Box key="decision" flexDirection="row" gap={1}>
          <Button key="decide-y" hotkey="y" label="Approve" onPress={press('decide-y')} />
          <Button key="decide-9" hotkey="9" label="Nine" onPress={press('decide-9')} />
        </Box>
      )

      if (current === 'p3') {
        // Engine-owned window: the whole tree, decision row last.
        return (
          <Box flexDirection="column">
            {rows.map(text => (
              <Text>{text}</Text>
            ))}
            {decision}
          </Box>
        )
      }

      // P2: the mod's own window of scroll.bodyRows rows from its own offset.
      const offset = await read($, bandOffset)
      const height = Math.max(1, e.props.scroll.bodyRows)
      const all = [...rows.map(text => <Text>{text}</Text>), decision]

      return (
        <Box flexDirection="column">
          <Text dimColor>
            window {offset}..{offset + height - 1} of {TALL_ROWS} (engine offset{' '}
            {e.props.scroll.offset}, maxRows {e.props.maxRows})
          </Text>
          {all.slice(offset, offset + height)}
        </Box>
      )
    }

    if (current === 'p10') {
      // A fixed-height body that draws its own slice, then the options.
      const offset = await read($, p10Offset)
      const scrolls = await read($, p10Scrolls)
      const lines = Array.from({ length: P10_LINES }, (_, i) => `line ${String(i + 1).padStart(2, '0')}`)

      return (
        <Box flexDirection="column">
          <Text dimColor>
            p10 body {offset + 1}..{offset + P10_BODY} of {P10_LINES} · scrolls seen {scrolls.length} · engine offset{' '}
            {e.props.scroll.offset} · maxRows {e.props.maxRows}
          </Text>
          <Box key="p10-body" flexDirection="column" height={P10_BODY} overflow="hidden">
            {lines.slice(offset, offset + P10_BODY).map(text => (
              <Text>{text}</Text>
            ))}
          </Box>
          {P10_OPTIONS.map(option => (
            <Box key={`row-${option.key}`} flexDirection="row">
              <Button key={option.key} hotkey={option.hotkey} label={option.label} onPress={press(option.key)} />
            </Box>
          ))}
        </Box>
      )
    }

    if (current === 'p4-timer') {
      // The write deferred to a clock timer the render schedules.
      void $.clock.after(0, () => {
        void update($, viewedMarks, n => (n ?? 0) + 1).then(
          () => {
            p4Unawaited = 'timer write resolved'
          },
          error => {
            p4Unawaited = `timer write rejected: ${String(error)}`
          },
        )
      })

      return <Text>p4-timer render drew; previous: {p4Unawaited}</Text>
    }

    if (current === 'p4' || current === 'p4-await') {
      let refusal = 'none'

      if (current === 'p4') {
        // Starts inside the render, settles after it.
        const previous = p4Unawaited
        p4Unawaited = 'pending'
        void update($, viewedMarks, n => (n ?? 0) + 1).then(
          () => {
            p4Unawaited = 'resolved'
          },
          error => {
            p4Unawaited = `rejected: ${String(error)}`
          },
        )

        return <Text>p4 render drew; previous unawaited write: {previous}</Text>
      } else {
        try {
          await update($, viewedMarks, n => (n ?? 0) + 1)
        } catch (error) {
          refusal = String(error)
        }
      }

      return <Text>p4 render drew; awaited refusal: {refusal}</Text>
    }

    if (current === 'p6') {
      return <Text>probes-inner</Text>
    }

    if (current === 'p6-pass') {
      return next(e)
    }

    if (current === 'p7') {
      return (
        <Box flexDirection="row" gap={1}>
          <Button
            key="submit"
            label="Approve via submit"
            onPress={async () => {
              await update($, presses, list => log(list, 'submit:start'))
              try {
                const result = await $.prompt.submit({ text: 'probe-approve', asUser: true })
                await update($, presses, list => log(list, `submit:resolved ${JSON.stringify(result)}`))
                void $.ui.toast(`probe submit resolved: ${JSON.stringify(result)}`)
              } catch (error) {
                await update($, presses, list => log(list, `submit:rejected ${String(error)}`))
              }
            }}
          />
        </Box>
      )
    }

    if (current === 'p8') {
      const { Input } = $.ui.resolve(e)

      return (
        <Input
          key="explain"
          rows={3}
          label="Explain back"
          onInput={(value: string) => update($, p8Inputs, list => log(list, value))}
          onSubmit={async (value: string) => {
            await update($, p8Submits, list => log(list, `${e.surface}:${JSON.stringify(value)}`))
            void $.ui.toast(`probe submitted: ${JSON.stringify(value)}`)
          }}
        />
      )
    }

    if (current === 'p9') {
      const snap = await read($, measure)

      return (
        <Text>
          ctx {snap === null ? 'no-measure' : snap.percent === null ? 'percent-null' : `${snap.percent}%`}
        </Text>
      )
    }

    if (current === 'p11' || current === 'p11-fault') {
      // Counted here, drawn from the module variable, mirrored to the atom by a
      // timer (P4: a write from the render itself is refused).
      p11RenderCount += 1
      const renders = p11RenderCount
      if (!p11MirrorPending) {
        p11MirrorPending = true
        void Promise.resolve(
          $.clock.after(0, () => {
            p11MirrorPending = false
            void update($, p11Renders, () => p11RenderCount).catch(() => undefined)
          }),
        ).catch(() => {
          p11MirrorPending = false
        })
      }

      const els = $.ui.resolve(e)
      const faults = ((await read($, p11Faults)) ?? []) as ProbeFault[]
      const hasClient = 'Client' in els
      const isFaulted = faults.some(f => f.surface === e.surface && f.element === P11_TICK)
      const last = faults.at(-1)

      return (
        <Box flexDirection="row" gap={2}>
          {'Client' in els && !isFaulted ? (
            <els.Client
              key={P11_TICK}
              module="./tick.tsx"
              props={{ label: 'p11', failAt: current === 'p11-fault' ? 2 : null }}
            />
          ) : (
            <Text key="p11-no-client">no Client ({hasClient ? 'faulted here' : `none on ${e.surface}`})</Text>
          )}
          <Text key="p11-renders">band renders {renders}</Text>
          <Text key="p11-table">
            {e.surface}: Client in table {'Client' in els ? 'yes' : 'no'}
          </Text>
          <Text key="p11-faults">
            faults {faults.length}
            {last === undefined ? '' : ` · last ${last.surface}/${last.phase}: ${short(last.reason, 60)}`}
          </Text>
        </Box>
      )
    }

    if (current === 'p12') {
      const loops = ((await read($, p12Loops)) ?? {}) as Record<string, ProbeLoop>
      const rows = Object.values(loops)

      return (
        <Box flexDirection="column">
          <Text dimColor>
            p12 loops {rows.length}
            {rows.length === 0 ? ' · waiting for a model request' : ''}
          </Text>
          {rows.map(r => (
            <Text key={`p12-${r.id}`}>
              {r.id} · steps {r.steps} · {fmtUsage(r.usage)} ({r.usageFrom ?? '-'}) · first step {r.firstStep} · completes {r.completes}
              {r.lastComplete === null ? '' : ` (usage before end: ${r.lastComplete.usageBefore ? 'yes' : 'no'})`}
            </Text>
          ))}
        </Box>
      )
    }

    if (current === 'p15' || current === 'p15-watch') {
      // Counted in a module variable and drawn from it (P4: no write in a render).
      bandRenders += 1
      const surfaces = ((await read($, a2Surfaces)) ?? {}) as A2State
      const dropped: string[] = []
      const avg = tail.polls === 0 ? 0 : tail.pollMsTotal / tail.polls
      return (
        <Box flexDirection="column">
          {drawSurface($, $.ui.resolve(e), surfaces.band, dropped)}
          <Text key="p15-stats" dimColor>
            {current === 'p15-watch' ? `watch events ${watchEvents} · ` : ''}p15 renders {bandRenders} · polls {tail.polls} reads {tail.reads} ({Math.round(tail.bytesRead / 1024)} KiB) · lines {tail.lines} changes{' '}
            {tail.changes} noops {tail.noops} · poll avg {avg.toFixed(2)}ms max {tail.pollMsMax.toFixed(1)}ms · errors {tail.errors}
            {tail.lastError === null ? '' : ` (${short(tail.lastError, 60)})`}
          </Text>
        </Box>
      )
    }

    if (current === 'p16-today') {
      // Today's gate buttons, as the mod builds them: a letter hotkey and a
      // closure that submits the reply as the user's own words.
      const lines = (((await read($, p16Log)) ?? []) as string[]).slice(-6)
      return (
        <Box flexDirection="column">
          <Text key="p16-head" bold>
            GATE · REQ-003 · review · recommends approve (today's buttons)
          </Text>
          <Box key="p16-options" flexDirection="row" gap={1}>
            {P16_TODAY.map(o => (
              <Button
                key={o.key}
                hotkey={o.hotkey}
                label={o.label}
                onPress={async () => {
                  await update($, p16Log, list => log(list, `today press ${o.key} -> submit ${JSON.stringify(o.text)}`))
                  try {
                    const r = await $.prompt.submit({ text: o.text, asUser: true })
                    await update($, p16Log, list => log(list, `today ${o.key} resolved ${short(JSON.stringify(r))}`))
                  } catch (error) {
                    await update($, p16Log, list => log(list, `today ${o.key} rejected ${short(String(error))}`))
                  }
                }}
              />
            ))}
          </Box>
          {lines.map(line => (
            <Text>{line}</Text>
          ))}
        </Box>
      )
    }

    if (current === 'p16-a2ui') {
      // The same gate, drawn from A2UI surfaces the tail built: gate:REQ-003
      // (hook-owned) and aside:REQ-003 (model-owned, checked for ownership).
      const surfaces = ((await read($, a2Surfaces)) ?? {}) as A2State
      const els = $.ui.resolve(e)
      const dropped: string[] = []
      const gate = drawSurface($, els, surfaces['gate:REQ-003'], dropped)
      const aside = surfaces['aside:REQ-003'] === undefined ? null : drawSurface($, els, surfaces['aside:REQ-003'], dropped)
      const lines = (((await read($, p16Log)) ?? []) as string[]).slice(-6)
      return (
        <Box flexDirection="column">
          {gate}
          {aside}
          <Text key="p16-dropped" dimColor>
            p16 dropped by ownership: {dropped.length === 0 ? 'none' : dropped.join(', ')} · tail errors {tail.errors}
          </Text>
          {lines.map(line => (
            <Text>{line}</Text>
          ))}
        </Box>
      )
    }

    if (current === 'p13') {
      const target = await read($, p13Agent)
      const lines = (((await read($, p13Log)) ?? []) as string[]).slice(-8)
      const main = e.props.isWorking ? 'working' : 'idle'
      const note = (line: string) => update($, p13Log, list => log(list, line)).catch(() => undefined)

      const send = async () => {
        const latest = await read($, p13Agent)
        const agentId = latest?.agentId
        if (agentId === undefined) {
          await note(`m: no agent yet (main ${main} at render)`)
          return
        }
        await note(`m: send to ${agentId} (main ${main} at render)`)
        try {
          const result = await $.session.send({ to: { agentId }, text: P13_SEND_TEXT })
          await note(`m: resolved ${JSON.stringify(result)}`)
          void $.ui.toast(`probe p13 send: ${JSON.stringify(result)}`)
        } catch (error) {
          await note(`m: rejected ${short(String(error))}`)
        }
      }

      const dispatch = async () => {
        await note(`d: spawn (main ${main} at render)`)
        try {
          const result = await $.agent.spawn({ ...P13_DISPATCH })
          if (result.agentId !== undefined) {
            p13Dispatched.add(result.agentId)
          }
          await note(
            result.deny !== undefined ? `d: deny ${short(result.deny)}` : `d: agentId ${String(result.agentId)} model ${String(result.model)}`,
          )
          void $.ui.toast(`probe p13 dispatch: ${JSON.stringify(result)}`)
        } catch (error) {
          await note(`d: rejected ${short(String(error))}`)
        }
      }

      return (
        <Box flexDirection="column">
          <Text dimColor>
            p13 target {target?.agentId ?? 'none yet'} · main {main}
          </Text>
          <Box flexDirection="row" gap={1}>
            <Button key="p13-send" hotkey="m" label="Message latest agent" onPress={send} />
            <Button key="p13-dispatch" hotkey="d" label="Dispatch papaya agent" onPress={dispatch} />
          </Box>
          {lines.map(line => (
            <Text>{line}</Text>
          ))}
        </Box>
      )
    }

    return next(e)
  })

  // Readout: a Pane instance the tests mount to read the atoms (the test's
  // engine `$` has no state noun). Drawn as one Text per atom, `key=json`.
  on('ui.render', { component: 'Pane', requestId: 'readout' }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const values: [string, unknown][] = [
      ['mode', await read($, mode)],
      ['presses', await read($, presses)],
      ['bandOffset', await read($, bandOffset)],
      ['viewedMarks', await read($, viewedMarks)],
      ['p5Open', await read($, p5Open)],
      ['p8Submits', await read($, p8Submits)],
      ['p8Inputs', await read($, p8Inputs)],
      ['measure', await read($, measure)],
      ['p10Offset', await read($, p10Offset)],
      ['p10Scrolls', await read($, p10Scrolls)],
      ['p11Renders', await read($, p11Renders)],
      ['p11Faults', await read($, p11Faults)],
      ['p12Loops', await read($, p12Loops)],
      ['p13Agent', await read($, p13Agent)],
      ['p13Log', await read($, p13Log)],
      ['a2Surfaces', await read($, a2Surfaces)],
      ['p15Tail', await read($, p15Tail)],
      ['p16Log', await read($, p16Log)],
    ]

    return (
      <Box flexDirection="column">
        {values.map(([name, value]) => (
          <Text>
            {name}={JSON.stringify(value ?? null)}
          </Text>
        ))}
      </Box>
    )
  })

  // P5: the pane reports its placement; a guard closes it when docked.
  on('ui.render', { component: 'Pane', requestId: P5_PANE }, async ($, e) => {
    const { Text } = $.ui.resolve(e)

    if (e.props.placement === 'dock') {
      void $.ui.close({ id: P5_PANE })
      void $.ui.toast(
        `probe p5: placement=dock (fullscreen=${String(e.viewport?.isFullscreen)}, cols=${String(e.viewport?.columns)}) -> closed`,
      )
    }

    return (
      <Text>
        p5 placement={e.props.placement} fullscreen={String(e.viewport?.isFullscreen)} cols=
        {String(e.viewport?.columns)}
      </Text>
    )
  })
}
