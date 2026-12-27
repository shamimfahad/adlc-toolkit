# BUG-001 — The flightdeck can't see a REQ whose folder lives only in its worktree

> **File:** `bugs/2026-12/sf/BUG-001-flightdeck-worktree-reqs.md` — the record beside the working set. Edited afterwards only by the ship approve, `merged`, and `## Later`.

| Field | Value |
|---|---|
| Status | shipped |
| Path kind | /bugfix |
| Opened → shipped | 2026-12-12 → 2026-12-27 |
| Branch · PR | `bugfix/BUG-001-flightdeck-worktree-reqs` (base `feat/debrief-in-the-gate`) · — |
| Commits | `4a19c0d`, `90e37c2` (2 commits, +2414/−681 lines; `6589afa` between them is separate work, v0.12.2) |
| Review rounds | 4 |
| Cost | — |
| Source | Relay screenshot: the band showed `REQ-sf-034 · implement` while REQ-sf-036's architect gate was open |

## Goal

In Relay the flightdeck band showed another REQ while REQ-sf-036 sat at its gate, because a worktree-mode REQ's folder lives only in its worktree's `.adlc/` and the mod read only the main checkout's vault. The mod now asks `git worktree list` (at most once a minute, sooner after a tool call touches a worktree's vault), reads each worktree folder whose `pipeline-state.json` names that worktree, and shows one entry per ID, chosen by comparing both copies.

## Acceptance criteria

- [x] A worktree-only REQ shows on the band and in history, at its gate
- [x] Stale copies of other REQs inside a worktree never show
- [x] A REQ in both places shows once: the newer copy, by state and record age
- [x] The compact brief names the worktree's files by their full path; vault-folder output is byte-identical
- [x] Overlapping scans cannot land out of order, and an overtaken scan changes neither the screen nor module memory
- [x] Goldens unchanged; adapters regenerated

## What changed

`hooks/register.tsx` gains a worktree refresh that is never awaited (`refreshWorktrees`, `withWorktrees`), an ownership cache, the same-id rule, and scan generations (`scanGen`, `scanLanded`, `lands()`) checked before every group of writes. `hooks/vault.ts` gains `parseWorktreeList`, `worktreeRoots`, `ownsWorktree`, a case-folded `ownerKey`, and the worktree layout of `compactBrief`. It deliberately does not serialise scans.

| Area | Files / modules | Kind |
|---|---|---|
| `core/extras/claude/mods/adlc-flightdeck/hooks/` | `register.tsx`, `vault.ts`, `model.ts` | changed |
| `core/extras/claude/mods/adlc-flightdeck/tests/` | `band.test.tsx` (treeWorld, atomGate, ~35 cases) | changed |
| mod | `.claude-plugin/plugin.json` 0.12.3, `README.md` worktree section | updated |
| docs / vault | `CHANGELOG.md` 0.12.1, 0.12.3; `knowledge/components/flightdeck-renderer.md`; `knowledge/gotchas.md` G19 | updated |
| `adapters/` | regenerated | generated |

## Decisions

- Investigate gate: own a worktree folder only when its state names that worktree, never by branch or path guess
- Review round 1: replace "the active copy wins" with a comparison of both copies (C1, C2)
- Review round 3: fix only the four findings in this fix's own code; leave the older race paths to a follow-up
- Review round 4: accepted with CR3-1, CR3-3 and CR4-1 as follow-ups

## Verification

- Verdict: **PASS** after round 4 — 0C/0M/1m (pre-existing), all critical and major fixed
- Regression tests: `band.test.tsx` — the worktree-only REQ, plus about 35 round-1 to round-3 cases; each guard proven by a mutant (round 2: 8 of 9 killed, the survivor only skips reads)
- Checks (`verify-output.md`): lint ✓ · adapters identical ✓ · mod 525/525 ✓ · 67 goldens byte-identical ✓ · hooks 135/135 ✓ · tsc only the older `parity.test.tsx:405` error

## Knowledge

- Lessons: [[knowledge/lessons#^L-BUG-001-1|L-BUG-001-1]], [[knowledge/lessons#^L-BUG-001-2|L-BUG-001-2]], [[knowledge/lessons#^L-BUG-001-3|L-BUG-001-3]], [[knowledge/lessons#^L-BUG-001-4|L-BUG-001-4]], [[knowledge/lessons#^L-BUG-001-5|L-BUG-001-5]]
- Gotchas: [[knowledge/gotchas#^g23|G23]], [[knowledge/gotchas#^g24|G24]], [[knowledge/gotchas#^g25|G25]]; G19 corrected
- Components touched: [[knowledge/components/flightdeck-renderer]]
- Candidates discarded: 8 (verdict table was in the working set)

## Follow-ups

- CR3-1: a malformed sprint file (`reqs` not a list) makes `sprintMembers` throw and blocks the band — unassigned; the `scanFailed` test relies on it, so it needs another way to fail a scan
- CR3-3 + CR4-1: check every await in the scan's write tail (`lastPhase` loop, after the gate and aside writes) for overtaken scans — unassigned
- The older `tests/parity.test.tsx:405` tsc error (`isCollapsed`) — unassigned

## Trail

- 1 report · 1 round (approve · via pane)
- 2 investigate · 1 round (approve · via pane) · 1 agent
- 3 fix · 1 round (approve · via pane) · 1 agent
- 4 review · 4 rounds (fix all · typed → fix all · typed → fix CR3-2 CR3-4 RR3-2 RR3-3 · typed → approve · typed) · 10 agents
- 5 ship · 1 round (approve · via pane)

| ID | Severity | Decision | Reason |
|---|---|---|---|
| C1 | major | fix | an old worktree copy brought back a REQ that had moved on |
| R1 | major | fix | wrap-up docs |
| C2–C6, R2–R4 | minor | fix | — |
| CN1, CN2, RN1–RN4 | minor/trivial | fix | — |
| CR3-2, CR3-4, RR3-2, RR3-3 | trivial | fix | in this fix's own code |
| RR3-1, RR3-4 | trivial | fix at wrap-up | stale line pointers |
| CR3-1, CR3-3, CR4-1 | minor/trivial | accept → follow-up | older code or a very narrow case |
| CR4-2 | trivial | accept | paths differ only if a folder moves |

## Later

_Append-only._
