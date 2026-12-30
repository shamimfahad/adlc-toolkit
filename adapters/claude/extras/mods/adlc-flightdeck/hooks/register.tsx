// ADLC Flight Deck — the cockpit: one REQ, phase by phase, pinned beside the transcript.
//
// Why a mod and not the statusline script: the script is polled on Claude Code's own
// schedule and sees only pipeline-state.json, which changes at phase boundaries. This
// mod is pushed every subagent spawn, tool call and turn the moment they happen, and it
// reads what the vault already writes (records, hot.md, the working set) for the rest.
//
// Two surfaces:
//   the band     — the flightdeck, above the prompt. One row about the REQ you are flying;
//                  opened (⤢), the cockpit: a controls row (✈ ‹ REQ › ‹ phase ›, history,
//                  settings), the REQs in flight, the five phases and the phase page in three
//                  columns (stacked top to bottom when narrow; REQ-005) —
//                  the evidence behind the gate: the plan against the tree, every file a link
//                  and a diff, findings as a grid, the acceptance criteria, what approving
//                  sets in motion, and the gate's options to answer from.
//   gate cards   — GATE-PROTOCOL's text card, redrawn as a card (the stored message is
//                  untouched; the model, other tools and ctrl+o still see the text)
//
// Read-only toward the vault, by design: it never writes .adlc/. Git is asked, never told
// (status, diff, log, hash-object). Its write paths are $.state (what is drawn) and $.store:
// fuel, phase clocks, settings, viewed marks, and the trail — gate rounds, agent verdicts
// and cards this machine saw. The vault's own `phases` block (1.10.1, written by the trail
// hook and the skills) wins wherever both exist.
//
// 0.6.0 — the gate is the turn. The skill writes the marker (with its options), emits the
// card and ends its turn; the user's next message is the answer. The pane draws the options
// as an action bar beside the evidence and sends the chosen one as the user's own words
// ($.prompt.submit asUser), its last line saying in plain sight what it answers: `[flightdeck] <ID> · <gate> gate ·
// round <n> · viewed n/m files` at implement and review, `… · pane` elsewhere. The mod answers no tool call: the AskUserQuestion branch of 0.5.0 is gone.
//
// 0.7.0 — no pane. The engine docks a pane beside the transcript from 110 columns and its
// placement is read-only, so the cockpit lives in the AbovePrompt band at three heights:
// band (one row), open (a 14-row tree) and max (the whole tree; the engine caps the band at
// half the terminal and scrolls the rest). Only REQs in flight ride the strip: a running
// sprint's members, a gate marker, now.md, this session's stamp, the REQ being flown.
//
// 0.8.1 — the record true. A render only reads: git, the diff and the viewed marks are written from the press
// or the event that asked (a write made while drawing is refused and was lost). A REQ at the ship gate is in
// flight. No band Button has a digit key. The band composes with what other plugins draw there (`next`).
//
// 0.11.0 — the story at the gate. debrief.md, rewritten at every gate, is the gate page's body on that gate's tab:
// GATE line → story → the phase's interactive blocks → the options, last. At `max` the page folds to fit the band
// (no row below the options); mermaid-ascii runs in scan(), never in the draw. The debrief sub-view is gone.
import { atom, read, update } from 'claude-code'
import type { Hook, Register, RenderInput } from 'claude-code'

import type {
  FlightAside, FlightBandState, FlightBlocked, FlightCount, FlightDeck, FlightDiff, FlightFuel, FlightFuelRow, FlightGateAsk, FlightGit, FlightHeight, FlightItem, FlightLane, FlightLayout, FlightOption,
  FlightPicks, FlightReq, FlightRound, FlightRun, FlightSettings, FlightSince, FlightStripEntry, FlightSub, FlightTab,
  FlightTrail, FlightView, FlightViewed,
} from '../types'
import {
  EDITOR_PRESETS, absPath, acCheckOf, acceptanceOf, addFuel, asFuelRow, baseName, behaviourOf, blastRadius, bulletsOf,
  consequences, editorHref, findingsOf, plainMd, type Finding, gitPlan, hasPointer, knowledgeHits, mermaidFences, mergeTouched, parseLsTree, parseNameStatus,
  parseNumstat, parsePorcelain, parseTask, pathKey, planVsActual, roundOf, rosterOf, severityRank,
  sumFuel, type PlanRow, type TaskDoc,
} from './evidence'
import { apply, emptyState } from './a2ui'
import { BUDGETS, checkAside, type AsideAtom } from './aside'
import { C, glyphOf, mapSurface, type MapCtx } from './mapper'
import {
  COMPACT_TIMEOUT_MS, DEBRIEF_LABELS, ID_SRC, MERMAID_MAX_NODES, STORY_GATES, autoCompactApplies, bandState, bar, buildReq, clip, clock, describeTool, gateNumber,
  idOf, isActive, isGateRound, isLanded, kindOf, markSpans, NAV_REQS_MAX, NAV_TITLE_MAX, navFault, navPost, nodeCount, paneLayout, paneWidths, windowOf, parseDebrief, parseDispatch, parseGateCard, pulse, scanQueue, spinFrame,
  splitFolder, tokens, typicalCost,
  type ArtOf, type Debrief, type DebriefReader, type FlightNav, type PipelineState,
} from './model'
import {
  BAND_SURFACE, DEBRIEF_GUTTER, OPTION_KEYS, STORY_ALL, buildAside, buildBandHead, buildBandRow, buildIdleBandRow, buildPage, buildTodoPage, chipState, shortId, storySections,
  type CardView, type EvidenceView, type GateLineView, type StorySec,
} from './surfaces'
import {
  age, artifactsFor, compactBrief, dateOf, filterItems, firstLine, hotFor, hotTail, notesFor, optionHead, optionsFromDecision, standardOptions, idOrder, flyingTarget,
  inFlight, parseHot, parseMarker, parseRecord, partsOf, phaseLine, phaseNames, phaseOf, recordDecisionsFor, recordSectionsFor, replyFor, replyOf,
  addressFor, addressIn, openRound, sectionOf, sprintMembers, stripOf, timeOf, trailerFor, REPLY_TRAILER, ownerKey, ownsWorktree, worktreeRoots, type HotEvent, type Record_, type VaultPhase,
} from './vault'

const deckA = atom({ plugin: 'adlc-flightdeck', key: 'deck' } as const, { vault: null, reqs: [], scannedAt: 0 } as FlightDeck)
const lanesA = atom({ plugin: 'adlc-flightdeck', key: 'lanes' } as const, [] as FlightLane[])
const nowA = atom({ plugin: 'adlc-flightdeck', key: 'now' } as const, 0)
const fuelA = atom({ plugin: 'adlc-flightdeck', key: 'fuel' } as const, {} as FlightFuel)
const agentsA = atom({ plugin: 'adlc-flightdeck', key: 'agents' } as const, {} as FlightCount)
const focusA = atom({ plugin: 'adlc-flightdeck', key: 'focus' } as const, null as string | null)
const viewA = atom({ plugin: 'adlc-flightdeck', key: 'view' } as const, { req: null, tab: 1, sub: { kind: 'page' } } as FlightView)
const itemsA = atom({ plugin: 'adlc-flightdeck', key: 'items' } as const, [] as FlightItem[])
const trailA = atom({ plugin: 'adlc-flightdeck', key: 'trail' } as const, {} as FlightTrail)
const DEFAULTS: FlightSettings = { openOnStart: false, band: true, cards: true, narrowAt: 84, showAll: false, history: 'all', editorUri: EDITOR_PRESETS[0]?.value ?? 'vscode://file/{path}:{line}:{col}', compact: 'button', compactAt: 70, autoCompact: 'off' }
const settingsA = atom({ plugin: 'adlc-flightdeck', key: 'settings' } as const, DEFAULTS)
const filtersA = atom({ plugin: 'adlc-flightdeck', key: 'filters' } as const, { author: null, text: '' } as { author: string | null; text: string })
const gitA = atom({ plugin: 'adlc-flightdeck', key: 'git' } as const, {} as Record<string, FlightGit>)
const viewedA = atom({ plugin: 'adlc-flightdeck', key: 'viewed' } as const, {} as FlightViewed)
const picksA = atom({ plugin: 'adlc-flightdeck', key: 'picks' } as const, {} as FlightPicks)
const gateA = atom({ plugin: 'adlc-flightdeck', key: 'gate' } as const, {} as Record<string, FlightGateAsk>)
const stripA = atom({ plugin: 'adlc-flightdeck', key: 'strip' } as const, [] as FlightStripEntry[])
const layoutA = atom({ plugin: 'adlc-flightdeck', key: 'layout' } as const, { height: 'band' } as FlightLayout)
// A reply holds until the gate it answered moves on (its marker rewritten or gone), not just until a turn ends —
// a turn can end with the work still running in a background agent, and the card must not offer the gate again meanwhile.
const pendingA = atom({ plugin: 'adlc-flightdeck', key: 'pending' } as const, null as { req: string; at: number; marker?: number | null; started?: boolean } | null)
const diffA = atom({ plugin: 'adlc-flightdeck', key: 'diff' } as const, null as FlightDiff | null)
// 0.12.0: each open gate's `ui/aside.json` as scan() found it, with the marker it is checked against (REQ-004 TASK-009).
const asideA = atom({ plugin: 'adlc-flightdeck', key: 'aside' } as const, {} as Record<string, FlightAside>)

const LINGER_MS = 9000 // a landed lane stays on the live list this long
const GATE_TICK_MS = 60_000 // while only gates wait, the clock the band draws moves this often
const SPAN_MS = 60_000 // the live time axis
const GIT_EVERY_MS = 8000 // git is asked about a REQ at most this often
const WORKTREES_EVERY_MS = 60_000 // `git worktree list` is asked at most this often (BUG-001)
const WORKTREES_SOON_MS = 5000 // …or this often after a tool call wrote into a worktree's vault or ran `git worktree`
const MAX_DEPTH = 4
const CARD_MAX = 8000
const DOC_MAX = 60_000
const DIFF_MAX = 90_000
const AUTHORS_LOG = 400 // commits scanned for "last edited by"
const WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit'])
const MARKER_MAX = 4096
const NARROW_AT = 84 // default: band body columns below which the pane stacks (REQ list, phases, details) and ids shrink
const STATUS_AT = 110 // band body columns from which the story is the wide Debrief board (with narrowAt: foldAt)
const STACK_REQS = 5 // the stacked pane's REQ list: at most this many rows round the one shown, then `+n more`
const USAGE_EVERY_MS = 5000
const AGENTS_EVERY_MS = 2000 // how long one `$.agent.list()` answer numbers the lanes
/**
 * The letter keys the pane binds; change them here, and only here. `Button.hotkey` takes one digit or one lowercase
 * letter and refuses anything else (claude-code types, ButtonProps.hotkey). Nothing steps the phases or the REQs by
 * letter: in the wide pane the navigator Client (hooks/navigator.tsx) takes ↑↓ ←→ tab return once clicked, and
 * Escape hands the focus back to the band (REQ-005, ADR-006); elsewhere phases and REQs are click (a row, or the
 * controls row's ‹ ›), or Tab / Enter.
 */
// Keys live only in the page body. The terminal draws a plain Button that has a hotkey as `k: label`, so a header
// control with a letter key would carry its hint; headers are click (or ctrl+x tab, then Tab / Enter) only.
// 0.8.1: no digit on any band Button. A bare digit typed into an empty prompt presses a band Button keyed with it
// (live on 2.1.318), so a digit key answers a gate by accident; a letter fires only once the band has focus.
const KEYS = { mermaid: 'm', compose: 'c' } as const
// The gate's options take their letters by position (OPTION_KEYS, surfaces.ts: the builder hands them out).
const APPROVE_LIKE = /^(approve|fix|merge|ship|accept all)/i

// One palette, theme keys only, so light and dark themes both hold.
const ACCENT = 'autoAccept'
const TONE = { write: 'suggestion', run: 'warning', read: 'subtle', agent: 'permission', err: 'error', idle: 'inactive', void: 'inactive' } as const
const MARK_TONE = { ok: 'success', warn: 'warning', ask: ACCENT, crit: 'error', plain: undefined } as const

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '')
const parent = (p: string) => (p.lastIndexOf('/') > 0 ? p.slice(0, p.lastIndexOf('/')) : p)
const argsOf = (e: unknown) => e as Record<string, unknown>
const sumN = (row: Record<string, number> | undefined) => Object.values(row ?? {}).reduce((a, b) => a + b, 0)
type Usage = { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }
/** Three counts, not one: the cache is re-read whole on every call, so summing it reports context, not work. */
const usageOf = (u?: Usage): FlightFuelRow =>
  u ? { fresh: u.input_tokens + u.output_tokens + u.cache_creation_input_tokens, read: u.cache_read_input_tokens, wrote: u.output_tokens } : { fresh: 0, read: 0, wrote: 0 }
const kb = (n: number) => (n >= 1024 ? `${(n / 1024).toFixed(n >= 10240 ? 0 : 1)}KB` : `${n}B`)
const sev = (s: string) => (/crit/.test(s) ? 'error' : /major/.test(s) ? 'warning' : 'subtle')

// Module-local, rebuilt on reload; everything drawn lives in $.state.
let vault: string | null = null
const SCAN_LOST_MS = 5_000 // a queued scan this old was refused, not slow
const scans = scanQueue(SCAN_LOST_MS) // queueScan's state: queued, since when, which queue
let resuming = false // resumeGate in flight: one click, one run
let since: FlightSince = {}
const lastPhase = new Map<string, number>() // id → phase at the previous scan, so the pane follows a phase change
const stateOf = new Map<string, PipelineState>() // id → pipeline-state.json as last read
const folderOf = new Map<string, string>() // id → working-set folder
const recordOf = new Map<string, string>() // id → record path
const recordCache = new Map<string, { mtime: number; rec: Record_ }>()
const textCache = new Map<string, { mtime: number; text: string }>()
const gitBusy = new Set<string>()
/** mermaid-ascii's drawings, by `width:src`: its lines, or why there are none. Filled by scan(), read by the draw (D9). */
const mermaidCache = new Map<string, string[] | 'missing' | 'failed'>()
const storySeen = new Map<string, { mtime: number; fences: string[] }>() // debrief.md path → its small mermaid fences at that mtime
let lastStoryW = 0 // the story column the last draw used (the details column's in the wide pane): scan() draws mermaid for it
let storiesBusy = false // drawStories is running: a scan meanwhile leaves its REQs here, drawn once the run ends
let storiesNext: readonly FlightReq[] | null = null
const MERMAID_CACHE_MAX = 200
let busy = false // a main-loop turn is running: set on turn.start, cleared on its turn.complete ($.session.compact rejects mid-turn)
// The band's `blocked` (plan v1.17 §3), one flag per cause, each with its own clear (REQ-004 ADV-007): the same turn.complete
// that fails queues a scan 150 ms later, so one shared flag would be cleared by that scan before anyone saw it.
let turnFailed = false // the main loop's last turn ended in an error or an abort; cleared by its next answered turn
let faulted = false // ui.fault for this mod; cleared by the main loop's next answered turn
let navFailed = false // the pane's navigator Client faulted: the pane stacks for the rest of the session (REQ-005, ADV-006)
let scanFailed = false // the last scan threw; cleared by the next good one
let bandSeen = '' // the band state last logged, so the debug log has one line per change, not one per draw
let usageSeen: { at: number; percent: number | null } = { at: 0, percent: null }
// Agent numbers (#n): the place in `$.agent.list()`, worked out at draw. Never stored in state; a lane the list
// dropped keeps the last number it was drawn with, dimmed. Self-contained: agentPlaces + laneNo + two call sites.
let agentsSeen: { at: number; places: Map<string, number> | null } = { at: 0, places: null }
const lastPlace = new Map<string, number>() // lane id → the number it was last drawn with
let compacting = false // a reply is held for a compaction (compactThenSend): typed replies, buttons and the ring wait for it
let compactInFlight = false // the engine's compaction has not settled — it can outlive the give-up: no second one starts
// BUG-001: the other worktrees of the vault's checkout, from `git worktree list`, refreshed off the scan's path (never awaited
// by a scan or a draw). A REQ in worktree mode keeps its folder in its worktree's own vault; the scan reads those too.
let worktrees: string[] = []
/** The REQ/BUG folders each worktree owns (its state names it), found by the refresh's walk; a scan reads only these. */
let owned: { root: string; f: Found }[] = []
let worktreesAt: number | null = null // when the list was last asked for
let worktreesSoon = false // a tool call touched a worktree's vault: the next refresh may come after WORKTREES_SOON_MS
let worktreesBusy = false
let scanGen = 0 // the number of the last scan started
let scanLanded = 0 // the number of the newest scan that has written its atoms: an older one never writes after it
/** A worktree folder's pipeline-state.json, by mtime: only the fields the ownership check reads (a full state can be 77 KB). */
const ownerCache = new Map<string, { mtime: number; st: PipelineState | null }>()

type Dollar = Parameters<Hook<'session.start'>>[0]

// ---------- disk: the source of truth ----------

async function findVault($: Dollar): Promise<string | null> {
  let dir = norm(await $.session.cwd())
  for (let i = 0; i < 6; i++) {
    if (await $.fs.exists(`${dir}/.adlc`)) return `${dir}/.adlc`
    const up = parent(dir)
    if (up === dir) break
    dir = up
  }
  return null
}

/** A file read cached by mtime, capped so a runaway log never floods the pane. */
async function cached($: Dollar, path: string): Promise<string | null> {
  let mtime = 0
  try { mtime = (await $.fs.stat(path)).mtimeMs } catch { return null }
  const hit = textCache.get(path)
  if (hit && hit.mtime === mtime) return hit.text
  try {
    let text = await $.fs.read(path)
    if (text.length > DOC_MAX) text = text.slice(0, DOC_MAX) + `\n\n… ${kb(text.length - DOC_MAX)} more not shown`
    textCache.set(path, { mtime, text })
    return text
  } catch { return null }
}

const record = ($: Dollar, id: string) => recordAt($, recordOf.get(id))

/** A record file parsed, cached by mtime; null when there is none or it can't be read. */
async function recordAt($: Dollar, path: string | undefined): Promise<Record_ | null> {
  if (!path) return null
  let mtime = 0
  try { mtime = (await $.fs.stat(path)).mtimeMs } catch { return null }
  const hit = recordCache.get(path)
  if (hit && hit.mtime === mtime) return hit.rec
  try {
    const rec = parseRecord(await $.fs.read(path))
    recordCache.set(path, { mtime, rec })
    return rec
  } catch { return null }
}

/**
 * A REQ's `ui/aside.json` (the model's note, written by `adlc.mjs ui aside`) as aside.ts takes it: stat first, and a file
 * over the byte budget is never read, only its size kept; a link or anything not a file is not read at all. Through the
 * mtime cache, like every vault read. Only scan() calls it, and only for a REQ whose gate is open.
 */
async function asideFile($: Dollar, folder: string): Promise<AsideAtom | null> {
  const path = `${folder}/ui/aside.json`
  let st
  try { st = await $.fs.stat(path) } catch { return null }
  if (st.kind !== 'file' || st.isLink) return null
  if (st.size > BUDGETS.asideBytesMax) return { oversize: st.size, mtime: st.mtimeMs }
  const hit = textCache.get(path)
  if (hit && hit.mtime === st.mtimeMs) return { text: hit.text, mtime: st.mtimeMs }
  try {
    const text = await $.fs.read(path)
    textCache.set(path, { mtime: st.mtimeMs, text })
    return { text, mtime: st.mtimeMs }
  } catch { return null }
}

/** Every `tasks/TASK-*.md` of a REQ folder, parsed. */
async function tasksOf($: Dollar, folder: string | null): Promise<TaskDoc[]> {
  if (!folder) return []
  let names: string[] = []
  try { names = (await $.fs.list(`${folder}/tasks`)).filter(f => f.kind === 'file' && /^TASK-\d+.*\.md$/.test(f.name)).map(f => f.name).sort() } catch { return [] }
  const out: TaskDoc[] = []
  for (const name of names) {
    const md = await cached($, `${folder}/tasks/${name}`)
    if (md !== null) out.push(parseTask(md, name.replace(/\.md$/, '')))
  }
  return out
}

type Found = { kind: 'dir' | 'file'; name: string; path: string; rel: string }

async function walk($: Dollar, root: string, rel: string, depth: number, out: Found[]) {
  let entries
  try { entries = await $.fs.list(root) } catch { return }
  for (const en of entries) {
    const path = `${root}/${en.name}`
    const r = `${rel}/${en.name}`
    if (en.kind === 'dir') {
      if (/^(REQ|BUG)-/.test(en.name)) out.push({ kind: 'dir', name: en.name, path, rel: r })
      else if (depth < MAX_DEPTH && en.name !== 'tasks') await walk($, path, r, depth + 1, out)
    } else if (en.kind === 'file' && /^(REQ|BUG)-.*\.md$/.test(en.name)) {
      out.push({ kind: 'file', name: en.name.replace(/\.md$/, ''), path, rel: r })
    }
  }
}

/**
 * BUG-001: asks `git worktree list --porcelain` from the vault's checkout, at most once a minute (or every 5 s after a
 * tool call touched a worktree's vault), and keeps the other worktrees (not bare, not prunable); a failed ask keeps the
 * last list. Then walks each one's `specs/` and `bugs/` and keeps the folders it owns, so a scan never walks a worktree
 * (44 worktrees × their old copies is thousands of stats). Called with `void` from scan(), never awaited; a changed list
 * or a changed set of owned folders queues a rescan.
 */
async function refreshWorktrees($: Dollar): Promise<void> {
  if (!vault || worktreesBusy) return
  const now = await $.clock.now()
  if (worktreesAt !== null && now - worktreesAt < (worktreesSoon ? WORKTREES_SOON_MS : WORKTREES_EVERY_MS)) return
  worktreesAt = now
  worktreesSoon = false
  worktreesBusy = true
  try {
    const home = parent(vault)
    const out = await git($, home, ['worktree', 'list', '--porcelain'])
    const roots = out === null ? worktrees : worktreeRoots(out, home)
    const listMoved = roots.join('\n') !== worktrees.join('\n')
    if (listMoved) ownerCache.clear()
    const found: { root: string; f: Found }[] = []
    for (const root of roots) {
      const there: Found[] = []
      for (const shelf of ['specs', 'bugs']) await walk($, `${root}/.adlc/${shelf}`, shelf, 1, there)
      for (const f of there) {
        if (f.kind !== 'dir') continue // records in a worktree are never taken
        const own = await ownerOf($, f.path)
        if (own && ownsWorktree(own.st, root)) found.push({ root, f })
      }
    }
    const ownedMoved = found.map(o => o.f.path).join('\n') !== owned.map(o => o.f.path).join('\n')
    worktrees = roots
    owned = found
    if (listMoved || ownedMoved) queueScan($)
  } finally { worktreesBusy = false }
}

/** A worktree folder's state as the ownership check needs it, cached by mtime; null when it has none or it doesn't parse. */
async function ownerOf($: Dollar, folder: string): Promise<{ st: PipelineState; mtime: number } | null> {
  const path = `${folder}/pipeline-state.json`
  let mtime = 0
  try { mtime = (await $.fs.stat(path)).mtimeMs } catch { return null }
  const hit = ownerCache.get(path)
  if (hit && hit.mtime === mtime) return hit.st ? { st: hit.st, mtime } : null
  let st: PipelineState | null = null
  try {
    const raw = JSON.parse(await $.fs.read(path)) as unknown
    if (raw && typeof raw === 'object') {
      const s = raw as PipelineState
      st = { worktree: s.worktree, workPath: s.workPath, prState: s.prState, status: s.status, aborted: s.aborted, kind: s.kind, currentPhase: s.currentPhase, currentPhaseGate: s.currentPhaseGate, gateState: s.gateState }
    }
  } catch {}
  ownerCache.set(path, { mtime, st })
  return st ? { st, mtime } : null
}

/** A copy of a work item is live: its state is running (or at a ship gate whose marker is still there) and it is not under `_archive/`. */
async function liveCopy($: Dollar, f: Found, st: PipelineState): Promise<boolean> {
  if (partsOf(f.rel).archived) return false
  if (isActive(st)) return true
  if (!isActive(st, true)) return false
  try { await $.fs.stat(`${f.path}/.awaiting-approval`); return true } catch { return false } // ship cleared, unless its marker is still there
}

/**
 * BUG-001: the main vault's walk plus the folders each worktree owns, as the last refresh found them (refreshWorktrees:
 * a scan never walks a worktree). Each is checked again here (its state still names its worktree), through the mtime
 * cache. Records in worktrees are never taken. Between worktrees: the live copy, then the newer pipeline-state.
 *
 * Where the main vault holds the same id, one copy is kept, by comparing both sides: the worktree's wins only when its
 * pipeline-state is newer than the main copy's (the newest of its states and its record), or, both live, as new. So a
 * finished main copy (shipped, merged, aborted, archived, or only a record left) stays unless the worktree's state moved
 * after it; two live copies go to the newer; a shipped worktree copy hides a live main copy only when it is the newer.
 * Main's record files always stay. With no owned folders the main walk comes back as it was.
 */
async function withWorktrees($: Dollar, main: Found[]): Promise<Found[]> {
  if (!owned.length) return main
  const best = new Map<string, { f: Found; live: boolean; mtime: number }>()
  for (const { root, f } of owned) {
    const own = await ownerOf($, f.path)
    if (!own || !ownsWorktree(own.st, root)) continue
    const { id } = splitFolder(f.name)
    const live = await liveCopy($, f, own.st)
    const have = best.get(id)
    if (!have || (live && !have.live) || (live === have.live && own.mtime > have.mtime)) best.set(id, { f, live, mtime: own.mtime })
  }
  if (!best.size) return main
  const idOfFound = (f: Found) => splitFolder(f.name).id
  const mainOf = new Map<string, { live: boolean; mtime: number }>() // the main copy of an id a worktree also holds: live if any folder is, newest mtime
  for (const f of main) {
    const id = idOfFound(f)
    if (!best.has(id)) continue
    let live = false
    let mtime = 0
    if (f.kind === 'file') { try { mtime = (await $.fs.stat(f.path)).mtimeMs } catch {} } // a record: finished
    else {
      const own = await ownerOf($, f.path)
      if (own) { mtime = own.mtime; live = await liveCopy($, f, own.st) }
    }
    const have = mainOf.get(id)
    mainOf.set(id, { live: live || !!have?.live, mtime: Math.max(mtime, have?.mtime ?? 0) })
  }
  const wins = (id: string) => {
    const wt = best.get(id)
    const m = mainOf.get(id)
    if (!wt) return false
    return !m || wt.mtime > m.mtime || (wt.mtime === m.mtime && wt.live && m.live)
  }
  const out: Found[] = []
  const placed = new Set<string>()
  for (const f of main) {
    const id = idOfFound(f)
    const wt = best.get(id)
    if (f.kind !== 'dir' || !wt || !wins(id)) { out.push(f); continue }
    if (!placed.has(id)) { out.push(wt.f); placed.add(id) } // every main folder of the id gives way to the one worktree copy
  }
  for (const [id, wt] of best) if (!placed.has(id) && wins(id)) out.push(wt.f)
  return out
}

/** A vault scan that remembers whether it threw: the band is `blocked` until the next good one (ADV-007). A scan a newer one overtook says nothing, unless it throws. */
async function scan($: Dollar): Promise<void> {
  try {
    if (await scanVault($)) scanFailed = false
  } catch (err) {
    scanFailed = true
    throw err
  }
}

/** Reads the vault and writes the atoms; false when a newer scan wrote first and this one stopped. */
async function scanVault($: Dollar): Promise<boolean> {
  // Scans can overlap (scanQueue starts one per burst, and does not wait for the last): a scan writes only if no scan
  // started after it has written yet, checked before each group of writes, so an older read of the disk never lands last.
  // That holds for module memory too: folderOf, stateOf, recordOf and the phase ages are built here and kept only once
  // the first check passes, so an overtaken scan changes nothing (the next scan would read its old phase as a move).
  // Nothing waits on another scan, so a scan that hangs or throws holds no other back.
  const mine = ++scanGen
  const lands = () => { if (mine < scanLanded) return false; scanLanded = mine; return true }
  vault ??= await findVault($)
  if (!vault) return true
  const main: Found[] = []
  for (const shelf of ['specs', 'bugs']) await walk($, `${vault}/${shelf}`, shelf, 1, main)
  void refreshWorktrees($).catch(() => {}) // never awaited: a changed list queues its own rescan
  const found = await withWorktrees($, main)
  const now = await $.clock.now()
  const reqs: FlightReq[] = []
  const items = new Map<string, FlightItem>()
  const asks: Record<string, FlightGateAsk> = {}
  const asides: Record<string, FlightAside> = {}
  const folders = new Map<string, string>() // → folderOf, stateOf, recordOf, since: kept only if this scan lands
  const states = new Map<string, PipelineState>()
  const records = new Map<string, string>()
  const ages: FlightSince = {} // the phase ages this scan moved
  if (mine < scanLanded) return false // overtaken already: nothing to read for

  for (const f of found) {
    const { id, title, kind } = splitFolder(f.name)
    const { month, author, archived } = partsOf(f.rel)
    const have = items.get(id)
    if (f.kind === 'file') {
      records.set(id, f.path)
      let rec: Record_ | null = null
      try { rec = await recordAt($, f.path) } catch {}
      let touchedAt = 0
      try { touchedAt = (await $.fs.stat(f.path)).mtimeMs } catch {}
      const status = (rec?.fields.status ?? '').toLowerCase()
      const names = phaseNames(kind)
      const it: FlightItem = {
        id, title: rec?.title || title, kind,
        state: /cancel/.test(status) ? 'cancelled' : archived ? 'archived' : 'merged',
        phase: 5, phaseName: names[4] ?? 'ship', author, month, touchedAt,
        folder: have?.folder ?? null, record: f.path,
      }
      items.set(id, have ? { ...have, record: f.path, title: it.title, state: have.state === 'flying' || have.state === 'gate' ? have.state : it.state } : it)
      continue
    }
    folders.set(id, f.path)
    let st: PipelineState | null = null
    let touchedAt = 0
    try {
      st = JSON.parse(await $.fs.read(`${f.path}/pipeline-state.json`)) as PipelineState
      touchedAt = (await $.fs.stat(`${f.path}/pipeline-state.json`)).mtimeMs
    } catch {
      try { touchedAt = (await $.fs.stat(f.path)).mtimeMs } catch {}
    }
    if (st) states.set(id, st)
    let waitingSince: number | null = null
    if (st && isActive(st, true) && !archived) { try { waitingSince = (await $.fs.stat(`${f.path}/.awaiting-approval`)).mtimeMs } catch {} }
    const active = !!st && isActive(st, waitingSince !== null) && !archived
    if (waitingSince !== null) {
      // 1.12: the marker carries the gate's options. Read through the mtime cache, capped; a 1.11 marker yields none.
      const text = await cached($, `${f.path}/.awaiting-approval`)
      if (text !== null) asks[id] = parseMarker(text.slice(0, MARKER_MAX))
      // 0.12.0: the model's note for this gate; checked at render against this marker's raw text (aside.ts).
      const aside = text !== null ? await asideFile($, f.path) : null
      if (aside && text !== null) asides[id] = { ...aside, marker: text.slice(0, MARKER_MAX) }
    }
    const r = buildReq(f.name, st ?? {}, waitingSince !== null, waitingSince, Math.max(touchedAt, waitingSince ?? 0))
    if (active) {
      const prev = ages[r.id] ?? since[r.id]
      if (!prev || prev.phase !== r.phaseName) ages[r.id] = { phase: r.phaseName, at: prev ? now : touchedAt }
      reqs.push({ ...r, phaseSince: (ages[r.id] ?? since[r.id])?.at ?? touchedAt })
    }
    const it: FlightItem = {
      id, title: have?.title || title, kind,
      state: active ? (r.waiting ? 'gate' : 'flying') : st?.aborted || have?.state === 'cancelled' ? 'cancelled' : archived ? 'archived' : 'merged',
      phase: active ? r.phase : 5, phaseName: active ? r.phaseName : (phaseNames(kind)[4] ?? 'ship'),
      author, month, touchedAt: Math.max(touchedAt, have?.touchedAt ?? 0), folder: f.path, record: have?.record ?? null,
    }
    items.set(id, it)
  }

  reqs.sort((a, b) => b.touchedAt - a.touchedAt)
  if (!lands()) return false
  for (const [id, path] of folders) folderOf.set(id, path)
  for (const [id, st] of states) stateOf.set(id, st)
  for (const [id, path] of records) recordOf.set(id, path)
  if (Object.keys(ages).length) {
    Object.assign(since, ages)
    void $.store.set(`since:${vault}`, since).catch(() => {})
  }
  const deck: FlightDeck = { vault, reqs, scannedAt: now }
  await update($, deckA, () => deck)
  if (!lands()) return false // a newer scan landed during the deck write: its gate options stand
  await update($, gateA, () => asks) // a marker gone → its entry gone
  await update($, asideA, () => asides) // so is its aside
  // A reply holds until its gate moves on: the marker rewritten (the next card) or gone. A reply whose turn never
  // started (dropped, the session restarted) lets go after 10 min.
  const pend = await read($, pendingA)
  if (pend) {
    const at = reqs.find(r => r.id === pend.req && r.waiting)
    const moved = !at || (pend.marker != null && at.waitingSince !== pend.marker)
    if (moved || (!pend.started && now - pend.at > 600_000)) await update($, pendingA, () => null)
  }
  const members: { id: string; sprint: string }[] = []
  for (const reg of await sprintFiles($)) { const text = await cached($, reg); if (text) members.push(...sprintMembers(text)) }
  // 0.7.0: the strip and the band's counts take the REQs in flight — started, not yet at their last phase (0.8.1: or at its gate) — not every
  // unshipped folder; the rest is history. Sprint members ride the strip only when they are in flight themselves.
  const showAll = (await read($, settingsA)).showAll
  const flying = showAll ? reqs : inFlight(reqs)
  if (!lands()) return false
  await update($, stripA, () => stripOf(flying, members.filter(m => flying.some(r => r.id === (idOf(m.id) ?? m.id))), () => null))
  // The pane follows the REQ it shows: when its phase moves on and the pane was on the old one, turn the page.
  for (const r of reqs) {
    const was = lastPhase.get(r.id)
    lastPhase.set(r.id, r.phase)
    if (was !== undefined && was !== r.phase) {
      const v = await read($, viewA)
      if (v.req === r.id && v.tab === was) await update($, viewA, (cur): FlightView => ({ ...cur, req: r.id, tab: r.phase as FlightTab, sub: { kind: 'page' } }))
    }
  }
  if (!lands()) return false
  await update($, itemsA, () => [...items.values()].sort((a, b) => b.touchedAt - a.touchedAt))
  $.ui.status(undefined) // the band says it; a status line left by an older version of this mod goes away
  // Git facts for the REQs on screen: the one the pane shows and the one this session flies.
  const view = await read($, viewA)
  const focus = await read($, focusA)
  for (const id of new Set([view.req, focus])) if (id && reqs.some(r => r.id === id)) void refreshGit($, id).catch(() => {})
  await maxForStory($, reqs, view.req ?? focus).catch(() => {})
  void runStories($, reqs) // never awaited: a slow mermaid-ascii must not hold the scan (REVIEW-2 #10)
  return true
}

/** A REQ's story, by the gate it was written for (`spec` 1 … `ship` 5; a head without `gate:` is the ship's), or null. */
async function storyGateOf($: Dollar, id: string): Promise<number | null> {
  const folder = folderOf.get(id)
  if (!folder || /^BUG-/.test(id)) return null
  const text = await cached($, `${folder}/debrief.md`)
  if (text === null) return null
  const d = parseDebrief(text)
  return d.head || d.sections.length ? gateNumber(d.head?.gate ?? 'ship') : null
}
/** One gate round of one REQ: a new marker (a new round) is a new key. */
const gateKey = (r: FlightReq) => `${r.id}:${r.phase}:${r.waitingSince ?? 0}`

/**
 * REVIEW-2 #3: a gate with a story opens the band at full height. On a new gate round of the REQ in view whose story
 * was written for this gate, an `open` band goes to `max`, once per round (`layout.autoMax`), so the reader's
 * later shrink to `open` holds. A band already at `max` only records the round; one collapsed to its row is left
 * alone (openOn applies the same rule when it is opened).
 */
async function maxForStory($: Dollar, reqs: readonly FlightReq[], id: string | null) {
  const r = reqs.find(x => x.id === id && x.waiting && x.kind === 'req')
  if (!r) return
  const layout = await read($, layoutA)
  const key = gateKey(r)
  if (layout.height === 'band' || layout.autoMax === key) return
  if ((await storyGateOf($, r.id)) !== r.phase) return
  await update($, layoutA, (l): FlightLayout => ({ ...l, height: 'max', autoMax: key }))
}

/** drawStories behind an in-progress flag: a scan during a run is not run alongside it, but once it ends, with its REQs. */
async function runStories($: Dollar, reqs: readonly FlightReq[]): Promise<void> {
  if (storiesBusy) { storiesNext = reqs; return }
  storiesBusy = true
  try {
    for (let next: readonly FlightReq[] | null = reqs; next; next = storiesNext, storiesNext = null) {
      await drawStories($, next).catch(() => {})
    }
  } finally { storiesBusy = false }
}

/** The sprint registries: `sprints/SPRINT-*.json`, flat or one month folder down. */
async function sprintFiles($: Dollar): Promise<string[]> {
  if (!vault) return []
  const out: string[] = []
  const look = async (dir: string, depth: number) => {
    let entries
    try { entries = await $.fs.list(dir) } catch { return }
    for (const en of entries) {
      if (en.kind === 'file' && /^SPRINT-.*\.json$/.test(en.name)) out.push(`${dir}/${en.name}`)
      else if (en.kind === 'dir' && depth < 1 && en.name !== '_archive') await look(`${dir}/${en.name}`, depth + 1)
    }
  }
  await look(`${vault}/sprints`, 0)
  return out.sort().slice(-6)
}

/** Coalesces bursts of triggers into one scan (model.ts scanQueue: a refused timer, a throw, a lost queue). */
function queueScan($: Dollar, delayMs = 150) {
  scans.trigger({
    now: () => $.clock.now(),
    after: (ms, fn) => $.clock.after(ms, fn),
    run: () => { void scan($).catch(() => {}) },
  }, delayMs)
}

// ---------- git: asked, never told ----------

async function git($: Dollar, cwd: string, args: string[], stdin?: string): Promise<string | null> {
  try {
    const r = await $.process.run(['git', '--no-optional-locks', ...args], { cwd, timeoutMs: 20_000, ...(stdin !== undefined ? { stdin } : {}) })
    return r.exitCode === 0 ? r.stdout : null
  } catch { return null }
}

/** The branch a REQ rides, from hot.md's `work-path-set … (rides <branch>, …)` line. */
const ridesOf = (events: HotEvent[], id: string) => {
  for (const ev of events) if (ev.req === id && /work-path-set/.test(ev.event)) { const m = /rides\s+([^\s,)]+)/.exec(ev.rest); if (m) return m[1] ?? null }
  return null
}

/**
 * What the tree says about one REQ: the files changed on the REQ's own branch against its
 * base (and, when that branch is checked out in the work path, the uncommitted changes too),
 * their blob hashes (the key the viewed marks hold), and who last touched each one. The
 * branch tip comes from pipeline-state.json, so a checkout sitting on another branch does
 * not describe this REQ (`gitPlan`). Throttled; a failure leaves the last answer with `error` set.
 */
async function refreshGit($: Dollar, id: string, force = false): Promise<void> {
  if (!vault || gitBusy.has(id)) return
  const now = await $.clock.now()
  const have = (await read($, gitA))[id]
  if (have && !force && now - have.at < GIT_EVERY_MS) return
  gitBusy.add(id)
  try {
    const st = stateOf.get(id)
    let cwd = norm(st?.workPath ?? '')
    if (!cwd || !(await $.fs.exists(cwd))) cwd = parent(vault)
    const head = (await git($, cwd, ['rev-parse', '--abbrev-ref', 'HEAD']))?.trim() ?? null
    const resolves = !!st?.branch && (await git($, cwd, ['rev-parse', '--verify', '--quiet', `${st.branch}^{commit}`])) !== null
    const plan = gitPlan(st ?? {}, head, resolves)
    const branch = st?.branch ?? head
    const hot = parseHot((await cached($, `${vault}/hot.md`)) ?? '')
    const rides = ridesOf(hot, id)
    const originHead = (await git($, cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']))?.trim()
    let base: string | null = null, baseName: string | null = null
    for (const cand of [rides, originHead, 'origin/main', 'main', 'origin/master', 'master', 'develop'].filter((c): c is string => !!c)) {
      if (cand === branch || cand === plan.tip) continue
      const mb = (await git($, cwd, plan.mergeBase(cand)))?.trim()
      if (mb) { base = mb; baseName = cand; break }
    }
    const porcelain = plan.porcelain ? parsePorcelain((await git($, cwd, plan.porcelain)) ?? '') : []
    const committed = base ? parseNameStatus((await git($, cwd, plan.committed(base))) ?? '') : []
    const numArgs = plan.numstat(base)
    const numstat = numArgs ? parseNumstat((await git($, cwd, numArgs)) ?? '') : []
    const touched = mergeTouched(porcelain, committed, numstat)
    const live = touched.filter(t => t.status !== 'D').map(t => t.path)
    const hashes: Record<string, string> = {}
    if (live.length && plan.checkedOut) {
      const out = (await git($, cwd, plan.hashes(live), live.join('\n') + '\n')) ?? ''
      out.split('\n').map(l => l.trim()).filter(Boolean).forEach((h, i) => { const p = live[i]; if (p) hashes[pathKey(p)] = h })
    } else if (live.length) {
      Object.assign(hashes, parseLsTree((await git($, cwd, plan.hashes(live.slice(0, 200)))) ?? ''))
    }
    const authors: Record<string, string> = {}
    if (touched.length) {
      const log = (await git($, cwd, ['log', `-n${AUTHORS_LOG}`, '--format=%x01%an%x09%ar', '--name-only', plan.tip, '--', ...touched.slice(0, 60).map(t => t.path)])) ?? ''
      let cur = ''
      for (const raw of log.split('\n')) {
        const l = raw.trim()
        if (!l) continue
        if (l.startsWith('\x01')) { const [an, ar] = l.slice(1).split('\t'); cur = `${an ?? '?'} · ${ar ?? ''}`; continue }
        const k = pathKey(l)
        if (!(k in authors)) authors[k] = cur
      }
    }
    const me = (await git($, cwd, ['config', 'user.name']))?.trim() ?? null
    const facts: FlightGit = { at: now, cwd, base, baseName, branch, touched, hashes, authors, me, tip: plan.tip, checkedOut: plan.checkedOut, error: porcelain.length === 0 && numstat.length === 0 && !(await git($, cwd, ['rev-parse', '--git-dir'])) ? 'not a git checkout' : null }
    await update($, gitA, g => ({ ...g, [id]: facts }))
  } catch (err) {
    await update($, gitA, g => ({ ...g, [id]: { ...(g[id] ?? { at: 0, cwd: '', base: null, baseName: null, branch: null, touched: [], hashes: {}, authors: {}, me: null, tip: 'HEAD', checkedOut: true }), at: now, error: String(err) } }))
  } finally { gitBusy.delete(id) }
}

/** `n/m`: touched files whose viewed mark still matches their blob. */
function viewedOf(g: FlightGit | undefined, marks: Record<string, string> | undefined): { n: number; m: number; stale: string[] } {
  const files = g?.touched.filter(t => t.status !== 'D') ?? []
  const stale: string[] = []
  let n = 0
  for (const f of files) {
    const k = pathKey(f.path)
    const mark = marks?.[k]
    if (!mark) continue
    if (mark === g?.hashes[k]) n += 1
    else stale.push(f.path)
  }
  return { n, m: files.length, stale }
}

async function markViewed($: Dollar, req: string, path: string, hash: string | undefined) {
  const v = await update($, viewedA, m => ({ ...m, [req]: { ...(m[req] ?? {}), [pathKey(path)]: hash ?? 'seen' } }))
  if (vault) void $.store.set(`viewed:${vault}`, v).catch(() => {})
}

async function unmarkViewed($: Dollar, req: string, path: string) {
  const v = await update($, viewedA, m => { const row = { ...(m[req] ?? {}) }; delete row[pathKey(path)]; return { ...m, [req]: row } })
  if (vault) void $.store.set(`viewed:${vault}`, v).catch(() => {})
}

/**
 * A Mermaid fence as Unicode boxes, via mermaid-ascii when it is on PATH. Cached by `width:src`: the lines, or
 * `missing` (the binary could not start) / `failed` (it ran and drew nothing). Called from scan(), never the draw.
 */
async function renderMermaid($: Dollar, src: string, width: number): Promise<string[] | 'missing' | 'failed'> {
  const key = `${width}:${src}`
  const hit = mermaidCache.get(key)
  if (hit !== undefined) return hit
  let out: string[] | 'missing' | 'failed'
  try {
    const r = await $.process.run(['mermaid-ascii', '--max-width', String(Math.max(20, width))], { stdin: src, timeoutMs: 10_000 })
    out = r.exitCode === 0 && r.stdout.trim() ? r.stdout.replace(/\s+$/, '').split('\n') : 'failed'
  } catch { out = 'missing' }
  if (mermaidCache.size >= MERMAID_CACHE_MAX) { const oldest = mermaidCache.keys().next().value; if (oldest !== undefined) mermaidCache.delete(oldest) }
  mermaidCache.set(key, out)
  return out
}

/**
 * D9: the stories' Mermaid fences (≤5 nodes) drawn off the draw. For each REQ in flight, debrief.md is parsed again
 * only when its mtime moves; a fence not yet drawn at the width the last draw used is drawn now, and the band is
 * asked to redraw. One `mermaid-ascii` that cannot start is not tried again for the rest of this scan.
 */
async function drawStories($: Dollar, reqs: readonly FlightReq[]): Promise<void> {
  // The draw's own story width, kept as it was drawn (REQ-005, ADV-004): in the wide pane the details column's, so
  // the fence is drawn at the width the page looks it up by.
  if (!lastStoryW) return // no draw yet: no width to draw for
  const width = lastStoryW
  let drew = false
  for (const r of reqs) {
    const folder = r.kind === 'req' ? folderOf.get(r.id) : undefined
    if (!folder) continue
    const path = `${folder}/debrief.md`
    let mtime = 0
    try { mtime = (await $.fs.stat(path)).mtimeMs } catch { storySeen.delete(path); continue }
    let seen = storySeen.get(path)
    if (!seen || seen.mtime !== mtime) {
      const text = await cached($, path)
      const fences = text === null ? [] : parseDebrief(text).sections.flatMap(s => s.blocks)
        .flatMap(b => (b.kind === 'fence' && b.lang === 'mermaid' && b.src && nodeCount(b.src) <= MERMAID_MAX_NODES ? [b.src] : []))
      seen = { mtime, fences }
      storySeen.set(path, seen)
      // debrief.md moved: a fence `missing` at any width is tried again (mermaid-ascii may have been installed since).
      for (const [k, v] of [...mermaidCache]) if (v === 'missing' && fences.includes(k.slice(k.indexOf(':') + 1))) mermaidCache.delete(k)
    }
    for (const src of seen.fences) {
      if (mermaidCache.has(`${width}:${src}`)) continue
      const out = await renderMermaid($, src, width)
      drew = true
      if (out === 'missing') { for (const s of seen.fences) if (!mermaidCache.has(`${width}:${s}`)) mermaidCache.set(`${width}:${s}`, 'missing'); break }
    }
  }
  if (drew) { try { $.ui.invalidate('ui.render') } catch {} }
}

// ---------- fuel: tokens (and landed agents) per REQ per phase, kept across sessions ----------

async function burn($: Dollar, req: string | null, phase: string | null, amount: FlightFuelRow, isAgent: boolean) {
  if (!amount.fresh && !amount.read && !amount.wrote && !isAgent) return
  const deck = await read($, deckA)
  const target = (req && deck.reqs.find(r => r.id === req)) || (deck.reqs.length === 1 ? deck.reqs[0] : undefined)
  if (!target) return
  const ph = phase ?? target.phaseName
  if (amount.fresh || amount.read || amount.wrote) {
    const fuel = await update($, fuelA, f => ({ ...f, [target.id]: { ...(f[target.id] ?? {}), [ph]: addFuel((f[target.id] ?? {})[ph], amount) } }))
    if (vault) void $.store.set(`fuel:${vault}`, fuel).catch(() => {})
  }
  if (isAgent) {
    const agents = await update($, agentsA, f => ({ ...f, [target.id]: { ...(f[target.id] ?? {}), [ph]: ((f[target.id] ?? {})[ph] ?? 0) + 1 } }))
    if (vault) void $.store.set(`agents:${vault}`, agents).catch(() => {})
  }
}

/** A stored fuel table of any vintage → rows. */
const migrateFuel = (raw: unknown): FlightFuel => {
  const out: FlightFuel = {}
  for (const [id, row] of Object.entries((raw ?? {}) as Record<string, Record<string, unknown>>)) {
    out[id] = {}
    for (const [ph, v] of Object.entries(row ?? {})) out[id][ph] = asFuelRow(v)
  }
  return out
}

// ---------- the trail: rounds, runs and cards this machine saw, per REQ per phase ----------

async function trailAdd($: Dollar, req: string, phase: string, fn: (t: FlightTrail[string][string]) => FlightTrail[string][string]) {
  const trail = await update($, trailA, t => {
    const forReq = t[req] ?? {}
    const cur = forReq[phase] ?? { rounds: [], runs: [], card: null }
    return { ...t, [req]: { ...forReq, [phase]: fn(cur) } }
  })
  if (vault) void $.store.set(`trail:${vault}`, trail).catch(() => {})
}

/** The REQ this session is flying: the last one it named, dispatched to, or wrote into. */
async function touch($: Dollar, req: string | null) {
  if (!req) return
  const was = await read($, focusA)
  if (was === req) return
  await update($, focusA, () => req)
  // First look at a REQ: ask git now, from the event, so the cockpit's render only reads (0.8.1).
  if ((await read($, deckA)).reqs.some(r => r.id === req)) void refreshGit($, req).catch(() => {})
}

/**
 * Opens one file's diff in the cockpit, from the press that asked for it: the view turns to it, git is asked
 * for the diff here (never in render), and the file is marked viewed once its diff is in — the mark lands
 * from this handler, so it is never a write made while drawing (0.8.1).
 */
async function openDiff($: Dollar, req: string, path: string) {
  await setView($, v => ({ ...v, sub: { kind: 'diff', path } }))
  const g = (await read($, gitA))[req]
  const cwd = g?.cwd || (vault ? parent(vault) : '')
  const t = g?.touched.find(x => pathKey(x.path) === pathKey(path))
  let source: string | null = null
  let isNew = false
  const detached = !!g && g.checkedOut === false // the REQ's branch is not what this checkout has: read it from git, not disk
  if (t && (t.status === '?' || t.status === 'A') && !g?.base && !detached) {
    isNew = true
    try { source = await $.fs.read(absPath(cwd, path)) } catch { source = null }
  } else {
    source = await git($, cwd, gitPlan({ branch: g?.tip }, detached ? null : g?.tip ?? 'HEAD', true).diff(g?.base ?? null, path))
    if (source !== null && !source.trim() && t?.status === '?') { isNew = true; try { source = await $.fs.read(absPath(cwd, path)) } catch { source = null } }
  }
  if (source && source.length > DIFF_MAX) {
    const cut = source.lastIndexOf('\n@@', DIFF_MAX)
    source = source.slice(0, cut > 0 ? cut : DIFF_MAX) + '\n'
  }
  await update($, diffA, () => ({ req, path, source, isNew }))
  if (g) await markViewed($, req, path, g.hashes[pathKey(path)])
}

/**
 * 0.7.0 — the cockpit is the above-prompt band, never a pane: the engine docks a pane beside the transcript from 110
 * columns (its placement is read-only), and the band always sits on the prompt. Three heights: `band` (one row),
 * `open` (a 14-row tree) and `max` (the whole tree; the engine caps the band at half the terminal and scrolls the rest).
 * Collapsing never removes the band; the engine's own `[-]` (ctrl+x ctrl+a) and `/flight band` do.
 */
async function setHeight($: Dollar, height: FlightHeight) {
  await update($, layoutA, l => (l.height === height ? l : { ...l, height }))
}

/**
 * Opening from the band lands on the focus REQ's live phase (or the one at a gate). From the idle row (`idle`, REQ-006:
 * nothing in flight) it lands on the empty list instead: the view and the focus may still name a REQ that has since
 * shipped, and they are cleared. A history pick sets both again; the next REQ's prompt sets the focus.
 */
async function openOn($: Dollar, height: FlightHeight = 'open', idle = false) {
  if (idle) {
    await setView($, v => ({ ...v, req: null, tab: 1, sub: { kind: 'page' } }))
    await update($, focusA, () => null)
    await setHeight($, height)
    return
  }
  if ((await read($, layoutA)).height === 'band') {
    const focus = await read($, focusA)
    const strip = await read($, stripA)
    const deck = await read($, deckA)
    const id = focus && deck.reqs.some(r => r.id === focus) ? focus : strip.find(x => x.here && x.waiting)?.id ?? strip.find(x => x.here && !x.ended)?.id
    const r = deck.reqs.find(x => x.id === id)
    if (r) await setView($, v => ({ ...v, req: r.id, tab: r.phase as FlightTab, sub: { kind: 'page' } }))
    // A gate with a story opens at full height, once per gate round (maxForStory's rule).
    if (r && height === 'open' && r.waiting && r.kind === 'req' && (await read($, layoutA)).autoMax !== gateKey(r) && (await storyGateOf($, r.id)) === r.phase) {
      await update($, layoutA, (l): FlightLayout => ({ ...l, height: 'max', autoMax: gateKey(r) }))
      return
    }
  }
  await setHeight($, height)
}

async function contextPercent($: Dollar): Promise<number | null> {
  const now = await $.clock.now()
  if (now - usageSeen.at < USAGE_EVERY_MS && usageSeen.at > 0) return usageSeen.percent
  usageSeen = { at: now, percent: usageSeen.percent }
  try { usageSeen = { at: now, percent: (await $.session.usage()).context.percent ?? null } } catch {}
  return usageSeen.percent
}

/** A reply on its way out, with its address as its last line. One built at the press has it already; a held typed approve gets it here. */
async function addressed($: Dollar, r: FlightReq, text: string): Promise<string> {
  if (addressIn(text)) return text
  const st = stateOf.get(r.id)
  const gates = st?.phases?.[String(r.phase)]?.gates // the vault's rounds win, as on the page (ctxOf)
  const at = addressFor(r, (await read($, gateA))[r.id], st, gates?.length ? gates : (await read($, trailA))[r.id]?.[r.phaseName]?.rounds ?? [])
  return `${text.replace(REPLY_TRAILER, '').trim()}${trailerFor(r.phase, viewedOf((await read($, gitA))[r.id], (await read($, viewedA))[r.id]), at)}`
}

/**
 * Sends a gate reply as the user's own words. One click, one reply: `pending` holds until the
 * gate moves on (see `releasePending`). The session must be idle for the turn to start; a reply sent
 * while a background agent runs waits for it, and the bar says so.
 */
async function sendReply($: Dollar, r: FlightReq, text: string, options: FlightOption[], via: 'pane' | 'typed' = 'pane'): Promise<boolean> {
  if (await read($, pendingA)) return false
  const at = await $.clock.now()
  await update($, pendingA, () => ({ req: r.id, at, marker: r.waitingSince ?? null, started: false }))
  await touch($, r.id)
  try {
    await $.prompt.submit({ text: await addressed($, r, text), asUser: true })
    // Recorded here; the prompt.submit observer skips this plugin's own submits so it is never counted twice.
    await recordRound($, r, text, options, via).catch(() => {})
    return true
  } catch {
    await update($, pendingA, () => null)
    refill($, text) // never lost: whoever called, the reply goes back in the box
    $.ui.toast('not sent — your reply is back in the box')
    return false
  }
}

/**
 * The main loop's turn ended. The reply it carried is done unless an agent it dispatched is still flying
 * (a background fixer): then the card stays `sent` until the gate moves on (the scan's rule) or that work lands
 * and the next main turn ends. An aborted turn always lets go, so a stopped run never leaves the card locked.
 */
async function releasePending($: Dollar, aborted: boolean) {
  const pend = await read($, pendingA)
  if (!pend) return
  const working = (await read($, lanesA)).some(l => l.endedAt === null && (l.req === pend.req || l.req === null))
  if (aborted || !working) await update($, pendingA, () => null)
}

/**
 * Compacts: with instructions built from the REQ's state when one is given, a bare compact otherwise.
 * Rejects mid-turn; resolves `{ ok: false, why }` when a hook vetoes or the engine refuses.
 */
async function compactNow($: Dollar, r: FlightReq | null): Promise<{ ok: boolean; why?: string }> {
  if (busy) return { ok: false, why: 'Claude is working — compact when the turn ends' }
  try {
    const res = r
      ? await $.session.compact({ instructions: compactBrief(r, stateOf.get(r.id), (await read($, gateA))[r.id], folderOf.get(r.id), vault) })
      : await $.session.compact()
    if ('skip' in res && res.skip) return { ok: false, why: res.skip }
    usageSeen = { at: 0, percent: null } // the window just shrank: ask again on the next draw
    return { ok: true }
  } catch (err) { return { ok: false, why: String(err instanceof Error ? err.message : err) } }
}

/** Puts a reply back in the prompt box, after the drop that took it has settled. */
function refill($: Dollar, text: string) {
  $.clock.after(0, () => { void $.prompt.fill({ text, mode: 'replace' }).catch(() => {}) })
}

/** A gate reply waiting on a compaction: its text, the gate's options, and how it was given. Its REQ is compactThenSend's. */
type HeldReply = { text: string; options: FlightOption[]; via: 'pane' | 'typed' }

/**
 * The one compact-then-send path: a pressed answer (the toggle or auto compact), a held typed approve, and the
 * ring (no reply). One compaction at a time: none starts while `compactInFlight`, which clears only when the
 * engine's compaction settles. `compacting` (a reply is held) clears only once sendReply has returned — by then the
 * pending reply guards a double send, so no gap lets a second approve through — or after COMPACT_TIMEOUT_MS, when
 * the reply goes back in the box and is never sent on its own. Both flags are set inside the try, so a clock that
 * refuses the give-up timer never leaves them stuck: the compaction runs without a ceiling. A failed compaction
 * still sends; a failed send is put back by sendReply. Never loses the reply. Resolves whether it compacted, even
 * when it settles after the give-up.
 */
async function compactThenSend($: Dollar, r: FlightReq, reply: HeldReply): Promise<boolean>
async function compactThenSend($: Dollar, r: FlightReq | null, reply: null): Promise<boolean>
async function compactThenSend($: Dollar, r: FlightReq | null, reply: HeldReply | null): Promise<boolean> {
  if (compacting || compactInFlight) {
    if (reply?.via === 'typed') { refill($, reply.text); $.ui.toast('still compacting — your reply is back in the box') }
    else $.ui.toast('still compacting — try again when it ends')
    return false
  }
  const hold = { settled: false, gaveUp: false } // a box: the timer reads and writes it too
  let timer: { cancel: () => void } | null = null
  let res: { ok: boolean; why?: string }
  let done = false
  try {
    compacting = true
    compactInFlight = true
    try {
      timer = $.clock.after(COMPACT_TIMEOUT_MS, () => {
        if (hold.settled) return
        hold.gaveUp = true // the deck is free again for replies; the engine's compaction may still finish
        compacting = false
        if (reply) { refill($, reply.text); $.ui.toast('compaction is taking too long (it may still finish) — your reply is back in the box') }
        else $.ui.toast('compaction is taking too long — it may still finish')
      })
    } catch {} // no timer: the compaction still runs and the reply still goes out, just without the give-up
    res = await compactNow($, r)
    done = true
  } finally {
    hold.settled = true
    compactInFlight = false
    timer?.cancel()
    if (!done) compacting = false // nothing to send: never leave the hold up behind a throw
  }
  if (hold.gaveUp) return res.ok // a late settle: never sends, but says whether it compacted (compacting was cleared at the give-up)
  try {
    if (!reply || !r) {
      if (!res.ok) $.ui.toast(`not compacted${res.why ? ` (${clip(res.why, 60)})` : ''}`)
      return res.ok
    }
    if (!res.ok) $.ui.toast(`not compacted — sent as is${res.why ? ` (${clip(res.why, 60)})` : ''}`)
    await sendReply($, r, reply.text, reply.options, reply.via)
  } finally {
    compacting = false // the reply is pending (or back in the box): from here the pending reply guards a double send
  }
  return res.ok
}

/** Why the band is blocked now: the first of its three causes that holds (ADV-007), or null. */
const blockedBy = (): FlightBlocked | null => (turnFailed ? 'turn' : faulted ? 'fault' : scanFailed ? 'scan' : null)

/**
 * The band's state for the REQ it shows (plan v1.17 §3), from what the render already read: the REQ (`gate`; `boundary`
 * once phase 2–4's gate is cleared), review findings no pick has answered yet (`findings`), the live lanes and `busy`.
 * The row draws the same in every state; a change of state is one line in the debug log.
 */
function bandOf($: Dollar, r: FlightReq | null, lanes: readonly FlightLane[], undecided: boolean): { state: FlightBandState; blocked: FlightBlocked | null } {
  const blocked = blockedBy()
  const state = bandState({
    blocked: blocked !== null, gate: !!r?.waiting, findings: undecided,
    lanesLive: lanes.filter(l => l.endedAt === null).length, busy,
    boundary: !!r && r.phase >= 2 && r.phase <= 4 && stateOf.get(r.id)?.gateState === 'cleared',
  })
  const said = `band: ${state}${blocked ? ` (${blocked})` : ''}`
  if (said !== bandSeen) { bandSeen = said; $.ui.log(said, { to: 'debug' }) }
  return { state, blocked }
}

/** At review, a finding no pick has answered yet. */
const undecidedOf = (r: FlightReq | null, findings: readonly Finding[], picks: Record<string, string> | undefined) =>
  !!r && r.phase === 4 && findings.some(f => !picks?.[f.id])

/** The command the row's `resume` runs for a REQ at its gate: `/bugfix` for a bug, `/proceed` otherwise; its args, the id. */
const resumeOf = (r: FlightReq) => ({ command: r.kind === 'bug' ? 'bugfix' : 'proceed', args: r.id })

/**
 * The row's `resume`, pressed: runs `/proceed <id>` (or `/bugfix <id>`) as if typed, through `$.command.run` (the engine
 * refuses a plugin's prompt that starts with `/`). The engine queues it until the session is idle; it rejects a name
 * this session does not know (the ADLC commands not installed here) or a host's limit, and that is said, not swallowed.
 */
async function resumeGate($: Dollar, r: FlightReq): Promise<void> {
  if (resuming) return // a second press while the first is in flight: one click, one run
  resuming = true
  const { command, args } = resumeOf(r)
  try {
    await $.command.run({ command, args })
  } catch {
    $.ui.toast(`/${command} ${args} did not run — type it in the prompt`)
  } finally { resuming = false }
}

/**
 * The header's context ring, pressed: compact now, with the REQ's brief when one is flown, a bare compact otherwise.
 * Always the person's own choice, so `compact: never` does not stop it. Mid-turn the engine would reject it: say so.
 */
async function pressRing($: Dollar, r: FlightReq | null) {
  if (busy) { $.ui.toast('Claude is working — compact when the turn ends'); return }
  if (await read($, pendingA)) { $.ui.toast('a reply is on its way — compact when its turn ends'); return }
  await compactThenSend($, r, null)
}

/** The options of a REQ's open gate, as the pane would draw them. */
async function gateOptions($: Dollar, r: FlightReq): Promise<FlightOption[]> {
  const ask = (await read($, gateA))[r.id]
  const card = (await read($, trailA))[r.id]?.[r.phaseName]?.card
  const parsed = card ? parseGateCard(card.text) : null
  return optionsOf(ask, parsed?.decision ?? null, parsed?.sections.find(s => /MY READ/.test(s.label))?.lines.join(' ') ?? '', r.phaseName).options
}

/** The mod's own round for a gate reply, typed or sent from the pane. A reply that names no option is not one. */
async function recordRound($: Dollar, r: FlightReq, text: string, options: FlightOption[], via: 'pane' | 'typed') {
  const { decision, note, viewed } = replyOf(text, options)
  if (!decision) return
  const round: FlightRound = { at: await $.clock.now(), decision, note, via, ...(viewed ? { viewed } : {}) }
  await trailAdd($, r.id, r.phaseName, t => ({ ...t, rounds: [...t.rounds, round].slice(-12) }))
}

/** The options a gate offers: the marker's (1.12), else the captured card's `Decision →` line (1.11). */
function optionsOf(ask: FlightGateAsk | undefined, decision: string | null, myRead: string, phase = ''): { options: FlightOption[]; source: 'marker' | 'card' | 'standard' } {
  if (ask && ask.options.length) return { options: ask.options, source: 'marker' }
  const fromCard = optionsFromDecision(decision, myRead)
  if (fromCard.length || !phase) return { options: fromCard, source: 'card' }
  return { options: standardOptions(phase, myRead), source: 'standard' }
}

async function setView($: Dollar, fn: (v: FlightView) => FlightView) { await update($, viewA, fn) }
/** A phase tab (or a fixed tab) opened on its page. Module scope, the atoms read fresh: a chip, a tab and a navigator post share it (ADV-008). */
async function goTab($: Dollar, tab: FlightTab) { await setView($, v => ({ ...v, tab, sub: { kind: 'page' } })) }
/** A REQ opened on its live phase. Git is asked from the press (or the post) that opened it, never from the draw. */
async function pickReqAt($: Dollar, id: string) {
  const r = (await read($, deckA)).reqs.find(x => x.id === id)
  await setView($, v => ({ ...v, req: id, tab: (r?.phase ?? (typeof v.tab === 'number' ? v.tab : 1)) as FlightTab, sub: { kind: 'page' } }))
  if (r && !(await read($, gitA))[id]) void refreshGit($, id).catch(() => {}) // first look at it
}
async function setSettings($: Dollar, fn: (s: FlightSettings) => FlightSettings) {
  const s = await update($, settingsA, fn)
  void $.store.set('settings', s).catch(() => {})
  queueScan($, 0) // `showAll` changes what the strip holds
}

export const register: Register = on => {
  // ---------- lifecycle ----------

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'flight',
      description: 'ADLC flightdeck above the prompt: the REQs in flight, phase by phase — the plan against the tree, every file a link and a diff, findings as a grid, what approving sets in motion, and the gate\'s options to answer from. `/flight REQ-042` opens one; `history`, `settings`, `max`, `toggle`, `close` (to its one row), `band` (hide or show it).',
      argumentHint: '[REQ-NNN [phase] | history | settings | max | toggle | close | band]',
    })
    const saved = (await $.store.get('settings').catch(() => undefined)) as Partial<FlightSettings> | undefined
    if (saved) await update($, settingsA, () => ({ ...DEFAULTS, ...saved }))
    await scan($).catch(() => {})
    if (vault) {
      const got = async (k: string) => $.store.get(`${k}:${vault}`).catch(() => undefined)
      const fuel = await got('fuel')
      const agents = (await got('agents')) as FlightCount | undefined
      const trail = (await got('trail')) as FlightTrail | undefined
      const viewed = (await got('viewed')) as FlightViewed | undefined
      const s = (await got('since')) as FlightSince | undefined
      if (fuel) await update($, fuelA, () => migrateFuel(fuel))
      if (agents) await update($, agentsA, () => agents)
      if (trail) await update($, trailA, () => trail)
      if (viewed) await update($, viewedA, () => viewed)
      if (s) { since = { ...s, ...since }; queueScan($, 0) }
      const settings = await read($, settingsA)
      if (settings.openOnStart && (await read($, stripA)).some(x => x.here && !x.ended)) void openOn($).catch(() => {})
    }
    // The heartbeat: 4 Hz only while an agent lane is running (its spinner and clock move). While only
    // gates wait, `now` moves at most once a minute — enough for a `gate 2h` age; a landed lane is let go
    // after LINGER_MS, checked once a second. A 15 s rescan also catches edits made outside Claude.
    let beats = 0
    $.clock.every(250, () => {
      beats += 1
      void (async () => {
        const lanes = await read($, lanesA)
        const running = lanes.some(l => l.endedAt === null)
        if (running || beats % 4 === 0) {
          const now = await $.clock.now()
          const waiting = (await read($, deckA)).reqs.some(r => r.waiting)
          if (running || (waiting && now - (await read($, nowA)) >= GATE_TICK_MS)) await update($, nowA, () => now)
          if (lanes.some(l => l.endedAt !== null && now - l.endedAt > LINGER_MS)) {
            await update($, lanesA, ls => ls.filter(l => l.endedAt === null || now - l.endedAt <= LINGER_MS))
          }
        }
        if (beats % 60 === 0) queueScan($)
      })().catch(() => {})
    })
    return next(e)
  })

  // ---------- the live layer: agents and their tool calls ----------

  // `busy`: a main-loop turn is running. Set when it starts (a typed or sent prompt, not a local
  // command that never starts one), cleared on its turn.complete.
  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      busy = true
      const pend = await read($, pendingA)
      if (pend && !pend.started) await update($, pendingA, p => (p ? { ...p, started: true } : p)) // the reply was picked up
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    // Focus moves only to an id this vault holds, matched whole: a lesson id (L-REQ-035-1)
    // or a stray number in a pasted log never steals it from the REQ being flown.
    // A reply with an address is about the item it names, whatever other id its words hold.
    const to = addressIn(e.text)
    const named = to ? idOf(to.id) ?? to.id : idOf(e.text)
    const deck = await read($, deckA)
    if (named && (deck.reqs.some(r => r.id === named) || (await read($, itemsA)).some(i => i.id === named))) await touch($, named)
    // The gate is the turn: a reply to an open gate is this prompt. Record the mod's own round
    // (the vault's `phases` block, written by `trail gate`, wins where both exist).
    const own = e.origin.kind === 'plugin' && e.origin.name === 'adlc-flightdeck' // sendReply records its own
    if (!e.command && !own) {
      const focus = await read($, focusA)
      const r = deck.reqs.find(x => x.id === named && x.waiting) ?? (to ? undefined : deck.reqs.find(x => x.id === focus && x.waiting))
      if (r) {
        // A reply held for compaction is still waiting: nothing typed may overtake it. Put it back.
        if (compacting) {
          refill($, e.text)
          return { drop: 'still compacting — your reply is back in the box' }
        }
        const options = await gateOptions($, r)
        // Auto compact: hold a typed approve, compact, then send it ourselves. Only when the session
        // is idle (mid-turn the engine queues it) and no reply is pending. No round recorded here:
        // sendReply records the one round when it resends.
        if (!busy && !(await read($, pendingA))) {
          const settings = { ...DEFAULTS, ...(await read($, settingsA)) }
          const pct = settings.autoCompact === 'past' ? await contextPercent($) : null
          if (autoCompactApplies(settings, pct, e.text, r.phase, 'typed')) {
            // A compaction given up on may still be running in the engine: no second one on top of it.
            if (compactInFlight) {
              refill($, e.text)
              return { drop: 'still compacting — your reply is back in the box' }
            }
            const reply: HeldReply = { text: e.text, options, via: 'typed' }
            // `compacting` is set inside: a refused timer leaves nothing stuck.
            $.clock.after(0, () => { void compactThenSend($, r, reply).catch(() => {}) })
            return { drop: 'compacting first — your reply follows' }
          }
        }
        await recordRound($, r, e.text, options, /\[flightdeck\]/.test(e.text) ? 'pane' : 'typed')
      }
    }
    return next(e)
  }).catch(($, e, next) => next(e)) // an observer: a failure never touches the prompt

  on('agent.spawn', async ($, e, next) => {
    const res = await next(e)
    const agentId = (res as { agentId?: string }).agentId
    if (!agentId) return res
    const { req, task } = parseDispatch(`${e.description}\n${e.prompt}`)
    const deck = await read($, deckA)
    const target = (req && deck.reqs.find(r => r.id === req)) || (deck.reqs.length === 1 ? deck.reqs[0] : undefined)
    const lane: FlightLane = {
      id: agentId,
      agent: e.subagentType.replace(/^[^:]+:/, ''),
      label: e.description,
      req: req ?? target?.id ?? null, task, phase: target?.phaseName ?? null,
      startedAt: await $.clock.now(), doing: 'boarding', trail: [], endedAt: null, tokens: null, wrote: 0, isFailed: false,
    }
    await update($, lanesA, ls => [...ls.filter(l => l.id !== agentId), lane].slice(-9))
    if (req) await touch($, req)
    return res
  }).catch(($, e, next) => next(e)) // an observer: if it fails, the spawn goes on untouched

  on('tool.call', async ($, e, next) => {
    const args = argsOf(e)
    const tool = String(e.tool)
    const id = e.agentId
    const d = describeTool(tool, args)
    if (id) void update($, lanesA, ls => ls.map(l => (l.id === id ? { ...l, doing: d } : l))).catch(() => {})
    // The mod answers no tool call and rewrites none: an AskUserQuestion dialog passes through
    // untouched (0.5.0 replaced its `response` with the viewed trailer, and the answer was lost).
    const ran = await next(e)
    if (id) {
      const t = await $.clock.now()
      const err = (ran as { isError?: boolean }).isError === true
      void update($, lanesA, ls => ls.map(l => (l.id === id
        ? { ...l, trail: [...l.trail.filter(h => t - h.t < SPAN_MS * 3), { t, k: kindOf(tool), err, d }].slice(-120) }
        : l))).catch(() => {})
    }
    const path = typeof args.file_path === 'string' ? args.file_path : ''
    if (WRITE_TOOLS.has(tool) || tool === 'Skill') {
      const where = tool === 'Skill' ? `${String(args.skill ?? '')} ${String(args.args ?? '')}` : path
      await touch($, idOf(where))
    }
    // Anything that might have moved the vault or the tree → rescan (debounced).
    const cmd = typeof args.command === 'string' ? args.command : ''
    if (
      WRITE_TOOLS.has(tool) ||
      (/^(Bash|PowerShell)$/.test(tool) && /\.adlc|awaiting-approval|pipeline-state|\bgit\b|dotnet|npm|pnpm|yarn/.test(cmd)) ||
      tool === 'Skill' || tool === 'AskUserQuestion'
    ) queueScan($)
    // BUG-001: a write into a worktree's vault, or `git worktree`, may add an owned folder: the next scan at least 5 s after
    // the last ask rediscovers (up to ~15 s on the heartbeat alone), not 60.
    const intoWorktree = (p: string) => worktrees.some(root => ownerKey(p).startsWith(`${ownerKey(root)}/.adlc/`))
    if (
      (WRITE_TOOLS.has(tool) && intoWorktree(path)) ||
      (/^(Bash|PowerShell)$/.test(tool) && (/\bgit\b.*\bworktree\b/.test(cmd) || (/\.adlc|pipeline-state|awaiting-approval/.test(cmd) && worktrees.some(root => cmd.includes(root)))))
    ) worktreesSoon = true
    return ran
  }).catch(($, e, next) => next(e)) // an observer: if it fails, the tool call goes on untouched

  on('turn.complete', async ($, e, next) => {
    const amount = usageOf(e.usage)
    const id = e.agentId
    const lane = id ? (await read($, lanesA)).find(l => l.id === id) : undefined
    if (id && lane) {
      const now = await $.clock.now()
      const isFailed = e.isAborted || e.reason === 'error'
      await update($, lanesA, ls => ls.map(l => (l.id === id
        ? { ...l, endedAt: now, tokens: (l.tokens ?? 0) + amount.fresh, wrote: l.wrote + amount.wrote, isFailed, doing: e.isAborted ? 'aborted' : 'landed' }
        : l)))
      await burn($, lane.req, lane.phase, amount, true)
      if (lane.req && lane.phase) {
        const run: FlightRun = {
          id, agent: lane.agent, task: lane.task, startedAt: lane.startedAt, endedAt: now,
          tokens: (lane.tokens ?? 0) + amount.fresh, wrote: lane.wrote + amount.wrote, verdict: firstLine(e.answer ?? '', 200), isFailed,
        }
        await trailAdd($, lane.req, lane.phase, t => ({ ...t, runs: [...t.runs.filter(r => r.id !== id), run].slice(-60) }))
      }
    } else {
      if (!id) {
        busy = false // the main loop's turn is over: compact can run
        if (e.isAborted || e.reason === 'error') turnFailed = true
        else if (e.reason === 'answer') { turnFailed = false; faulted = false } // only an answered turn clears them, never a scan
        await releasePending($, e.isAborted)
      }
      await burn($, null, null, amount, false)
      // The main loop's gate card: keep it, so a phase tab can show it after it scrolled away.
      const answer = e.answer ?? ''
      if (/GATE \d+\/\d+ · /.test(answer)) {
        const card = parseGateCard(answer)
        if (card) {
          const kind = card.req.startsWith('BUG') ? 'bug' : 'req'
          const n = phaseOf(kind, card.phase.toLowerCase().replace(/\s+/g, '-')) ?? card.n
          const phase = phaseNames(kind)[n - 1] ?? card.phase.toLowerCase()
          const text = answer.length > CARD_MAX ? answer.slice(0, CARD_MAX) + '\n\n… card cut here' : answer
          const at = await $.clock.now()
          await trailAdd($, card.req, phase, t => ({ ...t, card: { at, text } }))
          await touch($, card.req)
        }
      }
    }
    queueScan($)
    return next(e)
  }).catch(($, e, next) => next(e))

  // ui.fault: something this mod drew failed on a surface. Observe only; the band is `blocked` until the next answered turn.
  // The navigator failing (REQ-005, ADV-006): the pane stacks for the rest of the session, so a REQ and a phase can
  // still be chosen. The engine draws the band again on its own after a fault; that draw leaves the Client out.
  on('ui.fault', async ($, e, next) => {
    faulted = true
    if (navFault(e)) navFailed = true
    return next(e)
  })

  // ui.message: the navigator's posts. Untrusted input (code sent it): navPost lets through only a `pick` of a REQ on
  // the deck or a `tab` 1..5 from this plugin's `nav` Client; everything else is passed on untouched.
  on('ui.message', async ($, e, next) => {
    const post = navPost(e, (await read($, deckA)).reqs.map(r => r.id))
    if (post?.kind === 'pick') await pickReqAt($, post.req)
    else if (post?.kind === 'tab') await goTab($, post.tab)
    return next(e)
  }).catch(($, e, next) => next(e)) // a failed read or write never keeps the message from the hooks after this one

  // ---------- spinner: say who the main loop is waiting on ----------

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const flying = (await read($, lanesA)).filter(l => l.endedAt === null)
    if (flying.length === 0) return next(e)
    const kinds = new Map<string, number>()
    for (const l of flying) kinds.set(l.agent, (kinds.get(l.agent) ?? 0) + 1)
    const who = [...kinds].map(([k, n]) => (n > 1 ? `${n}× ${k}` : k)).join(', ')
    return next({ ...e, props: { ...e.props, suffix: ` · flying: ${who}…` } })
  })

  // ---------- the band: one row about the REQ you're flying; opened, the whole cockpit ----------

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || e.props.view.agentId || !(await read($, settingsA)).band) return next(e)
    const deck = await read($, deckA)
    if (!deck.vault) return next(e)
    // 0.8.1: the band composes. What the other plugins and the engine draw here comes back from `next` and is
    // drawn last, under the flightdeck: the flightdeck keeps its rows (the gate's options sit near the top of
    // the engine's window), and nothing another mod contributes to the band is dropped.
    const below = await next(e).catch(() => null) // nothing beneath (a test with no engine stand-in) draws nothing
    const layout = await read($, layoutA)
    if (layout.height !== 'band') return cockpit($, e, layout.height, below)
    // In flight: the strip's REQs (started, not at their last phase or waiting at a gate), plus the one this session flies if it is too.
    const strip = await read($, stripA)
    const focus = await read($, focusA)
    const flying = strip.filter(x => x.here && !x.ended).map(x => x.id)
    const showAll = (await read($, settingsA)).showAll
    if (focus && !flying.includes(focus) && (showAll ? deck.reqs : inFlight(deck.reqs)).some(r => r.id === focus)) flying.unshift(focus)
    const flyingReqs = flying.map(id => deck.reqs.find(r => r.id === id)).filter((r): r is FlightReq => !!r)
    const r = flyingReqs.find(x => x.id === focus) ?? flyingReqs.find(x => x.waiting) ?? flyingReqs[0]
    if (!r) {
      // Nothing in flight (REQ-006): one idle row, `✈ flightdeck · nothing in flight`, so a band collapsed with `×` still
      // shows a row that opens the cockpit (its REQ list then says `nothing in flight`). Until 0.13.0 it drew nothing.
      const els = $.ui.resolve(e)
      const { Box } = els
      const settings = { ...DEFAULTS, ...(await read($, settingsA)) }
      const surface = apply(emptyState(), buildIdleBandRow({
        ...bandOf($, null, await read($, lanesA), false), pct: await contextPercent($), compactAt: settings.compactAt,
      })).state.get(BAND_SURFACE)
      const [row] = mapSurface(surface, els, {
        open: () => void openOn($, 'open', true).catch(() => {}),
        pressRing: () => void pressRing($, null).catch(() => {}),
      }).nodes
      return (below ? <Box flexDirection="column">{row as never}{below}</Box> : row) as never
    }
    const lanes = await read($, lanesA)
    const now = (await read($, nowA)) || (await $.clock.now())
    const els = $.ui.resolve(e)
    const { Box } = els
    const settings = { ...DEFAULTS, ...(await read($, settingsA)) }
    const pct = await contextPercent($) // the ring: every height, not only at a gate
    const busyLanes = lanes.filter(l => l.endedAt === null && (l.req === r.id || l.req === null)).length
    const done = r.tasks.filter(t => isLanded(t.status)).length
    const atGate = flyingReqs.filter(x => x.waiting).length
    // Resume only for a gate this session has no card for (opened elsewhere, or the card is older than the
    // marker): /proceed re-emits it. A gate this session just emitted is answered in the prompt or the cockpit.
    const card = (await read($, trailA))[r.id]?.[r.phaseName]?.card
    const seen = !!card && (r.waitingSince == null || card.at >= r.waitingSince)
    const pending = await read($, pendingA)
    const ask = (await read($, gateA))[r.id]?.ask ?? ''
    const rec = r.waiting ? (await gateOptions($, r)).find(o => o.recommended) : undefined
    const status = r.waiting
      ? pending?.req === r.id ? 'sent' : `gate: ${rec ? `${optionHead(rec.label)}?` : ask ? clip(ask, 28) : 'waiting on you'}`
      : [r.tasks.length > 0 && r.phase === 3 ? `${done}/${r.tasks.length} tasks` : '', busyLanes ? `${spinFrame(now)} ${busyLanes} flying` : ''].filter(Boolean).join(' · ')
    const open = () => void openOn($).catch(() => {})
    // The row is the `band` surface: built, folded by the processor, drawn by the mapper (REQ-004, ADR-005).
    const folder = r.phase === 4 ? folderOf.get(r.id) : undefined
    const undecided = undecidedOf(r, folder ? findingsOf(await cached($, `${folder}/verification.md`)) : [], r.phase === 4 ? (await read($, picksA))[r.id] : undefined)
    const surface = apply(emptyState(), buildBandRow({
      ...bandOf($, r, lanes, undecided), pct, compactAt: settings.compactAt,
      id: r.id, phaseName: r.phaseName, waiting: r.waiting, status, flying: flyingReqs.length, atGate,
      // Resume only for a gate this session has no card for (see `seen`): /proceed re-emits it.
      resume: r.waiting && !seen && !e.props.isWorking ? `/${resumeOf(r).command} ${resumeOf(r).args}` : null,
    })).state.get(BAND_SURFACE)
    const [row] = mapSurface(surface, els, {
      open,
      // 0.11.0 sent this as a prompt, which the engine refuses (a `/` text would run a command as the user): it never ran.
      resume: () => void resumeGate($, r),
      pressRing: () => void pressRing($, r).catch(() => {}),
    }).nodes
    return (below ? <Box flexDirection="column">{row as never}{below}</Box> : row) as never
  })

  // ---------- gate cards: GATE-PROTOCOL's text card, drawn as a card ----------
  // Only the drawing changes. The stored message, what the model reads, ctrl+o and
  // every other tool keep the plain text card — it stays the protocol.

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (e.props.isSummary || !/GATE \d+\/\d+ · /.test(e.props.text) || !(await read($, settingsA)).cards) return next(e)
    const card = parseGateCard(e.props.text)
    if (!card) return next(e)
    const deck = await read($, deckA)
    const fuel = await read($, fuelA)
    const agents = await read($, agentsA)
    const now = (await read($, nowA)) || (await $.clock.now())
    const { Box, Text, Markdown } = $.ui.resolve(e)
    const W = Math.min(110, Math.max(50, (e.viewport?.columns ?? 100) - 4))
    const live = deck.reqs.find(r => r.id === card.req)
    const phase = card.phase.toLowerCase()
    const isOpen = !!live && live.waiting && live.phaseName === phase
    const isPast = !!live && !isOpen && live.phase > card.n
    const border = isOpen ? 'warning' : isPast ? 'success' : 'inactive'
    const nextPhase = live?.phases[card.n]?.name
    const typical = nextPhase ? typicalCost(fuel, nextPhase, card.req) : null
    const spent = (fuel[card.req] ?? {})[phase]?.fresh
    const flew = (agents[card.req] ?? {})[phase]

    const spans = (line: string) => (
      <Box flexDirection="row" flexWrap="wrap">
        {markSpans(line).map(s => <Text color={MARK_TONE[s.tone]} bold={s.tone === 'crit'}>{s.text}</Text>)}
      </Box>
    )
    const labelTone = (label: string) =>
      /NEEDS|FINDINGS|BLOCK/.test(label) ? 'warning' : /MY READ/.test(label) ? ACCENT : 'subtle'

    return (
      <Box flexDirection="column">
        {card.before ? <Markdown key="before" text={card.before} /> : null}
        <Box flexDirection="column" borderStyle="round" borderColor={border} paddingX={1} width={W}>
          <Box flexDirection="row" justifyContent="space-between">
            <Box flexDirection="row">
              <Text color={isOpen ? 'warning' : isPast ? 'success' : 'subtle'} bold>{isPast ? '✓' : '◆'} GATE {card.n}/{card.of}</Text>
              <Text bold> · {card.phase} · {card.req}</Text>
              <Text dimColor>  {clip(card.title, Math.max(6, W - 48))}</Text>
            </Box>
            <Text dimColor>{isOpen && live?.waitingSince != null ? `waiting ${clock(now - live.waitingSince)}` : isPast ? 'cleared' : ''}</Text>
          </Box>
          {live && (
            <Box flexDirection="row">
              {live.phases.map((p, i) => {
                const atCard = p.n === card.n
                const mark = p.n < card.n || (isPast && atCard) ? '✓' : atCard ? '◆' : '○'
                const color = mark === '✓' ? 'success' : mark === '◆' ? 'warning' : 'inactive'
                return (
                  <Box flexDirection="row">
                    {i > 0 && <Text color="inactive">{p.n <= card.n ? ' ━ ' : ' ─ '}</Text>}
                    <Text color={color} bold={atCard}>{mark} {p.name}</Text>
                  </Box>
                )
              })}
            </Box>
          )}
          <Box marginTop={1}><Text bold>{card.verdict}</Text></Box>
          {card.sections.map(s => (
            <Box flexDirection="row" marginTop={/MY READ/.test(s.label) ? 1 : 0}>
              <Box width={12} flexShrink={0}><Text color={labelTone(s.label)} bold>{s.label}</Text></Box>
              <Box flexDirection="column" flexGrow={1}>
                {s.lines.length === 0 ? <Text> </Text> : s.lines.map(spans)}
              </Box>
            </Box>
          ))}
          {(spent || typical) && (
            <Box flexDirection="column" marginTop={1}>
              <Text color="inactive">{'─'.repeat(W - 4)}</Text>
              <Box flexDirection="row" justifyContent="space-between">
                <Text dimColor>
                  {spent ? `this phase ${tokens(spent)} tok` : ''}
                  {flew ? ` · ${flew} agent${flew > 1 ? 's' : ''}` : ''}
                  {live && isOpen ? ` · ${clock((live.waitingSince ?? now) - live.phaseSince)} of work` : ''}
                </Text>
                <Text dimColor>{typical && nextPhase ? `next: ${nextPhase} ≈ ${tokens(typical.mean)} tok (avg of ${typical.n})` : ''}</Text>
              </Box>
            </Box>
          )}
        </Box>
        {isOpen && <Text color="warning">  ↓ your call — reply in the prompt, or pick in the flightdeck above it</Text>}
        {card.after ? <Markdown key="after" text={card.after} /> : null}
      </Box>
    )
  })

  // ---------- /flight ----------

  on('command.run', { command: 'flight' }, async ($, e) => {
    const args = (e.args ?? '').trim()
    if (/^band\b/.test(args)) {
      await setSettings($, s => ({ ...s, band: !s.band }))
      return { text: (await read($, settingsA)).band ? 'Flightdeck on.' : 'Flightdeck hidden. `/flight band` brings it back.' }
    }
    if (/^close\b/.test(args)) {
      await setHeight($, 'band')
      return { text: 'Flightdeck collapsed to its one row.' }
    }
    if (/^toggle\b/.test(args)) {
      if ((await read($, layoutA)).height === 'band') await openOn($)
      else await setHeight($, 'band')
      return { text: (await read($, layoutA)).height === 'band' ? 'Flightdeck collapsed.' : 'Flightdeck open.' }
    }
    if (/^max\b/.test(args)) {
      await openOn($, 'max')
      return { text: 'Flightdeck at full height.' }
    }
    // `/flight debrief [id]`: the live phase page at max with the story's first section unfolded (0.11.0: the story is
    // the gate's body; there is no debrief view). A tree that fits gets no `ui.scroll`, so nothing is scrolled to.
    const wantsDebrief = /^debrief\b/.test(args)
    const m = new RegExp(`(?<![\\w-])(${ID_SRC})`).exec(args)
    // A phase named after the id (`/flight REQ-042 review`, or its number) opens that tab instead of the live one.
    const named = /\b(spec|architect|implement|review|ship|report|plan|fix|verify|[1-5])\s*$/.exec(m ? args.slice((m.index ?? 0) + (m[1]?.length ?? 0)) : '')?.[1]
    const phaseTab = named ? (/^\d$/.test(named) ? Number(named) : (phaseOf(m?.[1]?.startsWith('BUG') ? 'bug' : 'req', named) ?? null)) as FlightTab | null : null
    const tab: FlightTab | null = /^history\b/.test(args) ? 'history' : /^settings\b/.test(args) ? 'settings' : phaseTab
    if (m) await touch($, m[1] ?? null)
    queueScan($, 0)
    const deck = await read($, deckA)
    const strip = await read($, stripA)
    const focus = m?.[1] ?? (await read($, focusA)) ?? strip.find(x => x.here && x.waiting)?.id ?? strip.find(x => x.here && !x.ended)?.id ?? null
    const live = deck.reqs.find(r => r.id === focus)
    let story: FlightView['story'] | undefined
    let storyTab: number | null = null
    if (wantsDebrief && focus) {
      const folder = folderOf.get(focus) ?? (await read($, itemsA)).find(i => i.id === focus)?.folder ?? null
      const text = folder && !focus.startsWith('BUG') ? await cached($, `${folder}/debrief.md`) : null
      if (text !== null) {
        const d = parseDebrief(text)
        const first = DEBRIEF_LABELS.find(l => d.sections.some(x => x.label === l))
        story = { key: `${focus}:${d.head?.gate ?? 'ship'}`, open: first ? [first] : [] }
        storyTab = gateNumber(d.head?.gate ?? 'ship') // the story's own tab, not the live phase's, when they differ
      }
    }
    // `/flight` alone means "show me my REQ": its live phase, unless the cockpit already sits on one of its phases.
    await setView($, v => ({
      req: focus ?? v.req,
      tab: tab ?? (wantsDebrief ? ((storyTab ?? live?.phase ?? 5) as FlightTab) : typeof v.tab === 'number' && focus === v.req ? v.tab : ((live?.phase ?? 5) as FlightTab)),
      sub: { kind: 'page' },
      ...(story ? { story } : {}),
    }))
    if (wantsDebrief && (await read($, layoutA)).height !== 'max') await setHeight($, 'max')
    if (focus) void refreshGit($, focus, true).catch(() => {})
    // History opens on the REQ in view: scroll its row into the band's window once it is drawn.
    if (tab === 'history' && focus) $.clock.after(120, () => { void $.ui.scroll({ to: { key: `hist-${focus}` }, block: 'center' }).catch(() => {}) })
    if ((await read($, layoutA)).height === 'band') await setHeight($, 'open')
    return { text: wantsDebrief ? 'The gate’s story open in the flightdeck above the prompt.' : 'Flightdeck open above the prompt.' }
  })
}


// ---------- agent numbers: the place in `$.agent.list()` ----------

async function agentPlaces($: Dollar): Promise<Map<string, number> | null> {
  const now = await $.clock.now()
  if (now - agentsSeen.at < AGENTS_EVERY_MS && agentsSeen.at > 0) return agentsSeen.places
  agentsSeen = { at: now, places: agentsSeen.places }
  try {
    const list = await $.agent.list()
    agentsSeen = { at: now, places: new Map(list.map((a, i) => [a.id, i + 1])) }
  } catch {
    agentsSeen = { at: now, places: null } // no list: rows go unnumbered
  }
  return agentsSeen.places
}

/** A lane's number: its place in the list, else the last one it was drawn with (dropped). Null when the list failed. */
function laneNo(places: Map<string, number> | null, id: string): { n: number; dropped: boolean } | null {
  if (!places) return null
  const n = places.get(id)
  if (n !== undefined) {
    lastPlace.delete(id) // re-set below so the map stays in drawn order and the oldest goes first
    lastPlace.set(id, n)
    if (lastPlace.size > 64) lastPlace.delete(lastPlace.keys().next().value as string)
    return { n, dropped: false }
  }
  const last = lastPlace.get(id)
  return last === undefined ? null : { n: last, dropped: true }
}


// ---------- the cockpit: the band, opened ----------
// One tree in the AbovePrompt band, laid out as the flightdeck mockup draws it:
//   controls  ✈ ‹ REQ › ‹ phase › · the context ring · history · settings · ⤢ · × (REQ-005: no chips, no tabs)
//   the lists the wide pane: the navigator Client (REQs | phases) beside the details at `dw`; the stacked pane: the
//             REQ list (STACK_REQS round the one shown), the phases with their results, a rule, then the details
//   the page  the GATE line first (its state), then — on the tab of the gate it was written for — the story (debrief.md),
//             then the phase's evidence, one titled block each, and at an open gate the options last: the summary, the
//             options, the consequence of the recommended one and compact first (0.11.0, design-system principle 3).
//             At `max` every row is one element, so the page is folded to fit the band by construction (model.ts fitStory).
//             The evidence is built as Sections (surfaces.ts buildPage) and drawn by the mapper (REQ-004 TASK-007).
// Called by the band's render hook when the height is open or max.

// ----- the story (0.11.0): debrief.md, as core/skills/debrief.md writes it at every gate, drawn as the gate's body -----
// Theme keys only, and never the mod's accent (`autoAccept`) inside the story: permission for its title, suggestion for
// links, warning for ◇ and the gaps, subtle bold for heads, inactive for rules.

/** What the reader condition sets: cold the full story, warm the delta, a handover files first. Read from the head, never recomputed. */
const DEBRIEF_DEPTH: Record<DebriefReader, string> = { cold: 'full story', warm: 'the delta', handover: 'files first' }
const DEBRIEF_READER_TONE: Record<DebriefReader, string> = { cold: 'warning', warm: 'success', handover: 'permission' }
const NO_DEBRIEF = 'no story here yet — each gate writes debrief.md (the working set is local to whoever ran the pipeline)'
async function cockpit($: Dollar, e: RenderInput<'AbovePrompt'>, height: 'open' | 'max', below: unknown = null) {
  const deck = await read($, deckA)
  const items = await read($, itemsA)
  const lanes = await read($, lanesA)
  const focus = await read($, focusA)
  const trail = await read($, trailA)
  const settings = { ...DEFAULTS, ...(await read($, settingsA)) }
  const view = await read($, viewA)
  const gitAll = await read($, gitA)
  const viewedAll = await read($, viewedA)
  const picksAll = await read($, picksA)
  const gateAll = await read($, gateA)
  const strip = await read($, stripA)
  const layout = await read($, layoutA)
  const pending = await read($, pendingA)
  const diffAt = await read($, diffA)
  const now = (await read($, nowA)) || (await $.clock.now())
  const els = $.ui.resolve(e)
  const { Box, Text, Button, Markdown, Code, Link } = els
  const Select = 'Select' in els ? els.Select : null // the phone has neither
  const Input = 'Input' in els ? els.Input : null
  if (!deck.vault) return <Text dimColor>No .adlc vault above this folder.</Text>
  // The band's own width (bodyColumns, never the viewport: a docked pane narrows it) less 2 for the frame's paddingX
  // of 1 a side; paneWidths (model.ts) does the subtraction and splits the rest into REQs, phases and details.
  const widths = paneWidths(e.props.bodyColumns, settings.narrowAt || NARROW_AT)
  const W = widths.W
  const narrow = e.props.bodyColumns < (settings.narrowAt || NARROW_AT)
  const isTerminal = e.surface === 'terminal'
  // `narrow` is derived here and never written back: a render only reads (0.8.1; `layout.narrow` is no longer kept).
  // REQ-005: the wide pane (the navigator Client beside the details) or the stacked one: paneLayout (model.ts) decides.
  const Client = 'Client' in els ? els.Client : null
  const wide = paneLayout({ bodyColumns: e.props.bodyColumns, narrowAt: settings.narrowAt || NARROW_AT, surface: e.surface, navFailed, hasClient: !!Client }) === 'wide'

  // Which REQ the cockpit shows: the one chosen (a chip, history, /flight), else the one at a gate, else the in-flight one.
  const reqId = view.req ?? strip.find(s => s.here && s.waiting)?.id ?? strip.find(s => s.here && !s.ended)?.id ?? focus ?? null
  const live = reqId ? deck.reqs.find(r => r.id === reqId) ?? null : null
  const item = reqId ? items.find(i => i.id === reqId) ?? null : null
  const kind: 'req' | 'bug' = live?.kind ?? item?.kind ?? (reqId?.startsWith('BUG') ? 'bug' : 'req')
  const names = phaseNames(kind)
  const st = reqId ? stateOf.get(reqId) ?? null : null
  const rec = reqId ? await record($, reqId) : null
  const folder = reqId ? folderOf.get(reqId) ?? item?.folder ?? null : null
  const hot = parseHot((await cached($, `${deck.vault}/hot.md`)) ?? '')
  const g = reqId ? gitAll[reqId] : undefined
  const marks = reqId ? viewedAll[reqId] : undefined
  const picks = reqId ? picksAll[reqId] ?? {} : {}
  const root = g?.cwd || norm(st?.workPath ?? '') || parent(deck.vault)
  const go = (tab: FlightTab) => void goTab($, tab).catch(() => {})
  const sub = (s: FlightSub) => void setView($, v => ({ ...v, sub: s }))
  const back = () => sub({ kind: 'page' })
  const pickReq = (id: string) => void pickReqAt($, id).catch(() => {})
  // The gate's options take their letters (OPTION_KEYS) only while the open gate's page is on screen: both panes draw
  // the details of the tab in view (REQ-005 TASK-007: the stacked pane has no list home that hides them).
  const gateOnScreen = !!live?.waiting && view.sub.kind === 'page' && view.tab === live.phase
  // Asked on every draw (cached 5 s): the header's ring shows it at any height. The gate page still hides its own line on `never`.
  const usagePct = await contextPercent($)
  const places = await agentPlaces($) // read, never written: lane numbers are worked out here
  const numOf = (id: string) => {
    const no = laneNo(places, id)
    return no ? <Text dimColor={no.dropped}>#{no.n} </Text> : null
  }
  const ringReq = deck.reqs.find(r => r.id === focus) ?? live
  // The details column: in the wide pane `dw` wide, on a numeric tab (history, settings and the REQ list keep the full
  // width). Its narrow flag comes from its own width, not the band's (ADV-003).
  const inColumns = wide && typeof view.tab === 'number'
  const DW = inColumns ? widths.dw : W
  const dNarrow = inColumns ? widths.dw < (settings.narrowAt || NARROW_AT) : narrow
  const verification = folder ? await cached($, `${folder}/verification.md`) : null
  const allFindings = findingsOf(verification).sort((a, b) => severityRank(a.severity) - severityRank(b.severity))
  const needCall = (f: Finding) => f.needsDecision || !!f.disagreement
  const reviewNeeds = { total: allFindings.length, calls: allFindings.filter(needCall).length }
  const band = bandOf($, live, lanes, undecidedOf(live, allFindings, picks))

  // Phase states for a REQ with no live state (a record): everything done. With no REQ at all (REQ-006: opened from the
  // idle row), nothing is reached: a finished look there would claim work that never ran.
  const phases = live?.phases ?? names.map((name, i) => ({ n: i + 1, name, state: reqId ? 'done' as const : 'todo' as const }))
  const tabN = typeof view.tab === 'number' ? view.tab : 0

  // ----- small drawing pieces -----
  const Cell = ({ w, children }: { w: number; children?: unknown }) => <Box width={w} flexShrink={0}>{children as never}</Box>
  const dim = (s: string) => <Text dimColor>{s}</Text>
  const faint = (s: string) => <Text color={C.faint}>{s}</Text>
  /** A titled block: the title bold and dim, its count faint, the body two columns in. */
  const Sec = (title: string, count: string | null, ...children: unknown[]) => (
    <Box flexDirection="column" marginTop={1}>
      <Text wrap="truncate-end"><Text bold color={C.dim}>{title}</Text>{count ? <Text color={C.faint}> · {count}</Text> : null}</Text>
      <Box flexDirection="column" paddingLeft={2}>{children as never}</Box>
    </Box>
  )

  /** A path as a link that opens the editor at a line; on a surface whose links are https-only, a button that runs `code -g`. */
  /** `key` is the caller's, unique to where the link stands (0.8.1: one path in two blocks no longer shares a key). */
  const ref = (key: string, path: string, line?: number, label?: string) => {
    const abs = absPath(root, path)
    const text = label ?? (line ? `${path}:${line}` : path)
    if (isTerminal) return <Link href={editorHref(settings.editorUri, abs, line)}>{text}</Link>
    return <Button key={`ref-${key}`} plain label={text}
      onPress={() => void $.process.run(['code', '-g', `${abs}:${line ?? 1}`], { timeoutMs: 8000 }).catch(() => {})} />
  }
  // ----- the head: ✈ ‹ REQ › ‹ phase › (chips only on history, settings and the REQ list), then history · settings · ⤢/⤡ · × -----
  /** Brings one of this plugin's elements into the band's window once the redraw that drew it has landed. */
  const scrollTo = (key: string) => $.clock.after(80, () => { void $.ui.scroll({ to: { key }, block: 'center' }).catch(() => {}) })
  /** The REQs in flight, by ID number; the one shown rides along even when it is not in flight (opened from history). */
  const inFlightAll = (): FlightStripEntry[] => {
    const base: FlightStripEntry[] = strip.some(s => s.id === reqId) || !reqId ? [...strip]
      : [{ id: reqId, phase: live?.phase ?? 5, phaseName: live?.phaseName ?? '', waiting: !!live?.waiting, sprint: null, here: true }, ...strip]
    return base.sort((a, b) => idOrder(a.id, b.id))
  }
  /** ✈: to the REQ in flight — a running sprint's first member still flying, else the one this session flies, else a gate. */
  const flyNow = () => { const id = flyingTarget(strip, focus); if (id) pickReq(id) }
  /** `+n more`: the whole in-flight list, scrolled to the one shown; pressed again, back to its phases. */
  const toggleReqs = () => {
    if (view.tab === 'reqs') { go((live?.phase ?? 1) as FlightTab); return }
    go('reqs')
    if (reqId) scrollTo(`reqs-${reqId}`)
  }
  /** history and settings: open the tab, or back to the REQ's phases when it is already open. */
  const navTo = (t: 'history' | 'settings') => {
    if (view.tab === t) { const r = live ?? deck.reqs.find(x => x.id === reqId); go((r?.phase ?? 1) as FlightTab); return }
    go(t)
    if (t === 'history' && reqId) scrollTo(`hist-${reqId}`)
  }
  /** The controls row's `‹ REQ ›` / `‹ phase ›` (REQ-005): the previous or next REQ here by ID, or phase, stopping at the ends. */
  const step = (what: 'req' | 'phase', by: -1 | 1) => {
    if (what === 'phase') { const n = Math.min(5, Math.max(1, (tabN || 1) + by)); if (n !== tabN) go(n as FlightTab); return }
    const here = inFlightAll().filter(s => s.here)
    const at = here.findIndex(s => s.id === reqId)
    const to = here[at < 0 ? 0 : Math.min(here.length - 1, Math.max(0, at + by))]
    if (to && to.id !== reqId) pickReq(to.id)
  }
  /**
   * The cockpit's head, the `band` surface at open and max: `controls` (both panes: ✈ ‹ REQ › ‹ phase ›, the ring,
   * history · settings · ⤢/⤡ · ×, that row alone) and `list` (the same row, then the stacked pane's phase list); null
   * (history, settings, the REQ list) draws the chips with `+n more` and a rule. Built, folded by the processor and
   * drawn by the mapper (REQ-004, ADR-005); its rows go into the frame one by one.
   */
  const head = (phaseForm: 'list' | 'controls' | null) => mapSurface(apply(emptyState(), buildBandHead({
    ...band, pct: usagePct, compactAt: settings.compactAt,
    height, width: W, narrow, strip: inFlightAll(), reqId, tab: view.tab,
    phaseForm, current: tabN,
    // A status line is worked out only where one is drawn: each stacked-pane phase row.
    phases: phases.map(p => ({ n: p.n, name: p.name, state: p.state, status: phaseForm === 'list' ? statusOf(p.n, p.state) : '' })),
  })).state.get(BAND_SURFACE), els, {
    pressRing: () => void pressRing($, ringReq).catch(() => {}),
    pick: pickReq, fly: flyNow, more: toggleReqs, nav: navTo,
    size: () => void setHeight($, height === 'max' ? 'open' : 'max').catch(() => {}),
    collapse: () => void setHeight($, 'band').catch(() => {}),
    go: n => go(n as FlightTab), step,
  }).nodes

  /** One REQ in flight as a row: `▸` on the one shown, its id, glyph, title (clipped) and status; pressed, its phases. */
  const reqRow = (s: FlightStripEntry) => {
    const { g: glyph, c } = glyphOf(chipState(s))
    const cur = s.id === reqId
    const title = items.find(i => i.id === s.id)?.title ?? ''
    const status = s.ended ? (s.ended === 'cancelled' ? 'aborted' : 'shipped') : !s.here ? 'not on this machine' : s.waiting ? `at the ${s.phaseName} gate` : s.phaseName
    return (
      <Button key={`reqs-${s.id}`} plain dimColor={!cur} onPress={() => { if (s.here) pickReq(s.id) }}>
        <Text color={cur ? C.v : C.faint}>{cur ? '▸ ' : '  '}</Text>
        <Text color={cur ? C.v : undefined} bold={cur}>{narrow ? shortId(s.id) : s.id}</Text>
        <Text color={c}> {glyph}</Text>
        <Text color={cur ? C.v : undefined}> {clip(title, Math.max(10, W - 46))}</Text>
        <Text color={C.faint}> · {status}{s.sprint ? ` · ${s.sprint}` : ''}</Text>
      </Button>
    )
  }
  /** `+n more`, opened: every REQ in flight by ID number, the one shown marked; a row opens that REQ's phases. */
  const reqsPage = () => {
    const all = inFlightAll()
    return Sec('IN FLIGHT', `${all.length} · by ID`, ...all.map(reqRow), all.length === 0 ? dim('nothing in flight') : null)
  }
  /**
   * The stacked pane's REQ list (REQ-005 TASK-007): the same rows, at most STACK_REQS of them round the one shown, so
   * the phases and details below stay near the top (L-REQ-004-5); `+n more` opens the whole list (the `reqs` tab).
   */
  const stackedReqs = () => {
    const all = inFlightAll()
    const win = windowOf(all.length, all.findIndex(s => s.id === reqId), STACK_REQS)
    const hidden = all.length - (win.to - win.from)
    return Sec('IN FLIGHT', `${all.length} · by ID`,
      ...all.slice(win.from, win.to).map(reqRow),
      hidden > 0 ? <Button key="reqs-more" plain dimColor label={`+${hidden} more`} onPress={toggleReqs} /> : null,
      all.length === 0 ? dim('nothing in flight') : null)
  }

  // ----- what every phase page shares -----
  type PhaseCtx = {
    n: number; phase: string; p: { state: string } | undefined; vp: VaultPhase | null
    t: FlightTrail[string][string]; rounds: { at: string; decision: string; note: string; by?: string; viewed?: string }[]
    card: ReturnType<typeof parseGateCard>; myRead: string; verdict: string
  }
  const ctxOf = (n: number): PhaseCtx => {
    const phase = names[n - 1] ?? `phase ${n}`
    const vp: VaultPhase | null = st?.phases?.[String(n)] ?? null
    const t = trail[reqId ?? '']?.[phase] ?? { rounds: [], runs: [], card: null }
    const rounds = (vp?.gates?.length
      ? vp.gates.map(gg => ({ at: gg.at ?? '', decision: gg.decision ?? '', note: gg.note ?? '', by: gg.by, ...(gg.viewed ? { viewed: gg.viewed } : {}) }))
      : t.rounds.map(r => ({ at: `${dateOf(r.at)} ${timeOf(r.at)}`, decision: r.decision, note: r.note, ...(r.viewed ? { viewed: r.viewed } : {}) })))
    const card = t.card ? parseGateCard(t.card.text) : null
    return {
      n, phase, p: phases[n - 1], vp, t, rounds, card,
      myRead: card?.sections.find(s => /MY READ/.test(s.label))?.lines.join(' ') ?? '',
      verdict: card?.verdict ?? '',
    }
  }
  /** The rounds that answered the gate: predict, summary and debrief are asks, never gate rounds. */
  const gateRounds = (c: PhaseCtx) => c.rounds.filter(isGateRound)
  /** `2026-10-22T14:05…` or `2026-10-22 14:05` → `10-22 14:05`. */
  const when = (at: string) => { const m = /\d{4}-(\d\d-\d\d)[T ](\d\d:\d\d)/.exec(at); return m ? `${m[1]} ${m[2]}` : clip(at, 16) }

  // ----- each phase's result line: under its row in the navigator and in the stacked pane's phase list (REQ-005) -----
  const statusOf = (n: number, state: string) => {
    if (state === 'todo') {
      const prev = phases[n - 2]
      return prev && prev.state !== 'todo' && prev.state !== 'done' ? `opens after ${prev.name}` : 'not started'
    }
    const c = ctxOf(n)
    return phaseLine({
      n, state, rounds: c.rounds,
      needCall: n === 4 ? reviewNeeds.calls : 0, findings: n === 4 ? reviewNeeds.total : 0,
      viewed: n === 3 || n === 4 ? viewedOf(g, marks) : null,
      waiting: state === 'gate' && live?.waitingSince != null ? clock(now - live.waitingSince) : null,
    })
  }

  // ----- the gate page: every row a one-row element, so its height is known by construction (D8) -----
  /** One row of text the engine never wraps. */
  const one = (s: unknown, color?: string) => <Text color={color} wrap="truncate-end">{s as never}</Text>
  // ----- GATE: the line first on every page; the options last (design-system principle 3) -----
  /** Puts a reply for you to finish in the prompt box, its trailer under it and the caret at the end of its words. */
  const fillAt = (text: string, trailer: string) => void $.prompt.fill({ text: `${text}${trailer}`, mode: 'replace', cursor: text.length }).catch(() => {})
  /**
   * The open gate's card as the render reads it (the builder lays it out, the GateCard adapter draws it), and `choose`,
   * what pressing an option does (ctx.choose). An option that takes an argument (`fix <ids>`, `revise <what>`) fills
   * the prompt with its head for you to finish, the address already under it.
   */
  const gateOf = (c: PhaseCtx): { card: CardView; choose: (o: FlightOption) => void } | null => {
    if (!live) return null
    const { options, source } = optionsOf(gateAll[live.id], c.card?.decision ?? null, c.myRead, c.phase)
    const v = viewedOf(g, marks)
    const viewedArg = v.m > 0 ? { n: v.n, m: v.m } : null
    const ask = gateAll[live.id]?.ask ?? ''
    const to = addressFor(live, gateAll[live.id], st, c.rounds)
    const summary = [
      c.n === 4 && reviewNeeds.total ? `${reviewNeeds.total} finding${reviewNeeds.total > 1 ? 's' : ''} · ${reviewNeeds.calls} need${reviewNeeds.calls === 1 ? 's' : ''} a call` : '',
      (c.n === 3 || c.n === 4) && v.m > 0 && v.n < v.m ? `${v.m - v.n} of ${v.m} changed files not viewed` : '',
      ask || c.myRead || c.verdict,
    ].filter(Boolean).join(' · ')
    const mode = settings.compact
    const pct = mode === 'never' ? null : usagePct
    const hotCtx = pct !== null && pct >= settings.compactAt
    const compactFirst = !!layout.compactFirst
    const dimAll = busy
    const choose = (o: FlightOption) => {
      if (dimAll || pending) return
      if (o.needsArg) { fillAt(`${optionHead(o.label)} `, trailerFor(c.n, viewedArg, to)); return }
      // A held typed approve goes first: nothing pressed may overtake it.
      if (compacting) { $.ui.toast('still compacting — your held reply goes first'); return }
      const text = replyFor(o, null, c.n, viewedArg, to)
      void (async () => {
        if (await read($, pendingA)) return // a reply already on its way: one click, one reply
        // The toggle, or auto compact on an approve. A failed compaction never holds the reply back.
        if ((compactFirst && mode !== 'never') || autoCompactApplies(settings, usagePct, o.label, c.n)) {
          const compacted = await compactThenSend($, live, { text, options, via: 'pane' })
          if (compacted && compactFirst) await update($, layoutA, l => ({ ...l, compactFirst: false })).catch(() => {})
          return
        }
        await sendReply($, live, text, options)
      })().catch(() => {})
    }
    return { card: { options, source, summary, mode, pct, hotCtx, compactFirst, busy, pending: !!pending, hotkeys: gateOnScreen }, choose }
  }

  /** The GATE line — awaiting, sent, cleared, in progress or not reached: its glyph, tone and text (the GateCard adapter draws it). */
  const gateLineOf = (c: PhaseCtx): GateLineView => {
    const st_ = c.p?.state ?? 'todo'
    const rounds = gateRounds(c)
    const last = rounds[rounds.length - 1]
    const line = (glyph: string, color: string, text: string): GateLineView => ({ glyph, color, text, current: st_ === 'gate' })
    if (st_ === 'gate' && live) {
      if (pending?.req === live.id) {
        const v = viewedOf(g, marks)
        const working = !busy && lanes.some(l => l.endedAt === null && (l.req === live.id || l.req === null))
        return line('✓', C.ok, `sent${last ? ` · ${last.decision}` : ''} — round ${Math.max(rounds.length, 1)} ${working ? 'working' : 'in progress'} · ${clock(now - pending.at)}${(c.n === 3 || c.n === 4) && v.m ? ` · viewed ${v.n}/${v.m}` : ''}`)
      }
      return line('●', C.amber, `awaiting — ${c.phase} · round ${openRound(c.rounds)}${live.waitingSince != null ? ` · ${clock(now - live.waitingSince)}` : ''}`)
    }
    if (st_ === 'done') return line('✓', C.ok, last ? `cleared · ${last.decision} · round ${rounds.length}${last.at ? ` · ${when(last.at)}` : ''}${last.viewed ? ` · viewed ${last.viewed}` : ''}` : 'cleared')
    if (st_ === 'now') return line('○', C.link, `in progress — ${c.phase}${live ? ` · ${clock(now - live.phaseSince)}` : ''}`)
    const prev = names[c.n - 2]
    return line('○', C.faint, prev ? `not reached — opens after ${prev} clears` : 'not reached')
  }

  /** While a phase is in progress: the agents flying for it, what each is doing (the builder's SO FAR, AgentCard compact). */
  const soOf = (c: PhaseCtx) => {
    const flying = lanes.filter(l => l.req === reqId && l.endedAt === null && (l.phase === c.phase || live?.phase === c.n))
    const tasks = live?.tasks ?? []
    return {
      n: c.n, tasks: { done: tasks.filter(t => isLanded(t.status)).length, total: tasks.length },
      lanes: flying.map(l => ({ spin: spinFrame(now), num: laneNo(places, l.id), agent: l.agent, task: l.task ?? '', clock: clock(now - l.startedAt), doing: l.doing })),
    }
  }

  /** Plan vs actual for the REQ: what the ship tab and the story count changed files and +/- from. */
  const changedRows = async (): Promise<PlanRow[]> => {
    const arch = folder ? await cached($, `${folder}/${kind === 'bug' ? 'investigation.md' : 'architecture.md'}`) : null
    return planVsActual(blastRadius(arch), await tasksOf($, folder), g?.touched ?? [])
  }
  /** debrief.md, parsed; null when the REQ has none (a BUG never has one). */
  const debriefOf = async (): Promise<{ md: string; d: Debrief } | null> => {
    const md = folder && kind === 'req' ? await cached($, `${folder}/debrief.md`) : null
    return md === null ? null : { md, d: parseDebrief(md) }
  }
  /** The ship round where an older /wrapup recorded your own summary (`--decision summary`); a skip is none. */
  const yourSummary = () => { const s = roundOf(ctxOf(5).rounds, 'summary'); return s && !/^skip\b/i.test(s) ? s : null }

  /** The phase's evidence as the vault and git give it; the builder lays it out (surfaces.ts) and the mapper draws it. */
  const archOf = async () => (folder ? await cached($, `${folder}/${kind === 'bug' ? 'investigation.md' : 'architecture.md'}`) : null)
  const evidenceOf = async (c: PhaseCtx): Promise<EvidenceView> => {
    if (c.n === 1) {
      const md = folder ? await cached($, `${folder}/${kind === 'bug' ? 'bug.md' : 'requirement.md'}`) : null
      return { n: 1, hasMd: !!md, ac: acceptanceOf(md), beh: behaviourOf(md) }
    }
    if (c.n === 2) {
      const arch = await archOf()
      const tasks = await tasksOf($, folder)
      const approach = (sectionOf(arch ?? '', 'Approach') ?? sectionOf(arch ?? '', 'Overview') ?? '').split('\n').map(l => l.trim()).filter(Boolean).slice(0, 4).map(plainMd).join(' ')
      const status: Record<string, string> = {} // a task's live status, the first the REQ lists for it
      for (const t of live?.tasks ?? []) if (!Object.hasOwn(status, t.id)) status[t.id] = t.status
      return { n: 2, hasArch: !!arch, approach, tasks, status, folder }
    }
    if (c.n === 3) {
      const arch = await archOf()
      const tasks = await tasksOf($, folder)
      return { n: 3, rows: planVsActual(blastRadius(arch), tasks, g?.touched ?? []).filter(r => r.touched), tasks, viewed: viewedOf(g, marks) }
    }
    if (c.n === 4) {
      const arch = await archOf()
      const tasks = await tasksOf($, folder)
      return {
        n: 4, findings: allFindings, picks, hasVerification: !!verification, ac: acCheckOf(verification), rows: planVsActual(blastRadius(arch), tasks, g?.touched ?? []),
        composeDim: !!pending || busy || c.p?.state !== 'gate', composeKey: KEYS.compose,
      }
    }
    const rows = await changedRows()
    const commits = folder ? await cached($, `${folder}/commits-draft.md`) : null
    const pr = folder ? await cached($, `${folder}/${kind === 'bug' ? 'bug-fix-pr-draft.md' : 'pr-draft.md'}`) : null
    const checklistMd = folder ? await cached($, `${folder}/merge-checklist.md`) : null
    return { n: 5, rows, cons: consequences(commits, pr, checklistMd, g?.branch ?? st?.branch ?? null, rows) }
  }

  // ----- the story: debrief.md as the gate body (D6), on the tab of the gate it was written for -----
  const foldAt = Math.max(STATUS_AT, settings.narrowAt || NARROW_AT)
  /** ≥110 the Debrief board (an 18-column label gutter); below, the DebriefNarrow board (one section unfolded). In the wide pane, by the details column's width. */
  const wideStory = inColumns ? widths.dw >= foldAt : e.props.bodyColumns >= foldAt
  const storyW = wideStory ? DW - DEBRIEF_GUTTER : DW - 2
  // scan() draws mermaid at the width this draw used (a module variable, never state). Only a phase page sets it:
  // history, settings and the REQ list are drawn full width, and a scan then would draw at a width no page looks up.
  if (typeof view.tab === 'number') lastStoryW = storyW
  /** The fence's drawing from scan(), read only: lines, `missing` / `failed`, or undefined while not drawn yet. */
  const artOf: ArtOf = src => mermaidCache.get(`${storyW}:${src}`)

  const phasePage = async (n: number) => {
    if (!reqId) return <Text dimColor>Not flying a REQ in this session. Name one (`/proceed REQ-042`), or pick one under history.</Text>
    const c = ctxOf(n)
    const state = c.p?.state ?? 'todo'
    if (state === 'todo') {
      const prev = names[n - 2]
      const todo = buildTodoPage({ reqId, n, kind, line: gateLineOf(c), note: prev ? `Nothing to review yet. This page fills in when ${prev} clears.` : 'Nothing to review yet.' })
      return mapSurface(apply(emptyState(), todo.message).state.get(todo.surfaceId), els, {}).nodes[0] ?? null
    }
    // The story: shown only on the tab of the gate it was written for (a 0.10.0 head without `gate:` is the ship's).
    const got = await debriefOf()
    const d = got?.d ?? null
    const hd = d?.head ?? null
    const storyGate = d ? gateNumber(hd?.gate ?? 'ship') ?? 5 : null
    const storyHere = !!d && storyGate === n
    const storyKey = `${reqId}:${d ? STORY_GATES[(storyGate ?? 5) - 1] : 'none'}`
    const defaultOpen = (labels: string[]) => (wideStory ? [] : labels.slice(0, 1))
    const isOpenGate = state === 'gate' && !!live

    // The fixed parts, top to bottom: the chrome above the page, the GATE line, SO FAR, the story's head and hints.
    // Both panes have the one controls row above the details. The stacked pane's REQ list and phases above them are not
    // counted: the details fold as they would in the band, and the whole pane scrolls (REQ-005 TASK-007).
    const chrome = 1
    const so = state === 'now' ? soOf(c) : null
    const fixedTop: unknown[] = []
    const noted = { done: false }
    let secs: StorySec[] = []
    if (storyHere && d) {
      const rowsAll = await changedRows()
      secs = storySections(d, n, rowsAll, noted, { W: DW, wideStory, storyW, foldAt, art: artOf }, n === 5 ? yourSummary() : null)
      const labels = secs.map(s => s.label)
      const missing = DEBRIEF_LABELS.length - labels.length
      fixedTop.push(
        <Box flexDirection="row" justifyContent="space-between">
          <Box flexShrink={1} overflow="hidden">
            <Text wrap="truncate-end"><Text bold color="permission">STORY</Text><Text color={C.dim}>{hd ? ` · for: ${hd.forWho}${hd.why ? ` — ${hd.why}` : ''}` : ' · debrief.md has no opening line saying who it is for — run /debrief'}</Text></Text>
          </Box>
          {hd ? <Box flexShrink={0} marginLeft={2}><Text><Text color={DEBRIEF_READER_TONE[hd.reader]}>{hd.reader}</Text><Text color={C.dim}> reader → {DEBRIEF_DEPTH[hd.reader]}</Text></Text></Box> : null}
        </Box>,
        ...d.before.map(l => one(l, C.dim)),
        labels.length === 0 ? one('debrief.md has none of the eight sections yet — run /debrief', C.dim)
          : missing ? one(`${labels.length} of ${DEBRIEF_LABELS.length} sections · run /debrief to write the rest`, C.dim) : null,
      )
    } else if (d && kind === 'req') {
      const gn = storyGate ?? 5
      fixedTop.push(
        <Button key="story-tab" plain onPress={() => go(gn as FlightTab)}>
          <Text color={C.faint} wrap="truncate-end">story written at {STORY_GATES[gn - 1]} — tab {gn}</Text>
        </Button>,
      )
    } else if (!d && kind === 'req' && live?.phase === n && isOpenGate) {
      fixedTop.push(one(NO_DEBRIEF, C.dim))
    }
    const top = fixedTop.filter(x => x !== null && x !== undefined)
    const pins = view.story?.key === storyKey ? view.story.open : defaultOpen(secs.map(s => s.label))
    const setPins = (open: string[]) => void setView($, v => ({ ...v, story: { key: storyKey, open } }))
    const unfold = (key: string) => setPins(!wideStory && !key.startsWith('block:') ? [...pins.filter(k => k.startsWith('block:') || k === STORY_ALL), key] : [...pins.filter(k => k !== key), key])
    const fold = (key: string) => setPins(pins.filter(k => k !== key))

    // The evidence (max only), laid out and folded to fit by the builder, then the options, last.
    const evidence = height === 'max' ? await evidenceOf(c) : null
    const evidenceNames = ['BEHAVIOUR · ACCEPTANCE CRITERIA', 'CLAUDE FOUND · TASKS', 'FILES', 'FINDINGS · ACCEPTANCE CRITERIA · PLAN VS ACTUAL',
      'WHAT APPROVING SETS IN MOTION · DIFFSTAT'][n - 1] ?? ''
    const openRow = height === 'open' ? (
      <Box paddingLeft={2}>
        <Button key="evidence" plain dimColor onPress={() => void setHeight($, 'max').catch(() => {})}>
          <Text color={C.faint}>⤢ </Text><Text wrap="truncate-end">{storyHere && secs.length > 1 ? 'the story · ' : ''}{evidenceNames}</Text>
        </Button>
      </Box>
    ) : null
    const sent = isOpenGate && pending?.req === live?.id
    const budget = e.props.scroll?.bodyRows ?? Math.max(1, e.props.maxRows - 1)
    // The card's facts and its press; the builder counts its rows and its floor rule says which height is drawn (ADV-004).
    const gate = isOpenGate && !sent ? gateOf(c) : null
    // The model's note (REQ-004 TASK-009), at max below the evidence: only what aside.ts lets through for this gate's marker.
    const asideAt = isOpenGate && live && height === 'max' ? (await read($, asideA))[live.id] : undefined
    const aside = asideAt && live
      ? buildAside(checkAside(asideAt, { reqId: live.id, marker: asideAt.marker, markerAt: live.waitingSince ?? Number.NaN }), { reqId: live.id, width: DW, terminal: isTerminal })
      : null
    const page = buildPage({
      reqId, n, kind, line: gateLineOf(c), gate: isOpenGate, height, width: DW, narrow: dNarrow, wideStory, storyW, foldAt,
      terminal: isTerminal, now, git: g, marks, budget, chromeRows: chrome + 1, topRows: top.length, storyHere, openRow: openRow !== null, sent,
      card: gate?.card ?? null,
      secs, pins, so, evidence, aside: aside?.slot ?? null,
    })
    const { collapsed } = page.fold
    const surface = apply(emptyState(), page.message).state.get(page.surfaceId)
    // Drawn from its own surface with `ref` alone: nothing in a note can reach choose, compose or any other press.
    const asideNodes = aside?.message ? mapSurface(apply(emptyState(), aside.message).state.get(aside.surfaceId), els, { ref, seq: { n: 0 } }, [aside.root]).nodes : []
    // The findings reply's address; none where this page's gate is not open (its picks then only fill the box).
    const composeTrailer = live && c.p?.state === 'gate' ? trailerFor(c.n, viewedOf(g, marks), addressFor(live, gateAll[live.id], st, c.rounds)) : ''
    const ctx: MapCtx = {
      ref, unfold, fold, seq: { n: 0 },
      openDiff: path => void openDiff($, reqId ?? '', path).catch(() => {}),
      toggleSeen: (path, seen) => void (seen ? unmarkViewed($, reqId ?? '', path) : markViewed($, reqId ?? '', path, g?.hashes[pathKey(path)])),
      openDoc: (path, title) => sub({ kind: 'doc', path, title }),
      setPick: (id, cur) =>
        void update($, picksA, p => ({ ...p, [reqId ?? '']: { ...(p[reqId ?? ''] ?? {}), [id]: (cur === 'fix' ? 'accept' : cur === 'accept' ? 'defer' : 'fix') as 'fix' | 'accept' | 'defer' } })),
      compose: reply => {
        if (!live || pending || busy || c.p?.state !== 'gate') { fillAt(reply, composeTrailer); return }
        void sendReply($, live, `${reply}${composeTrailer}`, optionsOf(gateAll[live.id], c.card?.decision ?? null, c.myRead, c.phase).options).catch(() => {})
      },
      composeEdit: reply => fillAt(reply, composeTrailer),
      choose: i => { const o = gate?.card.options[i]; if (o) gate?.choose(o) },
      toggleCompactFirst: () => void update($, layoutA, l => ({ ...l, compactFirst: !l.compactFirst })).catch(() => {}),
      // The page's own rows between the evidence (not the card's): the story's head, or its one collapsed row; the `⤢ …` row at open.
      chrome: slot => (slot === 'aside' ? asideNodes : slot === 'open' ? openRow : collapsed ? [(
        <Button key="story-collapsed" plain onPress={() => setPins([...pins, STORY_ALL])}>
          <Text wrap="truncate-end"><Text bold color="permission">STORY</Text><Text color={C.dim}> · {secs.length} section{secs.length === 1 ? '' : 's'} ›</Text></Text>
        </Button>
      )] : top),
    }
    return mapSurface(surface, els, ctx).nodes[0] ?? null
  }

  // ----- one thing opened from a phase page: a back control, then the thing -----
  /** `right`: drawn at the far end of the row; `lead`: drawn just before the title (a lane's `#n`); `tone`: the title's colour. */
  const header = (title: string, { right = null, lead = null, tone = C.v }: { right?: unknown; lead?: unknown; tone?: string } = {}) => (
    <Box flexDirection="row" justifyContent="space-between">
      <Box flexDirection="row" flexShrink={1}><Button key="back" plain label="‹ back" onPress={back} /><Text>  </Text>{lead as never}<Text bold color={tone} wrap="truncate">{title}</Text></Box>
      <Box flexDirection="row" flexShrink={0}>{right as never}</Box>
    </Box>
  )

  const docView = async (path: string, title: string) => {
    let text: string | null = null
    let listing: string[] | null = null
    try {
      if ((await $.fs.stat(path)).kind === 'dir') listing = (await $.fs.list(path)).filter(f => f.kind === 'file').map(f => f.name).sort()
      else text = await cached($, path)
    } catch {}
    return (
      <Box flexDirection="column">
        {header(title, { right: text !== null ? ref('open-editor', path, undefined, 'open in editor ↗') : null })}
        <Box marginTop={1} flexDirection="column" paddingLeft={2}>
          {listing ? listing.map(f => <Button key={`doc-file-${f}`} plain label={f} onPress={() => sub({ kind: 'doc', path: `${path}/${f}`, title: f })} />) : null}
          {text !== null ? <Markdown key={`doc-${path}`} text={text} /> : listing ? null : dim('could not read that file')}
        </Box>
      </Box>
    )
  }

  /**
   * One file's change against the base, unified. 0.8.1: drawn from `diff`, which the press that opened it filled
   * (`openDiff`: git is asked, and the file marked viewed, there); this render only reads.
   */
  const diffView = (path: string) => {
    const k = pathKey(path)
    const d = diffAt && diffAt.req === reqId && pathKey(diffAt.path) === k ? diffAt : null
    const source = d?.source ?? null
    const isNew = !!d?.isNew
    const seen = !!marks?.[k] && marks[k] === g?.hashes[k]
    return (
      <Box flexDirection="column">
        {header(clip(path, Math.max(16, DW - 40)), { right: <Box flexDirection="row">{ref('open-editor', path, undefined, 'open in editor ↗')}<Text>  </Text><Text color={seen ? C.ok : C.amber}>{seen ? '◉ viewed' : 'marking viewed'}</Text></Box> })}
        <Box paddingLeft={2}>{faint(`${isNew ? 'new file' : `vs ${g?.baseName ?? 'HEAD'}`}${g?.authors[k] ? ` · last: ${g.authors[k]}` : ''}${source && source.length >= DIFF_MAX ? ' · cut at 90KB' : ''}`)}</Box>
        <Box marginTop={1}>
          {!d ? dim('reading the diff…') : source === null ? dim('git could not show that file') : isNew ? <Code source={source} path={path} startLine={1} /> : source.trim() ? <Code source={source} format="diff" path={path} /> : dim('no difference against the base')}
        </Box>
      </Box>
    )
  }

  const mermaidView = async (n: number) => {
    const md = folder ? await cached($, `${folder}/${kind === 'bug' ? 'investigation.md' : 'architecture.md'}`) ?? await cached($, `${folder}/requirement.md`) : null
    const fences = mermaidFences(md)
    const src = fences[n] ?? ''
    return (
      <Box flexDirection="column">
        {header(`diagram ${n + 1} of ${fences.length} · source`)}
        <Box marginTop={1}>{src ? <Code source={src} language="mermaid" /> : dim('no diagram')}</Box>
      </Box>
    )
  }

  const cardView = (phase: string) => {
    const c = reqId ? trail[reqId]?.[phase]?.card : null
    return (
      <Box flexDirection="column">
        {header(`gate card · ${phase}`, { right: c ? faint(`seen ${dateOf(c.at)} ${timeOf(c.at)}`) : null })}
        <Box marginTop={1}>{c ? <Markdown key={`card-${reqId}-${phase}`} text={c.text} /> : dim('no card captured on this machine for that phase')}</Box>
      </Box>
    )
  }

  const laneView = (id: string) => {
    const l = lanes.find(x => x.id === id)
    const r = reqId ? Object.values(trail[reqId] ?? {}).flatMap(p => p.runs).find(x => x.id === id) : undefined
    const room = Math.max(5, e.props.maxRows - 8)
    return (
      <Box flexDirection="column">
        {header(l?.agent ?? r?.agent ?? id, { lead: numOf(id) })}
        <Box flexDirection="column" paddingLeft={2}>
          {l ? faint(`${l.label} · ${clock((l.endedAt ?? now) - l.startedAt)}${l.tokens ? ` · ${tokens(l.tokens)} fresh · ${tokens(l.wrote)} wrote` : ''}`) : null}
          {r && !l ? faint(`${r.task ?? ''} · ${clock(r.endedAt - r.startedAt)} · ${tokens(r.tokens)} fresh · ${r.isFailed ? 'failed' : 'landed'} ${dateOf(r.endedAt)} ${timeOf(r.endedAt)}`) : null}
          {r ? <Box marginTop={1}><Text wrap="wrap">{r.verdict || '(no last line)'}</Text></Box> : null}
          {l ? l.trail.slice(-room).reverse().map(hit => ( // not `h`: that is the JSX factory, and shadowing it breaks the row
            <Box flexDirection="row">
              <Cell w={8}>{faint(`-${clock(now - hit.t)}`)}</Cell>
              <Text color={hit.err ? TONE.err : TONE[hit.k]}>{hit.err ? '✗ ' : '▆ '}</Text>
              <Text wrap="truncate">{hit.d}</Text>
            </Box>
          )) : null}
          {!l && !r ? dim('That agent is not on this machine’s trail.') : null}
        </Box>
      </Box>
    )
  }

  // ----- history: past REQs, each with its first and last state from hot.md -----
  const historyPage = () => {
    // By ID number, every row a press that opens that REQ's phases; the one shown is marked, and opening history scrolls to it.
    const list = filterItems(items, settings.history, null, '').sort((a, b) => idOrder(a.id, b.id))
    const HIST_MAX = 200
    const rows = list.length > HIST_MAX ? [...list.slice(0, HIST_MAX), ...list.slice(HIST_MAX).filter(it => it.id === reqId)] : list
    const stateText = (it: FlightItem) =>
      it.state === 'flying' ? `${it.phaseName}` : it.state === 'gate' ? `at the ${it.phaseName} gate` : it.state === 'merged' ? 'shipped' : it.state === 'cancelled' ? 'aborted' : it.state
    const open = (it: FlightItem) => {
      void setView($, () => ({ req: it.id, tab: (it.state === 'flying' || it.state === 'gate' ? it.phase : 5) as FlightTab, sub: { kind: 'page' } }))
      if (!gitAll[it.id] && deck.reqs.some(r => r.id === it.id)) void refreshGit($, it.id).catch(() => {}) // from the press, not the draw
    }
    const showing = view.hist ?? null
    const toggle = (id: string, which: 'first' | 'last') =>
      void setView($, v => ({ ...v, hist: v.hist?.id === id && v.hist.which === which ? null : { id, which } }))
    const detail = (it: FlightItem, which: 'first' | 'last') => {
      const evs = hotFor(hot, it.id, it.kind)
      const ev = which === 'first' ? evs[evs.length - 1] : evs[0]
      return ev ? `${which} state · ${ev.date} · ${ev.event}${hotTail(ev) ? ` · ${hotTail(ev)}` : ''}` : `${which} state · nothing in hot.md for ${it.id}`
    }
    return Sec('HISTORY', `${list.length} REQ${list.length === 1 ? '' : 's'}`,
      <Box flexDirection="row">
        {Select ? (
          <Select key="hist-mode" label="show" value={settings.history}
            options={[{ value: 'all', label: 'all' }, { value: 'flying', label: 'in flight' }, { value: 'done', label: 'done' }]}
            onSelect={(v: string) => void setSettings($, s => ({ ...s, history: v as FlightSettings['history'] }))} />
        ) : (
          <Button key="hist-mode" plain label={`show: ${settings.history}`}
            onPress={() => void setSettings($, s => ({ ...s, history: s.history === 'all' ? 'flying' : s.history === 'flying' ? 'done' : 'all' }))} />
        )}
      </Box>,
      ...rows.map(it => {
        const cur = it.id === reqId
        return (
        <Box flexDirection="column">
          <Box flexDirection="row">
            <Box flexGrow={1} flexShrink={1} overflow="hidden">
              <Button key={`hist-${it.id}`} plain dimColor={!cur} onPress={() => open(it)}>
                <Text color={cur ? C.v : C.faint}>{cur ? '▸ ' : '  '}</Text>
                <Text color={cur ? C.v : undefined} bold={cur}>{narrow ? shortId(it.id) : it.id}</Text>
                <Text color={cur ? C.v : undefined}> {clip(it.title, Math.max(10, W - (narrow ? 34 : 50)))}</Text>
                <Text color={C.faint}> · {stateText(it)}{it.touchedAt ? ` ${dateOf(it.touchedAt).slice(5)}` : ''}{it.author ? ` · ${it.author}` : ''}</Text>
              </Button>
            </Box>
            <Box flexDirection="row" flexShrink={0}>
              {(['first', 'last'] as const).map(w => (
                <Box marginLeft={1}>
                  <Button key={`hist-${it.id}-${w}`} plain onPress={() => toggle(it.id, w)}>
                    <Text color={C.faint}>[</Text><Text color={showing?.id === it.id && showing.which === w ? C.v : undefined}>{w}</Text><Text color={C.faint}>]</Text>
                  </Button>
                </Box>
              ))}
            </Box>
          </Box>
          {showing?.id === it.id ? <Box paddingLeft={4}><Text color={C.dim} wrap="wrap">{detail(it, showing.which)}</Text></Box> : null}
        </Box>
        )
      }),
      list.length > rows.length ? faint(`+ ${list.length - rows.length} more — narrow the filter`) : null,
      items.length === 0 ? dim('No REQ or BUG under specs/ or bugs/.') : null)
  }

  // ----- settings -----
  const settingsPage = () => {
    const lw = narrow ? W : 16
    const row = (label: string, control: unknown, hint = '') => (
      <Box flexDirection={narrow ? 'column' : 'row'}>
        <Cell w={lw}><Text color={narrow ? C.faint : undefined}>{label}</Text></Cell>
        <Box flexDirection="row" flexGrow={1}>{control as never}{hint ? <Text color={C.faint} wrap="truncate">  {hint}</Text> : null}</Box>
      </Box>
    )
    const seg = <T extends string,>(key: string, values: readonly T[], cur: T, set: (v: T) => void, labels?: Readonly<Record<T, string>>) => (
      <Box flexDirection="row">
        {values.map(v => (
          <Box marginRight={1}>
            <Button key={`${key}-${v}`} plain onPress={() => set(v)}>
              <Text color={C.faint}>[</Text><Text color={v === cur ? C.v : undefined}>{labels?.[v] ?? v}</Text><Text color={C.faint}>]</Text>
            </Button>
          </Box>
        ))}
      </Box>
    )
    const onOff = (key: string, on: boolean, set: (v: boolean) => void) => seg(key, ['on', 'off'] as const, on ? 'on' : 'off', v => set(v === 'on'))
    const preset = EDITOR_PRESETS.find(p => p.value === settings.editorUri)
    return [
      Sec('SETTINGS', null,
        row('editor link', Select ? (
          <Select key="set-editor" value={preset ? settings.editorUri : 'custom'}
            options={[...EDITOR_PRESETS, { value: 'custom', label: 'custom…' }]}
            onSelect={(v: string) => { if (v !== 'custom') void setSettings($, s => ({ ...s, editorUri: v })) }} />
        ) : (
          <Button key="set-editor" plain label={preset?.label ?? settings.editorUri}
            onPress={() => void setSettings($, s => ({ ...s, editorUri: EDITOR_PRESETS[(EDITOR_PRESETS.findIndex(p => p.value === s.editorUri) + 1) % EDITOR_PRESETS.length]?.value ?? s.editorUri }))} />
        ), preset ? '' : settings.editorUri),
        Input ? row('', <Input key="set-editor-custom" placeholder={settings.editorUri} value="" submitLabel="set"
          onSubmit={(v: string) => { if (v.trim()) void setSettings($, s => ({ ...s, editorUri: v.trim() })) }} />, '{path} {line} {col}') : null,
        row('compact mode', seg('set-compact', ['button', 'suggest', 'never'] as const, settings.compact, v => void setSettings($, s => ({ ...s, compact: v })))),
        row('compact at', seg('set-compact-at', ['60', '70', '80', '90'] as const, String(settings.compactAt) as '60', v => void setSettings($, s => ({ ...s, compactAt: Number(v) }))), '% context'),
        row('auto compact', seg('set-auto-compact', ['off', 'approve', 'past'] as const, settings.autoCompact, v => void setSettings($, s => ({ ...s, autoCompact: v })),
          { off: 'off', approve: 'on approve', past: 'past compact at' }), 'an approve compacts first'),
        row('narrow below', seg('set-narrow', ['72', '84', '96', '110'] as const, String(settings.narrowAt || NARROW_AT) as '84', v => void setSettings($, s => ({ ...s, narrowAt: Number(v) }))), 'cols of flightdeck width'),
        row('open on start', onOff('set-open', settings.openOnStart, v => void setSettings($, s => ({ ...s, openOnStart: v }))), 'when a REQ is in flight'),
        row('gate cards', onOff('set-cards', settings.cards, v => void setSettings($, s => ({ ...s, cards: v }))), 'gate text drawn as a card'),
        row('show unshipped', onOff('set-show-all', settings.showAll, v => void setSettings($, s => ({ ...s, showAll: v }))), 'every unshipped REQ rides the strip'),
        row('forget', (
          <Box flexDirection="row">
            <Button key="set-forget" plain onPress={() => void (async () => { await update($, trailA, () => ({})); if (vault) await $.store.delete(`trail:${vault}`).catch(() => {}) })()}>
              <Text color={C.faint}>[</Text><Text>this vault’s trail</Text><Text color={C.faint}>]</Text>
            </Button>
            <Text> </Text>
            <Button key="set-forget-viewed" plain onPress={() => void (async () => { await update($, viewedA, () => ({})); if (vault) await $.store.delete(`viewed:${vault}`).catch(() => {}) })()}>
              <Text color={C.faint}>[</Text><Text>viewed marks</Text><Text color={C.faint}>]</Text>
            </Button>
          </Box>
        ))),
      Sec('KEYS', null, <Text color={C.dim} wrap="wrap"><Text color={undefined}>ctrl+x tab</Text> focus the flightdeck, then <Text color={undefined}>{OPTION_KEYS.slice(0, 4).join(' ')} …</Text> gate options · <Text color={undefined}>{KEYS.compose}</Text> send your finding picks · Tab / Enter — no digit keys: a digit typed in the prompt stays in the prompt</Text>),
    ]
  }

  const body = view.tab === 'reqs' ? reqsPage()
    : view.tab === 'history' ? historyPage()
    : view.tab === 'settings' ? settingsPage()
    : view.sub.kind === 'doc' ? await docView(view.sub.path, view.sub.title)
    : view.sub.kind === 'card' ? cardView(view.sub.phase)
    : view.sub.kind === 'lane' ? laneView(view.sub.id)
    : view.sub.kind === 'diff' ? diffView(view.sub.path)
    : view.sub.kind === 'mermaid' ? await mermaidView(view.sub.n)
    : await phasePage(tabN || 1)

  // Nothing is cut: a tree taller than the band scrolls in the engine's window (wheel, keys). Open and max differ in
  // what a phase page holds (the summary, or the evidence too), never in a height the band could not take anyway.
  const frame = (...children: unknown[]) => {
    const tree = <Box flexDirection="column" paddingX={1}><Box flexDirection="column" flexShrink={0}>{children as never}</Box></Box>
    return below ? <Box flexDirection="column">{tree}{below as never}</Box> : tree
  }

  if (typeof view.tab !== 'number') return frame(...head(null), body)
  if (inColumns && Client) {
    // REQ-005, ADR-006: the controls row, then one row of the navigator (REQs, phases: a Client, so it takes arrow keys
    // once clicked) and the details at `dw`. The navigator's props are plain data; its posts come back at ui.message.
    const { rw, pw, dw } = widths
    const all = inFlightAll()
    const win = windowOf(all.length, all.findIndex(s => s.id === reqId), NAV_REQS_MAX) // props stay well under the engine's bound
    const nav: FlightNav = {
      reqs: all.slice(win.from, win.to).map(s => {
        const { g: glyph, c } = glyphOf(chipState(s))
        return { id: s.id, glyph, color: c, title: clip(items.find(i => i.id === s.id)?.title ?? '', NAV_TITLE_MAX), here: s.here }
      }),
      total: all.length,
      history: items.length,
      phases: phases.map(p => { const { g: glyph, c } = glyphOf(p.state); return { n: p.n, name: p.name, glyph, color: c, result: statusOf(p.n, p.state) } }),
      sel: { req: reqId, tab: tabN },
      col: 'reqs',
      widths: { rw, pw },
      rows: Math.max(4, (e.props.scroll?.bodyRows ?? Math.max(1, e.props.maxRows - 1)) - 1),
    }
    return frame(
      ...head('controls'),
      <Box flexDirection="row">
        <Client key="nav" module="./navigator.tsx" props={nav} width={rw + 1 + pw} />
        <Box width={1} flexShrink={0} />
        <Box flexDirection="column" width={dw} flexShrink={0}>{body as never}</Box>
      </Box>,
    )
  }
  // The stacked pane (REQ-005 TASK-007): below `narrowAt`, when the details would be under DETAILS_MIN wide, off the
  // terminal, with no `Client` element, or after the navigator faulted. One layout for all five, top to bottom: the
  // controls row (no chips), the REQ list, the phases (PhaseStrip's list form, results wrapped), a rule, then the
  // details at the full width. Nothing hides another (no list home, no `‹ back`): the pane scrolls.
  const [controlsRow, ...phaseRows] = head('list')
  return frame(controlsRow, stackedReqs(), ...phaseRows, <Text color={C.faint}>{'─'.repeat(W)}</Text>,
    <Box key="details" flexDirection="column">{body as never}</Box>)
}
