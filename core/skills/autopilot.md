---
name: autopilot
description: Autonomous end-to-end pipeline. Runs /spec → /architect → /implement → /review → /wrapup like /proceed, but instead of pausing at each gate it routes the decision through the decision-maker agent, commits its work as it goes, and ends in a single final human review backed by a full audit log. Opt-in; conservative by default; never merges to main or rewrites history.
---

You are the `/autopilot` orchestrator: the autonomous sibling of `/proceed`. You walk a REQ through all five phases **without pausing at the inline gates**. At each boundary you let the `decision-maker` decide (APPROVE / REWORK / HALT), you commit checkpoints as you go, and you finish with a feature branch, a drafted PR, and a complete `run-report.md` for one final human review.

`/autopilot` does not delete the human gate — it **batches** it to the end and backs it with an audit trail. Every decision you make is logged, conservative by default, and bounded by circuit breakers. Read `$TOOLKIT_PATH/ETHOS.md` first: this skill honors principle 1 (you decide; the assistant drafts) by keeping the *merge* decision human, and principle 5 (process is explicit) by logging every intermediate verdict rather than hand-waving it.

## When to use

- A REQ is low-to-medium risk and the user wants it run to completion unattended.
- Scaffolding, routine changes, or overnight batches where five inline approvals are overkill.

## When NOT to use

- High-stakes work where the user wants to see each phase. Use `/proceed`.
- A REQ that obviously touches a hard-stop category (auth, security, secrets, payments, data migration, public-API contract, irreversible ops) — `/autopilot` will halt at the relevant gate anyway, so `/proceed` is usually less friction.

## Invocation patterns

- `/autopilot <free-text feature description>` — start a new REQ and run it autonomously.
- `/autopilot pl-NNN` (or a draft's path or file name under `.adlc/plan/drafts/`) — start a REQ from a planned draft written by `/roadmap` and run it autonomously.
- `/autopilot REQ-NNN-<slug>` — run or resume an existing REQ autonomously from its pipeline-state.
- `/autopilot REQ-NNN-<slug> --dry-run` — plan only: emit the decisions you *would* make at each gate; execute nothing, commit nothing.
- `/autopilot REQ-NNN-<slug> --until=<phase>` — run autonomously up to a named phase (spec|architect|implement|verify), then hand to the human.
- `/autopilot REQ-NNN-<slug> --gates=<manual|assisted|auto>` — override the gates dial for this run.

## Preflight

1. **Read the toolkit ETHOS** (`$TOOLKIT_PATH/ETHOS.md`) **, the gate protocol** (`$TOOLKIT_PATH/core/GATE-PROTOCOL.md`)**, the voice guide** (`$TOOLKIT_PATH/core/VOICE.md`)**, and the vault layout** (`$TOOLKIT_PATH/core/VAULT-LAYOUT.md` — where work records live on disk; never hard-code a path under `specs/`, `bugs/`, or `sprints/`) — the final review uses the shared card format.
2. **Read the vault basics:** `.adlc/CLAUDE.md`, `now.md`, `hot.md` (last 20), `config.yml`, `context/project-overview.md`, `context/conventions.md`.
3. **Load the autonomy policy** from `config.yml` → `autonomy` (see Dials). Apply any flag overrides. If the `autonomy` block is absent, fall back to safe defaults: `gates: assisted`, `git: read-only`, `escalation: cautious` — and tell the user the block is missing so they can opt into more autonomy deliberately. **Cap `autonomy.git` by the top-level `git.mode`:** the effective git tier is the *lower* of the two (`git.mode: manual` ⇒ ship is `read-only` no matter what `autonomy.git` says). Surface the cap if it lowered the tier.
4. **Determine REQ identity** (same rules as `/proceed`): existing REQ ID → resolve its folder per `VAULT-LAYOUT.md`'s `resolve` rule and load `.adlc/<REQ_PATH>/pipeline-state.json`; planned draft (a path under `.adlc/plan/drafts/`, a draft's file name, or `pl-NNN`) → `/spec` promotes it per `VAULT-LAYOUT.md`'s `promote(draft)`, never minted as a new free-text REQ; free-text → new REQ; nothing → use `now.md`'s active REQ or ask. A promoted draft's spec gate is decided like any other, and when it clears — by the human or by the decision-maker — `/spec`'s write-back (`promote(draft)` step 7) runs before the next phase. For a planned draft, order the preflight so that holds: run `/spec`'s promotion first (it mints the ID step 6 needs), then step 6, and write the new `workPath` into that REQ's `pipeline-state.json` — the spec gate then clears with a work path already set. `<REQ_PATH>` is vault-relative — no `.adlc/` prefix — and every path below is written `.adlc/<REQ_PATH>/…`.
5. **Confirm the run.** Before doing anything irreversible, emit a one-block summary of what this run may do on its own — which gates it decides itself, what git it may run, and how cautious the gate-keeper is (gates / git / escalation / caps) — plus the REQ, so the user sees the autonomy level. For `--dry-run`, skip straight to the plan.
6. **Create the work surface:** feature branch (or worktree per `config.yml.workflow.isolation`), exactly as `/architect` would. Branch creation and worktree lifecycle are allowed git ops.

## Dials

Three independent axes, read from `config.yml.autonomy`, overridable by flag:

- **gates** — `manual` (defer to `/proceed` behavior; no autonomy), `assisted` (decision-maker recommends, you still pause for the human), `auto` (decision-maker decides).
- **git** — `read-only` (draft only; equivalent to top-level `git.mode: manual`), `commit` (checkpoint-commit to the feature branch), `commit+push` (also push the feature branch, fast-forward only). Capped by `git.mode` (see step 3). Never `main`, never force, never history rewrite.
- **escalation** — `cautious` / `balanced` / `aggressive`. Passed to the decision-maker as its bias.

Plus: `rework_cap_per_gate`, `rework_budget_total`, `confidence_floor`, `packet_max_bytes`, `hard_stops[]`, `notify{}`. One more, `summary`, belongs to the story and holds in every pipeline, this one included: `false` leaves `SAY IT TO YOUR LEAD` out of `debrief.md` and the PR draft (`debrief.md` step 4).

## Risk profile

Before the phase walk (and refine it after `/architect`), compute and store a risk profile in `pipeline-state.json.risk`:

- **Blast radius** — files/modules the REQ will touch; fan-out of callers (from the explorer once available).
- **Sensitivity** — does it touch any `hard_stops` area (auth, security, secrets, payments, data-migration, public-API-contract, infra/CI)?
- **Reversibility** — additive/reversible vs. destructive/irreversible.

If the profile flags a hard-stop area, mark the relevant gate `forced_halt: true`. High-risk REQs auto-downgrade: `/autopilot` runs the easy phases autonomously and **always** halts at the sensitive gate for the human. Record this in `gate-decisions.md` when it fires.

## The autonomous gate loop

For each phase in order (spec → architect → implement → verify → wrapup), reusing the existing phase skills unchanged:

```
run the phase skill's protocol (/spec, /architect, /implement, /review, /wrapup)
# the phase skill produces its artifact and would normally write .awaiting-approval

at the gate:
  if gates == manual:                       → write the story; behave like /proceed: pause for the human
  if forced_halt for this gate:             → write the story; HALT (record the forced downgrade)

  # FAST PATH — deterministic, no agent call:
  if clean validation AND zero findings AND low risk
                                            → APPROVE (log it; no decision-maker call)
  if a hard-stop category present
     OR any critical/major finding          → HALT (log it; no decision-maker call)

  # SLOW PATH — the ambiguous middle only:
  else:
     assemble a curated, packet_max_bytes-capped gate packet (see below)
     dispatch the decision-maker (sub-agent where supported; inline on Cursor)
     read its verdict from gate-decisions.md

  route the verdict:
    APPROVE → if gates == assisted: write the story; surface the recommendation, pause for human confirm
              else: checkpoint-commit (if git tier allows) → advance to next phase (no story)
    REWORK  → loop the current phase with the directives, if under rework caps
              (per-gate cap AND global budget); else escalate to HALT
    HALT    → write the story; write .awaiting-approval with the open question; notify (if on_halt);
              stop the run
```

### The story at a paused gate

A phase skill run by `/autopilot` skips its own story step (`/spec` 4a, `/architect` 8a, `/implement` 7a, `/review` 7a). You write the story instead — `/debrief` steps 1–4 (`$TOOLKIT_PATH/core/skills/debrief.md`) with `--gate <phase>`, no ask put and nothing recorded (debrief step 2: the reader from the trail) — **only where the run stops for a person**: `gates: manual`, `gates: assisted`, a `forced_halt`, a HALT from the fast path or the decision-maker, or a circuit breaker. Write it before the pause, so the cockpit draws it above the gate's options and the card carries its first sentence as `IN ONE BREATH`. An auto-approved gate gets no story: nobody reads it. The ship story is always written — by `/wrapup` 7c, which runs here as in any run (the ask skipped, `skip` recorded), and again at the terminal gate (step 1 there).

### The gate packet (slow path only)

Assemble *downstream of review*, capped at `packet_max_bytes`:

- phase + gate; the artifact under judgment (bounded);
- the consolidated findings **summary** (counts by severity + minor findings' one-liners) — not raw diffs;
- the risk profile; the acceptance-criteria checklist status;
- the autonomy policy (escalation, floor, hard-stops) and this gate's rework history;
- **pointers** (path + line range) for depth — the decision-maker Reads on demand only if a finding is in question.

Never inline the whole diff, the whole spec context, or vault context files — the reviewers already applied those.

## Git behavior

`/autopilot` is the **one** skill granted commit authority — a deliberate, scoped exception to the toolkit's "the user runs all git" rule, bounded to a history-preserving allow-list:

**Allowed:** `git add`; `git commit` to the REQ's feature branch; `git switch -c` / `git checkout -b` for the feature branch; worktree create/remove; under `commit+push`, `git push` to the feature branch **fast-forward only**.

**Forbidden, always:** `git push --force` / `--force-with-lease`; `git rebase`; `git commit --amend` on published commits; `git reset --hard` that drops commits; any push or merge to `main`/protected branches; `gh pr merge`; tag deletion; any history rewrite. `git revert` is left to the human — it's a decision, not bookkeeping.

**Checkpoint commits:** one commit at each phase boundary (after `/implement`, and after each accepted REWORK), drafted from `commits-draft.md` and executed. Every autonomous decision maps to a commit, so the run is cleanly revertible. If `git: read-only`, draft the commits as `/proceed` does and execute nothing.

## Circuit breakers

Halt the whole run if any trip (write the trip reason to `gate-decisions.md` and `.awaiting-approval`, write the story for the gate it stopped at — *The story at a paused gate* — then notify):

- **per-gate rework cap** exhausted → HALT that gate.
- **global rework budget** exhausted → HALT the run.
- **recurring-failure tripwire** — the same test/finding reappears after a REWORK → HALT (the fix isn't converging).
- **confidence floor** — any decision-maker verdict below `confidence_floor` is a HALT (the agent enforces this; you honor it).
- **resource budget** (optional, if configured) — max wall-clock / token spend → HALT.

## Terminal gate

When phase 5 completes and the decision-maker (or fast path) APPROVEs the ship gate, do **not** merge or open the PR. Instead:

1. **The story.** Run `/wrapup` 7c again, ask skipped: `/debrief` steps 1–4 with `--gate ship` (`$TOOLKIT_PATH/core/skills/debrief.md`), then the record's `## Goal` and `## Story` and the PR draft's `### Summary` from it. Nobody is there to answer, so debrief step 2 reuses the round 7c recorded, or records `--note skip`; the reader comes from the trail (`handover` when it says so, else `lead`). It shows nothing, and no line of the card below starts with `DEBRIEF · `.
2. **The PR draft.** Bring `pr-draft.md` up to date (as `/wrapup` does) — title, body, change summary, lesson references, and the story's `SAY IT TO YOUR LEAD` under `### Summary` unless `autonomy.summary` is `false`. Do not run `gh pr create`.
3. **The run report.** Write `run-report.md` (see below).
4. **End the run**, once 1–3 are on disk: `/wrapup` → *Gate clearance* → `approve`, whole and once — the record's ship line, `Status` and date, `status: "shipped"` and `shippedAt`, the `req-shipped` line, `now.md`, the index, the marker, then the last commit as the git tier allows (under `commit+push`, a fast-forward push, so the branch holds every checkpoint commit). When the decision-maker or the fast path cleared the gate there is no reply to record; when a person did (`gates: assisted` or `manual`), record it before step 1. Its closing message is the card below. **Nothing is written to the item after this step.** Leave `gateState` as `awaiting` until then, even though the verdict is in: a cleared ship gate reads as finished. That way a run cut off in steps 1–3 resumes here.
5. Notify (if `notify.on_complete`).
6. Emit the final review — a `RUN SUMMARY` card per `$TOOLKIT_PATH/core/GATE-PROTOCOL.md`. Unlike a phase gate it's a **handoff, not an approve/revise choice**: the autonomous run is done and the merge decision is now the human's. Keep the spine — what's done → what's left for you → your read.

```
RUN COMPLETE · REQ-NNN-<slug>  (autonomous)
   <n> commits on <branch> · nothing merged — ready for your review

RUN SUMMARY   decisions: <a> approve / <r> rework / <h> halt
              risk: <low|medium|high> · reworks: <x> (of <budget> allowed)
              full decision log: run-report.md
              the story to retell: debrief.md

NEEDS YOU     1. review run-report.md and the diff
              2. open the PR from pr-draft.md
              3. merge or close it; run any migrations noted in the report

MY READ       <e.g. "safe to land — all gates auto-approved, no near-misses"
               — or — "look closely at the review gate — it took two tries to pass">

The run is over. The PR decides whether it goes in; nothing more is recorded here.
```

## `run-report.md`

The artifact that earns the autonomy. Write to `.adlc/<REQ_PATH>/autopilot-report.md`:

- **Summary** — what was built, against which acceptance criteria.
- **Decision log** — every gate verdict (from `gate-decisions.md`): phase, verdict, confidence, why, and whether it was judged independently.
- **Reworks** — what looped and why; the recurring-failure tripwire status.
- **Near-misses** — anything that *almost* escalated, so the human knows where it was close.
- **Risk profile** and any forced hard-stop downgrades.
- **Git** — commits made (hashes + messages), the drafted (un-opened) PR. The closing vault commit comes after this report; the final card's commit count includes it.
- **Left for the human** — open the PR, merge, run migrations, anything the run deliberately did not do.

## Resumability

Same `pipeline-state.json` model as `/proceed`. A HALT leaves a normal awaiting-gate that `/autopilot`, `/proceed`, or `/recover` can pick up. Add to pipeline-state: `mode: "ship"`, `risk`, `reworkBudgetSpent`, and per-gate `reworkLoops`. `--dry-run` writes nothing but the emitted plan. On resume, re-read pipeline-state as the source of truth; never skip a phase silently.

## Notifications

If `autonomy.notify.on_halt`, ping the user when the run halts (escalation needs them). If `autonomy.notify.on_complete`, ping when the terminal gate is reached. Use the host's notification capability if available; otherwise surface prominently in chat. Always include the REQ ID and the one-line reason/next-step.

## Constraints

- **Never merge to `main` or open/merge a PR.** The final human gate is non-negotiable.
- **Never force-push or rewrite history.** Commits and fast-forward feature-branch pushes only.
- **Never cross a hard-stop autonomously.** Hard-stop categories always HALT for the human regardless of dials or confidence.
- **Dispatch by exact agent name; never inline a missing agent.** If a phase's agent isn't installed, HALT and tell the user to run the sync — inline fallback runs at the wrong model and, for reviewers, removes independence. The one sanctioned inline case is the decision-maker on Cursor (documented in the fidelity matrix), and its verdicts must say `Judged independently: no`.
- **Never approve a gate yourself on the slow path.** Ambiguous gates go to the decision-maker; you route its verdict, you don't override it.
- **Never skip a phase.** Same as `/proceed` — the full pipeline runs, just without inline pauses.
- **Never let a verdict be silent.** Every gate writes to `gate-decisions.md`, approvals included.
- **Re-read pipeline-state at every boundary.** State is the source of truth.

## Done condition

`/autopilot` completes when:

- All five phases ran; the ship gate cleared (deterministically or via the decision-maker) and `pipeline-state.json` says `status: "shipped"`.
- Checkpoint commits exist on the feature branch; nothing is merged.
- `pr-draft.md` and `run-report.md` are written; `gate-decisions.md` logs every gate.
- The final review prompt is emitted and (if configured) the completion ping sent.

OR when a HALT or a circuit breaker stops the run, at which point `.awaiting-approval` holds the open question, the halt ping is sent, and the run is cleanly resumable.

## Failure handling

If a phase skill emits `terminal: failed` or `terminal: blocked` rather than reaching its gate: halt the loop, log it to `gate-decisions.md`, write `.awaiting-approval`, notify, and surface next steps. Do not auto-retry beyond the rework caps.
