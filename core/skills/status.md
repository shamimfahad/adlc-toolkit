---
name: status
description: Read-only overview of all active work — REQs in flight, current phases, gate states, blockers, recent activity from hot.md. Use to orient at session start or to triage when /sprint has multiple REQs in flight.
---

You are surfacing the current state of work in the vault. Read-only, no gates, no side effects.

## When to use

- Start of a new session — orient on what's in flight
- Mid-session — quick "where are we" check
- Sprint mode — see all active REQs at a glance
- Before deciding what to work on next

## Steps

### 0. Read the vault layout

Load `$TOOLKIT_PATH/core/VAULT-LAYOUT.md`. This skill walks `specs/` and `bugs/` to build the dashboard, and a vault may hold flat and bucketed folders at the same time — use its `enumerate` rule rather than listing either tree directly.

### 1. Read the navigation files

- `.adlc/now.md` — active focus marker (manually edited; not always current)
- `.adlc/hot.md` — last 20 entries (the real source of recent activity). Read with a line limit; never the whole file.
- **Measure the hot path** while you're here: `wc -c` on `now.md`, `CLAUDE.md`, each `context/*.md` (skip `*-rationale.md`); `wc -l` on `hot.md`; the newest active REQ's `review-packet.md` and `verification.md` sizes if present. These feed the budget strip in step 5.
- `.adlc/index.md` — overall vault catalog (for context, not status)

### 1a. An open plan gate

If `.adlc/plan/.awaiting-approval` exists, a `/roadmap` gate is waiting for an answer. It belongs to no REQ, so the walk below never finds it. Read the marker (`Phase:`, `Plan:`, `Ask:`, `Options:`) and show it as the first row of the output, above the REQ list: `PLAN GATE · <Phase> · <Plan>` with the `Ask:` line and the options — it is waiting on the user like any other gate. No marker: say nothing about plan gates.

### 2. Walk active REQs

List them with VAULT-LAYOUT's `enumerate(active)` rule — `find .adlc/specs -maxdepth 4 -type d -name 'REQ-*' -not -path '*/_archive/*'` — one pass that catches flat and bucketed folders alike and skips the archive (archived REQs are done by definition). The match is on the folder's **own name**. Don't test for `pipeline-state.json` instead: it's gitignored, so on a teammate's fresh clone every folder looks empty and the dashboard comes back blank. Take the display ID from that same folder name — in a bucketed vault the child of `specs/` is a month like `2026-08`, not an ID.

Then list the **done** column from the records — `find .adlc/specs -maxdepth 4 -type f -name 'REQ-*.md'` (VAULT-LAYOUT `enumerate(done)`): a record exists for every item that wrapped up, including the ones whose working set was deleted, so the finished list is complete on any clone. A record says `shipped`; older ones say `merged` or `ready-to-merge`, which are finished too. A folder that also has a record is a finished item with its working set still on disk — show it under done with `(working set kept, N MB)`, not under active. The one exception is an item waiting at its ship gate (`.awaiting-approval` present, record header `at the ship gate`): that one is active.

For each active REQ found:

- Read `pipeline-state.json` if it exists — on a fresh clone it won't; list the REQ with its state unknown rather than dropping it
- Skip finished REQs: `status == "shipped"`, or an older item's `prState == "merged"` or cleared ship gate, by the rule in VAULT-LAYOUT → *Finished* (they're done; whether the PR went in is the PR's to say, not `/status`'s)
- For each remaining REQ, collect:
  - REQ ID and title
  - Current phase
  - Gate state (`awaiting` vs `cleared`)
  - Isolation mode (`branch` or `worktree`)
  - Work path (verify it exists; flag if missing)
  - In `worktree` mode also verify the worktree is registered with git; in `branch` mode verify the branch ref still exists
  - Branch
  - Blockers list (`pipeline-state.blockers`)
  - Files changed (run `git -C <workPath> diff --name-only <base>..<branch>` if past Phase 3)
  - Findings counts (if past Phase 4)

### 3. Walk active bugs

Same as REQs, with the same rule pointed at `.adlc/bugs` and `-name 'BUG-*'`. Keep the `_archive/` exclusion — `bugs/_archive/` doesn't exist yet, but it costs nothing and the tree may grow one.

### 4. Walk recent audits

For `.adlc/audits/`, find audits from the last 30 days. Note any unaddressed Critical findings.

### 4b. Gate evidence (1.11)

Run `node $TOOLKIT_PATH/scripts/adlc.mjs trail stats --vault .adlc` and paste its lines verbatim under `Gate evidence` — it is deterministic, so never restate it. What it measures, across in-flight folders and committed records: how much of the changed tree was viewed when implement/review gates were answered (and approvals under 50%), how many items were asked who their story is for, findings whose `Where` is not a location, and specs carrying `## Behaviour`. These are the numbers that say whether the evidence pages changed behaviour; a vault that predates 1.10 prints zeros, which is itself the answer. The `predict` and `summary` lines count two questions no skill asks any more; they read rounds that older items recorded. `--all` adds one row per item when the user asks for it.

Two more lines since 1.12: how many gate answers came from the cockpit rather than typed (`via pane`; rounds recorded before 1.12 are counted apart, never as typed) — the number that says whether answering beside the evidence is used — and compactions at gates per round (`compaction`, with any that fell between gates), the cost of long phases made visible. Paste them verbatim like the rest.

### 5. Compile and emit

Output a structured status report in chat:

```
ADLC Status — YYYY-MM-DD HH:MM
Budgets: now.md 0.8/1KB · hot.md 312/500 · CLAUDE.md 4.9/5KB · conventions 7.4/8KB · packet(last) 298KB ⚠  → /config budgets

Active focus (from now.md):
  > <focus line from now.md>

Active REQs:
  REQ-NNN-<slug> | phase: <phase> | gate: <awaiting/cleared> | branch: <branch> | isolation: <mode>
    Work path: <path> [✓ exists / ⚠ missing]
    Files changed: <count>
    Findings: C<critical>/M<major>/m<minor> (if past Phase 4)
    Blockers: <none / list>

Active bugs:
  BUG-NNN-<slug> | phase: <phase> | gate: <state> | <one-line summary>

Recent activity (last 5 entries from hot.md):
  YYYY-MM-DD <kind> | <description>
  YYYY-MM-DD <kind> | <description>
  ...

Recent audits:
  YYYY-MM-DD health  — <count> findings (C<N>/M<N>/m<N>)
  YYYY-MM-DD perf    — <count> findings (C<N>/M<N>/m<N>)
  Unaddressed criticals: <list of finding IDs across audits>

Gate evidence (trail stats, verbatim):
  GATE EVIDENCE · 12 items (7 in flight, 5 records)
  viewed      23 answers at implement/review · 17 carry a count · mean 71% · 2 approved under 50%: REQ-096 (2/7), REQ-098 (1/4)
  predict     6 of 8 architect gates asked · 4 answered · 1 unsure · 1 skipped
  summary     3 of 4 ship gates asked · 3 answered · 0 skipped
  debrief     5 of 12 items asked · 1 skipped
  pointers    findings with no location: 2 (REQ-094 m3, REQ-096 M2)
  behaviour   5 of 7 in-flight specs carry ## Behaviour
  via pane    12 of 19 gate answers (7 typed · 4 before 1.12)
  compaction  5 at gates across 31 rounds · 0.16 per gate · 3 rounds compacted

Suggested next actions:
  - Gate to clear: <REQ at awaiting> → /proceed REQ-NNN-<slug>
  - Gate to clear, last activity > 24h ago: → /proceed REQ-NNN-<slug> --resume (shows a catch-up summary first)
  - Want to walk back the most recent phase: → /proceed REQ-NNN-<slug> --revert~1
  - Want to abandon a REQ deliberately: → /proceed REQ-NNN-<slug> --cancel
  - New work: ready to start (no gates pending)
  - Blockers: <list with one-line context>
  - Drift suspected: <count> REQ(s) where pipeline-state may not match git reality → /recover
```

If a REQ's work path is missing — or, in `worktree` mode, the worktree isn't registered with git; or, in `branch` mode, the branch ref is gone — but the REQ isn't marked complete, surface that explicitly. It's an inconsistency the user should know about.

### 6. Pipeline board (when 2+ REQs/bugs are active)

When more than one REQ or bug is in flight, append a Mermaid board after the text report so the whole queue is legible at a glance — which stage each item sits at, and which are waiting on the user. Skip it for a single active item (the text line already says it all). Mermaid renders in Obsidian, GitHub, and markdown-aware IDEs; where it doesn't render, it degrades to readable text, so it's safe to always include when the threshold is met.

Place each active item at its current phase; color by gate state (`awaiting` = waiting on the user, `cleared` = ready to move). Use the item's real ID/slug and current phase:

```mermaid
flowchart LR
  spec --> architect --> implement --> review --> wrapup
  classDef await fill:#fde68a,stroke:#b45309,color:#000;
  classDef cleared fill:#bbf7d0,stroke:#15803d,color:#000;
  R012["REQ-012-payments<br/>awaiting"]:::await --> architect
  R007["REQ-007-search<br/>cleared"]:::cleared --> implement
  B003["BUG-003-null-cart<br/>awaiting"]:::await --> review
```

Keep it to the active items only — don't plot REQs already finished. This is still chat output; write no files.

## Constraints

- **Read-only.** Don't update `now.md`, don't update `hot.md`, don't fix inconsistencies — just surface them.
- **Don't dispatch agents.** This skill is fast and synchronous.
- **Be honest about staleness.** `now.md` is manually edited; if it disagrees with `pipeline-state.json` files, surface both and call out the divergence.
- **Don't over-report.** If there's nothing in flight, say so in one line. The output should be useful, not a wall of text.

## Output

No files written. Status report in chat only.
