// The mod's own contract: the shapes of its atoms, for declaration merging
// into the engine's PluginState. The hooks module imports the exported types.

/** P9: what one `session.measure` carried, as the band draws it. */
export type ProbeMeasure = {
  percent: number | null
  tokens: number | null
  window: number | null
  keys: string[]
  changed: string[]
}

/** P11: one `ui.fault` this plugin heard, every key as the engine gave it. */
export type ProbeFault = {
  surface: string
  component: string
  requestId: string
  element: string
  module: string
  phase: string
  reason: string
}

/** P12: a step's token usage, as the API reported it. */
export type ProbeUsage = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

/** P12: one loop (`main` or an agentId) as its `turn.step`s and `turn.complete`s left it. */
export type ProbeLoop = {
  id: string
  steps: number
  turnId: string
  index: number
  model: string
  messageCount: number
  /** The latest step's usage that had one. */
  usage: ProbeUsage | null
  /** Where that usage was read: the stream's stop chunk, or the step's result. */
  usageFrom: 'stop-chunk' | 'step-result' | null
  sawStop: boolean
  stopReason: string | null
  /** When this agent's first step came, against its `agent.spawn` resolving. */
  firstStep: 'main' | 'before-spawn-resolved' | 'after-spawn-resolved' | 'no-spawn-seen'
  firstAt: number
  lastAt: number
  stepsSinceComplete: number
  usageSinceComplete: boolean
  completes: number
  lastComplete: { reason: string; stepsBefore: number; usageBefore: boolean } | null
}

/** P13: the latest agent an `agent.spawn` resolved with an id. */
export type ProbeAgent = {
  agentId: string
  subagentType: string
  description: string
}

/** P15: the 5 Hz tail of an A2UI JSONL file, as its counters stood at the last change. */
export type ProbeTail = {
  path: string
  polls: number
  stats: number
  reads: number
  bytesRead: number
  lines: number
  changes: number
  noops: number
  errors: number
  lastError: string | null
  restarts: number
  pollMsMax: number
  pollMsTotal: number
  atomWrites: number
}

declare module 'claude-code' {
  interface PluginState {
    'flightdeck-engine-probes': {
      mode: string | null
      presses: string[]
      bandOffset: number
      viewedMarks: number
      p5Open: string | null
      p8Submits: string[]
      p8Inputs: string[]
      measure: ProbeMeasure | null
      p10Offset: number
      p10Scrolls: string[]
      p11Renders: number
      p11Faults: ProbeFault[]
      p12Loops: Record<string, ProbeLoop>
      p13Agent: ProbeAgent | null
      p13Log: string[]
      /** P15/P16: A2UI surfaces by surfaceId (the tail's processor state). */
      a2Surfaces: Record<string, unknown>
      p15Tail: ProbeTail | null
      p16Log: string[]
    }
  }
}
