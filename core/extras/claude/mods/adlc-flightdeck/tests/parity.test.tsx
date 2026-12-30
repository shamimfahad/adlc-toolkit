// REQ-004 parity: every page the band, `gate:<REQ>` and `phase:<REQ>:<n>` surfaces draw, as 0.11.0 drew it.
//
// Each cell below mounts the AbovePrompt band with fixed state and compares `drawn()` with its golden under
// tests/golden/. The goldens were captured once from the untouched 0.11.0 `hooks/` (REQ-004 TASK-001) and are
// not regenerated after that: a golden diff is a finding, not a refresh. One exception, a change on purpose:
// dropping YOU SAID (0.12.2) changes seven cells (req-2-*, bug-2-plan-gate-max-120). Part of that change is
// capturing them again with `CAPTURE=1 node tests/golden/capture.mjs`, on a machine that can run the suite. A second one:
// REQ-005's vertical pane (controls row, navigator Client and details at 120/100/84; REQ list, phases and details stacked
// at 80 and on the desktop) changes every REQ, BUG, /task and fold cell; the band cells stay as they were. The list is in
// that REQ's record, .adlc/specs/2026-12/sf/REQ-005-flightdeck-vertical-pane.md (gotcha G19). The ship markers below keep
// `merged`, as an older toolkit wrote them: the options drawn are the marker's. `drawn()` carries no handlers, so
// presses are proven by press tests, not here.
//
// Capture: `node tests/golden/capture.mjs` (from the mod folder) runs this file in a temp copy with CAPTURE on and
// says whether the trees it gets are byte-identical to the committed goldens; `CAPTURE=1 node tests/golden/capture.mjs`
// writes them (and buttons.json). CAPTURE below stays false in the suite.
//
// Why .ts goldens and not .json: the test runtime loads only code files (.ts/.tsx/.js…) and only by a static
// import, and a test has no filesystem; so each golden is `export default <json>` and index.ts imports them all.
//
// The cells (name: what it draws), by axis:
//   band row (layout `band`, 24 rows)
//     band-gate-120, band-gate-80, band-gate-120-desktop — REQ-042 at the implement gate: status, resume, ⤢
//     band-gate-working-120 — the same with isWorking: true (resume withheld)
//     band-running-working-120 — implement in progress, a lane flying, isWorking: true
//     band-sent-120 — a reply sent, the status says so
//     band-idle-120 — nothing in flight (REQ-006): the idle row, the ring and ⤢
//   REQ gate pages, the open gate on its own tab (story written for that gate, unless `nostory`)
//     req-<n>-<phase>-gate-max-{120,100,80} for n = 1..5 — the wide pane at 120 and 100 (details 64 and 52 wide),
//       the stacked pane at 80 (below narrowAt 84)
//     req-3-implement-gate-max-84 — the wide pane at narrowAt itself: REQs 18, phases 20, details 42
//     req-2-architect-gate-max-180, req-4-review-gate-max-180 — details 118 wide: the board pieces (task tree,
//       plan vs actual, finding picks) that no narrower details draw
//     req-3-implement-gate-max-120-desktop, req-5-ship-gate-max-120-desktop — desktop: stacked, buttons, not links
//     req-<n>-<phase>-gate-open-120 for n = 1..5, req-5-ship-gate-open-80 — the open height
//     req-3-implement-home-80 — a stored `home: true` at 80: the stacked pane ignores it, the gate's options show
//     req-3-implement-gate-max-120-nostory, req-5-ship-gate-max-120-nostory — story absent
//     req-3-implement-gate-max-120-nogit — implement with no git facts yet
//     req-4-review-picked-max-{180,120,80} — review with findings and a pick (compose, at 180)
//     req-3-implement-gate-max-120-compactfirst — the compact-first toggle on, context at 81%
//     req-3-implement-gate-max-120-working — the gate page while the engine says isWorking
//   REQ phase tabs that are not an open gate
//     req-3-in-progress-max-{120,80} — implement in progress, an agent flying (SO FAR)
//     req-2-cleared-max-{120,80} — a cleared phase
//     req-5-not-reached-max-120, req-5-not-reached-open-120 — a phase not reached
//     req-3-cleared-boundary-max-120 — implement's gate cleared, review not started (no rounds: no clock time)
//   BUG gate pages
//     bug-<n>-<phase>-gate-max-120 for n = 1..5, bug-3-fix-gate-max-80, bug-4-verify-gate-open-120
//   /task REQ (pipeline-state kind: task; plan gate 1/2 at phase 1, ship gate 2/2)
//     task-plan-gate-max-{120,80}, task-plan-gate-open-120, task-ship-gate-max-{120,80}
//   row budget (ship gate, a 20-file story, WHAT CHANGED unfolded) — each fold outcome of phasePage's floor rule
//     fold-none-120x400 — nothing folded or dropped
//     fold-drop-compact-120x21, fold-drop-compact-80x21 — the compact row dropped, the summary kept
//     fold-drop-compact-cut-120x40 — the same, WHAT CHANGED cut to fit with a `… n more rows` line
//     fold-drop-summary-120x19, fold-drop-summary-80x19 — the compact row and the summary dropped
//     fold-collapsed-120x14, fold-collapsed-100x15 — the story is one STORY row; compact row and summary back
//     fold-collapsed-120x11 — the same with compact row and summary dropped; nothing scrolls
//     fold-scrolls-80x10, fold-scrolls-120x8 — collapsed and still too tall: it scrolls, and the GATE line says so
import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import type { FlightDeck, FlightGateAsk, FlightGit, FlightItem, FlightLane, FlightTrail } from '../types'
import { buildReq } from '../hooks/model'
import { inFlight, parseMarker, stripOf } from '../hooks/vault'
import GOLDEN from './golden/index'

/** On only in capture.mjs's temp copy: each cell then prints its tree instead of comparing it. Never true here. */
const CAPTURE = false

// ---------- fixtures (copied from flightdeck.test.tsx and evidence.test.tsx; that file exports nothing) ----------

const DEBRIEF = [
  'DEBRIEF · REQ-002-debrief · for: lead · reader: cold — viewed 2/7 at review · 3 days since the last gate · written 2026-11-08T10:02Z at 9fa7fc2',
  'IN ONE BREATH',
  'The pane tells the story of a REQ.',
  'One file, eight sections.',
  '',
  'WHY',
  'today → nothing · after → debrief.md — requirement.md',
  'WHAT CHANGED',
  '```mermaid',
  'flowchart LR',
  '  A --> B',
  '```',
  '◆ core/skills/debrief.md:12 — the new skill — AC1',
  '◆ hooks/model.ts — parseDebrief — the mod reads the file — never recomputes',
  '◇ README.md — skill count — the list grew (unplanned)',
  'HOW',
  'T1,T2 → T3 · 3 agents — ADR-003',
  'WHAT WAS CHECKED',
  '✓ tests 41/41 — verify-output.md:14',
  'WHAT TO WATCH',
  '⚠ the pin is not verified live — README · Debrief',
  'SAY IT TO YOUR LEAD',
  '"I added a debrief."',
  'QUESTIONS YOU MAY GET',
  'Q why not a dialog? → ADR-003',
].join('\n')
/** A story written at `gate` (the head carries `gate:`). */
const storyAt = (gate: string, md = DEBRIEF) => md.replace(' · for: lead', ` · gate: ${gate} · for: lead`)
/** The same story with twenty planned files: tall enough to force every fold. */
const MANY = DEBRIEF.replace(/◆ core\/skills.*\n/, Array.from({ length: 20 }, (_, i) => `◆ src/f${i}.ts — what ${i} — why ${i}\n`).join(''))
  .replace(/◆ hooks\/model.*\n/, '').replace(/◇ README.*\n/, '')

const ARCH = [
  '# REQ-042 — Architecture', '',
  '## Summary', '', 'Retries back off.', '',
  '## Blast radius', '',
  '| Path | Why touched | Risk |', '|---|---|---|',
  '| `src/pay/RetryPolicy.cs` | new backoff | medium |',
  '| `src/pay/Gateway.cs` | call the policy | low |',
  '| `tests/pay/RetryPolicyTests.cs` | cover it | low |',
  '| `docs/retries.md` | document the default | low |', '',
  '## Approach', '', 'A policy object, injected.', '',
  '```mermaid', 'graph LR', '  A[Gateway] --> B[RetryPolicy]', '```', '',
  '## Related', '', '- L-REQ-031-2 — backoff must be jittered', '- ADR-009 — retries live in the gateway', '- none matched for Startup', '',
  '## Risks', '', '- clock skew on retry windows',
].join('\n')
const TASK = (id: string, dep: string, files: string) => [
  `# ${id} — ${id === 'TASK-001' ? 'add the policy' : 'wire it in'}`, '',
  '| Field | Value |', '|---|---|', '| REQ | REQ-042 |', '| Tier | 0 |', '| Status | complete |', `| Depends on | ${dep} |`, '',
  '## Goal', '', 'One sentence. What must be true when this task is done.', 'The policy exists.', '',
  '## Files to touch', '', '| Path | Action |', '|---|---|', ...files.split(',').map(f => `| \`${f}\` | edit |`), '',
  '## Acceptance', '', '- [x] Tests pass', '- [ ] Backoff is jittered',
].join('\n')
const VER = [
  '# REQ-042 — Verification', '',
  '## Findings at a glance', '',
  '| ID | Severity | Finding (one line) | Where | Effort | Fix | Disagreement |', '|----|----------|---|---|---|---|---|',
  '| C1 | critical | double-charge path on retry | src/pay/RetryPolicy.cs:88 | small | yes | |',
  '| M1 | major | duplicated retry helper | src/pay/RetryPolicy.cs | small | yes | quality: minor |',
  '| m1 | minor | ADR-009 conflict | src/pay/Gateway.cs:12 | — | your call | |', '',
  'Reviewed by: correctness (balanced) · quality (balanced)', '',
  '## Acceptance criteria check', '',
  '| Criterion | Status | Evidence |', '|---|---|---|',
  '| retries back off | ✓ | tests/pay/RetryPolicyTests.cs:40 |',
  '| jitter applied | ✗ missing | |',
].join('\n')
const REQ_DOC = [
  '# REQ-042 — retry with backoff', '',
  '## Behaviour', '', '### Today', '', '- a failed call is retried at once', '', '### After', '', '- retries wait, longer each time', '',
  '## Acceptance criteria', '', '- [ ] retries back off', '- [x] jitter applied', '',
  '## Non-goals', '', '- circuit breaking',
].join('\n')
const BUG_DOC = [
  '# BUG-016 — old thing', '',
  '## Behaviour', '', '### Today', '', '- the old thing breaks on a retry', '', '### After', '', '- it holds', '',
  '## Acceptance criteria', '', '- [ ] a retry no longer breaks it',
].join('\n')
const TASK_REQ_DOC = [
  '# REQ-077 — tiny fix', '',
  '## Behaviour', '', '### Today', '', '- the label is misspelt', '', '### After', '', '- it is spelt right', '',
  '## Acceptance criteria', '', '- [ ] the label reads "retries"',
].join('\n')

/** A marker as a gate writes it: phase, gate, ask, the options with consequences, the recommended one. */
const marker = (phase: string, req: string, gate: string, ask: string, options: string[], rec = 'approve') =>
  ['Phase: ' + phase, `REQ: ${req}`, `Gate: ${gate}`, `Awaiting: ${ask}`, `Ask: ${ask}`, 'Options:', ...options.map(o => `  - ${o}`), `Recommended: ${rec}`].join('\n')
const STD = ['approve — clears the gate; the next phase starts', 'revise <what> — I change it and ask again', 'abort — stops this REQ; nothing is committed']
const REQ_MARKERS: Record<number, string> = {
  1: marker('spec', 'REQ-042-payment-retries', '1/5', 'Is the spec right?', STD),
  2: marker('architect', 'REQ-042-payment-retries', '2/5', 'Build it this way?', STD),
  3: [
    'Phase: implement', 'REQ: REQ-042-payment-retries', 'Gate: 3/5', 'Awaiting: review the code.', 'Ask: 7/7 tasks landed. Run the commits?',
    'Options:', '  - approve — run the commits in commits-draft.md, then /review', '  - revise <what> — I change the code, re-check, ask again',
    '  - abort — discards the uncommitted code; cleanup commands follow', 'Recommended: approve',
  ].join('\n'),
  4: [
    'Phase: review', 'REQ: REQ-042-payment-retries', 'Gate: 4/5', 'Awaiting: review the findings, decide which to fix.',
    'Ask: 3 findings — 1 needs a call. Fix before this ships?', 'Options:',
    '  - approve — accept the findings as they are; moves on to /wrapup', '  - fix all — I fix every actionable finding, re-check, gate comes back',
    '  - fix <ids> — the same loop, only the findings you name', '  - revise <what> — other changes to the review', '  - abort — stops this REQ; nothing is committed',
    'Recommended: fix all',
  ].join('\n'),
  5: [
    'Phase: ship', 'REQ: REQ-042-payment-retries', 'Gate: 5/5', 'Awaiting: ship it.', 'Ask: Ship REQ-042?', 'Options:',
    '  - approve — run the merge checklist', '  - revise <what> — adjust the PR draft or vault', '  - merged — after you merge; finalize state',
    '  - abort — halts without merging', 'Recommended: approve',
  ].join('\n'),
}
const REQ_NAMES = ['spec', 'architect', 'implement', 'review', 'ship']
const BUG_NAMES = ['report', 'plan', 'fix', 'verify', 'ship']
const BUG_MARKER = (n: number) => marker(BUG_NAMES[n - 1] ?? 'fix', 'BUG-016-old-thing', `${n}/5`, `BUG-016 ${BUG_NAMES[n - 1]}: go on?`, STD)
// core/skills/task.md: the slim pipeline's two gates, `Phase: plan` (Gate 1/2) and `Phase: ship` (Gate 2/2).
const TASK_PLAN_MARKER = marker('plan', 'REQ-077-tiny-fix', '1/2', 'Plan the tiny fix this way?', [
  'approve — clear the gate; implement', 'escalate — hands this REQ to /proceed at architect', 'revise <what> — adjust goal, scope or approach', 'abort — discard the REQ',
])
const TASK_SHIP_MARKER = marker('ship', 'REQ-077-tiny-fix', '2/2', 'Ship REQ-077?', [
  'approve — run the merge checklist', 'fix <ids> — fix, then re-verify', 'revise <what> — adjust', 'merged — after you merge; finalize state', 'abort — halts without merging',
])

const FOLDER = 'D:/repo/.adlc/specs/REQ-042-payment-retries'
const BUG_FOLDER = 'D:/repo/.adlc/bugs/BUG-016-old-thing'
const TASK_FOLDER = 'D:/repo/.adlc/specs/2026-12/sf/REQ-077-tiny-fix'
const MOD = 'core/extras/claude/mods/adlc-flightdeck'

const lane: FlightLane = {
  id: 'a1', agent: 'task-implementer', label: 'retry policy', req: 'REQ-042', task: 'TASK-002', phase: 'implement',
  startedAt: 1000, doing: 'Edit RetryPolicy.cs', trail: [{ t: 4000, k: 'write', err: false, d: 'Edit RetryPolicy.cs' }],
  endedAt: null, tokens: null, wrote: 0, isFailed: false,
}
const items: FlightItem[] = [
  { id: 'REQ-042', title: 'payment retries', kind: 'req', state: 'flying', phase: 3, phaseName: 'implement', author: 'sf', month: '2026-10', touchedAt: 1000, folder: FOLDER, record: null },
  { id: 'BUG-016', title: 'old thing', kind: 'bug', state: 'flying', phase: 4, phaseName: 'verify', author: 'jd', month: '2026-09', touchedAt: 500, folder: BUG_FOLDER, record: null },
  { id: 'REQ-077', title: 'tiny fix', kind: 'req', state: 'flying', phase: 1, phaseName: 'spec', author: 'sf', month: '2026-12', touchedAt: 800, folder: TASK_FOLDER, record: null },
  { id: 'REQ-007', title: 'dark mode', kind: 'req', state: 'merged', phase: 5, phaseName: 'ship', author: 'sf', month: '2026-08', touchedAt: 100, folder: null, record: 'D:/repo/.adlc/specs/REQ-007-dark-mode.md' },
]
const trail: FlightTrail = {
  'REQ-042': {
    implement: {
      rounds: [{ at: 0, decision: 'revise', note: 'keep 3 retries but make it config' }, { at: 60_000, decision: 'approve', note: '' }],
      runs: [{ id: 'a0', agent: 'codebase-explorer', task: null, startedAt: 0, endedAt: 31_000, tokens: 41_000, verdict: 'recon done — 3 similar patterns', isFailed: false }],
      card: null,
    },
    ship: { rounds: [{ at: 0, decision: 'summary', note: 'compaction in register, ring in the band' }, { at: 1, decision: 'debrief', note: 'lead · why not a dialog' }], runs: [], card: null },
  },
}
const settings = { openOnStart: false, band: true, cards: true, narrowAt: 84, showAll: false, history: 'all' as const, editorUri: 'vscode://file/{path}:{line}:{col}', compact: 'button' as const, compactAt: 70, autoCompact: 'off' as const }
const gitFacts: Record<string, FlightGit> = {
  'REQ-042': {
    at: 0, cwd: 'D:/repo', base: 'abc', baseName: 'main', branch: 'feat/REQ-042', me: 'sf', error: null, tip: 'feat/REQ-042', checkedOut: true,
    touched: [
      { path: 'src/pay/RetryPolicy.cs', status: 'M', add: 12, del: 3 },
      { path: 'src/pay/Startup.cs', status: 'M', add: 1, del: 0 },
      { path: `${MOD}/hooks/register.tsx`, status: 'M', add: 88, del: 12 },
    ],
    hashes: { 'src/pay/retrypolicy.cs': 'h1', 'src/pay/startup.cs': 'h2' },
    authors: { 'src/pay/retrypolicy.cs': 'sf · 2 days ago', 'src/pay/startup.cs': 'jd · 7 months ago' },
  },
}

type Key = 'deck' | 'lanes' | 'focus' | 'fuel' | 'agents' | 'now' | 'view' | 'items' | 'settings' | 'trail' | 'filters' | 'git' | 'viewed' | 'picks' | 'gate' | 'strip' | 'layout' | 'pending'
const state = (on: On, key: Key, value: unknown) =>
  on('state.get', { plugin: 'adlc-flightdeck', key } as never, async () => ({ value: { value, version: 1 } }) as never)

/**
 * Files the mod reads, by path suffix; anything else reads as missing. A fresh mtime per call, so the mod's mtime
 * cache never serves an earlier cell's text. `tasks/` lists the TASK files in the map.
 */
let fsEpoch = 0
const files = (on: On, map: Record<string, string>) => {
  const mtimeMs = ++fsEpoch
  const at = (path: string) => Object.entries(map).find(([k]) => path === k || path.endsWith(`/${k}`))?.[1]
  on('fs.stat', async ($, e, next) => {
    const t = at((e as { path: string }).path)
    return t === undefined ? next(e) : ({ value: { kind: 'file', size: t.length, mtimeMs, isLink: false } } as never)
  })
  on('fs.read', async ($, e, next) => {
    const t = at((e as { path: string }).path)
    return t === undefined ? next(e) : ({ value: t } as never)
  })
  on('fs.list', async ($, e, next) => {
    const dir = (e as { path: string }).path.replace(/\/+$/, '')
    const dirOf = (k: string) => k.slice(0, k.lastIndexOf('/'))
    const names = Object.keys(map).filter(k => dir === dirOf(k) || dir.endsWith(`/${dirOf(k)}`)).map(k => k.slice(k.lastIndexOf('/') + 1))
    return names.length ? ({ value: names.map(name => ({ name, kind: 'file' })) } as never) : next(e)
  })
}
/** The REQ-042 folder on disk; `story` is debrief.md (null: none). */
const reqDisk = (story: string | null) => ({
  [`${FOLDER}/requirement.md`]: REQ_DOC,
  [`${FOLDER}/architecture.md`]: ARCH,
  [`${FOLDER}/tasks/TASK-001.md`]: TASK('TASK-001', '—', 'src/pay/RetryPolicy.cs,tests/pay/RetryPolicyTests.cs'),
  [`${FOLDER}/tasks/TASK-002.md`]: TASK('TASK-002', 'TASK-001', 'src/pay/Gateway.cs'),
  [`${FOLDER}/verification.md`]: VER,
  ...(story === null ? {} : { [`${FOLDER}/debrief.md`]: story }),
})

const reqAt = (n: number, st: Record<string, unknown> = {}, waiting = true) =>
  buildReq('REQ-042-payment-retries', { currentPhase: n, gateState: waiting ? 'awaiting' : undefined, taskStatus: { 'TASK-001': 'complete', 'TASK-002': 'pending' }, ...st } as never, waiting, waiting ? 0 : null, 0)
const deckOf = (...reqs: ReturnType<typeof buildReq>[]): FlightDeck => ({ vault: 'D:/repo/.adlc', scannedAt: 0, reqs })

type Seed = Partial<Record<Key, unknown>>
/** The usual cockpit state (flightdeck.test.tsx's atGate): REQ-042 at the implement gate, at max, on its page. */
const seed = (on: On, extra: Seed = {}) => {
  on('clock.now', async () => ({ value: 5000 }))
  const deck = (extra.deck as FlightDeck | undefined) ?? deckOf(reqAt(3))
  const all: Seed = {
    deck, focus: 'REQ-042', lanes: [], items, trail, settings, git: gitFacts, layout: { height: 'max', narrow: false },
    viewed: { 'REQ-042': { 'src/pay/retrypolicy.cs': 'h1' } }, picks: {},
    gate: { 'REQ-042': parseMarker(REQ_MARKERS[3] ?? '') } as Record<string, FlightGateAsk>,
    view: { req: 'REQ-042', tab: 3, sub: { kind: 'page' }, home: false },
    strip: stripOf(inFlight(deck.reqs), [], () => null),
    pending: null,
    ...extra,
  }
  for (const [k, v] of Object.entries(all)) state(on, k as Key, v)
}

// ---------- the cells ----------

type Cell = { name: string; cols: number; rows: number; surface?: 'terminal' | 'desktop'; isWorking?: boolean; setup: (on: On) => void }
const CELLS: Cell[] = []
const cell = (name: string, cols: number, rows: number, setup: (on: On) => void, more: Partial<Cell> = {}) => CELLS.push({ name, cols, rows, setup, ...more })

// Band row.
const bandGate = (on: On, extra: Seed = {}) => { seed(on, { layout: { height: 'band' }, trail: {}, ...extra }); files(on, reqDisk(null)) }
cell('band-gate-120', 120, 24, on => bandGate(on))
cell('band-gate-80', 80, 24, on => bandGate(on))
cell('band-gate-120-desktop', 120, 24, on => bandGate(on), { surface: 'desktop' })
cell('band-gate-working-120', 120, 24, on => bandGate(on), { isWorking: true })
cell('band-running-working-120', 120, 24, on => bandGate(on, { deck: deckOf(reqAt(3, {}, false)), gate: {}, lanes: [lane] }), { isWorking: true })
cell('band-sent-120', 120, 24, on => bandGate(on, { pending: { req: 'REQ-042', at: 1 } }))
// REQ-006: nothing in flight (REQ-042 shipped, the focus still on it): the idle row, `✈ flightdeck · nothing in flight`.
cell('band-idle-120', 120, 24, on => bandGate(on, { deck: deckOf(buildReq('REQ-042-payment-retries', { currentPhase: 5, status: 'shipped' }, false, null, 0)), gate: {} }))

// REQ gate pages: the open gate on its own tab, its story written for it.
const reqGate = (on: On, n: number, extra: Seed = {}, story: string | null = storyAt(REQ_NAMES[n - 1] ?? 'ship')) => {
  seed(on, { deck: deckOf(reqAt(n)), gate: { 'REQ-042': parseMarker(REQ_MARKERS[n] ?? '') }, view: { req: 'REQ-042', tab: n, sub: { kind: 'page' }, home: false }, ...extra })
  files(on, reqDisk(story))
}
for (let n = 1; n <= 5; n++) {
  const p = REQ_NAMES[n - 1] ?? ''
  for (const cols of [120, 100, 80]) cell(`req-${n}-${p}-gate-max-${cols}`, cols, 400, on => reqGate(on, n))
  cell(`req-${n}-${p}-gate-open-120`, 120, 24, on => reqGate(on, n, { layout: { height: 'open' } }))
}
cell('req-3-implement-gate-max-84', 84, 400, on => reqGate(on, 3))
cell('req-2-architect-gate-max-180', 180, 400, on => reqGate(on, 2))
cell('req-4-review-gate-max-180', 180, 400, on => reqGate(on, 4))
cell('req-3-implement-gate-max-120-desktop', 120, 400, on => reqGate(on, 3), { surface: 'desktop' })
cell('req-5-ship-gate-max-120-desktop', 120, 400, on => reqGate(on, 5), { surface: 'desktop' })
cell('req-5-ship-gate-open-80', 80, 24, on => reqGate(on, 5, { layout: { height: 'open' } }))
cell('req-3-implement-home-80', 80, 400, on => reqGate(on, 3, { view: { req: 'REQ-042', tab: 3, sub: { kind: 'page' }, home: true } }))
cell('req-3-implement-gate-max-120-nostory', 120, 400, on => reqGate(on, 3, {}, null))
cell('req-5-ship-gate-max-120-nostory', 120, 400, on => reqGate(on, 5, {}, null))
cell('req-3-implement-gate-max-120-working', 120, 400, on => reqGate(on, 3), { isWorking: true })
cell('req-3-implement-gate-max-120-nogit', 120, 400, on => reqGate(on, 3, { git: {} }))
for (const cols of [180, 120, 80]) cell(`req-4-review-picked-max-${cols}`, cols, 400, on => reqGate(on, 4, { picks: { 'REQ-042': { C1: 'fix', M1: 'accept' } } }))
cell('req-3-implement-gate-max-120-compactfirst', 120, 400, on => {
  reqGate(on, 3, { layout: { height: 'max', narrow: false, compactFirst: true } })
  on('session.usage', async () => ({ value: { context: { percent: 81 } } }) as never)
})

// REQ phase tabs that are not an open gate: REQ-042 in implement, an agent flying for it.
const inProgress = (on: On, tab: number, extra: Seed = {}) => {
  seed(on, { deck: deckOf(reqAt(3, {}, false)), gate: {}, lanes: [lane], view: { req: 'REQ-042', tab, sub: { kind: 'page' }, home: false }, ...extra })
  files(on, reqDisk(null))
}
for (const cols of [120, 80]) {
  cell(`req-3-in-progress-max-${cols}`, cols, 400, on => inProgress(on, 3))
  cell(`req-2-cleared-max-${cols}`, cols, 400, on => inProgress(on, 2))
}
cell('req-5-not-reached-max-120', 120, 400, on => inProgress(on, 5))
cell('req-5-not-reached-open-120', 120, 24, on => inProgress(on, 5, { layout: { height: 'open' } }))
// No rounds in the trail: a cleared GATE line with rounds prints the round's clock time (vault.ts timeOf, local time),
// which would tie the golden to the capturing machine's time zone.
cell('req-3-cleared-boundary-max-120', 120, 400, on => inProgress(on, 3, { deck: deckOf(reqAt(3, { gateState: 'cleared' }, false)), lanes: [], trail: {} }))

// BUG gate pages.
const bugGate = (on: On, n: number, extra: Seed = {}) => {
  const bug = buildReq('BUG-016-old-thing', { currentPhase: n, gateState: 'awaiting' }, true, 0, 0)
  seed(on, {
    deck: deckOf(bug), focus: 'BUG-016', gate: { 'BUG-016': parseMarker(BUG_MARKER(n)) }, git: {}, viewed: {},
    view: { req: 'BUG-016', tab: n, sub: { kind: 'page' }, home: false }, ...extra,
  })
  files(on, { [`${BUG_FOLDER}/bug.md`]: BUG_DOC, [`${BUG_FOLDER}/investigation.md`]: ARCH })
}
for (let n = 1; n <= 5; n++) cell(`bug-${n}-${BUG_NAMES[n - 1]}-gate-max-120`, 120, 400, on => bugGate(on, n))
cell('bug-3-fix-gate-max-80', 80, 400, on => bugGate(on, 3))
cell('bug-4-verify-gate-open-120', 120, 24, on => bugGate(on, 4, { layout: { height: 'open' } }))

// /task REQ: pipeline-state.json as core/skills/task.md writes it (kind task, currentPhaseGate plan, then ship).
const taskGate = (on: On, which: 'plan' | 'ship', extra: Seed = {}) => {
  const st = which === 'plan'
    ? { kind: 'task', currentPhase: 1, completedPhases: [0, 1], gateState: 'awaiting', currentPhaseGate: 'plan' }
    : { kind: 'task', currentPhase: 3, completedPhases: [0, 1, 2], gateState: 'awaiting', currentPhaseGate: 'ship' }
  const req = buildReq('REQ-077-tiny-fix', st as never, true, 0, 0)
  seed(on, {
    deck: deckOf(req), focus: 'REQ-077', gate: { 'REQ-077': parseMarker(which === 'plan' ? TASK_PLAN_MARKER : TASK_SHIP_MARKER) }, git: {}, viewed: {}, trail: {},
    view: { req: 'REQ-077', tab: req.phase, sub: { kind: 'page' }, home: false }, ...extra,
  })
  files(on, { [`${TASK_FOLDER}/requirement.md`]: TASK_REQ_DOC })
}
for (const cols of [120, 80]) {
  cell(`task-plan-gate-max-${cols}`, cols, 400, on => taskGate(on, 'plan'))
  cell(`task-ship-gate-max-${cols}`, cols, 400, on => taskGate(on, 'ship'))
}
cell('task-plan-gate-open-120', 120, 24, on => taskGate(on, 'plan', { layout: { height: 'open' } }))

// Row budget: the ship gate with a 20-file story, WHAT CHANGED unfolded, at sizes that force each outcome.
const folds = (on: On) => reqGate(on, 5, { view: { req: 'REQ-042', tab: 5, sub: { kind: 'page' }, home: false, story: { key: 'REQ-042:ship', open: ['WHAT CHANGED'] } } }, MANY)
// Sizes found by drawing 8–60 rows at each width on 0.11.0, and again (8–26 rows at 80 and 120) for REQ-005: the
// details are now 64 wide at 120 and 78 at 80, and the rows above them are not in the page budget, so both widths fold
// alike. The compact row goes first (20–21 rows; from 22, WHAT CHANGED is cut too), then the summary (19), then the
// story collapses (13–18: the compact row and summary come back beside the one STORY row; 12: the summary only;
// 11: neither), and below 11 rows it scrolls.
const FOLDS: [string, number, number][] = [
  ['none', 120, 400], ['drop-compact', 120, 21], ['drop-compact-cut', 120, 40], ['drop-compact', 80, 21],
  ['drop-summary', 120, 19], ['drop-summary', 80, 19], ['collapsed', 120, 14], ['collapsed', 120, 11], ['collapsed', 100, 15],
  ['scrolls', 80, 10], ['scrolls', 120, 8],
]
for (const [name, cols, rows] of FOLDS) cell(`fold-${name}-${cols}x${rows}`, cols, rows, folds)

// ---------- the run ----------

/**
 * A tree as the golden stores it: plain JSON (an undefined prop is dropped, as JSON.stringify drops it), less each
 * Button's `press.handle` — the engine's per-run number for the handler (78588051 one run, another the next); the
 * `press.plugin` beside it stays.
 */
const plain = (x: unknown): unknown =>
  JSON.parse(JSON.stringify(x, (k, v: unknown) => (k === 'press' && v && typeof v === 'object' ? { ...(v as object), handle: undefined } : v)))
const GOLDENS = GOLDEN as Record<string, unknown>
// console is there at run time (stderr, which capture.mjs reads), not in the hooks' lib types.
const stderr = (s: string) => (globalThis as unknown as { console: { error: (s: string) => void } }).console.error(s)

describe('parity: 0.11.0 golden trees', () => {
  test('every cell has a golden and every golden a cell; names are unique', () => {
    const names = CELLS.map(c => c.name)
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([])
    if (CAPTURE) return
    expect(names.filter(n => !Object.hasOwn(GOLDENS, n))).toEqual([])
    expect(Object.keys(GOLDENS).filter(n => !names.includes(n))).toEqual([])
  })

  for (const c of CELLS) test(`parity: ${c.name}`, async ($, on) => {
    c.setup(on)
    const ui = await $.ui.mount({
      plugin: 'adlc-flightdeck', surface: c.surface ?? 'terminal', component: 'AbovePrompt',
      props: { hasSurvey: false, isCollapsed: false, isWorking: !!c.isWorking, maxRows: c.rows, bodyColumns: c.cols, scroll: { offset: 0, bodyRows: c.rows - 1 }, view: {} },
    })
    const tree = plain(await ui.drawn())
    await ui.unmount()
    if (CAPTURE) { stderr(`GOLDEN\t${c.name}\t${JSON.stringify(tree)}`); return }
    expect(Object.hasOwn(GOLDENS, c.name) ? c.name : `no golden for ${c.name}: capture it (tests/golden/capture.mjs)`).toBe(c.name)
    expect(tree).toEqual(GOLDENS[c.name])
  })
})
