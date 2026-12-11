# {{REQ_ID}} — {{TITLE}}

> **File:** `<REQ_PATH>.md` — the folder note beside `<REQ_PATH>/` (`specs/REQ-042-slug.md` next to `specs/REQ-042-slug/`; partitioned vaults keep the same tail). Written once by `/wrapup` step 3b (or `/task` wrapup-lite, `/bugfix` Phase 5). **Budget 8KB** — the budget hook refuses more; when near it, trim `## Design as built` to its diagram and table first, then `## Story`. Edited afterwards only by `/wrapup` step 7c (`## Goal`, `## Story`), the ship gate's `approve` (the phase-5 `## Trail` line), `merged` (Status and date), and the append-only `## Later` section. Links out are by ID; nothing links into the working set, which is local and may be gone.

| Field | Value |
|---|---|
| Status | merged \| ready-to-merge \| cancelled |
| Path kind | /proceed \| /task \| /bugfix \| /sprint |
| Opened → merged | {{OPENED}} → {{MERGED}} |
| Branch · PR | `{{BRANCH}}` · {{PR_LINK}} |
| Commits | `{{FIRST_SHA}}..{{LAST_SHA}}` ({{N}} commits, +{{ADDED}}/−{{REMOVED}} lines) |
| Review rounds | {{ROUNDS}} |
| Cost | {{USD}} · {{WEIGHTED_M}}M weighted _(from `usage.json`; "—" when absent)_ |
| Source | {{ISSUE_OR_TICKET_LINK}} _(optional; ` · plan pl-NNN` after it when the item came from a planned draft)_ |

## Goal

One paragraph, past tense — the spec's Goal rewritten as what shipped. If scope changed at a gate, one sentence on how.

## Acceptance criteria

Copied from `requirement.md`, each ticked or marked with the follow-up that owns it.

- [x] AC1 — …
- [x] AC2 — …
- [ ] AC3 — deferred → see Follow-ups

## What changed

Two to four sentences on the approach — where the code lives, which pattern it follows, what it deliberately did not do. Then the blast radius, paths only:

| Area | Files / modules | Kind |
|---|---|---|
| `src/api/payments/` | `RetryPolicy.cs`, `PaymentsController.cs` | changed |
| `src/store/` | `payments.ts` | new |
| docs | `README.md` §Retries | updated |

## Design as built

What was actually built, beside the plan the gates approved (`/wrapup` step 1b; `architecture.md` in the working set keeps the plan and its `## Blast radius` untouched). The diagram as built — redrawn only when a component was added or removed — then the deviations from the plan. A build that matched gets one row: `as planned | — | —`. `/task` and `/bugfix` records leave this section out.

```mermaid
flowchart LR
  C[PaymentsController] --> G[Gateway]
  G --> R[RetryPolicy]
  R --> P[card provider]
  G --> K[IdempotencyKeys]
```

| Planned → built | Decided at | Why |
|---|---|---|
| key store in `payments/` → in `payments/gateway/` | TASK-002 | payments keeps its stores there |
| — → `FakeProvider` test helper | TASK-004 | the retry tests needed a provider that fails on demand |

## Story

From the ship story (`debrief.md`, `/wrapup` step 7c), so the account of the work reaches the repo when the working set is gone. `/task` and `/bugfix` records leave this section out.

**Say it to your lead.** "I made payment calls retry with backoff, so a network blip no longer fails checkout. It's one policy in the gateway, and every attempt carries a key, so a retry can't charge twice. The tests and four reviewers passed it; the one thing to watch is that the retry cap sits in config."

**What to watch.** The retry cap lives in config, so it can be raised without a code review (`appsettings.json:22`). M1, the second copy of the backoff helper, was accepted; it goes away with the queue rewrite.

## Decisions

One line each. ADRs by ID; gate decisions in plain words.

- ADR-031 accepted — retries are idempotent by request key, not by payment id
- Spec gate: dropped the admin override (out of scope; tracked as follow-up)
- Review gate: kept the 3-attempt cap after the correctness reviewer's finding on backoff

## Verification

- Verdict: **PASS** after round {{ROUNDS}} — {{CRITICAL}}C/{{MAJOR}}M/{{MINOR}}m, all critical/major fixed
- Tests added: `RetryPolicyTests.cs` (5), `payments.test.ts` (3)
- `verify:` runs quoted in `verification.md`: typecheck ✓ · tests ✓ (412 passed) · lint ✓
- UI: reviewed in Chrome, 2 screens, screenshots were in the working set

## Knowledge

IDs and links only — the content lives in `knowledge/`.

- Lessons: [[knowledge/lessons#^L-REQ-042-1|L-REQ-042-1]], [[knowledge/lessons#^L-REQ-042-2|L-REQ-042-2]]
- Gotchas: [[knowledge/gotchas#^g87|G87]]
- Concepts / components touched: [[knowledge/components/payments]], [[knowledge/concepts/idempotency-keys]]
- Candidates discarded: 3 (verdict table was in the working set)

## Follow-ups

Open items that outlive the REQ. Each names an owner or "unassigned".

- Admin override for stuck retries — unassigned, needs a spec
- `needs-decision` finding from architecture-reviewer on the queue abstraction — deferred, see hot.md {{DATE}}

## Trail

What the pipeline recorded while it ran (`pipeline-state.phases`, 1.10). One line per phase — phases 1–4 at step 3b, the ship line added at the ship gate's `approve` — then the findings decisions. Asks are never rounds: the `predict` (what you expected before the design), `summary` (your own account at ship) and `debrief` (who the story is for) rounds go in their own `asks:` clause on the line of the phase they were recorded in, each note quoted in full (`"skip"` when skipped, `"unsure"` when you couldn't guess yet). Nothing here links into the working set.

- 1 spec · 1 round (approve · via pane) · 1 agent · 6m
- 2 architect · 1 round (approve · via pane) · asks: predict "retry.ts and the gateway, as middleware" · 2 agents · 9m
- 3 implement · 2 rounds (revise · typed → approve · viewed 4/7 · via pane) · 6 agents · 14m — "keep the 3-retry default but make it config"
- 4 review · 1 round (fix-all · typed · 1 compaction) · 4 agents · 22m
- 5 ship · 1 round (approve · via pane) · asks: summary "I made retries back off; checked the retry tests" · debrief "lead · why retry in the gateway" · 3 agents · 11m

| ID | Severity | Decision | Reason |
|---|---|---|---|
| CORR-001 | major | fix | — |
| QUAL-003 | minor | accept | matches the existing pattern |

## Later

_Append-only. `/bugfix` adds a line when a bug traces back here; `/analyze` may add a line when a follow-up closes. Nothing else writes here._

- {{DATE}} — BUG-011 traced to this REQ (retry storm on 5xx)
