# REQ-004 — flightdeck draws through the A2UI catalog (mod 0.12.0)

> **File:** `specs/2026-12/sf/REQ-004-a2ui-renderer.md` — the record beside the working set. Edited afterwards only by wrapup 7c, the ship approve, `merged`, and `## Later`.

| Field | Value |
|---|---|
| Status | ready-to-merge |
| Path kind | /proceed |
| Opened → merged | 2026-12-10 → — |
| Branch · PR | `feat/debrief-in-the-gate` · — |
| Commits | not yet committed (owner commits; 4 drafted) |
| Review rounds | 4 |
| Cost | — |
| Source | `docs/plans/plan-v1.17-a2ui.md` (mod renderer, renumbered 0.12.0) |

## Goal

The flightdeck drew its band and gate pages through the A2UI catalog, exactly as 0.11.0 did, and finally showed Claude's note under the evidence. Claude's note could not answer a gate: it was mapped with the file-link closure only, so no press inside it could send a reply.

## Acceptance criteria

- [x] AC1 — pure processor, prototype-free, one test per message kind and error
- [x] AC2 — 19 adapters, each with a test; each removal fails the suite
- [x] AC3 — actions are data; GateOption, needsArg, FileLink and ContextMeter press as 0.11.0
- [x] AC4 — surfaces built in memory; only the aside read from disk (M1 open)
- [x] AC5 — 67 golden trees from 0.11.0 byte-identical
- [x] AC6 — band state per plan v1.17 §3, every precedence pair tested
- [x] AC7 — aside read safely, drawn only at its stamped gate
- [x] AC8 — every refusal tested; deleting each check fails a test
- [x] AC9 — note below the evidence, above the options, under `Claude's note` (m11 open)
- [x] AC10 — mod 202 → 466, hooks 118 → 125
- [x] AC11 — 0.12.0; README, CHANGELOG, plans v1.16 and v1.17
- [x] AC13 — rescans never stop (refused timer, throwing or rejecting clock)
- [ ] AC12 — live check — not run (owner not present)

## What changed

The mod's band, chips, tabs, phase evidence and gate card are now built as A2UI surfaces, folded by a pure processor and drawn by a mapper with one adapter per catalog component; closures live in the mapper's ctx (ADR-005). Claude's note is read on rescan, re-checked by pure rules that mirror `adlc-ui.mjs`, and mapped with `ref` only. No skill, hook or `adlc-ui.mjs` changed.

| Area | Files / modules | Kind |
|---|---|---|
| mod `hooks/` | `a2ui.ts`, `surfaces.ts`, `mapper.tsx`, `aside.ts`, `theme.ts` (new); `register.tsx`, `model.ts`, `evidence.ts`, `types/index.d.ts` | new / changed |
| mod `tests/` | `golden/` (67 trees, capture, buttons), `parity`, `a2ui`, `mapper`, `aside`, `band` (new); `flightdeck`, `evidence` | new / changed |
| `tests/hooks/` | `flightdeck-{aside-parity,a2ui-parity,buttons,catalog}.test.mjs` | new |
| docs | mod README, `plugin.json` 0.12.0, `CHANGELOG.md`, plans v1.16 and v1.17 | updated |

## Design as built

```mermaid
flowchart LR
  M[model + evidence] --> B[surfaces.ts]
  B --> P[a2ui.ts apply]
  P --> X[mapper.tsx]
  R[register.tsx ctx] --> X
  F[(ui/aside.json)] --> A[aside.ts] --> B
```

| Planned → built | Decided at | Why |
|---|---|---|
| goldens as `.json` → `.ts` modules + capture check | TASK-001 | the test kit imports modules only |
| — → `buttons.json` press coverage | TASK-002 | every pressable control pressed |
| queueScan rearm → 5 s lost-queue rule, then pure `scanQueue` | TASK-005, m6 | `after()` can't report a refusal |
| — → resume via `$.command.run` | TASK-006b | a plugin can't submit `/…` |
| note drawn whole → 8-row caps | TASK-009, m4 | owner: cap here |
| mapper imports builder → `theme.ts` leaf | m7 | one-way layering |
| — → catalog check over every built surface, failing under CI | m9, m15, t5 | the contract stays checked |
| note root `aside-root` → `root` | FIX-2 | the checker needs `root` |

## Story

"The flightdeck now draws everything through the A2UI catalog, and the 67 pages we captured from 0.11.0 are byte-identical." "Claude's note finally shows at the gate, and it can't answer one: it only gets the file-link closure, and a test forges a note with an option in it to prove no reply button appears." "What's left is a CLI follow-up so a note the mod would refuse is refused at write time, two small layout calls, and the live check."

To watch: the note can be lost silently — the CLI accepts a backtick path or an `@call` in text that the mod refuses, so Claude is told it was written and nothing draws ([[knowledge/lessons#^L-REQ-004-9|L-REQ-004-9]]); a CLI follow-up. The note shows only at max height (m11). The live check is still owed.

## Decisions

- ADR-005 accepted — builder → processor → mapper; actions as data, closures in ctx
- Spec: mod 0.12.0, plans v1.16/v1.17 updated (live cards becomes 0.13.0); fix the reply-lock test here
- Architect: parity now (FileLink keeps no viewed mark); `/task` fixtures in parity; no toolkit bump; queueScan fixed here; CLI backtick hole a follow-up
- Implement: goldens copied by the build; 5 s lost-queue rule; resume fixed here; diagram capped; approve, fix warnings
- Review: fix all ×3 (note root keeps `root`), then approve

## Verification

- Verdict: **PASS** after 4 rounds; round 1 found 1C/1M/13m/2t; all actionable findings fixed and re-proven by mutation
- Tests added: parity, a2ui, mapper, aside, band (mod); four `tests/hooks/flightdeck-*` (mod 202 → 466, hooks 118 → 125)
- `verify:` mod 466/466 · goldens 67 byte-identical · buttons 3/3 · hooks 125/125 (catalog sweep 171 messages, 0 problems) · validate 31 warnings (as 0.11.0) · adapters-in-sync ✗ on the uncommitted tree only (G12)
- UI: not reviewed (no frontend declared)

## Knowledge

- Lessons: [[knowledge/lessons#^L-REQ-004-1|L-REQ-004-1]] … [[knowledge/lessons#^L-REQ-004-9|L-REQ-004-9]]
- Gotchas: [[knowledge/gotchas#^g16|G16]]–[[knowledge/gotchas#^g22|G22]]
- Components: [[knowledge/components/flightdeck-renderer]] (filled), [[knowledge/components/adlc-ui]] (updated) · ADR: [[architecture/adr-005-mod-a2ui-mapper|ADR-005]]
- Candidates: 57 → 9 lessons, 7 gotchas, 13 discarded

## Follow-ups

- M1 — amend ADR-005 to name the `ctx.chrome` top/open slots, or move them into data — owner
- m8 parity test placement · m11 note at open height · m12 Node minimum for the hooks suite — owner
- CLI (`adlc-ui.mjs`): whole-number `line` check; fold turning a list into an object; backtick paths (ADV-001); `@call` in text values; FileLink viewed mark
- 1.17.1 skill prose for asides; `core/GATE-PROTOCOL.md:110` still says no renderer draws the note
- Live AC12 / P15–P16 (`docs/plans/probes/RUNBOOK-a2ui.md`) — owner

## Trail

- 1 spec · 1 round (approve · via pane) · 0 agents
- 2 architect · 1 round (approve · via pane) · asks: predict "skip" · 2 agents · 31m
- 3 implement · 1 round (approve, fix warnings · viewed 0/297 · via pane) · 10 agents · 4h · 3 compactions
- 4 review · 4 rounds (fix all · viewed 0/297 · via pane → fix all · viewed 0/304 · via pane → fix all · viewed 0/303 · via pane · 1 compaction → approve · viewed 0/303 · via pane) · 16 agents · 5h24m
- 5 ship · 1 round (approve · via pane) · asks: summary "skip" · debrief "me · can Claude's note answer a gate" · 0 agents

| ID | Severity | Decision | Reason |
|---|---|---|---|
| C1, m1–m7, m9, m10, m13, m15–m18 | critical/minor | fix | — |
| t1–t3, t5, t6 | trivial | fix | — |
| t4 | trivial | accept | asserted anchors |
| M1, m8, m11, m12 | major/minor | defer | owner call, open |
| m14 | minor | defer | filled at wrapup |

## Later

_Append-only._
