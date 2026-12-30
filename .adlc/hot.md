# Hot Log

Append-only chronological log of significant events. One line per entry. Newest at the top.

**Committed and shared.** Only ever add entries — never rewrite or reorder old ones. Git is configured (`merge=union` via `.adlc/.gitattributes`) so that when two branches both add entries, it keeps both instead of raising a conflict — the team keeps one shared history with no merge pain. Only ever *append*; never rewrite or reorder existing lines (that defeats the union merge).

Grep-friendly format: `## [YYYY-MM-DD] kind | description` with optional metadata after.

```
## [2026-05-13] req-merged | REQ-042 added Firestore composite indexes for query path
## [2026-05-13] lesson | L-REQ-012-1 — declare composite indexes before deploy
## [2026-05-12] adr-accepted | ADR-003 chose direct SignalR client over BFF translation
## [2026-05-12] gotcha | G05 noted — Login.aspx URL-substring branching
```

## Entries

<!-- Newest entries below this line, newest first. Each entry is a level-2 heading. -->

## [2026-12-10] architect-gate-cleared | REQ-004-a2ui-renderer
## [2026-12-10] adr-accepted | ADR-005 the mod draws through its own A2UI mapper, proven by golden trees

## [2026-12-10] work-path-set | REQ-004-a2ui-renderer | branch at /Users/shamimfahad/code/adlc-toolkit (feat/debrief-in-the-gate, uncommitted tree by owner choice; owner commits)

## [2026-12-10] spec-gate-cleared | REQ-004-a2ui-renderer

## [2026-11-25] req-ready-to-merge | REQ-003-a2ui-contract | catalog locked; adlc.mjs ui validate · aside · stats
## [2026-11-25] lesson | L-REQ-003-1..7 — guardrail CLI flags, value allow-lists, path classes, worktree registries, tracked fixtures, parity tests, prototype-safe maps
## [2026-11-25] gotcha | G12–G15 — adapters sensor on a dirty tree; core docs don't change adapters; usage streams; macOS /var vs /private/var

## [2026-11-25] verify-gate-cleared | REQ-003-a2ui-contract | findings: C0/M2/m10 (all actioned fixed; t2, t9 accepted; m8 → wrapup)

## [2026-11-25] implement-gate-cleared | REQ-003-a2ui-contract

## [2026-11-25] architect-gate-cleared | REQ-003-a2ui-contract
## [2026-11-25] adr-accepted | ADR-004 hand-written A2UI checker; ajv only as a conformance probe

## [2026-11-25] work-path-set | REQ-003-a2ui-contract | branch at /Users/shamimfahad/code/adlc-toolkit (feat/debrief-in-the-gate, uncommitted tree by owner choice; owner commits)

## [2026-11-25] spec-gate-cleared | REQ-003-a2ui-contract

## [2026-11-09] config-templates | updated: architecture-template.md, record-template.md

## [2026-11-09] config-migrate | config.yml, .gitattributes, .gitignore, local.yml already current; index.md regenerated (1477 → 1893 B); rules generated from the two template example sections

## [2026-11-06] init-import | docs/adr-tiered-vault-loading.md → architecture/adr-001-tiered-vault-loading.md
## [2026-11-06] init-import | README.md → context/project-overview.md
## [2026-11-06] init | Vault initialized

## [2026-12-10] implement-gate-cleared | REQ-004-a2ui-renderer
Approve, fix warnings: 10 tasks + resume fix; mod 443/443; 67 goldens identical; hooks 122/122; test-fixture type warnings fixed. Commits drafted for wrap-up.

## [2026-12-11] verify-gate-cleared | REQ-004-a2ui-renderer
Approve after 4 review rounds: all actionable findings fixed and re-proven; mod 466/466; hooks 125/125; 67 goldens identical. M1, m8, m11, m12 open (owner calls); m14 at wrap-up.

## [2026-12-11] req-ready-to-merge | REQ-004-a2ui-renderer | flightdeck 0.12.0 draws band and gate pages through the A2UI catalog, with Claude's note
## [2026-12-11] lesson | L-REQ-004-1 … L-REQ-004-9 — replace with a function; catalog-check every builder; prove tests by mutation; narrow ctx for model surfaces; cap model lists; pure timer queue; defineProperty for untrusted keys; guard command buttons; write checker never looser
## [2026-12-11] gotcha | G16–G22 — mod test kit (no fs/env, stub traps, press/drawn quirks), goldens are 0.11.0's, no typecheck in plugin test, no slash command via prompt.submit, build --help rebuilds
## [2026-12-11] component | flightdeck-renderer — filled; adlc-ui updated

## [2026-12-11] ship-gate-cleared | REQ-004-a2ui-renderer

## [2026-12-12] work-path-set | BUG-001-flightdeck-worktree-reqs | branch at /Users/shamimfahad/code/adlc-toolkit (bugfix/BUG-001-flightdeck-worktree-reqs, off feat/debrief-in-the-gate)

## [2026-12-24] config-templates | updated: config-template.yml, merge-checklist-template.md, pr-template.md, record-template.md

## [2026-12-24] config-migrate | added: autonomy.summary (commented, as the template ships it)

## [2026-12-24] config-migrate | gitattributes: +plan/risk-register.md, plan/gap-register.md, plan/challenge-log.md

## [2026-12-27] req-shipped | BUG-001-flightdeck-worktree-reqs | the flightdeck reads worktree-mode REQ folders from their own worktree (mod 0.12.3)

## [2026-12-28] task-escalated-to-proceed | REQ-005-flightdeck-vertical-pane | needs a catalog-or-ADR-005 decision; ~6+ files; pane goldens recaptured

## [2026-12-28] work-path-set | REQ-005-flightdeck-vertical-pane | branch at /Users/shamimfahad/code/adlc-toolkit (from feat/debrief-in-the-gate)

## [2026-12-28] architect-gate-cleared | REQ-005-flightdeck-vertical-pane | ADR-006 accepted, AC2 amended

## [2026-12-28] implement-gate-cleared | REQ-005-flightdeck-vertical-pane | 6 tasks, mod 562/562, 71 goldens

## [2026-12-29] verify-gate-cleared | REQ-005-flightdeck-vertical-pane | findings: C0/M1/m2 (4 review rounds, 16 fixed)

## [2026-12-29] lesson | L-REQ-005-1 — a Client's local state is keyed by identity and never set during a draw
## [2026-12-29] lesson | L-REQ-005-2 — a form the layout stops drawing is deleted whole, with its state and docs
## [2026-12-29] lesson | L-REQ-005-3 — a fault-flag fallback is a pure function with a table test
## [2026-12-29] lesson | L-REQ-005-4 — narrowing the page is checked against what the goldens stop drawing
## [2026-12-29] gotcha | G26 — a mod Client in the test kit: drawn only by the mod, posts unseen by tests
## [2026-12-29] gotcha | G27 — Client props past 100,000 characters drop the whole band
## [2026-12-29] gotcha | G28 — capture.mjs never removes a golden whose cell was renamed

## [2026-12-29] req-shipped | REQ-005-flightdeck-vertical-pane | the flightdeck cockpit in three columns — REQs, phases, details (mod 0.13.0)

## [2026-12-30] task-plan-cleared | REQ-006-flightdeck-idle-band
## [2026-12-30] work-path-set | REQ-006-flightdeck-idle-band | branch (feat/REQ-005-flightdeck-vertical-pane, per the user)
## [2026-12-30] lesson | L-REQ-006-1 — a new surface builder needs a parity cell in the same change
## [2026-12-30] gotcha | G17 — a versioned live atom stub is the safe exception

## [2026-12-30] req-shipped | REQ-006-flightdeck-idle-band | the flightdeck idle band row: ✈ flightdeck · nothing in flight (mod 0.13.0)
