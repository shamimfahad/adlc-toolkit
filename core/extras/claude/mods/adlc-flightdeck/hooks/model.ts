// Pure helpers: no `$`, no state. Everything here is unit-tested.
import type { FlightBandInput, FlightBandState, FlightFuel, FlightHit, FlightKind, FlightPhase, FlightReq, FlightSettings } from '../types'
import type { VaultPhase } from './vault'

export const REQ_PHASES = ['spec', 'architect', 'implement', 'review', 'ship']
export const BUG_PHASES = ['report', 'plan', 'fix', 'verify', 'ship']

const GATE_TO_PHASE: Record<string, number> = {
  spec: 1, report: 1, architect: 2, plan: 2, implement: 3, fix: 3, review: 4, verify: 4, ship: 5,
}

/** A work item id as a skill mints it: REQ-042, REQ-sf-033, BUG-7.
 *  The prefix (req.prefix) starts with a letter so a slug that starts with
 *  a digit never reads as one. Not preceded by a word char or a hyphen, so
 *  L-REQ-035-1 (a lesson) never yields REQ-035. */
export const ID_SRC = '(?:REQ|BUG)-(?:[a-z][a-z0-9]{0,7}-)?\\d+'
export const ID = new RegExp(`(?<![\\w-])(${ID_SRC})`)
export const idOf = (s: string) => ID.exec(s)?.[1] ?? null
const FOLDER = new RegExp(`^(${ID_SRC})-?(.*)$`)

export type PipelineState = {
  /** `task` for the slim pipeline (`/task`); `bugfix` or absent otherwise. */
  kind?: string
  currentPhase?: number
  currentPhaseGate?: string
  gateState?: string
  completedPhases?: number[]
  taskStatus?: Record<string, string>
  prState?: string
  aborted?: boolean
  /** `shipped` once the ship gate is approved: the run is over, the item is history. `shippedAt` says when. */
  status?: string
  shippedAt?: string
  createdAt?: string
  branch?: string
  workPath?: string
  /** `branch` or `worktree` (config `workflow.isolation`, recorded at architect). */
  isolation?: string
  /** The REQ's own worktree, in worktree mode: the scan takes a worktree's copy of the folder only when this (or `workPath`) names it. */
  worktree?: string
  notes?: string[]
  /** 1.10: per-phase sessions, agents, gate rounds and findings decisions, written by the trail hook and the skills. */
  phases?: Record<string, VaultPhase>
}

export const isLanded = (status: string) => /^(complete|done)/.test(status)

/** The REQ/BUG folder name → `{ id, title, kind }`. `REQ-042-payment-retries` → id `REQ-042`; `REQ-sf-033-gate-turn` → `REQ-sf-033`. */
export function splitFolder(name: string): { id: string; title: string; kind: 'req' | 'bug' } {
  const m = FOLDER.exec(name)
  if (!m) return { id: name, title: '', kind: 'req' }
  return { id: m[1] ?? name, title: (m[2] ?? '').replace(/-/g, ' '), kind: (m[1] ?? '').slice(0, 3) === 'BUG' ? 'bug' : 'req' }
}

/** Builds the phase rail from pipeline-state.json. A cleared gate means the next phase is live. */
export function buildReq(
  folder: string,
  st: PipelineState,
  waiting: boolean,
  waitingSince: number | null,
  touchedAt: number,
  phaseSince = touchedAt,
): FlightReq {
  const { id, title, kind } = splitFolder(folder)
  const names = kind === 'bug' ? BUG_PHASES : REQ_PHASES
  const current = st.currentPhase ?? (st.currentPhaseGate ? GATE_TO_PHASE[st.currentPhaseGate] : undefined) ?? 1
  const cleared = st.gateState === 'cleared'
  const done = new Set((st.completedPhases ?? []).filter(n => n > 0))
  const phases: FlightPhase[] = names.map((name, i) => {
    const n = i + 1
    let state: FlightPhase['state'] = 'todo'
    // A skill may list the current phase as completed while its gate is still open: the marker wins.
    if (n < current || (n === current && cleared) || (done.has(n) && !(n === current && waiting))) state = 'done'
    else if (n === current) state = waiting ? 'gate' : 'now'
    if (cleared && n === current + 1) state = waiting ? 'gate' : 'now'
    return { n, name, state }
  })
  const live = phases.find(p => p.state === 'now' || p.state === 'gate')
  const tasks = Object.entries(st.taskStatus ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([tid, status]) => ({ id: tid, status }))
  return {
    id, title, kind,
    phase: live?.n ?? current,
    phaseName: live?.name ?? names[current - 1] ?? `phase ${current}`,
    phases, phaseSince, waiting, waitingSince, tasks, touchedAt,
  }
}

/** A kind's last phase, where its ship gate is: `/task`'s two gates are plan (1) and ship (3). */
const lastPhaseOf = (st: PipelineState) => (st.kind === 'task' ? 3 : REQ_PHASES.length)
/** The ship gate cleared. An older toolkit wrote only this at `approve` and then waited for `merged`, which no longer comes. */
const shipCleared = (st: PipelineState) =>
  st.gateState === 'cleared' && (st.currentPhase ?? 0) >= lastPhaseOf(st) && (st.currentPhaseGate ?? 'ship') === 'ship'
/** The run ended at ship approve: `status` says so, or an older toolkit's cleared ship gate does. */
export const isShipped = (st: PipelineState) => st.status === 'shipped' || shipCleared(st)
/**
 * Still running: not shipped (`status`, written at ship approve; or an older toolkit's cleared ship gate), not merged
 * (`prState`), not aborted. `atGate`: its marker is on disk, which wins over a `gateState` that lags it.
 */
export function isActive(st: PipelineState, atGate = false): boolean {
  if (!atGate && shipCleared(st)) return false
  return st.status !== 'shipped' && st.prState !== 'merged' && st.aborted !== true && st.currentPhase !== undefined
}

/** First REQ/BUG id and first TASK id mentioned in a dispatch prompt. */
export function parseDispatch(text: string): { req: string | null; task: string | null } {
  const req = idOf(text)
  const task = /\b(TASK-\d+)/.exec(text)?.[1] ?? null
  return { req, task }
}

const base = (p: string) => p.replace(/\\/g, '/').split('/').filter(Boolean).pop() ?? p
export const clip = (s: string, n: number) => (n <= 0 ? '' : s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s)
/** A path cut from the left, so the file name survives. */
export const clipLeft = (s: string, n: number) => (n <= 0 ? '' : s.length > n ? `…${s.slice(s.length - n + 1)}` : s)

/**
 * Word-wraps `text` to `w` columns. The gate page pre-wraps every line with it so each drawn row is one
 * `<Text wrap="truncate-end">` and the page's height is known by construction (D8: the engine has no measuring API).
 */
export function wrapTo(text: string, w: number): string[] {
  const out: string[] = []
  const width = Math.max(1, w)
  let cur = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    let rest = word
    while (rest.length > width) { if (cur) { out.push(cur); cur = '' } out.push(rest.slice(0, width)); rest = rest.slice(width) }
    if (!rest) continue
    if (!cur) cur = rest
    else if (cur.length + 1 + rest.length <= width) cur += ` ${rest}`
    else { out.push(cur); cur = rest }
  }
  if (cur) out.push(cur)
  return out
}

// ---------- markdown tables ----------
// Here, not in evidence.ts: evidence.ts imports this module, so the debrief parser could not import it back.

export type Table = { header: string[]; rows: string[][] }

const tableCell = (s: string) => s.trim().replace(/\\\|/g, '|').replace(/^`(.*)`$/, '$1').trim()

/**
 * The first pipe table in `md` (leading and trailing pipes required), every row's cells unquoted; `\|` is a
 * pipe inside a cell. The header is lower-cased for lookups unless `keepCase` (the story draws it as written).
 */
export function parseTable(md: string | null, keepCase = false): Table | null {
  if (!md) return null
  const lines = md.split('\n').map(l => l.trim()).filter(l => /^\|.*\|$/.test(l))
  if (lines.length < 2) return null
  const split = (l: string) => l.slice(1, -1).split(/(?<!\\)\|/).map(tableCell)
  const header = split(lines[0] ?? '').map(h => (keepCase ? h : h.toLowerCase()))
  const body = lines.slice(1).filter(l => !/^\|[\s:|-]+\|$/.test(l))
  return { header, rows: body.map(split) }
}

/** What a tool call is, for colour on the timeline. */
export function kindOf(tool: string): FlightKind {
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) return 'write'
  if (/^(Bash|PowerShell)$/.test(tool)) return 'run'
  if (/^(Agent|Task)$/.test(tool)) return 'agent'
  return 'read'
}

/**
 * What an agent is doing, short: `Edit RetryPolicy.cs`, `Run the payment tests`. A shell call
 * reads as its own plain-words `description`; without one, as `$ dotnet test`.
 */
export function describeTool(tool: string, args: Record<string, unknown>): string {
  const s = (k: string) => (typeof args[k] === 'string' ? (args[k] as string) : '')
  switch (tool) {
    case 'Read': case 'Write': case 'Edit': case 'MultiEdit': case 'NotebookEdit':
      return `${tool} ${base(s('file_path') || s('notebook_path'))}`
    case 'Bash': case 'PowerShell':
      return s('description').replace(/\s+/g, ' ').trim() || `$ ${s('command').replace(/\s+/g, ' ').trim()}`
    case 'Grep': return `Grep ${s('pattern')}`
    case 'Glob': return `Glob ${s('pattern')}`
    case 'Agent': case 'Task': return `→ ${s('description') || s('subagent_type')}`
    case 'Skill': return `/${s('skill') || s('command')}`
    case 'AskUserQuestion': return 'asking you'
    default: return tool.replace(/^mcp__[^_]+__/, '')
  }
}

// ---------- the tower: lanes on one shared time axis ----------

const BARS = '▁▂▃▄▅▆▇█'
const RANK: Record<FlightKind, number> = { write: 3, run: 2, agent: 1, read: 0 }

/** One column of a lane's timeline. `void` is before the lane took off or after it landed. */
export type Cell =
  | { kind: 'void' }
  | { kind: 'idle' }
  | { kind: FlightKind; level: number; err: boolean }

/**
 * Buckets a lane's tool calls into `width` columns covering the last `spanMs` up to `now`.
 * Height is calls per column against `scale` (shared across lanes, so lanes compare);
 * colour is the weightiest kind in the column (write > run > agent > read); a failed
 * call marks the column.
 */
export function timeline(
  trail: FlightHit[], startedAt: number, endedAt: number | null, now: number,
  width: number, spanMs: number, scale: number,
): Cell[] {
  const step = spanMs / width
  const from = now - spanMs
  const cols: { n: number; k: FlightKind | null; err: boolean }[] = Array.from({ length: width }, () => ({ n: 0, k: null, err: false }))
  for (const h of trail) {
    const i = Math.floor((h.t - from) / step)
    const c = cols[i]
    if (!c) continue
    c.n += 1
    if (c.k === null || RANK[h.k] > RANK[c.k]) c.k = h.k
    c.err ||= h.err
  }
  return cols.map((c, i) => {
    const t0 = from + i * step
    const t1 = t0 + step
    if (t1 <= startedAt || (endedAt !== null && t0 > endedAt)) return { kind: 'void' }
    if (c.n === 0 || c.k === null) return { kind: 'idle' }
    return { kind: c.k, level: Math.min(7, Math.max(0, Math.ceil((c.n / Math.max(1, scale)) * 8) - 1)), err: c.err }
  })
}

/** The busiest column across lanes, so every lane is drawn on one scale. */
export function sharedScale(trails: FlightHit[][], now: number, width: number, spanMs: number): number {
  const step = spanMs / width
  let max = 1
  for (const trail of trails) {
    const counts = new Map<number, number>()
    for (const h of trail) {
      const i = Math.floor((h.t - (now - spanMs)) / step)
      if (i >= 0 && i < width) counts.set(i, (counts.get(i) ?? 0) + 1)
    }
    for (const n of counts.values()) max = Math.max(max, n)
  }
  return max
}

export const cellGlyph = (c: Cell) =>
  c.kind === 'void' ? ' ' : c.kind === 'idle' ? '·' : c.err ? '✗' : BARS[c.level] ?? '▁'

/** Runs of cells that share a colour key, so a lane draws as a handful of Text spans. */
export function runs(cells: Cell[]): { key: string; text: string }[] {
  const out: { key: string; text: string }[] = []
  for (const c of cells) {
    const key = c.kind === 'void' || c.kind === 'idle' ? c.kind : c.err ? 'err' : c.kind
    const last = out[out.length - 1]
    if (last && last.key === key) last.text += cellGlyph(c)
    else out.push({ key, text: cellGlyph(c) })
  }
  return out
}

// ---------- numbers ----------

export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60
  return h > 0 ? `${h}h${String(m).padStart(2, '0')}m` : `${m}:${String(sec).padStart(2, '0')}`
}

export function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return String(n)
}

/** Fuel bar for the pane: `██████▍` scaled to `max`. */
export function bar(n: number, max: number, width = 24): string {
  const eighths = Math.round((n / Math.max(1, max)) * width * 8)
  const full = Math.floor(eighths / 8)
  const rest = eighths % 8
  return '█'.repeat(full) + (rest ? '▏▎▍▌▋▊▉'[rest - 1] : '')
}

/**
 * Remaining time for the implement phase at the pace seen so far: average landed-task
 * duration × tasks not yet landed ÷ parallelism. Null until two tasks have landed —
 * one sample is a guess, and a guess on the band reads as a promise.
 */
export function eta(durationsMs: number[], remaining: number, parallel: number): number | null {
  if (durationsMs.length < 2 || remaining <= 0) return null
  const avg = durationsMs.reduce((a, b) => a + b, 0) / durationsMs.length
  return (avg * remaining) / Math.max(1, parallel)
}

/** What the next phase usually costs in this vault: mean over REQs that ran it. */
export function typicalCost(fuel: FlightFuel, phase: string, exclude: string): { mean: number; n: number } | null {
  const xs = Object.entries(fuel).filter(([id, row]) => id !== exclude && (row[phase]?.fresh ?? 0) > 0).map(([, row]) => row[phase]?.fresh ?? 0)
  if (xs.length === 0) return null
  return { mean: xs.reduce((a, b) => a + b, 0) / xs.length, n: xs.length }
}

const SPIN = '◐◓◑◒'
export const spinFrame = (now: number) => SPIN[Math.floor(now / 250) % 4] ?? '◐'
export const pulse = (now: number) => Math.floor(now / 600) % 2 === 0

// ---------- the band's state (plan v1.17 §3) ----------

/**
 * The band's state, highest first: blocked › gate › findings › fanout › running › boundary › idle. `fanout` is two or
 * more live lanes; `running` the main loop busy or one live lane. The row draws the same in every state (REQ-004).
 */
export function bandState(i: FlightBandInput): FlightBandState {
  if (i.blocked) return 'blocked'
  if (i.gate) return 'gate'
  if (i.findings) return 'findings'
  if (i.lanesLive >= 2) return 'fanout'
  if (i.busy || i.lanesLive === 1) return 'running'
  if (i.boundary) return 'boundary'
  return 'idle'
}

// ---------- compaction: the context ring and the auto-compact rule ----------

/** The context ring for a window percent: ○ 0–12 · ◔ 13–37 · ◑ 38–62 · ◕ 63–87 · ● 88+. */
export function ringGlyph(pct: number): string {
  return pct < 13 ? '○' : pct < 38 ? '◔' : pct < 63 ? '◑' : pct < 88 ? '◕' : '●'
}

/** The reply is a plain approve and nothing else: `approve`, or `approve, reject ADR-NNN`, optionally followed by
 *  the pane's `[flightdeck] …` trailer line. A note after it (`approve, but rename X first`, `approve — looks right`)
 *  is rework the next phase needs its context for, so it is not. Nor `approved`, `revise`, `fix …`,
 *  `abort`. Case and spacing ignored. Placeholders (`<…>`) are dropped from an option's label only: typed, a
 *  bracketed part is the person's own note (`approve <but rename X first>`), so it is not approve-like. */
export function isApproveLike(text: string, from: 'label' | 'typed' = 'label'): boolean {
  const bare = text.replace(/\n\s*\[flightdeck\][^\n]*\s*$/, '')
  const body = (from === 'label' ? bare.replace(/<[^>]*>/g, '') : bare).replace(/\s+/g, ' ').trim().toLowerCase()
  return /^approve(?: ?, ?reject adr-\d+)?$/.test(body)
}

/** A compaction still running after this is given up on: a held reply goes back in the box. */
export const COMPACT_TIMEOUT_MS = 60_000

/** The ship gate: nothing follows it, so nothing is worth compacting for. */
const LAST_PHASE = 5

/** Whether an answer at a gate compacts before it is sent. `past` needs a known percent at or above `compactAt`. */
export function autoCompactApplies(
  settings: Pick<FlightSettings, 'compact' | 'compactAt' | 'autoCompact'>,
  pct: number | null,
  label: string,
  phase: number,
  from: 'label' | 'typed' = 'label',
): boolean {
  if (settings.compact === 'never' || settings.autoCompact === 'off') return false
  if (phase >= LAST_PHASE || !isApproveLike(label, from)) return false
  if (settings.autoCompact === 'past') return pct !== null && pct >= settings.compactAt
  return true
}

export function taskGlyphs(tasks: { id: string; status: string }[], running: Set<string>, now: number): string {
  return tasks
    .map(t => (isLanded(t.status) ? '●' : running.has(t.id) ? spinFrame(now) : /fail|block/.test(t.status) ? '✗' : '○'))
    .join(' ')
}

// ---------- the gate card: GATE-PROTOCOL's text card, parsed ----------

export type GateSection = { label: string; lines: string[] }
export type GateCard = {
  n: number
  of: number
  phase: string
  req: string
  title: string
  verdict: string
  sections: GateSection[]
  decision: string | null
  before: string
  after: string
}

const HEADER = new RegExp(`^[ \\t]*(?:#+\\s*|\\*\\*)?GATE (\\d+)\\/(\\d+) · ([^·\\n]+?) · (${ID_SRC})([\\w-]*)(?:\\s+[—–-]\\s+(.*?))?(?:\\*\\*)?[ \\t]*$`, 'm')
const SECTION = /^([A-Z][A-Z'’ ]{1,22}[A-Z])(?:\s{2,}|\s*$)(.*)$/
const DECISION = /^Decision\s*(?:→|->|:)\s*(.*)$/i

/**
 * Finds a GATE-PROTOCOL card in an assistant message and splits it into its spine.
 * Anything it can't place is kept verbatim (`before` / `after`), so a card the parser
 * half-understands never loses text — and one it doesn't understand returns null,
 * leaving the engine's own drawing.
 */
export function parseGateCard(text: string): GateCard | null {
  const m = HEADER.exec(text)
  if (!m || m.index === undefined) return null
  let before = text.slice(0, m.index)
  let rest = text.slice(m.index + m[0].length)
  const fenced = /```[\w-]*$/.test(before.trimEnd())
  if (fenced) before = before.trimEnd().replace(/```[\w-]*$/, '')
  let after = ''
  const close = fenced ? rest.indexOf('\n```') : -1
  if (close >= 0) { after = rest.slice(close + 4).replace(/^\s*\n/, ''); rest = rest.slice(0, close) }

  const card: GateCard = {
    n: Number(m[1]), of: Number(m[2]), phase: (m[3] ?? '').trim(), req: m[4] ?? '',
    title: (m[6] ?? '').trim() || (m[5] ?? '').replace(/^-/, '').replace(/-/g, ' '),
    verdict: '', sections: [], decision: null, before: before.trim(), after: after.trim(),
  }
  let current: GateSection | null = null
  for (const raw of rest.split('\n')) {
    const line = raw.replace(/\s+$/, '')
    if (!line.trim()) continue
    const d = DECISION.exec(line.trim())
    if (d) { card.decision = (d[1] ?? '').trim(); current = null; continue }
    const s = SECTION.exec(line)
    if (s && !/^\s/.test(line)) {
      current = { label: (s[1] ?? '').trim(), lines: s[2]?.trim() ? [s[2].trim()] : [] }
      card.sections.push(current)
      continue
    }
    if (current) current.lines.push(line.trim())
    else if (card.decision !== null) card.decision += ' ' + line.trim()
    else card.verdict = card.verdict ? `${card.verdict} ${line.trim()}` : line.trim()
  }
  if (!card.verdict && card.sections.length === 0) return null
  return card
}

// ---------- asks: rounds the trail records beside a gate's, never a gate round ----------

/**
 * The ask decisions (`--decision predict|summary|debrief`). No skill asks for `predict` or `summary` any more; old
 * rounds still hold them and must not count as gate rounds. The trail hook keeps its own copy
 * (`ASK_DECISIONS` in core/extras/claude/hooks/adlc-trail.mjs; the mod cannot import it);
 * tests/hooks/ask-list-parity.test.mjs fails when the two lists differ.
 */
export const ASK_DECISIONS = ['predict', 'summary', 'debrief'] as const
export type AskDecision = (typeof ASK_DECISIONS)[number]
export const isAskDecision = (d: string): d is AskDecision => (ASK_DECISIONS as readonly string[]).includes(d)
/** A round that answered the gate — anything but an ask. */
export const isGateRound = (r: { decision: string }) => !isAskDecision(r.decision)

// ---------- the story: debrief.md, parsed (core/skills/debrief.md writes it, rewritten at every gate) ----------

/** The eight labels, verbatim, in the order the skill writes them. */
export const DEBRIEF_LABELS = [
  'IN ONE BREATH', 'WHY', 'WHAT CHANGED', 'HOW', 'WHAT WAS CHECKED', 'WHAT TO WATCH', 'SAY IT TO YOUR LEAD', 'QUESTIONS YOU MAY GET',
] as const
export type DebriefLabel = (typeof DEBRIEF_LABELS)[number]
export type DebriefReader = 'cold' | 'warm' | 'handover'
/** The gate a story was written for (`gate:` in the head, 1.15); its tab is the phase of the same number. */
export const STORY_GATES = ['spec', 'architect', 'implement', 'review', 'ship'] as const
export type StoryGate = (typeof STORY_GATES)[number]
export type DebriefHead = {
  /** The id only (REQ-002), as `idOf` gives it; the folder's slug is in `slug`. */
  req: string
  slug: string
  /** The gate it was written at; null on a 0.10.0 file, which shows on the ship tab. */
  gate: StoryGate | null
  forWho: string
  reader: DebriefReader
  /** The evidence after `—`, without the `written … at …` tail. */
  why: string
  written: string | null
  sha: string | null
}
/** One `◆` (planned) or `◇` (unplanned) row of WHAT CHANGED: `path[:line] — what — why`. */
export type DebriefFile = { planned: boolean; path: string; line?: number; what: string; why: string }
/**
 * A section's body, split into what draws differently: prose lines, a pipe table (header as written), a fence
 * (a Mermaid diagram or code), and WHAT CHANGED's `◆/◇` file rows. In source order.
 */
export type StoryBlock =
  | { kind: 'text'; lines: string[] }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'fence'; lang: string; src: string }
  | { kind: 'files'; rows: DebriefFile[] }
export type DebriefSection = {
  label: DebriefLabel
  /** Every non-blank line but the file rows, fences included (the 0.10.0 shape; the gist reads it). */
  lines: string[]
  blocks: StoryBlock[]
}
export type Debrief = {
  head: DebriefHead | null
  sections: DebriefSection[]
  /** The file rows of WHAT CHANGED. They are not repeated in that section's `lines`. */
  files: DebriefFile[]
  /** Lines before the first label that are not the head — kept, never dropped. */
  before: string[]
}

const DEBRIEF_HEAD = new RegExp(`^[ \\t]*(?:#+\\s*|\\*\\*)?DEBRIEF · (${ID_SRC})([\\w-]*)(?: · gate: (${STORY_GATES.join('|')}))? · for: (.+?) · reader: (cold|warm|handover)\\b(.*)$`)
const DEBRIEF_LABEL = new RegExp(`^[ \\t]*(?:#+\\s+|\\*\\*)?(${DEBRIEF_LABELS.join('|')})(?:\\*\\*)?:?[ \\t]*$`)
const DEBRIEF_WRITTEN = /(?:^|\s*·\s*|\s+)written (\S+) at ([0-9a-f]{4,40})\s*$/i
const DEBRIEF_FILE = /^\s*([◆◇])\s*(.*)$/
const FENCE = /^\s*```\s*([\w-]*)/
const PIPE_LINE = /^\s*\|.*\|\s*$/
const TABLE_SEP = /^\s*\|[\s:|-]+\|\s*$/

function debriefHead(m: RegExpExecArray): DebriefHead {
  let rest = (m[6] ?? '').replace(/\*\*\s*$/, '').trim()
  let written: string | null = null
  let sha: string | null = null
  const w = DEBRIEF_WRITTEN.exec(rest)
  if (w) { written = w[1] ?? null; sha = w[2] ?? null; rest = rest.slice(0, w.index).trim() }
  return {
    req: m[1] ?? '', slug: (m[2] ?? '').replace(/^-/, ''), gate: (m[3] as StoryGate | undefined) ?? null,
    forWho: (m[4] ?? '').trim(), reader: m[5] as DebriefReader,
    why: rest.replace(/^[—–-]\s*/, '').trim(), written, sha,
  }
}

function debriefFile(mark: string, body: string): DebriefFile {
  const parts = body.split(' — ')
  let path = (parts[0] ?? '').trim()
  const what = (parts[1] ?? '').trim()
  const why = parts.slice(2).join(' — ').replace(/\s*\(unplanned\)\s*$/, '').trim()
  const file: DebriefFile = { planned: mark === '◆', path, what, why }
  const l = /^(.*):(\d+)$/.exec(path)
  if (l) { path = l[1] ?? path; file.path = path; file.line = Number(l[2]) }
  return file
}

/**
 * A section's raw lines (`null` = a blank line outside a fence) → blocks. Fences first (on/off), then
 * contiguous pipe-line runs (each its own table, so two tables never merge and a pipe inside a fence is code),
 * then contiguous `◆/◇` rows in WHAT CHANGED; the rest is prose, one text block per run between them.
 */
function blocksOf(raw: (string | null)[], label: DebriefLabel): StoryBlock[] {
  const out: StoryBlock[] = []
  const text = (l: string) => {
    const last = out[out.length - 1]
    if (last?.kind === 'text') last.lines.push(l)
    else out.push({ kind: 'text', lines: [l] })
  }
  for (let i = 0; i < raw.length;) {
    const l = raw[i]
    if (l === null || l === undefined) { i++; continue }
    const f = FENCE.exec(l)
    if (f) {
      const src: string[] = []
      for (i++; i < raw.length && !FENCE.test(raw[i] ?? ''); i++) src.push(raw[i] ?? '')
      i++ // the closing fence (an unclosed one runs to the end)
      out.push({ kind: 'fence', lang: (f[1] ?? '').toLowerCase(), src: src.join('\n').replace(/\s+$/, '') })
      continue
    }
    if (PIPE_LINE.test(l)) {
      const run: string[] = []
      for (; i < raw.length && PIPE_LINE.test(raw[i] ?? ''); i++) run.push(raw[i] ?? '')
      // A separator row after body rows starts the next table (its header is the row above): two tables with no
      // blank line between them never merge into one.
      const chunks: string[][] = [[]]
      for (const r of run) {
        const cur = chunks[chunks.length - 1] as string[]
        if (TABLE_SEP.test(r) && cur.length >= 3 && TABLE_SEP.test(cur[1] ?? '')) chunks.push([cur.pop() as string, r])
        else cur.push(r)
      }
      for (const c of chunks) {
        const t = c.length > 1 ? parseTable(c.join('\n'), true) : null
        if (t) out.push({ kind: 'table', header: t.header, rows: t.rows })
        else c.forEach(text)
      }
      continue
    }
    if (label === 'WHAT CHANGED' && DEBRIEF_FILE.test(l)) {
      const rows: DebriefFile[] = []
      for (let m = DEBRIEF_FILE.exec(raw[i] ?? ''); m && i < raw.length; m = DEBRIEF_FILE.exec(raw[++i] ?? '')) rows.push(debriefFile(m[1] ?? '◆', m[2] ?? ''))
      out.push({ kind: 'files', rows })
      continue
    }
    text(l)
    i++
  }
  return out
}

/**
 * Splits debrief.md into its head, its labelled sections (each also as blocks) and the WHAT CHANGED file rows.
 * Tolerant by design: CRLF, a missing head, a head without `gate:` (0.10.0), missing or repeated sections all
 * parse; a label it does not know stays a plain line of the section before it. Never throws.
 */
export function parseDebrief(text: string): Debrief {
  const out: Debrief = { head: null, sections: [], files: [], before: [] }
  if (typeof text !== 'string' || !text) return out
  const raws = new Map<DebriefSection, (string | null)[]>()
  let current: DebriefSection | null = null
  let fenced = false
  for (const rawLine of text.split(/\r?\n|\r/)) {
    const line = rawLine.replace(/\s+$/, '')
    if (!line.trim()) { if (current) raws.get(current)?.push(fenced ? '' : null); continue }
    const isFence = /^\s*```/.test(line)
    if (isFence) fenced = !fenced
    if (!fenced && !isFence) {
      if (!out.head && !current) {
        const m = DEBRIEF_HEAD.exec(line)
        if (m) { out.head = debriefHead(m); continue }
      }
      const s = DEBRIEF_LABEL.exec(line)
      if (s) {
        current = { label: s[1] as DebriefLabel, lines: [], blocks: [] }
        out.sections.push(current)
        raws.set(current, [])
        continue
      }
      const f = current?.label === 'WHAT CHANGED' ? DEBRIEF_FILE.exec(line) : null
      if (f && current) { out.files.push(debriefFile(f[1] ?? '◆', f[2] ?? '')); raws.get(current)?.push(line); continue }
    }
    if (current) { current.lines.push(line); raws.get(current)?.push(line) }
    else out.before.push(line.trim())
  }
  for (const s of out.sections) s.blocks = blocksOf(raws.get(s) ?? [], s.label)
  return out
}

/** `spec` → 1 … `ship` → 5; a number passes through; anything else is null. */
export function gateNumber(gate: StoryGate | string | number | null | undefined): number | null {
  if (typeof gate === 'number') return gate >= 1 && gate <= 5 ? gate : null
  const i = (STORY_GATES as readonly string[]).indexOf(gate ?? '')
  return i >= 0 ? i + 1 : null
}

/** D7: before implement nothing has changed yet — gates 1–2 draw two labels in the future tense. One label set on disk. */
const FUTURE: Record<string, string> = { 'WHAT CHANGED': 'WHAT WILL CHANGE', 'WHAT WAS CHECKED': 'WHAT WILL BE CHECKED' }
const SHORT: Record<string, string> = { 'WHAT WAS CHECKED': 'CHECKED', 'WHAT TO WATCH': 'WATCH', 'SAY IT TO YOUR LEAD': 'SAY IT', 'QUESTIONS YOU MAY GET': 'QUESTIONS' }
const SHORT_FUTURE: Record<string, string> = { 'WHAT CHANGED': 'WILL CHANGE', 'WHAT WAS CHECKED': 'TO CHECK' }
const future = (gate: StoryGate | string | number | null | undefined) => { const n = gateNumber(gate); return n !== null && n <= 2 }
/** The label as the reader sees it at that gate. */
export const displayLabel = (label: string, gate: StoryGate | string | number | null | undefined) => (future(gate) ? FUTURE[label] ?? label : label)
/** The label in the section list (below 110 columns): its first words. */
export const shortLabel = (label: string, gate: StoryGate | string | number | null | undefined) =>
  (future(gate) ? SHORT_FUTURE[label] : undefined) ?? SHORT[label] ?? label

/**
 * The nodes a Mermaid diagram draws, for the ≤5 rule (design-system principle 5: box diagrams only at five nodes or
 * fewer). Flowcharts count distinct node ids (shapes, edge labels, `&` and subgraph lines understood); sequence
 * diagrams count participants. A best effort: a diagram it cannot read counts high enough to be shown as source.
 */
export function nodeCount(src: string): number {
  const lines = src.split(/\r?\n/).map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  if (!lines.length) return 0
  const ids = new Set<string>()
  if (/^sequenceDiagram\b/.test(lines[0] ?? '')) {
    for (const l of lines.slice(1)) {
      const p = /^(?:participant|actor)\s+([\w.]+)/.exec(l)
      if (p) { ids.add(p[1] ?? ''); continue }
      const m = /^([\w.]+)\s*--?(?:>>|>|x|\))[+-]?\s*([\w.]+)\s*:/.exec(l)
      if (m) { ids.add(m[1] ?? ''); ids.add(m[2] ?? '') }
    }
    return ids.size
  }
  const body = /^(?:graph|flowchart)\b/.test(lines[0] ?? '') ? lines.slice(1) : /^[a-zA-Z]+Diagram\b|^(?:classDiagram|stateDiagram|erDiagram|gantt|pie|journey|mindmap|timeline)/.test(lines[0] ?? '') ? null : lines
  if (!body) return 99 // a kind mermaid-ascii does not draw
  for (const l of body) {
    if (/^(?:subgraph|end|classDef|class|style|linkStyle|click|direction)\b/.test(l)) continue
    let bare = l.replace(/"[^"]*"/g, '').replace(/\|[^|]*\|/g, ' ')
      .replace(/--\s+[^->]+?\s+-->/g, '-->').replace(/-\.\s+[^.]+?\s+\.->/g, '-.->').replace(/==\s+[^=]+?\s+==>/g, '==>')
      .replace(/(\w)>[^\]]*\]/g, '$1')
    for (let prev = ''; prev !== bare;) { prev = bare; bare = bare.replace(/\[[^[\]]*\]|\([^()]*\)|\{[^{}]*\}/g, '') }
    for (const tok of bare.split(/\s*(?:--[ox]|<?-{2,}>?|<?={2,}>?|<?-\.+->?|~~~|&|;)\s*/)) {
      const id = /^([A-Za-z0-9_]+)/.exec(tok.trim())?.[1]
      if (id) ids.add(id)
    }
  }
  return ids.size
}

// ---------- the story on the gate page: rows by construction, folded to fit (D8) ----------

/** One column a story table keeps: its source index, width, and how it draws. */
export type TableCol = { i: number; w: number; right: boolean; path: boolean }

const NUMBERISH = /^[+−-]?\d[\d.,]*\s*(?:%|[kKMs]|ms)?$|^\+\d+\s*[−-]\d+$/
const PATHISH = /^[^\s]*[\w-]+\/[^\s]+$|^[^\s/]+\.[a-z]{1,5}(?::\d+)?$/i

/**
 * How a pipe table fits `colW` columns: numbers right, paths clipped from the left (so the file name survives),
 * and columns dropped from the right (the lowest priority) when even their minimum widths do not fit; the first
 * column always stays. Widest columns give way first; the last kept column takes what is left.
 */
export function tablePlan(t: Table, colW: number, gap = 2): { cols: TableCol[]; dropped: string[] } {
  const n = Math.max(t.header.length, ...t.rows.map(r => r.length))
  const all: (TableCol & { nat: number; min: number })[] = Array.from({ length: n }, (_, i) => {
    const body = t.rows.map(r => r[i] ?? '').filter(Boolean)
    const nat = Math.min(48, Math.max(1, (t.header[i] ?? '').length, ...body.map(c => plainCell(c).length)))
    const path = body.length > 0 && body.every(c => PATHISH.test(plainCell(c)))
    return { i, w: nat, nat, min: Math.min(nat, path ? 14 : 8), right: body.length > 0 && body.every(c => NUMBERISH.test(plainCell(c))), path }
  })
  const fits = (cs: typeof all, key: 'min' | 'w') => cs.reduce((a, c) => a + c[key], 0) + gap * Math.max(0, cs.length - 1) <= colW
  const kept = [...all]
  while (kept.length > 1 && !fits(kept, 'min')) kept.pop()
  while (!fits(kept, 'w')) {
    const widest = kept.reduce<(typeof all)[number] | null>((a, c) => (c.w > c.min && (!a || c.w > a.w) ? c : a), null)
    if (!widest) break
    widest.w -= 1
  }
  const used = kept.reduce((a, c) => a + c.w, 0) + gap * Math.max(0, kept.length - 1)
  const last = kept[kept.length - 1]
  if (last && used < colW) last.w += colW - used
  if (last && kept.length === 1) last.w = Math.max(1, colW)
  return { cols: kept.map(({ i, w, right, path }) => ({ i, w, right, path })), dropped: all.slice(kept.length).map(c => t.header[c.i] ?? '') }
}
const plainCell = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]*)`/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')

/** A table cell sized to its column: clipped (paths from the left), numbers padded to the right. */
export function fitCell(text: string, col: TableCol): string {
  const s = plainCell(text)
  const room = Math.max(1, col.w)
  const cut = col.path ? clipLeft(s, room) : clip(s, room)
  return col.right ? cut.padStart(room) : cut
}

/**
 * One row the gate page draws, as data: the renderer turns each into one element of exactly the rows `rowsOf`
 * counts (a `code` row is one `<Code wrap="truncate-end">` of `lines.length` rows; everything else one row).
 */
export type StoryRow =
  | { kind: 'text'; text: string; tone?: string; head?: boolean }
  | { kind: 'thead'; cells: string[]; cols: TableCol[] }
  | { kind: 'trow'; cells: string[]; cols: TableCol[]; raw: string[] }
  | { kind: 'code'; lang: string; lines: string[] }
  | { kind: 'art'; text: string }
  | { kind: 'note'; text: string; faint?: boolean }
  /** A `Q … → answer (pointer)` line of QUESTIONS YOU MAY GET, wide: question · answer, the pointer raw (the renderer links it). */
  | { kind: 'qa'; q: string; a: string; ptr: string | null }
  | { kind: 'fhead'; narrow: boolean }
  | { kind: 'file'; file: DebriefFile; narrow: boolean }
  | { kind: 'pair'; left: { text: string; tone?: string; head?: boolean }; right: { text: string; tone?: string; head?: boolean } }
export const rowsOf = (r: StoryRow) => (r.kind === 'code' ? Math.max(1, r.lines.length) : 1)
export const rowCount = (rows: readonly StoryRow[]) => rows.reduce((a, r) => a + rowsOf(r), 0)

/** A Mermaid fence drawn by mermaid-ascii (from `scan()`, cached): its lines, `missing` / `failed`, or undefined while not drawn yet. */
export type ArtOf = (src: string) => string[] | 'missing' | 'failed' | undefined
export const MERMAID_MAX_NODES = 5
export const NOTE_MISSING = 'mermaid-ascii not found — showing source'
export const NOTE_FAILED = 'mermaid-ascii could not draw it — showing source'

/**
 * A section's blocks as rows at `colW` columns. Prose pre-wrapped; a table as a header row and one row per row
 * (columns dropped by width, with a note naming them); a Mermaid fence of ≤5 nodes as its cached drawing, else
 * its source (with a one-time note when the binary is missing or failed — `noted` carries "once" across sections);
 * files as `mark · path · what · why`, or below 110 columns `mark · path · +/-`. `skipFiles`: the page draws its own
 * files grid (implement FILES, review PLAN VS ACTUAL), so the story does not repeat it.
 */
export function storyLines(
  blocks: readonly StoryBlock[], colW: number,
  o: { art?: ArtOf; narrow?: boolean; foldAt?: number; skipFiles?: boolean; noted?: { done: boolean }; qa?: boolean } = {},
): StoryRow[] {
  const out: StoryRow[] = []
  const w = Math.max(10, colW)
  for (const b of blocks) {
    if (b.kind === 'text') {
      for (const l of b.lines) {
        const qa = o.qa ? parseQa(plainCell(l)) : null
        if (qa) out.push({ kind: 'qa', ...qa })
        else out.push(...wrapTo(plainCell(l), w).map(text => ({ kind: 'text' as const, text })))
      }
    }
    else if (b.kind === 'table') {
      const { cols, dropped } = tablePlan(b, w)
      out.push({ kind: 'thead', cells: cols.map(c => fitCell(b.header[c.i] ?? '', { ...c, right: false, path: false })), cols })
      for (const r of b.rows) out.push({ kind: 'trow', cells: cols.map(c => fitCell(r[c.i] ?? '', c)), cols, raw: r })
      if (dropped.length) out.push({ kind: 'note', text: clip(`${dropped.filter(Boolean).join(' · ')} dropped at this width`, w) })
    } else if (b.kind === 'fence') {
      const small = b.lang === 'mermaid' && nodeCount(b.src) <= MERMAID_MAX_NODES
      const art = small ? o.art?.(b.src) : undefined
      if (Array.isArray(art) && art.length) { out.push(...art.map(text => ({ kind: 'art' as const, text }))); continue }
      out.push({ kind: 'code', lang: b.lang, lines: b.src ? b.src.split('\n') : [''] })
      if ((art === 'missing' || art === 'failed') && o.noted && !o.noted.done) {
        o.noted.done = true
        out.push({ kind: 'note', text: art === 'missing' ? NOTE_MISSING : NOTE_FAILED, faint: true })
      }
    } else if (b.kind === 'files' && !o.skipFiles && b.rows.length) {
      out.push({ kind: 'fhead', narrow: !!o.narrow })
      for (const file of b.rows) out.push({ kind: 'file', file, narrow: !!o.narrow })
      if (o.narrow) out.push({ kind: 'note', text: `what · why dropped below ${o.foldAt ?? 110} cols` })
    }
  }
  return out
}

/**
 * A QUESTIONS line `Q <question> → <answer> (<pointer>)` split into its parts; the trailing `(…)` is the pointer
 * (raw: the renderer decides whether it is a `path[:line]` link). Any other line → null.
 */
export function parseQa(line: string): { q: string; a: string; ptr: string | null } | null {
  const m = /^\s*Q\s+(.+?)\s*→\s*(.*?)\s*$/.exec(line)
  if (!m) return null
  const rest = m[2] ?? ''
  const p = /^(.*?)\s*\(([^()]+)\)$/.exec(rest)
  return p && p[1] ? { q: m[1] ?? '', a: p[1], ptr: (p[2] ?? '').trim() } : { q: m[1] ?? '', a: rest, ptr: null }
}

/** What a folded section shows after its label: the first prose line, else what its first block is. */
export function storyGist(blocks: readonly StoryBlock[]): string {
  const files = blocks.flatMap(b => (b.kind === 'files' ? b.rows : []))
  if (files.length) {
    const planned = files.filter(f => f.planned).length
    return `${files.length} file${files.length === 1 ? '' : 's'} · ◆ ${planned} planned ◇ ${files.length - planned}`
  }
  for (const b of blocks) {
    if (b.kind === 'text' && b.lines.length) return plainCell(b.lines[0] ?? '').trim()
    if (b.kind === 'table') return `${b.rows.length} row${b.rows.length === 1 ? '' : 's'} · ${b.header.filter(Boolean).join(' · ')}`
    if (b.kind === 'fence') return b.lang === 'mermaid' ? 'a diagram' : `${b.lang || 'code'} · ${b.src.split('\n').length} lines`
  }
  return ''
}

/** One block the gate page may fold: a story section or an evidence block. `rows`: unfolded, its head included; folded it is one row. */
export type FitSection = { key: string; rows: number; keep: number; gist: string }
export type StoryPlan = {
  /** Keys drawn unfolded, in page order. */
  open: string[]
  /** Keys drawn as one `LABEL  gist ›` row. */
  folded: string[]
  /** An unfolded section cut to this many rows (its last a `… n more` row): only the one the reader unfolded last, when even it alone does not fit. */
  cut: Record<string, number>
  /** Gists clipped to the row. */
  gists: Record<string, string>
  rows: number
  fits: boolean
}

/**
 * D8: folds blocks bottom-up to one row each until they fit `budget` rows. Fold order: the lowest `keep` first,
 * and among equals the lowest on the page first. The reader's unfolds (`open`, oldest first) fold last, the
 * newest of them never while three rows are left for it: when it alone is too tall it is cut to fit. `solo` (below 110 columns) starts every
 * block not in `open` folded — one section unfolded in place. `W` clips the gists (`headW` is the label's column).
 */
export function fitStory(
  sections: readonly FitSection[], budget: number, W: number, open: readonly string[] = [],
  o: { solo?: boolean; headW?: number } = {},
): StoryPlan {
  const pins = open.filter(k => sections.some(s => s.key === k))
  const pinOf = (k: string) => pins.indexOf(k)
  const isOpen = sections.map(s => (o.solo ? pinOf(s.key) >= 0 && s.rows > 1 : true))
  const size = (i: number) => (isOpen[i] ? Math.max(1, sections[i]?.rows ?? 1) : 1)
  let total = sections.reduce((a, _, i) => a + size(i), 0)
  const prio = (i: number) => { const s = sections[i] as FitSection; const p = pinOf(s.key); return p >= 0 ? 1000 + p : s.keep }
  const order = sections.map((_, i) => i).sort((a, b) => prio(a) - prio(b) || b - a)
  const last = pins[pins.length - 1]
  const cut: Record<string, number> = {}
  for (const i of order) {
    if (total <= budget) break
    const s = sections[i] as FitSection
    if (!isOpen[i] || s.rows <= 1) continue
    if (s.key === last) {
      const shown = s.rows - (total - budget)
      if (shown >= 3) { cut[s.key] = shown; total = budget; break } // its head, a row of it, and the `… n more` row
    }
    total -= s.rows - 1
    isOpen[i] = false
  }
  const room = Math.max(1, W - (o.headW ?? 16) - 2)
  return {
    open: sections.filter((_, i) => isOpen[i]).map(s => s.key),
    folded: sections.filter((_, i) => !isOpen[i]).map(s => s.key),
    cut,
    gists: Object.fromEntries(sections.map(s => [s.key, clip(s.gist, room)])),
    rows: total,
    fits: total <= budget,
  }
}

/**
 * The options as the gate page lays them out in a wrapping row: greedy, `label + 2` columns each — `+ 3` more when
 * the Buttons carry hotkeys (the terminal draws them `k: label`) — never fewer rows than ⌈Σ/W⌉.
 */
export function optionRows(labels: readonly string[], W: number, hotkeys = false): number {
  if (!labels.length) return 0
  const pad = hotkeys ? 5 : 2
  let rows = 1, used = 0
  for (const l of labels) {
    const w = Math.min(W, l.length + pad)
    if (used > 0 && used + w > W) { rows += 1; used = 0 }
    used += w
  }
  return Math.max(rows, Math.ceil(labels.reduce((a, l) => a + l.length + pad, 0) / Math.max(1, W)))
}

/** Splits a card line into spans so the markers carry colour: ✓ ⚠ ? and the severities. */
export function markSpans(line: string): { text: string; tone: 'ok' | 'warn' | 'ask' | 'crit' | 'plain' }[] {
  const out: { text: string; tone: 'ok' | 'warn' | 'ask' | 'crit' | 'plain' }[] = []
  const re = /(✓|⚠|(?<=^|\s)\?(?=\s)|\bcritical\b|\bmajor\b)/g
  let last = 0
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > last) out.push({ text: line.slice(last, m.index), tone: 'plain' })
    const t = m[0]
    out.push({ text: t, tone: t === '✓' ? 'ok' : t === '⚠' || t === 'major' ? 'warn' : t === 'critical' ? 'crit' : 'ask' })
    last = m.index + t.length
  }
  if (last < line.length) out.push({ text: line.slice(last), tone: 'plain' })
  return out
}

// ---------- the rescan queue (register.tsx queueScan; pure, so a test can drive the clock) ----------

/** What the rescan queue asks of the engine: the time, a one-shot timer (`$.clock.after`), and the scan itself. */
export type ScanClock = { now: () => Promise<number>; after: (ms: number, fn: () => void) => unknown; run: () => void }

/** The clock's answer as a promise: a `now()` that throws at once is a clock that rejects (CORR-006). */
const askClock = (c: ScanClock): Promise<number> => {
  try { return Promise.resolve(c.now()) } catch (e) { return Promise.reject(e) }
}

/**
 * Coalesces bursts of triggers into one scan. A timer a hook refuses never fires, and `$.clock.after` cannot say so
 * (it hands back only `cancel`), so a queue older than `lostMs` counts as lost: the next trigger clears it and queues
 * again. `after` throwing at once (it does for a bad wait) clears the queue there and then. Each queue is numbered, so
 * a late clock answer from an earlier queue never stamps a newer one. A clock that fails (throws or rejects) never
 * stops the timer being asked for; when it failed for the queue and fails again for a later trigger, no age can be
 * told, so the queue counts as lost. Not covered: a clock that never answers while the hook refuses the timer.
 */
export function scanQueue(lostMs: number) {
  let queued = false
  let queuedAt = 0 // the clock when `queued` was set
  let gen = 0 // the current queue's number
  const trigger = (c: ScanClock, delayMs: number): void => {
    if (queued) {
      void askClock(c).then(now => {
        if (queued && now - queuedAt > lostMs) { queued = false; trigger(c, delayMs) }
      }).catch(() => {
        if (queued && queuedAt === -Infinity) { queued = false; trigger(c, delayMs) }
      })
      return
    }
    queued = true
    const mine = ++gen
    queuedAt = Infinity // never lost before the clock answers
    void askClock(c).then(now => { if (gen === mine) queuedAt = now }, () => { if (gen === mine) queuedAt = -Infinity })
    try {
      c.after(delayMs, () => { queued = false; c.run() })
    } catch { queued = false }
  }
  return { trigger, isQueued: () => queued }
}

// ---------- the wide pane: three columns, and the navigator's props and posts (REQ-005, ADR-006) ----------

/** The details column's floor: under this the pane stacks instead (architecture.md Approach 1). */
export const DETAILS_MIN = 36
/** The navigator Client's key in the band: what `e.element` carries at `ui.message` and `ui.fault`. */
export const NAV_KEY = 'nav'
/** Its module as the engine names it: the path under the plugin's folder, not the literal `./navigator.tsx`. */
export const NAV_MODULE = 'hooks/navigator.tsx'

/** The pane's widths at a band width: the frame's inner width, the three columns, and whether they fit. */
export type PaneWidths = { W: number; rw: number; pw: number; dw: number; fits: boolean }

const clampTo = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
/**
 * `W` is the frame's inner width (the band less its paddingX). REQs `rw`, phases `pw`, a one-column gap after each,
 * the details the rest (84 → 18 + 20 + 42; 120 → 24 + 28 + 64). `fits`: from `narrowAt` up, with the details at least
 * DETAILS_MIN wide. Whether the navigator may be drawn at all (terminal, not faulted) is the caller's.
 */
export function paneWidths(bodyColumns: number, narrowAt: number): PaneWidths {
  const W = Math.max(30, bodyColumns - 2)
  const rw = clampTo(Math.round(W * 0.2), 18, 28)
  const pw = clampTo(Math.round(W * 0.24), 20, 30)
  const dw = W - rw - pw - 2
  return { W, rw, pw, dw, fits: bodyColumns >= (narrowAt || 84) && dw >= DETAILS_MIN }
}

/** What cockpit() decides the pane from: the band's width and setting, the surface, a navigator fault, a Client element. */
export type PaneInputs = { bodyColumns: number; narrowAt: number; surface: string; navFailed: boolean; hasClient: boolean }
/**
 * REQ-005: `wide` (the navigator Client beside the details) only when the columns fit (paneWidths), on the terminal
 * (a desktop's posts are not proven live, ADV-006), with a Client element to draw, and until the navigator has
 * faulted this session; else `stacked`, so a REQ and a phase can always be chosen.
 */
export function paneLayout(p: PaneInputs): 'wide' | 'stacked' {
  const { fits } = paneWidths(p.bodyColumns, p.narrowAt)
  return fits && p.surface === 'terminal' && !p.navFailed && p.hasClient ? 'wide' : 'stacked'
}

/** One REQ row of the navigator: its id, glyph and colour, title, and whether it can be opened here. */
export type NavReq = { id: string; glyph: string; color: string; title: string; here: boolean }
/** One phase row: number, name, glyph and colour, and its result (phaseLine), wrapped under it. */
export type NavPhase = { n: number; name: string; glyph: string; color: string; result: string }
/**
 * At most this many REQs ride the navigator's props (a window round the one shown), each title at most NAV_TITLE_MAX
 * long. A Client's props past 100,000 characters serialized make the engine refuse the whole band tree, not just the
 * Client: the pane would vanish. The navigator draws only `rows` lines of them anyway.
 */
export const NAV_REQS_MAX = 100
export const NAV_TITLE_MAX = 120
/**
 * The navigator's props: plain data only (a Client's props carry no closures). `sel` is what the pane shows (the
 * hooks module's view); `rows` caps the REQ column's lines (L-REQ-004-5); `col` is where the highlight starts;
 * `total` counts every REQ in flight, `reqs` being the window of them that rides along (NAV_REQS_MAX).
 */
export type FlightNav = {
  reqs: NavReq[]
  total: number
  history: number
  phases: NavPhase[]
  sel: { req: string | null; tab: number }
  col: 'reqs' | 'phases'
  widths: { rw: number; pw: number }
  rows: number
}
/** A `ui.fault` that is the navigator's own (its key and module): the pane stacks from then on (ADV-006). */
export const navFault = (e: { element: unknown; module: unknown }) => e.element === NAV_KEY && e.module === NAV_MODULE
/** The window of `n` items that rides the props: up to `max`, the one at `at` among them, centred where it can be. */
export function windowOf(n: number, at: number, max: number): { from: number; to: number } {
  const from = Math.max(0, Math.min(Math.max(0, at) - Math.floor(max / 2), n - max))
  return { from, to: Math.min(n, from + max) }
}
/** What the navigator posts: open a REQ, or a phase of the one shown. */
export type NavPost = { kind: 'pick'; req: string } | { kind: 'tab'; tab: 1 | 2 | 3 | 4 | 5 }

/**
 * A `ui.message` as a navigator post, or null. The post came from code, so it is input to check, not a fact: only the
 * `nav` Client of this plugin's navigator module, only `{ kind: 'pick', req }` with a REQ id in `ids`, or
 * `{ kind: 'tab', tab }` with a whole 1..5, and no other key. Anything else is null (the hook passes it on).
 */
export function navPost(e: { element: unknown; module: unknown; data: unknown }, ids: readonly string[]): NavPost | null {
  if (e.element !== NAV_KEY || e.module !== NAV_MODULE) return null
  const d = e.data
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null
  const o = d as Record<string, unknown>
  const keys = Object.keys(o).sort().join(',')
  if (o.kind === 'pick' && keys === 'kind,req' && typeof o.req === 'string' && ids.includes(o.req)) return { kind: 'pick', req: o.req }
  if (o.kind === 'tab' && keys === 'kind,tab' && typeof o.tab === 'number' && Number.isInteger(o.tab) && o.tab >= 1 && o.tab <= 5) return { kind: 'tab', tab: o.tab as 1 | 2 | 3 | 4 | 5 }
  return null
}
