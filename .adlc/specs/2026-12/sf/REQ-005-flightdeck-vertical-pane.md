# REQ-005 — The flightdeck cockpit in three columns

> **File:** `specs/2026-12/sf/REQ-005-flightdeck-vertical-pane.md` — the record beside the REQ's working folder. Written once at /wrapup; edited only at step 7c, the ship gate's approve, and `## Later`.

| Field | Value |
|---|---|
| Status | shipped |
| Path kind | /proceed (escalated from /task at its plan gate) |
| Opened → shipped | 2026-12-28 → 2026-12-29 |
| Branch · PR | `feat/REQ-005-flightdeck-vertical-pane` · — (base `feat/debrief-in-the-gate`) |
| Commits | `e113892..0e30576` (6 commits, +25914/−24297 lines outside `adapters/`, mostly golden trees) |
| Review rounds | 4 |
| Cost | — |
| Source | the owner's request and an approved ASCII mock, 2026-12-28 |

## Goal

The flightdeck cockpit came to read REQs, phases and the phase page in three columns, with each phase's result wrapped instead of cut, and to stack them top to bottom when the terminal was too narrow.

## Acceptance criteria

- [x] AC1 — three columns from `narrowAt`; each phase's result wraps
- [x] AC2 — after a click, ↑↓ within a column, ←→/tab between REQs and phases; details by click or Escape then Tab; Tab-reachable Buttons for keyboard-only use. Click-to-focus and the fault fallback wait on the owner's live check
- [x] AC3 — stacked below `narrowAt` in the same order; band goldens unchanged; changed goldens recaptured on purpose and listed below

## What changed

The REQ and phase lists became one `Client` region beside the details (ADR-006); the details stay on the A2UI mapper path (ADR-005), laid out for their own column width. A pure `paneLayout()` picks wide or stacked; the old tab row, list home and `view.home` were removed.

| Area | Files / modules | Kind |
|---|---|---|
| `core/extras/claude/mods/adlc-flightdeck/hooks/` | `navigator.tsx`, `fit.ts` | new |
| same | `register.tsx`, `model.ts`, `surfaces.ts`, `mapper.tsx`, `vault.ts`; `types/index.d.ts` | changed |
| `…/tests/` | `navigator.test.tsx` new; flightdeck, mapper, evidence, aside, parity tests; 71 goldens, `buttons.json` | changed |
| docs, vault | mod README, `CHANGELOG.md`, ADR-006, renderer component page, gotchas | updated |

**Goldens (G19).** Unchanged: the six `band-*` cells. New (9): `req-2-architect-gate-max-180`, `req-4-review-gate-max-180`, `req-4-review-picked-max-180`, `req-3-implement-gate-max-84`, `fold-collapsed-120x11`, `fold-drop-compact-80x21`, `fold-drop-summary-120x19`, `fold-drop-summary-80x19`, `fold-scrolls-80x10`. Retired (5, moved out, not deleted): `fold-collapsed-120x12`, `fold-drop-compact-80x22`, `fold-drop-summary-120x20`, `fold-drop-summary-80x21`, `fold-scrolls-80x12`. Recaptured (56) — every other cell: `bug-1…5` (7: report, plan, fix ×2, verify ×2, ship); `fold-collapsed-100x15`, `-120x14`, `fold-drop-compact-120x21`, `-cut-120x40`, `fold-none-120x400`, `fold-scrolls-120x8`; `req-1-spec-gate-max-80/100/120`, `-open-120`; `req-2-architect-gate-max-80/100/120`, `-open-120`, `req-2-cleared-max-80/120`; `req-3-cleared-boundary-max-120`, `req-3-implement-gate-max-80/100/120`, `-120-compactfirst/-desktop/-nogit/-nostory/-working`, `-open-120`, `req-3-implement-home-80`, `req-3-in-progress-max-80/120`; `req-4-review-gate-max-80/100/120`, `-open-120`, `req-4-review-picked-max-80/120`; `req-5-not-reached-max-120`, `-open-120`, `req-5-ship-gate-max-80/100/120`, `-120-desktop/-nostory`, `-open-80/120`; `task-plan-gate-max-80/120`, `-open-120`, `task-ship-gate-max-80/120`. Each page kind's diff was read before capture.

## Design as built

| Planned → built | Decided at | Why |
|---|---|---|
| T2 navigator alone → merged into T3 | TASK-001 | the test kit runs a Client only when the band draws it |
| details 66 wide at 120 → 64 | TASK-003 | the width formula takes the two gaps |
| desktop columns → desktop stacks | TASK-003 | Client posts on desktop are unproven |
| aside test untouched → drawn at 180 | TASK-003 | keeps its details 118 wide (owner approved) |
| inline layout condition → `paneLayout()` | m4 | the fault fallback had no test |
| — → `hooks/fit.ts` | m10 | one window loop for navigator and chips |
| tab form, `view.home`, chip highlight → removed | m6, m14 | nothing draws them |
| highlight by row → by REQ id / phase n | m1, m2 | reorders and two keys in a frame |

## Story

**Say it to your lead.** "The flightdeck now shows REQs, phases and the details side by side, and stacks them on narrow screens, so no phase result gets cut off. Every test and golden passes, and each golden that changed was reviewed and listed in the record. What's left is a two-minute live check of the arrow keys and one small call on short terminals."

**What to watch.** On a short terminal in the stacked pane, the REQ and phase lists push the gate options below the fold, because the fold does not count them (m12, the stacked branch of `register.tsx`). Click-to-focus and the fallback after a navigator fault are proven only by the owner's live check.

## Decisions

- ADR-006 accepted — the REQ and phase lists are a Client navigator; details stay on the mapper path
- Plan gate: escalated from /task to /proceed (no layout component in the locked catalog)
- Architect gate: AC2 amended — details reached by click, or Escape then Tab
- Implement: T2 merged into T3; aside.test edited (both the owner's choice)
- Review: three fix rounds on the owner's `fix all`; M1, m9, m12 carried to the ship gate

## Verification

- Verdict: clean after round 4 — 0C open; 16 findings fixed; M1 (vault-stale), m9, m12 carried as decisions
- Tests: mod 569 (was 527), `navigator.test.tsx` new; hooks 135; 71 goldens byte-identical; buttons 3/3
- `verify:` lint ✓ · adapters-in-sync ✓; tsc only an older `parity.test.tsx` error
- UI: no web frontend; the owner's live check covers click-to-focus and the fault fallback

## Knowledge

- Lessons: [[knowledge/lessons#^L-REQ-005-1|L-REQ-005-1]], [[knowledge/lessons#^L-REQ-005-2|L-REQ-005-2]], [[knowledge/lessons#^L-REQ-005-3|L-REQ-005-3]], [[knowledge/lessons#^L-REQ-005-4|L-REQ-005-4]]
- Gotchas: [[knowledge/gotchas#^g26|G26]], [[knowledge/gotchas#^g27|G27]], [[knowledge/gotchas#^g28|G28]]; G17 and G19 updated (M1)
- Components: [[knowledge/components/flightdeck-renderer]]
- Candidates: 29 considered — 12 promoted into 4 lessons, 8 to gotchas, 9 discarded

## Follow-ups

- m12 — count the stacked lists in the fold, or say the cockpit scrolls past them — owner
- m9 — `+n more` / `history · n` in the wide column do nothing on a click — owner
- Shared test helpers across the mod's tests (QUAL-005 leftover) — unassigned
- Owner's live check (keys, focus, fault fallback, desktop posts) — owner

## Trail

- 1 plan (task) · 1 round (escalate · typed) · 0 agents
- 2 architect · 1 round (approve · typed) · 2 agents · 22m
- 3 implement · 1 round (approve · typed) · 9 agents · 4h49m
- 4 review · 4 rounds (fix all · typed → fix all · typed → fix all · typed → approve · typed) · 20 agents · 23h19m
- 5 ship · 1 round (approve · via pane) · asks: debrief "lead · what changed, why, and what to watch" · 0 agents

| ID | Severity | Decision | Reason |
|---|---|---|---|
| M1 | major | fix | vault-stale — G17/G19 updated at the ship gate |
| m12, m9 | minor | defer | the owner's decisions |
| m1–m8, m10, m11, m13, m14 | minor | fix | — |
| t1–t4 | trivial | fix | — |
| t5, t6 | trivial | fix | applied in the wrap-up docs pass |

## Later

_Append-only._
