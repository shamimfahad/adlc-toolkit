# REQ-003 — A2UI contract: lock the catalog, add `adlc.mjs ui`

> **File:** `specs/2026-11/sf/REQ-003-a2ui-contract.md` — the record beside the working set. Edited afterwards only by wrapup 7c, the ship approve, `merged`, and `## Later`.

| Field | Value |
|---|---|
| Status | ready-to-merge |
| Path kind | /proceed |
| Opened → merged | 2026-11-25 → — |
| Branch · PR | `feat/debrief-in-the-gate` · — |
| Commits | not yet committed (owner commits; 10 drafted) |
| Review rounds | 3 (+ a t8 fix approved without re-review) |
| Cost | — |
| Source | `docs/plans/plan-v1.17-a2ui.md` tranche 1.17.0 |

## Goal

_(stand-in, replaced at 7c)_ The catalog was locked as v1 and a zero-dependency `adlc.mjs ui` shipped: `validate` checks the catalog and surfaces, `aside` writes the model's checked note only at an open, attended gate, and `stats` counts the notes.

## Acceptance criteria

- [x] AC1 — catalog locked; A2UI v1.0 conformance probe passes
- [x] AC2 — catalog checks, incl. A2UI's 14 allowed `$ref` names
- [x] AC3 — surfaces folded from messages; one fixture per rule
- [x] AC4 — hook-only components refused on `aside:*`
- [x] AC5 — 12 components / 4096 bytes budget
- [x] AC6 — Callout needs a FileLink
- [x] AC7 — one folded `createSurface` snapshot, replaced whole
- [x] AC8 — attendance, containment and rule refusals; nothing written
- [x] AC9 — `asides.jsonl` + `ui stats`
- [x] AC10 — Node built-ins only; usage lists the verbs
- [x] AC11 — 118 tests; docs written

## What changed

One script, `scripts/adlc-ui.mjs`, sits beside `vault-gen.mjs` and is dispatched from `adlc.mjs` like `trail`. It reads the catalog for ownership and budgets. Three aside rules are fixed in code. No hook, mod or skill changed, and adapters are untouched.

| Area | Files / modules | Kind |
|---|---|---|
| `core/ui/` | `adlc-catalog.v1.json` | new |
| `scripts/` | `adlc-ui.mjs` (new), `adlc.mjs` (`ui` case, usage), `vault-gen.mjs` (comment) | new / changed |
| `tests/hooks/` | `adlc-ui-{validate,aside,cli}.test.mjs`, `work-id-parity.test.mjs`, `fixtures/a2ui/` | new |
| docs | `core/GATE-PROTOCOL.md` *The aside*, `core/VAULT-LAYOUT.md`, `CHANGELOG.md`, `README.md`, `core/manifest.json` comment | updated |

## Design as built

```mermaid
flowchart LR
  CLI[adlc.mjs ui] --> UI[adlc-ui.mjs]
  UI -->|ownership, budgets| CAT[(catalog v1)]
  UI -->|gate, autopilot, sprint| V[(marker, state, sprints)]
  UI -->|writes| A[(ui/aside.json + log)]
```

| Planned → built | Decided at | Why |
|---|---|---|
| `aside --catalog` for tests → only `validate` takes `--catalog` | M1 | the model runs `aside`; a rule-choosing flag made the check optional |
| every rule from the catalog → ownership/budgets from the catalog; 3 aside rules in code | m4 | honest split; the mod must mirror them |
| `--req` by name → confined by real path to live folders; id from the real folder | m1, m10, t4 | writes outside the vault, into archives, via aliases |
| fixtures in the probe folder → `tests/hooks/fixtures/a2ui/` | M2 | the suite must run on a clean clone |
| — → work-id parity test | m5 | four copies of the pattern |
| path rule → also any `%`, control/format chars, padded `..` | t1, t5 | refuse a class, not spellings |

## Story

_(filled at step 7c from the ship story)_

## Decisions

- ADR-004 accepted — a hand-written zero-dependency checker; ajv is only a conformance probe
- Spec gate: aside counts go in a new `ui stats`, with no hook touched
- Post-spec revision: sprint runs are detected from the registries (incl. the main checkout); an aside needs an open marker
- Owner: work on the current checkout and commit later; no auto-commits
- Review: fix all ×2, then fix t8 and approve; t2 and t9 accepted; m8 handled at wrapup

## Verification

- Verdict: **PASS** after 3 rounds: round 1 found 0C/2M/9m/3t; all actioned findings were fixed
- Tests added: adlc-ui-validate, adlc-ui-aside, adlc-ui-cli, work-id-parity (43 → 118 in the suite)
- `verify:` lint ✓ · tests ✓ 118/118 · adapters-in-sync ✗ only on the owner's pre-REQ uncommitted adapter files
- UI: not reviewed (no frontend)

## Knowledge

- Lessons: [[knowledge/lessons#^L-REQ-003-1|L-REQ-003-1]] … [[knowledge/lessons#^L-REQ-003-7|L-REQ-003-7]]
- Gotchas: [[knowledge/gotchas#^g12|G12]], [[knowledge/gotchas#^g13|G13]], [[knowledge/gotchas#^g14|G14]], [[knowledge/gotchas#^g15|G15]]
- Components: [[knowledge/components/adlc-ui]] · ADR: [[architecture/adr-004-zero-dep-a2ui-checker|ADR-004]]
- Candidates: 22 → 7 lessons, 4 gotchas, 2 discarded

## Follow-ups

- mod 0.13.0: render asides; re-check at draw time, mirroring the 3 code rules; read `adlc_ownership.hook`; draw a note only beside its stamped gate — unassigned
- Live P15/P16 checks (`docs/plans/probes/RUNBOOK-a2ui.md`) — owner
- L-REQ-003-5 is detectable by grep; no sensor yet

## Trail

- 1 spec · 2 rounds (approve · typed → revise · typed) · 1 agent — "post-approval spec revision from exploration"
- 2 architect · 1 round (approve · typed) · asks: predict "skip" · 4 agents
- 3 implement · 1 round (approve · typed) · 10 agents
- 4 review · 4 rounds (fix all · typed → fix all · typed → fix t8 · typed → approve · typed) · 20 agents — "fix t8 and approve"

| ID | Severity | Decision | Reason |
|---|---|---|---|
| M1, M2 | major | fix | — |
| m1–m7, m9, m10 | minor | fix | — |
| m8 | minor | defer | vault wording, handled at wrapup |
| t1, t3–t8 | trivial | fix | — |
| t2 | trivial | accept | the note is stamped with its gate |
| t9 | trivial | accept | strict path rule is the chosen trade-off |

## Later

_Append-only._
