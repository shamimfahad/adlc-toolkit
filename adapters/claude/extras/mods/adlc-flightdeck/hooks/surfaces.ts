// The builder (REQ-004, ADR-005): what the band shows, as A2UI v1.0 messages for the `band` surface, and the phase
// page's evidence for `gate:<REQ>` / `phase:<REQ>:<n>` (buildPage, below). Pure: no `$`, no engine calls. It runs inside the render, from what the render already read, and does the layout arithmetic the JSX
// used to do inline (which chips fit the width), so the mapper's adapters only draw. The surfaces are terminal-shaped
// on purpose: widths and labels are worked out for this band, because parity with 0.11.0 needs exactly that (ADV-005).
//
// One surface, two forms, by the band's height:
//   band          Band › StatusLine (✈ REQ · phase · status · n in flight · n at gate) + ContextMeter (the ring);
//                 the Band adapter draws `resume` and ⤢ from the bound data.
//   open, max     On a fixed tab (history, settings, the REQ list): Band › ReqStrip (✈, the chips, `+n more`) +
//                 ContextMeter; the Band adapter draws history · settings · ⤢/⤡ · × and the rule from the bound data.
//                 The wide pane (REQ-005) takes the `controls` form: Band › ContextMeter only, the adapter drawing
//                 ✈, `‹ REQ ›`, `‹ phase ›` and the right-hand controls, with no chips and no rule. The stacked pane
//                 (TASK-007) takes the `list` form: that controls row, then PhaseStrip's list (a rule, a row per phase).
import type { FlightBandState, FlightBlocked, FlightGit, FlightHeight, FlightOption, FlightStripEntry, FlightTab, FlightTouched } from '../types'
import { ALLOWED, CATALOG_ID, type AsideResult } from './aside'
import { fitAround } from './fit'
import {
  baseName, criterionTitle, pathKey, plainMd, rails, summaryGaps, tiersOf, type Consequence, type Finding, type PlanRow, type TaskDoc,
} from './evidence'
import {
  DEBRIEF_LABELS, STORY_GATES, clip, displayLabel, fitStory, isLanded, optionRows, rowCount, rowsOf, shortLabel, storyGist, storyLines, wrapTo,
  type ArtOf, type Debrief, type DebriefLabel, type FitSection, type StoryRow,
} from './model'
import { C, DEBRIEF_GUTTER } from './theme'
import { optionHead } from './vault'

export const BAND_SURFACE = 'band'
/** The header ring at its widest, `● 100%`, and the ` · ` after it. */
const RING_W = 9

/** `REQ-sf-034` → `034`: what a chip keeps when narrow. */
export const shortId = (id: string) => /(\d+)$/.exec(id)?.[1] ?? id
/** A strip entry's glyph state: aborted, done, at its gate, flying here, or a sprint member with no folder here. */
export const chipState = (s: FlightStripEntry) => (s.ended === 'cancelled' ? 'abort' : s.ended ? 'done' : s.waiting ? 'gate' : s.here ? 'now' : 'todo')

/** What every form carries: the state, why it is blocked, and the context percent the ring shows. */
type BandCommon = { state: FlightBandState; blocked: FlightBlocked | null; pct: number | null; compactAt: number }

/** The one row: the REQ flown, its status text as the band words it, the counts, and the resume command when offered. */
export type BandRowView = BandCommon & {
  id: string
  phaseName: string
  waiting: boolean
  status: string
  flying: number
  atGate: number
  /** `/proceed REQ-042` when the gate has no card in this session (the row's `resume`), else null. */
  resume: string | null
}

/** One phase row of the stacked pane's list: its number, name, glyph state, and its result line (empty when not drawn). */
export type PhaseTab = { n: number; name: string; state: string; status: string }

/** The opened band's head: the chips (or ✈ and the step Buttons), the right-hand controls, and the phase list. */
export type BandHeadView = BandCommon & {
  height: Exclude<FlightHeight, 'band'>
  /** The band's own width less its padding (`W` in cockpit()). */
  width: number
  narrow: boolean
  /** The REQs in flight by ID, the one shown riding along (inFlightAll). */
  strip: FlightStripEntry[]
  reqId: string | null
  tab: FlightTab
  /**
   * `list` (REQ-005 TASK-007, the stacked pane): the controls row, then the phases as a list (no chips: cockpit()
   * draws the vertical REQ list between them); `controls` (REQ-005, the wide pane): the controls row only — ✈,
   * `‹ REQ ›`, `‹ phase ›`, then history · settings · ⤢/⤡ · × — with no chips and no rule: the navigator beside the
   * details lists the REQs and phases (ADV-005); null (a fixed tab): the chips and a rule.
   */
  phaseForm: 'list' | 'controls' | null
  /** The phase rows `list` draws (ignored by the other forms). */
  phases: PhaseTab[]
  /** The tab in view (0 on a fixed tab). */
  current: number
}

/** One chip as the ReqStrip adapter draws it. */
export type Chip = { id: string; text: string; phase: string | null; state: string; here: boolean }

const ring = (v: BandCommon) => ({ pct: v.pct, compactAt: v.compactAt, blocked: v.blocked })
const message = (components: Record<string, unknown>[], dataModel: Record<string, unknown>) => ({
  version: '1.0',
  createSurface: { surfaceId: BAND_SURFACE, catalogId: CATALOG_ID, components, dataModel },
})

/** The `band` surface for the one-row height. */
export function buildBandRow(v: BandRowView) {
  return message([
    { id: 'root', component: 'Band', state: v.state, expandable: true, children: ['status', 'meter'] },
    { id: 'status', component: 'StatusLine', phase: { '@path': '/req/phase' }, step: { '@path': '/status' }, tone: v.waiting ? 'warn' : 'normal' },
    { id: 'meter', component: 'ContextMeter', pct: { '@path': '/pct' }, showCompact: true },
  ], {
    height: 'band',
    req: { id: v.id, phase: v.phaseName, waiting: v.waiting },
    status: v.status, flying: v.flying, atGate: v.atGate,
    resume: v.resume,
    ...ring(v),
  })
}

/**
 * The `band` surface for the one-row height with nothing in flight (REQ-006): `✈ flightdeck · nothing in flight`, the
 * ring and ⤢, so the band collapsed with `×` still shows a row to open it from. The data carries no REQ (`req: null`).
 */
export function buildIdleBandRow(v: BandCommon) {
  return message([
    { id: 'root', component: 'Band', state: v.state, expandable: true, children: ['status', 'meter'] },
    { id: 'status', component: 'StatusLine', phase: { '@path': '/req/phase' }, step: { '@path': '/status' }, tone: 'normal' },
    { id: 'meter', component: 'ContextMeter', pct: { '@path': '/pct' }, showCompact: true },
  ], {
    height: 'band',
    req: null,
    status: '', flying: 0, atGate: 0,
    resume: null,
    ...ring(v),
  })
}

/**
 * The `band` surface for the opened heights. The chips that fit are worked out here, as level 1 did: a chip never
 * shrinks, so as many as fit the width, the selected one always among them, then `+n more`.
 */
export function buildBandHead(v: BandHeadView) {
  const { narrow, strip: all } = v
  const W = v.width
  if (v.phaseForm === 'controls' || v.phaseForm === 'list') {
    // REQ-005: no chips in either pane. `controls` is the row alone; `list` (TASK-007, the stacked pane) adds the
    // PhaseStrip's list form under it, and cockpit() puts the vertical REQ list between the two.
    const list = v.phaseForm === 'list'
    return message([
      { id: 'root', component: 'Band', state: v.state, expandable: true, children: list ? ['meter', 'phases'] : ['meter'] },
      { id: 'meter', component: 'ContextMeter', pct: { '@path': '/pct' }, showCompact: true },
      ...(list ? [{ id: 'phases', component: 'PhaseStrip', phases: { '@path': '/phases' }, current: { '@path': '/current' }, action: { event: { name: 'phase.go' } } }] : []),
    ], {
      height: v.height, width: W, narrow, phaseForm: v.phaseForm,
      nav: { history: v.tab === 'history', settings: v.tab === 'settings' },
      ...(list ? { phases: v.phases, current: v.current } : {}),
      ...ring(v),
    })
  }
  // null (history, settings, the REQ list): the chips that fit, then a rule (the mapper's Band draws it). Only a
  // fixed tab gets here, so no chip is the current one and the adapter draws them all dim.
  const label = (s: FlightStripEntry) => (narrow ? shortId(s.id) : `${s.id} ${s.here ? (s.ended ? 'ship' : s.phaseName) : 'not on this machine'}`)
  const room = W - 2 - (narrow ? 14 : 30) - (v.pct !== null ? RING_W : 0) - (narrow ? 7 : 12) // ✈, the right-hand controls (the ring too), the `+n more ▾` chip
  const widthOf = (s: FlightStripEntry) => label(s).length + 4
  const sel = Math.max(0, all.findIndex(s => s.id === v.reqId))
  const win = fitAround(all.map(widthOf), room, sel)
  const shown = all.slice(win.from, win.to)
  const hidden = all.length - shown.length
  const chips: Chip[] = shown.map(s => ({
    id: s.id, text: narrow ? shortId(s.id) : s.id,
    phase: narrow ? null : s.here ? (s.ended ? 'ship' : s.phaseName) : 'not on this machine',
    state: chipState(s), here: s.here,
  }))
  return message([
    { id: 'root', component: 'Band', state: v.state, expandable: true, children: ['strip', 'meter'] },
    { id: 'strip', component: 'ReqStrip', reqs: { '@path': '/chips' }, selected: { '@path': '/selected' }, action: { event: { name: 'req.pick' } } },
    { id: 'meter', component: 'ContextMeter', pct: { '@path': '/pct' }, showCompact: true },
  ], {
    height: v.height, width: W, narrow,
    chips, selected: v.reqId ?? '', hidden, more: hidden > 0 || v.tab === 'reqs', reqsOpen: v.tab === 'reqs', empty: all.length === 0,
    nav: { history: v.tab === 'history', settings: v.tab === 'settings' },
    phaseForm: v.phaseForm,
    ...ring(v),
  })
}

// ---------- the phase page: its evidence as Sections (REQ-004 TASK-007) ----------
//
// `gate:<REQ>` (the open gate's tab) and `phase:<REQ>:<n>` (any other started tab): SO FAR, the story's sections and
// the phase's evidence, each a Section in page order, its children catalog components. Everything that used to sit
// between the vault and the JSX moved here unchanged: the wrapping, the columns, the row counts, fitStory's folds and
// cuts, and phasePage's floor rule. What a component draws is in the data model at `/v/<component id>`; the catalog's
// own props point into it. The page's root is a GateCard (TASK-008): its `evidence` is those Sections, its `options`
// the open gate's GateOptions; its adapter draws the GATE line, the summary, the consequence row, the standard-options
// note and the compact-first row from the bound data (ADR-005). The card's rows are counted here, as is, without the
// compact row and without the summary too, and the floor rule picks one (ADV-004).

// The palette and the gutter live in theme.ts (the mapper reads them too); re-exported for register.tsx.
export { C, DEBRIEF_GUTTER }

/**
 * The gate's options, by position on the open gate's page: a b d e f g i j. Positional, so the same option keeps
 * its key across redraws and two options never share one. It skips every other letter this mod binds or shows in
 * the same view: `c` (compose, on the review page beside the options), `m` (KEYS.mermaid), `h` / `s` (the narrow
 * header's history / settings labels, click-only). The stacked pane's phase rows carry no key.
 */
export const OPTION_KEYS = ['a', 'b', 'd', 'e', 'f', 'g', 'i', 'j']

/** A pin in `view.story.open`: the reader pressed the collapsed `STORY · n sections ›` row — show the story, and scroll. */
export const STORY_ALL = 'story:all'
/** How late a block folds: FILES and FINDINGS — the interactive grids — last. */
export const KEEP = { grid: 95, breath: 90, why: 80, story: 50, evidence: 30 } as const
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** One row of plain text the engine never wraps (`one(text, color)` in 0.11.0). */
export type Line = { text: string; color?: string }
/** A Markdown, DiagramBlock or story DiffStat row: a story row, or one plain line. */
export type MdRow = StoryRow | ({ kind: 'one' } & Line)
/** A path's viewed mark: ◉ the blob still matches, ~ changed since, ○ not yet. */
export type Seen = 'seen' | 'stale' | 'no'
/** A Checklist row: its glyph and number on its first line only (null on a wrapped line). */
export type CheckRow = { glyph: { g: string; tone: string } | null; n: string | null; text: string; color?: string }
export type TaskRow = { rail: string; id: string; tone: string; title: string; path: string }
export type FileRow = { path: string; seen: Seen; on: boolean[]; touched: FlightTouched | null }
export type StatRow = { path: string; label: string; n: number; p: number; t: number }
export type PlanCell = { path: string; seen: Seen | null; word: string; color: string; touched: FlightTouched | null }
export type FindingRow = {
  id: string; sevTone: string; sev: string
  where: { key: string; path: string; line?: number; label: string } | null
  pick: { label: string; color?: string }; picked: string | undefined
  lines: { t: string; tone?: string }[]
}
export type LaneCard = { spin: string; num: { n: number; dropped: boolean } | null; agent: string; task: string; clock: string; doing: string }

/** A story section at this width, its rows by construction (0.11.0's StorySec). */
export type StorySec = { label: DebriefLabel; shown: string; short: string; rows: StoryRow[]; long: boolean; gist: string; keep: number; pair: boolean }

/** A component a Section holds: its catalog name, its catalog props (bound into `view`), what it draws, and its rows. */
type Kid = { component: string; props: (path: string) => Record<string, unknown>; view: Record<string, unknown>; rows: number }
/** One Section: 0.11.0's Block. `rows` overrides the body count. */
type Block = { key: string; title: string; count: string | null; kids: Kid[]; gist?: string; keep?: number; rows?: number }

const oneRow = (text: string, color?: string): MdRow => ({ kind: 'one', text, ...(color === undefined ? {} : { color }) })
const md = (rows: MdRow[], w = 0): Kid => ({
  component: 'Markdown', props: p => ({ text: { '@path': `${p}/text` } }), rows: rows.length,
  view: { rows, w, text: rows.map(r => ('text' in r ? r.text : '')).join('\n') },
})
const blk = (key: string, title: string, count: string | null, kids: Kid[], o: Partial<Block> = {}): Block => ({ key, title, count, kids: kids.filter(k => k.rows > 0), ...o })
/** A Section's rows: its blank row, its title, its body. */
const blockRows = (b: Block) => b.rows ?? 2 + b.kids.reduce((a, k) => a + k.rows, 0)
/** `para(text, w, color)`: text pre-wrapped to `w` columns, one row each. */
const para = (text: string, w: number, color?: string) => wrapTo(plainMd(text), w).map(l => oneRow(l, color))

type Gaps = { mentioned: number; total: number; named: string; missed: string }
/** How many changed files the summary names (`names 1 of 3 files`) and the ones it never names, by summaryGaps' rule (evidence.ts). */
function gapsOf(summary: string, rows: PlanRow[]): Gaps | null {
  const total = rows.filter(r => r.touched).length
  if (!total) return null
  const { mentioned, missed } = summaryGaps(summary, rows)
  return {
    mentioned: mentioned.length, total,
    named: `names ${mentioned.length} of ${total} file${total === 1 ? '' : 's'}`, missed: missed.length ? `not mentioned: ${missed.map(baseName).join(', ')}` : '',
  }
}

/** Where the story is drawn: ≥110 the Debrief board (an 18-column label gutter); below, the DebriefNarrow board. */
export type StoryWidth = { W: number; wideStory: boolean; storyW: number; foldAt: number; art: ArtOf }

/**
 * The story's sections at this width, each with its rows by construction. `skipFiles` where the page has its own
 * files grid. `summary`: the ship round's own summary, which an older toolkit asked for (null when none or skipped).
 * With one, SAY IT TO YOUR LEAD sits beside YOUR SUMMARY (≥110) or over it at ship, with the files the summary never
 * names in `warning`; without one it is a section like the others.
 */
export function storySections(d: Debrief, gateN: number, rowsAll: PlanRow[], noted: { done: boolean }, sw: StoryWidth, summary: string | null): StorySec[] {
  const { W, wideStory, storyW, foldAt, art: artOf } = sw
  const gaps = summary ? gapsOf(summary, rowsAll) : null
  const out: StorySec[] = []
  for (const label of DEBRIEF_LABELS) {
    const secs = d.sections.filter(s => s.label === label)
    if (!secs.length) continue
    const blocks = secs.flatMap(s => s.blocks)
    const shown = displayLabel(label, gateN)
    const short = shortLabel(label, gateN)
    const opts = { art: artOf, narrow: !wideStory, foldAt, skipFiles: gateN === 3 || gateN === 4, noted, qa: wideStory && label === 'QUESTIONS YOU MAY GET' }
    let rows = storyLines(blocks, storyW, opts)
    let pair = false
    let gist = storyGist(blocks)
    if (label === 'SAY IT TO YOUR LEAD' && gateN === 5) {
      const sayText = blocks.flatMap(b => (b.kind === 'text' ? b.lines : [])).map(l => plainMd(l.trim()))
      const yours = (w: number): { text: string; tone?: string }[] => [
        ...wrapTo(`“${summary}”`, w).map(text => ({ text })),
        ...(gaps ? [{ text: gaps.named, tone: C.dim }, ...(gaps.missed ? wrapTo(gaps.missed, w).map(text => ({ text, tone: C.amber })) : [])] : []),
      ]
      if (summary && wideStory) {
        const colW = Math.floor((W - 3) / 2)
        const left = [{ text: shown, head: true }, ...sayText.flatMap(l => wrapTo(l, colW)).map(text => ({ text }))]
        const right = [{ text: 'YOUR SUMMARY', head: true }, ...yours(colW)]
        rows = Array.from({ length: Math.max(left.length, right.length) }, (_, i) => ({ kind: 'pair' as const, left: left[i] ?? { text: '' }, right: right[i] ?? { text: '' } }))
        pair = true
      } else if (summary) {
        rows = [...rows, { kind: 'text', text: 'YOUR SUMMARY', head: true }, ...yours(storyW).map(x => ({ kind: 'text' as const, text: x.text, ...(x.tone ? { tone: x.tone } : {}) }))]
      }
      gist = `${sayText.length} line${sayText.length === 1 ? '' : 's'} for your ${d.head?.forWho || 'lead'}${summary ? (gaps ? ` · yours names ${gaps.mentioned}/${gaps.total}` : ' · yours is in') : ''}`
    }
    if (label === 'QUESTIONS YOU MAY GET') {
      const qs = blocks.flatMap(b => (b.kind === 'text' ? b.lines : [])).map(l => plainMd(l.trim()))
      gist = [String(qs.length), ...qs.map(l => l.replace(/^Q\s+/, '').replace(/\s*→.*$/, ''))].join(' · ')
    }
    if (label === 'WHAT TO WATCH') {
      const ws = blocks.flatMap(b => (b.kind === 'text' ? b.lines : []))
      if (ws.length > 1) gist = `${ws.length} · ${plainMd(ws[0] ?? '')}`
    }
    out.push({
      label, shown, short, rows, pair, gist,
      long: !pair && wideStory && shown.length >= DEBRIEF_GUTTER - 1,
      keep: label === 'IN ONE BREATH' ? KEEP.breath : label === 'WHY' ? KEEP.why : KEEP.story,
    })
  }
  return out
}
/** A story section's height unfolded: wide, its rows beside the gutter (a long label takes its own row); narrow, its head row and its rows. */
const storySecRows = (s: StorySec, wideStory: boolean) => Math.max(1, rowCount(s.rows) + (s.pair ? 0 : wideStory ? (s.long ? 1 : 0) : 1))

/** The first `k` rows of a section (a code block cut by lines) and how many rows were left out. */
function takeRows(rows: StoryRow[], k: number): { rows: StoryRow[]; hidden: number } {
  const out: StoryRow[] = []
  let used = 0
  for (const r of rows) {
    const n = rowsOf(r)
    if (used + n <= k) { out.push(r); used += n; continue }
    if (r.kind === 'code' && k - used > 0) { out.push({ ...r, lines: r.lines.slice(0, k - used) }); used = k }
    break
  }
  return { rows: out, hidden: rowCount(rows) - used }
}

/** What git said, as the evidence reads it. */
type GitFacts = Pick<FlightGit, 'checkedOut' | 'tip' | 'error' | 'hashes' | 'baseName' | 'touched'> | undefined

/** The evidence of one phase, as the vault and git gave it (register.tsx reads it; the builder lays it out). */
export type EvidenceView =
  | { n: 1; hasMd: boolean; ac: { text: string }[]; beh: { today: string[]; after: string[] } }
  | { n: 2; hasArch: boolean; approach: string; tasks: TaskDoc[]; status: Record<string, string>; folder: string | null }
  | { n: 3; rows: PlanRow[]; tasks: TaskDoc[]; viewed: { n: number; m: number; stale: string[] } }
  | {
    n: 4; findings: Finding[]; picks: Record<string, string>; hasVerification: boolean; ac: { text: string; status: string; evidence: string }[]
    rows: PlanRow[]; composeDim: boolean; composeKey: string
  }
  | { n: 5; rows: PlanRow[]; cons: Consequence[] }

/** The GATE line as the vault and the round state word it: its glyph and tone, its text; `current` (state `gate`) leaves the text undimmed. */
export type GateLineView = { glyph: string; color: string; text: string; current: boolean }

/** The open gate's card as the render read it: the options, where they came from, the summary, and the compact-first row's facts. */
export type CardView = {
  options: FlightOption[]
  source: 'marker' | 'card' | 'standard'
  /** Findings, unviewed files, the ask (or MY READ, or the verdict), joined; '' when none. */
  summary: string
  /** `settings.compact`; the percent the row shows (null on `never` or not known); at or past *compact at*; the toggle. */
  mode: string
  pct: number | null
  hotCtx: boolean
  compactFirst: boolean
  /** Claude is working (every option dim); a reply is on its way (the options dim). */
  busy: boolean
  pending: boolean
  /** The open gate's page is on screen: the options take their letters (OPTION_KEYS). */
  hotkeys: boolean
}

/** The page a tab shows: the GATE line, the facts, the widths, the row budget and the fixed rows around the evidence. */
export type PageView = {
  reqId: string
  n: number
  kind: 'req' | 'bug'
  line: GateLineView
  /** The open gate's own tab (`gate:<REQ>`); otherwise `phase:<REQ>:<n>`. */
  gate: boolean
  height: Exclude<FlightHeight, 'band'>
  /** The band's width less its padding, and the story's. */
  width: number
  narrow: boolean
  wideStory: boolean
  storyW: number
  foldAt: number
  terminal: boolean
  now: number
  git: GitFacts
  marks: Record<string, string> | undefined
  /** The rows the band gives the page. */
  budget: number
  /** The chrome above the page and the GATE line. */
  chromeRows: number
  /** The story's head rows (the STORY line, its preface, its missing-sections note), drawn by register.tsx. */
  topRows: number
  storyHere: boolean
  /** `⤢ …`: the row at open that offers the evidence. */
  openRow: boolean
  /** A reply to this gate is on its way (the page says so instead of the options). */
  sent: boolean
  /** The open gate's card (null: no card — not the open gate). */
  card: CardView | null
  secs: StorySec[]
  pins: string[]
  so: { n: number; lanes: LaneCard[]; tasks: { done: number; total: number } } | null
  evidence: EvidenceView | null
  /** The model's note at the open gate (buildAside): its slot and the rows it takes. Absent or null: no aside, the 0.11.0 page. */
  aside?: AsideSlot | null
}

/** The page's surface, which card height the floor rule chose (0 as is, 1 no compact row, 2 no summary either), and the roots to draw. */
export type BuiltPage = {
  surfaceId: string
  message: ReturnType<typeof pageMessage>
  fold: { card: number | null; collapsed: boolean; scrolls: boolean }
  roots: { so: string[]; story: string[]; blocks: string[] }
}

const pageMessage = (surfaceId: string, components: Record<string, unknown>[], dataModel: Record<string, unknown>) => ({
  version: '1.0',
  createSurface: { surfaceId, catalogId: CATALOG_ID, components, dataModel },
})

/** `TASK-003` → `T3`. */
const tShort = (id: string) => `T${Number(/(\d+)$/.exec(id)?.[1] ?? 0) || id}`
const seenOf = (g: GitFacts, marks: Record<string, string> | undefined, path: string): Seen => {
  const k = pathKey(path)
  const mark = marks?.[k]
  return !!mark && mark === g?.hashes[k] ? 'seen' : mark ? 'stale' : 'no'
}
/** The committed-only warning and git's state, the lines above a files grid. `empty`: what an empty grid says. */
const gitLines = (g: GitFacts, empty: string | null): { pre: Line[]; header: boolean } => {
  const pre: Line[] = []
  if (g && g.checkedOut === false) pre.push({ text: `committed only — ${g.tip} is not checked out here`, color: C.amber })
  if (!g) pre.push({ text: 'asking git…', color: C.dim })
  else if (g.error) pre.push({ text: g.error, color: C.red })
  else if (empty !== null) pre.push({ text: empty, color: C.dim })
  return { pre, header: !!g && !g.error && empty === null }
}

/** The five pages' evidence, as blocks (0.11.0's specPage … shipPage, their JSX now the adapters'). */
function evidenceBlocks(v: PageView, e: EvidenceView): Block[] {
  const W = v.width
  const BW = W - 2 // a block's body: two columns in
  const g = v.git
  const acRows = (rows: { text: string }[]): CheckRow[] => rows.flatMap((r, i) => wrapTo(plainMd(criterionTitle(r.text)), BW - 5).map((l, j) => (
    { glyph: j ? null : { g: '·', tone: C.faint }, n: j ? null : String(i + 1), text: l })))
  const checklist = (rows: CheckRow[], note: Line | null, glyphs = true): Kid => ({
    component: 'Checklist', props: p => ({ rows: { '@path': `${p}/rows` } }), rows: rows.length + (note ? 1 : 0), view: { form: 'check', glyphs, rows, note },
  })
  if (e.n === 1) {
    const behRows = (label: string, ls: string[]) => ls.flatMap(l => wrapTo(plainMd(l), BW - 7)).map((l, j) => ({ key: j ? '' : label, value: l }))
    const pairs = [...behRows('today', e.beh.today), ...behRows('after', e.beh.after)]
    return [
      ...(e.beh.today.length || e.beh.after.length
        ? [blk('BEHAVIOUR', 'BEHAVIOUR', null, [{ component: 'KeyValue', props: p => ({ pairs: { '@path': `${p}/pairs` } }), rows: pairs.length, view: { pairs, keyW: 7 } }], { gist: 'today → after' })] : []),
      blk('ACCEPTANCE CRITERIA', 'ACCEPTANCE CRITERIA', String(e.ac.length),
        [checklist(e.ac.length ? acRows(e.ac) : [], e.ac.length ? null : { text: e.hasMd ? 'none written' : 'no requirement on disk yet', color: C.dim })], { gist: `${e.ac.length} criteria` }),
    ]
  }
  if (e.n === 2) {
    const tiers = tiersOf(e.tasks)
    const tasks = e.tasks
    const found = e.approach ? para(clip(e.approach, 600), BW) : [oneRow(e.hasArch ? 'no Approach section' : 'no architecture on disk yet', C.dim)]
    const taskRows: TaskRow[] = rails(tiers).map(r => {
      const status = (Object.hasOwn(e.status, r.task.id) ? e.status[r.task.id] : undefined) ?? r.task.status
      const tone = isLanded(status) ? C.ok : /fail|block/.test(status) ? C.red : /progress/.test(status) ? C.link : C.faint
      return { rail: r.rail, id: r.task.id, tone, title: plainMd(r.task.title || r.task.goal), path: `${e.folder}/tasks/${r.task.id}.md` }
    })
    const note = tasks.length === 0 ? { text: 'no task files yet', color: C.dim } : null
    const taskBlock = blk('TASKS', 'TASKS', tasks.length ? `${tasks.length} · ${tiers.length} tier${tiers.length === 1 ? '' : 's'}${tiers.some(t => t.length > 1) ? ` · ${Math.max(...tiers.map(t => t.length))} parallel lanes` : ''}` : '0', [
      { component: 'Checklist', props: p => ({ rows: { '@path': `${p}/rows` } }), rows: taskRows.length + (note ? 1 : 0), view: { form: 'tasks', rows: taskRows, note } },
    ], { gist: `${tasks.length} task${tasks.length === 1 ? '' : 's'}` })
    return [blk('CLAUDE FOUND', 'CLAUDE FOUND', null, [md(found)], { gist: e.approach || 'the Approach' }), taskBlock]
  }
  if (e.n === 3) {
    const { rows, tasks, viewed: vw } = e
    const fit = Math.max(0, Math.floor((W - 2 - 3 - 28 - 12) / 4))
    const cols = tasks.slice(0, fit)
    const sorted = rows.slice().sort((a, b) => (a.tasks.length ? 0 : 1) - (b.tasks.length ? 0 : 1) || (a.tasks[0] ?? '').localeCompare(b.tasks[0] ?? '') || a.path.localeCompare(b.path))
    const count = `${tasks.length} task${tasks.length === 1 ? '' : 's'} · ${rows.length} file${rows.length === 1 ? '' : 's'} · viewed ${vw.n}/${vw.m}${vw.stale.length ? ` · ${vw.stale.length} changed since viewed` : ''}`
    const { pre, header } = gitLines(g, rows.length === 0 ? 'the tree matches the base' : null)
    const fileRows: FileRow[] = sorted.map(r => ({ path: r.path, seen: seenOf(g, v.marks, r.path), on: cols.map(t => r.tasks.includes(t.id)), touched: r.touched }))
    const legend = rows.length ? `◉ viewed  ○ not yet  ~ changed since${tasks.length > cols.length ? ` · ${tasks.length - cols.length} more task columns at a wider width` : ''}` : null
    return [
      blk('FILES', 'FILES', count, [{
        component: 'DiffStat', props: p => ({ rows: { '@path': `${p}/rows` } }), rows: pre.length + (header ? 1 : 0) + fileRows.length + (legend ? 1 : 0),
        view: { form: 'files', pre, header, cols: cols.map(t => tShort(t.id)), rows: fileRows, room: W - 20 - cols.length * 4, legend },
      }], { keep: KEEP.grid, gist: count }),
    ]
  }
  if (e.n === 4) {
    const { rows, findings: allFindings, picks } = e
    const needCall = (f: Finding) => f.needsDecision || !!f.disagreement
    const calls = allFindings.filter(needCall).length
    const met = e.ac.filter(a => a.status === 'pass').length
    const reply = (() => {
      const by: Record<string, string[]> = { fix: [], accept: [], defer: [] }
      for (const [id, d] of Object.entries(picks)) by[d]?.push(id)
      return ['fix', 'accept', 'defer'].filter(k => by[k]?.length).map(k => `${k} ${by[k]?.join(',')}`).join(' · ')
    })()
    const sevTone = (s: string) => (/crit|major/.test(s) ? C.red : /minor/.test(s) ? C.amber : C.faint)
    const narrow = v.narrow
    const wW = Math.min(26, Math.floor(W * 0.24))
    const ordered = [...allFindings.filter(needCall), ...allFindings.filter(f => !needCall(f))]
    const textW = narrow ? BW - 12 : BW - 5 - 9 - wW - 11
    const findingRows: FindingRow[] = ordered.map(f => {
      const m = /^(.*?):(\d+)/.exec(f.where)
      const picked = picks[f.id]
      return {
        id: f.id, sevTone: sevTone(f.severity), sev: clip(f.severity, narrow ? 7 : 8),
        where: f.where ? (m ? { key: `find-${f.id}`, path: m[1] ?? f.where, line: Number(m[2]), label: clip(f.where, wW - 2) } : { key: `find-${f.id}`, path: f.where, label: clip(f.where, wW - 2) }) : null,
        pick: { label: picked ?? (needCall(f) ? 'call' : 'fix'), color: !picked && needCall(f) ? C.amber : picked ? undefined : C.dim }, picked,
        lines: [
          ...wrapTo(plainMd(f.text), textW).map(t => ({ t, tone: undefined as string | undefined })),
          ...(f.disagreement ? wrapTo(`split: ${f.disagreement}`, textW).map(t => ({ t, tone: C.amber as string | undefined })) : []),
        ],
      }
    })
    const planned = rows.filter(r => r.planned).length, touched = rows.filter(r => r.touched).length
    const surprises = rows.filter(r => r.planned !== !!r.touched).length
    const findingsCount = `${allFindings.length}${calls ? ` · ${calls} need${calls === 1 ? 's' : ''} a call` : ''}`
    const pre: Line[] = allFindings.length === 0 ? [{ text: e.hasVerification ? 'no findings table yet' : 'no verification.md yet', color: C.dim }] : []
    const header = allFindings.length > 0 && !narrow
    const bodyRows = pre.length + (header ? 1 : 0) + findingRows.reduce((a, f) => a + 1 + (narrow ? f.lines.length : Math.max(0, f.lines.length - 1)), 0)
    const compose = reply ? { reply, label: `send “${clip(reply, 48)}”`, dim: e.composeDim, hotkey: e.composeKey } : null
    const findings = blk('FINDINGS', 'FINDINGS', String(allFindings.length), [{
      component: 'FindingsGrid', props: p => ({ rows: { '@path': `${p}/rows` }, action: { event: { name: 'finding.pick' } } }), rows: bodyRows + (compose ? 1 : 0),
      view: { pre, header, narrow, wW, rows: findingRows, compose },
    }], { keep: KEEP.grid, gist: findingsCount, rows: 2 + bodyRows + (compose ? 2 : 0) })
    const acBody: CheckRow[] = e.ac.flatMap((a, i) => {
      const glyph = a.status === 'pass' ? '✓' : a.status === 'fail' ? '✗' : a.status === 'partial' ? '◐' : '○'
      const tone = a.status === 'pass' ? C.ok : a.status === 'fail' ? C.red : a.status === 'partial' ? C.amber : C.faint
      const ls = wrapTo(plainMd(criterionTitle(a.text)), BW - 5)
      const ev = a.status !== 'pass' && a.evidence ? wrapTo(`· ${a.evidence}`, BW - 5) : []
      return [...ls.map(t => ({ t, c: undefined as string | undefined })), ...ev.map(t => ({ t, c: (a.status === 'fail' ? C.red : C.amber) as string | undefined }))].map((x, j) => (
        { glyph: j ? null : { g: glyph, tone }, n: j ? null : String(i + 1), text: x.t, ...(x.c === undefined ? {} : { color: x.c }) }
      ))
    })
    return [
      findings,
      blk('ACCEPTANCE CRITERIA', 'ACCEPTANCE CRITERIA', e.ac.length ? `${met}/${e.ac.length} met` : '0',
        [checklist(acBody, e.ac.length === 0 ? { text: 'no acceptance check in verification.md yet', color: C.dim } : null)], { gist: e.ac.length ? `${met}/${e.ac.length} met` : 'none' }),
      planBlock(v, rows, `${planned} planned · ${touched} touched${g?.baseName ? ` · vs ${g.baseName}` : ''}${surprises ? ` · ${surprises} surprise${surprises > 1 ? 's' : ''}` : ''}`),
    ]
  }
  const { rows, cons } = e
  const touched = rows.filter(r => r.touched).sort((a, b) => ((b.touched?.add ?? 0) + (b.touched?.del ?? 0)) - ((a.touched?.add ?? 0) + (a.touched?.del ?? 0)))
  const adds = touched.reduce((a, r) => a + (r.touched?.add ?? 0), 0), dels = touched.reduce((a, r) => a + (r.touched?.del ?? 0), 0)
  const maxN = Math.max(1, ...touched.map(r => (r.touched?.add ?? 0) + (r.touched?.del ?? 0)))
  const barW = Math.min(22, Math.max(8, Math.floor(W * 0.2)))
  const plusMinus = (a: number, d: number) => {
    const t = Math.max(a + d > 0 ? 1 : 0, Math.round(((a + d) / maxN) * barW))
    return { t, p: a + d ? Math.round((t * a) / (a + d)) : 0 }
  }
  const diffstat = `${touched.length} file${touched.length === 1 ? '' : 's'} · +${adds} −${dels}${g?.baseName ? ` · vs ${g.baseName}` : ''}`
  const steps: CheckRow[] = cons.flatMap((x, i) => wrapTo(x.text, BW - 3).map((t, j) => ({ glyph: null, n: j ? null : String(i + 1), text: t, ...(x.tone === 'warn' ? { color: C.amber } : {}) })))
  const statRows: StatRow[] = touched.map(r => ({
    path: r.path, label: clip(r.path, W - barW - 12), n: (r.touched?.add ?? 0) + (r.touched?.del ?? 0), ...plusMinus(r.touched?.add ?? 0, r.touched?.del ?? 0),
  }))
  const pre: Line[] = touched.length === 0 ? [{ text: g ? 'the tree matches the base' : 'asking git…', color: C.dim }] : []
  return [
    blk('WHAT APPROVING SETS IN MOTION', 'WHAT APPROVING SETS IN MOTION', null, [
      checklist(steps, cons.length === 0 ? { text: 'no drafts on disk yet — wrapup writes commits-draft.md, pr-draft.md and merge-checklist.md', color: C.dim } : null, false),
    ], { gist: `${cons.length} step${cons.length === 1 ? '' : 's'}` }),
    blk('DIFFSTAT', 'DIFFSTAT', diffstat, [{
      component: 'DiffStat', props: p => ({ rows: { '@path': `${p}/rows` } }), rows: pre.length + statRows.length, view: { form: 'stat', pre, rows: statRows, barW },
    }], { gist: diffstat }),
  ]
}

/** Plan vs actual: one row per file the plan names or the tree changed; a file nobody planned, or planned and untouched, is a surprise. */
function planBlock(v: PageView, rows: PlanRow[], count: string): Block {
  const { pre, header } = gitLines(v.git, rows.length === 0 ? 'nothing planned and nothing changed' : null)
  const cells: PlanCell[] = rows.map(r => ({
    path: r.path, seen: r.touched ? seenOf(v.git, v.marks, r.path) : null, touched: r.touched,
    word: !r.planned ? 'surprise' : !r.touched ? 'not touched' : 'planned', color: r.planned && r.touched ? C.faint : C.amber,
  }))
  return blk('PLAN VS ACTUAL', 'PLAN VS ACTUAL', count, [{
    component: 'PlanVsActual', props: p => ({ rows: { '@path': `${p}/rows` } }), rows: pre.length + (header ? 1 : 0) + cells.length, view: { pre, header, rows: cells, room: v.width - 32 },
  }], { gist: count })
}

/** While a phase is in progress: the agents flying for it, what each is doing (AgentCard, compact). */
function soFarBlock(so: NonNullable<PageView['so']>): Block | null {
  const { lanes, tasks } = so
  if (!lanes.length && !(so.n === 3 && tasks.total)) return null
  return blk('SO FAR', 'SO FAR', so.n === 3 && tasks.total ? `${tasks.done}/${tasks.total} tasks` : null, [
    ...lanes.map((l): Kid => ({ component: 'AgentCard', props: p => ({ agentId: { '@path': `${p}/agent` }, role: { '@path': `${p}/agent` }, task: { '@path': `${p}/task` }, compact: true }), rows: 1, view: l })),
    ...(lanes.length ? [] : [md([oneRow('no agent flying right now', C.dim)])]),
  ])
}

/** A story section's visible rows, split into the components that draw them: a diagram, the files, the prose. */
function storyKids(rows: MdRow[], w: number, git: GitFacts): Kid[] {
  const kindOf = (r: MdRow) => (r.kind === 'art' || (r.kind === 'code' && r.lang === 'mermaid') ? 'DiagramBlock' : r.kind === 'fhead' || r.kind === 'file' ? 'DiffStat' : 'Markdown')
  const runs: { component: string; rows: MdRow[] }[] = []
  for (const r of rows) {
    const k = kindOf(r)
    const last = runs[runs.length - 1]
    if (last && last.component === k) last.rows.push(r)
    else runs.push({ component: k, rows: [r] })
  }
  return runs.map(run => {
    const n = run.rows.reduce((a, r) => a + (r.kind === 'one' ? 1 : rowsOf(r)), 0)
    if (run.component === 'Markdown') return { ...md(run.rows, w), rows: n }
    if (run.component === 'DiagramBlock') {
      const src = run.rows.map(r => (r.kind === 'code' ? r.lines.join('\n') : '')).join('\n')
      return { component: 'DiagramBlock', props: p => ({ mermaid: { '@path': `${p}/mermaid` } }), rows: n, view: { rows: run.rows, w, mermaid: src } }
    }
    // The story's files (WHAT CHANGED): below 110 columns each with its diff cell, from git's touched list.
    const touched: Record<string, FlightTouched | null> = {}
    for (const r of run.rows) {
      if (r.kind !== 'file') continue
      const k = pathKey(r.file.path)
      touched[k] = (git?.touched ?? []).find(t => pathKey(t.path) === k || pathKey(t.path).endsWith(`/${k}`)) ?? null
    }
    return { component: 'DiffStat', props: p => ({ rows: { '@path': `${p}/rows` } }), rows: n, view: { form: 'story', rows: run.rows, w, touched } }
  })
}

/** What the GateCard adapter draws below the rule: the summary rows, the options' form, the consequence, the note, the compact row. */
export type CardDraw = {
  summary: Line[]
  stacked: boolean
  dim: boolean
  /** The recommended option's consequence, inline only: its letter (`a ` or ''), its text. */
  cons: { key: string; text: string } | null
  standard: boolean
  compact: { on: boolean; dim: boolean; pct: number | null; hot: boolean; suggest: boolean; busy: boolean } | null
}

/**
 * The gate's card at this width (0.11.0's gateCard, its arithmetic): from 110 columns the options inline (a wrapping
 * row), below it stacked one per row with each one's consequence; then the recommended one's consequence (inline only),
 * the standard-options note, and `[ ⟳ compact first ]`. Returns its rows by construction; the floor rule (D8) may drop
 * the compact row and then the summary.
 */
function cardOf(v: PageView, k: CardView, { dropCompact = false, dropSummary = false }: { dropCompact?: boolean; dropSummary?: boolean } = {}): { rows: number; draw: CardDraw } {
  const W = v.width
  const { options, source, mode } = k
  const stacked = !v.wideStory
  const recI = Math.max(0, options.findIndex(o => o.recommended))
  const shownCons = options[recI]
  const labelOf = (o: FlightOption) => `${o.label}${o.recommended ? ' (recommended)' : ''}`
  const summaryRows = k.summary && !dropSummary ? wrapTo(plainMd(k.summary), W - 2).map(text => ({ text })) : []
  const optRows = options.length === 0 ? 1 : stacked ? options.length : optionRows(options.map(labelOf), W - 2, k.hotkeys)
  const cons = !stacked && shownCons?.consequence ? { key: k.hotkeys && OPTION_KEYS[recI] ? `${OPTION_KEYS[recI]} ` : '', text: shownCons.consequence } : null
  const standard = source === 'standard'
  const compact = mode !== 'never' && options.length && !dropCompact
    ? { on: k.compactFirst, dim: k.busy || (mode === 'suggest' && !k.hotCtx && !k.compactFirst), pct: k.pct, hot: k.hotCtx, suggest: mode === 'suggest' && k.hotCtx, busy: k.busy }
    : null
  const rows = summaryRows.length + optRows + (cons ? 1 : 0) + (standard ? 1 : 0) + (compact ? 1 : 0)
  return { rows, draw: { summary: summaryRows, stacked, dim: k.busy || k.pending, cons, standard, compact } }
}

/** A gate's name as the catalog spells it (GateCard.gate). */
const gateName = (kind: 'req' | 'bug', n: number) => (kind === 'bug' ? 'bugfix' : STORY_GATES[n - 1] ?? 'ship')

/** A tab not reached yet: its GATE line and one dim note, nothing else (`phase:<REQ>:<n>`, a GateCard with no evidence). */
export function buildTodoPage(v: { reqId: string; n: number; kind: 'req' | 'bug'; line: GateLineView; note: string }) {
  const surfaceId = `phase:${v.reqId}:${v.n}`
  return {
    surfaceId,
    message: pageMessage(surfaceId, [{ id: 'root', component: 'GateCard', reqId: v.reqId, gate: gateName(v.kind, v.n), evidence: [], options: [] }],
      { v: { root: { line: v.line, tail: '', note: v.note } } }),
  }
}

/**
 * The phase page's evidence surface, folded to fit (phasePage's floor rule, moved): when even the fixed parts and one
 * row per block exceed the band, drop the compact row, then the summary line, then collapse the whole story to one
 * `STORY · n sections ›` row, and only then let the engine scroll. Then fold to fit (model.ts fitStory): the story
 * sections, then the evidence blocks, in page order; the section the reader unfolded last wins the compact row back.
 */
export function buildPage(v: PageView): BuiltPage {
  const W = v.width
  const { height, secs, pins, budget, wideStory } = v
  const so = v.so ? soFarBlock(v.so) : null
  const blocks = v.evidence ? evidenceBlocks(v, v.evidence) : []
  const aside = v.gate && v.aside ? v.aside : null // only the open gate's page holds a note
  let fixedRows = v.chromeRows + (so ? blockRows(so) : 0) + v.topRows + (aside ? aside.rows : 0)
  const storyFolds = height === 'max' ? secs.length : secs.some(s => s.label === 'IN ONE BREATH') ? 1 : 0
  const blockFolds = height === 'max' ? blocks.length : 0
  const variants = v.gate && !v.sent && v.card
    ? [cardOf(v, v.card), cardOf(v, v.card, { dropCompact: true }), cardOf(v, v.card, { dropCompact: true, dropSummary: true })] : null
  const cards = variants ? variants.map(x => x.rows) : null
  let ci: number | null = cards ? 0 : null
  const cardRows = () => (v.gate ? 1 + (v.sent ? 1 : ci === null || !cards ? 0 : cards[ci] ?? 0) : 0) // the rule over the options, then the options
  const fixedAll = () => fixedRows + (v.openRow ? 1 : 0) + cardRows()
  const leanest = (folds: number) => {
    ci = cards ? 0 : null
    if (ci !== null && fixedAll() + folds > budget) ci = 1
    if (ci !== null && fixedAll() + folds > budget) ci = 2
    return fixedAll() + folds <= budget
  }
  let fitsAll = leanest(storyFolds + blockFolds)
  const collapsed = !fitsAll && v.storyHere && secs.length > 0 && !pins.includes(STORY_ALL)
  if (collapsed) { fixedRows += 1 - v.topRows; fitsAll = leanest(blockFolds) }
  const scrolls = !fitsAll

  const fitSecs = collapsed ? [] : height === 'max' ? secs : secs.filter(s => s.label === 'IN ONE BREATH')
  const fitList: FitSection[] = [
    ...fitSecs.map(s => ({ key: s.label, rows: storySecRows(s, wideStory), keep: s.keep, gist: s.gist })),
    ...blocks.map(b => ({ key: `block:${b.key}`, rows: blockRows(b), keep: b.keep ?? KEEP.evidence, gist: b.gist ?? b.count ?? '' })),
  ]
  const wanted = height === 'open' ? ['IN ONE BREATH'] : pins
  const fit = () => fitStory(fitList, budget - fixedAll(), W, wanted, { solo: !wideStory && height === 'max', headW: wideStory ? DEBRIEF_GUTTER : 14 })
  let plan = fit()
  const newest = wanted.filter(k => fitList.some(f => f.key === k)).pop()
  if (ci !== null && cards && !scrolls && newest && (plan.cut[newest] || !plan.open.includes(newest))) {
    if ((cards[1] ?? 0) < (cards[ci] ?? 0)) { ci = 1; plan = fit() }
  }
  const isOpen = (key: string) => plan.open.includes(key)

  const components: Record<string, unknown>[] = []
  const views: Record<string, unknown> = {}
  const put = (id: string, component: string, props: Record<string, unknown>, view: Record<string, unknown>) => {
    components.push({ id, component, ...props })
    views[id] = view
  }
  const kids = (id: string, ks: Kid[]) => ks.map((k, j) => { const kid = `${id}-${j}`; put(kid, k.component, k.props(`/v/${kid}`), k.view); return kid })
  /** A block as a Section: `block` (0.11.0's Sec, or its folded row). */
  const section = (id: string, b: Block, folded: boolean) => {
    const base = { title: b.title, count: b.count, key: b.key, btn: `fold-${slug(b.key)}`, foldText: clip(b.gist ?? b.count ?? '', Math.max(1, W - b.title.length - 6)) }
    put(id, 'Section', { title: b.title, folded, children: folded ? [] : kids(id, b.kids) }, { ...base, form: 'block' })
    return id
  }
  const soIds = so ? [section('so', so, false)] : []
  const storyIds = fitSecs.map((s, i) => {
    const id = `story-${i}`
    const key = s.label
    const gist = plan.gists[key] ?? ''
    const open = isOpen(key)
    const base = {
      form: 'story', key, btn: `story-${slug(key)}`, shown: s.shown, short: s.short, long: s.long, pair: s.pair, gist,
      headGist: s.rows.some(r => r.kind === 'file') ? gist : '', pinned: pins.includes(key), wide: wideStory, openHeight: height === 'open', width: W,
    }
    if (!open) { put(id, 'Section', { title: s.shown, folded: true, children: [] }, base); return id }
    const cutAt = plan.cut[key]
    const headRows = s.pair ? 0 : wideStory ? (s.long ? 1 : 0) : 1
    const { rows, hidden } = cutAt ? takeRows(s.rows, Math.max(0, cutAt - headRows - 1)) : { rows: s.rows, hidden: 0 }
    const shown: MdRow[] = [...rows, ...(hidden ? [oneRow(`… ${hidden} more row${hidden === 1 ? '' : 's'} — ${wideStory ? 'fold another section, or ' : `widen to ${v.foldAt}+ cols, or `}open debrief.md`, C.dim)] : [])]
    put(id, 'Section', { title: s.shown, folded: false, children: kids(id, storyKids(shown, v.storyW, v.git)) }, base)
    return id
  })
  const blockIds = blocks.map((b, i) => section(`block-${i}`, b, !isOpen(`block:${b.key}`)))
  // The options, each its own GateOption: what it says and does as data, the press an action name (ctx.choose).
  const chosen = variants && ci !== null ? variants[ci] ?? null : null
  const options = chosen && v.card ? v.card.options : []
  const optionIds = options.map((o, i) => {
    const id = `opt-${i}`
    // Keyed by the option's head (its identity at this gate, not its changing text); a head two options share gets its place.
    const head = optionHead(o.label)
    const key = options.findIndex(x => optionHead(x.label) === head) === i ? `opt-${head}` : `opt-${head}-${i}`
    const hotkey = v.card?.hotkeys ? OPTION_KEYS[i] : undefined
    put(id, 'GateOption', {
      label: o.label, recommended: o.recommended, consequence: o.consequence, needsArg: o.needsArg, ...(hotkey ? { hotkey } : {}),
      action: { event: { name: 'gate.choose', context: { index: i } } },
    }, { key, stacked: chosen?.draw.stacked ?? false, dim: chosen?.draw.dim ?? false })
    return id
  })
  put('root', 'GateCard', { reqId: v.reqId, gate: gateName(v.kind, v.n), evidence: [...soIds, ...storyIds, ...blockIds], options: optionIds }, {
    line: v.line, tail: scrolls ? ' · taller than the band — it scrolls' : '', topAt: soIds.length,
    gate: v.gate, sent: v.gate && v.sent, card: chosen?.draw ?? null, empty: options.length === 0,
    ...(aside ? { aside: { dropped: aside.dropped, notice: aside.notice } } : {}),
  })
  const surfaceId = v.gate ? `gate:${v.reqId}` : `phase:${v.reqId}:${v.n}`
  return {
    surfaceId,
    message: pageMessage(surfaceId, components, { v: views, width: W, terminal: v.terminal }),
    fold: { card: ci, collapsed, scrolls },
    roots: { so: soIds, story: storyIds, blocks: blockIds },
  }
}

// ---------- the aside (REQ-004 TASK-009): the model's note at the open gate, laid out to rows ----------

/** What the GateCard draws for the note: the label row's drop count and the rows the slot takes (its blank line included), or the one-line notice instead. */
export type AsideSlot = { rows: number; dropped: number; notice: string | null }
/**
 * The note as the page draws it: its slot, and its own surface (`aside:<REQ>`, null for a notice) to map from `root`.
 * Every id but the root is the checked one with `aside-` in front, so no key it draws can meet one of the page's (`opt-*`
 * included); the root keeps `root`, the id the catalog's checkSurface requires of every surface.
 */
export type BuiltAside = { slot: AsideSlot; surfaceId: string; root: string; message: ReturnType<typeof pageMessage> | null }

/** A DiagramBlock in a note draws at most this many rows (source, caption, and the `… n more rows` line), so it never makes the page scroll. */
export const ASIDE_DIAGRAM_ROWS = 8
/** A KeyValue in a note draws at most this many rows (its pairs, then the `… n more rows` line), as a DiagramBlock is cut. */
export const ASIDE_KEYVALUE_ROWS = 8
/** A Callout's tone, as the glyph before its text. */
const CALLOUT_TONE: Record<string, Line> = { info: { text: '•', color: C.link }, warn: { text: '⚠', color: C.amber }, risk: { text: '⚠', color: C.red } }
/** Model text drawn as text only: no control or format character reaches the terminal. */
const plainText = (s: unknown) => (typeof s === 'string' ? s : '').replace(/[\p{Cc}\p{Cf}]/gu, ' ')
const shownValue = (x: unknown) => plainText(typeof x === 'string' ? x : JSON.stringify(x) ?? '')
const wrapped = (text: string, w: number) => { const ls = wrapTo(text, w); return ls.length ? ls : [' '] }
/** KeyValue's `pairs` as rows: an object's entries, a list of `[key, value]` or `{ key, value }`, or one bare value. */
const pairsOf = (p: unknown): { key: string; value: string }[] => {
  if (Array.isArray(p)) {
    return p.map(x => (Array.isArray(x) ? { key: shownValue(x[0] ?? ''), value: shownValue(x[1] ?? '') }
      : x !== null && typeof x === 'object' && Object.hasOwn(x, 'key') ? { key: shownValue((x as { key: unknown }).key), value: shownValue((x as { value?: unknown }).value ?? '') }
      : { key: '', value: shownValue(x) }))
  }
  if (p !== null && typeof p === 'object') return Object.entries(p).map(([key, x]) => ({ key: plainText(key), value: shownValue(x) }))
  return [{ key: '', value: shownValue(p) }]
}

/**
 * The checked aside (aside.ts checkAside) as rows: a notice is one dim line; an accepted note is the `Claude's note`
 * label, then what its root reaches, wrapped to the band two columns in (a Callout's children two more). A Note is its
 * text; a Callout its tone's glyph, its text, then its children; a FileLink one link; a KeyValue one row per pair; a
 * DiagramBlock its source (`Code`, never mermaid-ascii) and its caption. Only the five model components are laid out,
 * whatever the surface holds. Null: nothing to draw (refused, or no root).
 */
export function buildAside(r: AsideResult, v: { reqId: string; width: number; terminal: boolean }): BuiltAside | null {
  const surfaceId = `aside:${v.reqId}`
  if (r.notice !== null) return { slot: { rows: 2, dropped: 0, notice: r.notice }, surfaceId, root: 'root', message: null }
  const s = r.surface
  if (!s) return null
  const components: Record<string, unknown>[] = []
  const views: Record<string, unknown> = {}
  const seen = new Set<string>()
  let rows = 0
  const walk = (id: string, w: number): string | null => {
    const c = Object.hasOwn(s.components, id) ? s.components[id] : undefined
    if (!c || seen.has(id) || !Object.hasOwn(ALLOWED, c.component)) return null
    seen.add(id)
    const pid = id === s.root ? 'root' : `aside-${id}`
    const put = (props: Record<string, unknown>, view: Record<string, unknown>) => { components.push({ id: pid, component: c.component, ...props }); views[pid] = view }
    switch (c.component) {
      case 'Note': {
        const lines = wrapped(plainText(c.text), w)
        rows += lines.length
        put({ text: { '@path': `/v/${pid}/text` } }, { text: plainText(c.text), rows: lines.map(text => ({ text })) })
        break
      }
      case 'Callout': {
        const tone = typeof c.tone === 'string' && Object.hasOwn(CALLOUT_TONE, c.tone) ? c.tone : 'info'
        const lines = wrapped(plainText(c.text), w - 2)
        rows += lines.length
        const kids = (Array.isArray(c.children) ? c.children : []).map(k => walk(String(k), w - 2)).filter((k): k is string => k !== null)
        put({ tone, text: { '@path': `/v/${pid}/text` }, children: kids }, { text: plainText(c.text), glyph: CALLOUT_TONE[tone], rows: lines.map(text => ({ text })) })
        break
      }
      case 'FileLink': {
        rows += 1
        put({
          path: c.path, ...(typeof c.line === 'number' ? { line: c.line } : {}), ...(typeof c.label === 'string' ? { label: plainText(c.label) } : {}),
        }, {})
        break
      }
      case 'KeyValue': {
        const all = pairsOf(c.pairs)
        // Cut as a DiagramBlock is: the last row says how many pairs are left, and the rows count at the cap.
        const pairs = all.length > ASIDE_KEYVALUE_ROWS ? all.slice(0, ASIDE_KEYVALUE_ROWS - 1) : all
        const hidden = all.length - pairs.length
        const keyW = Math.min(20, Math.max(0, ...pairs.map(p => p.key.length)) + 2)
        rows += hidden ? ASIDE_KEYVALUE_ROWS : pairs.length
        const more: Line | null = hidden ? { text: `… ${hidden} more rows`, color: C.dim } : null // hidden is 2 or more: the cut keeps one row fewer than the cap
        put({ pairs: { '@path': `/v/${pid}/pairs` } }, { keyW, pairs: pairs.map(p => ({ key: clip(p.key, keyW - 1), value: p.value })), more })
        break
      }
      case 'DiagramBlock': {
        const lines = (typeof c.mermaid === 'string' ? c.mermaid : '').split(/\r?\n/).map(plainText)
        const caption = typeof c.caption === 'string' ? plainText(c.caption) : ''
        const all: StoryRow[] = [{ kind: 'code', lang: 'mermaid', lines }, ...(caption ? [{ kind: 'note' as const, text: caption }] : [])]
        // Cut as a long story section is cut (takeRows), its last row saying how much is left.
        const cut = rowCount(all) > ASIDE_DIAGRAM_ROWS ? takeRows(all, ASIDE_DIAGRAM_ROWS - 1) : null
        const md: MdRow[] = cut ? [...cut.rows, oneRow(`… ${cut.hidden} more rows of the diagram`, C.dim)] : all
        rows += cut ? ASIDE_DIAGRAM_ROWS : rowCount(all)
        put({ mermaid: { '@path': `/v/${pid}/mermaid` } }, { mermaid: lines.join('\n'), rows: md, w })
        break
      }
      default: return null
    }
    return pid
  }
  const root = walk(s.root, v.width - 2)
  if (root === null) return null
  return {
    slot: { rows: 2 + rows, dropped: r.dropped, notice: null }, surfaceId, root,
    message: pageMessage(surfaceId, components, { v: views, width: v.width, terminal: v.terminal }),
  }
}
