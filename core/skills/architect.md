---
name: architect
description: Design the architecture and task breakdown for a REQ. Phase 2 of /proceed. Dispatches codebase-explorer to inform the design, then drafts architecture.md and tasks/TASK-*.md. On high-stakes REQs, dispatches the architecture-adversary to attack the design before the gate so the user reviews a stress-tested plan. Ends in the architecture gate — user must approve before /implement.
---

You are running Phase 2 of the ADLC pipeline: designing the architecture and breaking the work into tasks.

## When to use

- The spec gate has been cleared for the REQ.
- The user invokes `/architect REQ-NNN-<slug>` directly, or `/proceed` is moving past the spec gate.

## Preflight

1. **Resolve the REQ folder, then verify the spec gate cleared.** Resolve the REQ per `$TOOLKIT_PATH/core/VAULT-LAYOUT.md`'s `resolve` rule. The result is `<REQ_PATH>` — vault-relative, no `.adlc/` prefix — and every path below is written `.adlc/<REQ_PATH>/…`. Then read `.adlc/<REQ_PATH>/pipeline-state.json`. If `currentPhase < 1` or `gateState != "cleared"` for the spec phase, **stop** — direct the user to run `/spec` first.
2. **Read the toolkit ETHOS** (`$TOOLKIT_PATH/ETHOS.md`) **, the gate protocol** (`$TOOLKIT_PATH/core/GATE-PROTOCOL.md`)**, the voice guide** (`$TOOLKIT_PATH/core/VOICE.md`)**, and the vault layout** (`$TOOLKIT_PATH/core/VAULT-LAYOUT.md` — where work records live on disk; never hard-code a path under `specs/`, `bugs/`, or `sprints/`) — the shared gate-card format used at step 10.
3. **Load vault context.** `.adlc/CLAUDE.md`, `now.md`, `config.yml`, `context/architecture.md`, `context/conventions.md`, all accepted ADRs in `architecture/`, the spec at `<REQ_PATH>/requirement.md`.
4. **Establish the work path.** If `pipeline-state.json.workPath` is null:

   a. Read `config.yml.workflow.isolation` (default: `auto`).
   b. Resolve the mode:
      - `auto` → `branch` (architect is a single-REQ skill).
      - `branch` → `branch`.
      - `worktree` → `worktree`.
      - If `config.yml.repos` declares siblings and this REQ's spec touches more than one repo, force mode to `worktree` regardless of the config value. Surface the override in chat so the user knows why.
   c. Read the primary repo path from `config.yml`. Derive the branch name from `conventions.md`'s branch-naming rule, default `feat/REQ-NNN-<slug>`.
   d. Execute by mode:
      - **`branch` mode.** Verify the working tree is clean: `git -C <repo-path> status --porcelain`. If the output is non-empty, **stop and surface** — direct the user to commit or stash, or to set `workflow.isolation: worktree` in `config.yml` if they want parallel uncommitted work to coexist with this REQ. If clean, run `git -C <repo-path> checkout -b <branch-name>`. Update `pipeline-state.json` with `isolation: "branch"`, `workPath: <repo-path>`, `branch: <branch-name>`, `worktree: null`.
      - **`worktree` mode.** Derive the worktree path: `<repo-path>/.worktrees/REQ-NNN-<slug>` — it lives in the repo, not the vault, so name it by REQ ID and slug, never by `<REQ_PATH>`. Run `git -C <repo-path> worktree add <worktree-path> -b <branch-name>`. Update `pipeline-state.json` with `isolation: "worktree"`, `workPath: <worktree-path>`, `worktree: <worktree-path>`, `branch: <branch-name>`.
   e. Append to `hot.md`: `## [DATE] work-path-set | REQ-NNN-<slug> | <mode> at <workPath>`.
   f. **Promoted from a plan?** If `pipeline-state.json` has a `plan` field and that draft's `REQ` row under `<workPath>` is still `—`, do the write-back now (VAULT-LAYOUT → `promote(draft)` step 7): copy `.adlc/<REQ_PATH>/requirement.md` over `<workPath>/.adlc/plan/drafts/<draft file>`, with `Status: promoted` and the `REQ` row stamped. It is the first edit on the new branch, which is why it waits until here.
5. **Ask before you look (predict first).** Unless `config.yml.autonomy.predict_first` is `false`, this run is driven by `/autopilot` or a `pipeline-runner` under `/sprint`, or a `predict` round already exists for this REQ (`pipeline-state.json` → `phases["2"].gates[]`): before the explorer flies, ask the user what they expect. The point is the generation effect: what the user names before seeing the design, they remember; what they confirm afterwards, they do not. This is an ask, not a gate — no marker, no card (GATE-PROTOCOL → *The trail* → *Asks*).

   **On Claude it is one question dialog, and the turn does not end on it.** No marker exists here — the spec gate's clearance deleted it — so the cockpit, which is not drawn while a dialog is open, hides nothing under review. Put one `AskUserQuestion` call with one question:

   - **question** — *"Before I look at the code — which files do you expect to change, and how? Type your guess under Other."*
   - **header** — `Predict`
   - **options**, in this order, single choice:
     - `skip — straight to the design` — description: *"No guess this time. I record skip and go on to the design."*
     - `not sure — I can't guess yet` — description: *"I record that you couldn't guess yet and go on; the card shows it that way."*
   - **Other** — the dialog's own free-text field is where the guess goes. Add no option seeded from `requirement.md` or the code: naming files would prime the guess.

   Record the outcome at once — `node $TOOLKIT_PATH/scripts/adlc.mjs trail gate --vault .adlc --req <REQ_PATH> --decision predict --note "<note>" --phase 2` — with the note from this table:

   | The user | `--note` |
   |---|---|
   | typed a guess under *Other* | the text, verbatim |
   | chose `skip` | `skip` |
   | chose `not sure` | `unsure` |
   | dismissed the dialog, or it failed | `skip` |

   Then go straight on, in the same turn — preflight 6, then the explorer (step 1) — without discussing the answer: the comparison comes on the card (step 10, `YOU SAID`) and in the cockpit. The ask is never repeated once a round is recorded. A turn cut off while the dialog is open records nothing, so the next run asks again; `/recover` needs nothing for it.

   **On an assistant with no question dialog** (the Copilot, Codex, Gemini and Cursor adapters), ask as text and end the turn — the trail hook reads the `ASK · Predict` header as an ask, never as a gate:

   ```
   ASK · Predict · REQ-NNN-<slug>
   Before I look at the code: which files do you expect to change, and how?
   One line each is enough, or say "not sure" if you can't guess yet.
   skip — no expectation; I go straight to the design
   ```

   On the reply, record it at once the same way — `skip` as `--note skip`, `not sure` as `--note unsure`, anything else verbatim — and continue at preflight 6.
6. **Resolve a design reference (optional).** If `config.yml.sources.design` is set (not `none`) and the spec or the user supplies a design reference (a Figma frame/file link, or a node mentioned in `requirement.md`):
   - Resolve the mechanism, first that works wins: an attached MCP server for the design tool, else a plain fetch if the reference is a full URL.
   - If it resolves, pull the frame/flow and carry it into step 2 as draft material for UI structure, component boundaries, and UI-facing acceptance criteria. Add the design link to architecture.md's "Related" section for provenance.
   - If nothing resolves or no design service is configured, print one line (`couldn't reach <design service> — proceeding from the spec alone`) and continue. The seed is strictly additive and never blocks the architecture.

## Steps

### 1. Dispatch codebase-explorer

**Dispatch by exact agent name.** If the agent type isn't available (not installed, or the sync hasn't run since it was added), **stop and tell the user**: "`<agent>` isn't installed — run the toolkit sync, then re-run this step." Never absorb the agent's work into the main session as a fallback: inline work runs at the session's model instead of the agent's tier (a haiku-priced exploration silently becomes an opus-priced one), and for reviewers it destroys the independence the gate depends on — the same context that wrote the code would be reviewing it.

Launch the `codebase-explorer` agent (fast tier) with the following prompt. Write the resolved path out in full — the agent resolves nothing, so `<REQ_PATH>` must already be substituted when it arrives:

```
REQ: REQ-NNN-<slug>
Spec path: .adlc/<REQ_PATH>/requirement.md
Work path: <work-path>
Vault root: .adlc/

Do a structured exploration pass per your skill instructions. Write the report to:
  .adlc/<REQ_PATH>/exploration.md
```

Wait for the agent to complete. Verify `exploration.md` exists and has all four sections.

If the agent reports a contradiction with the spec, **stop and surface** to the user before continuing.

### 2. Draft architecture.md

Copy `.adlc/templates/architecture-template.md` to `.adlc/<REQ_PATH>/architecture.md`. Fill it based on:

- The spec (`requirement.md`)
- The exploration report (`exploration.md`)
- Project conventions (`context/conventions.md`)
- Existing ADRs (`architecture/adr-*.md` with status `accepted`)
- Knowledge that matches the change — found, not remembered. Take every directory in the blast radius and every component name and grep for them:

  ```sh
  grep -n -i -e '<dir1>' -e '<dir2>' -e '<component>' .adlc/knowledge/lessons.md .adlc/knowledge/gotchas.md
  grep -n ' · critical · ' .adlc/knowledge/lessons.md          # always-read, whatever the match
  ```

  List the hits under architecture.md **Related**, one line each (`L-REQ-042-1 — why it applies here`); skip lines marked `enforced:` (a sensor owns them). Open a lesson's file only if its line ends `↗` and you need the grown detail. Zero hits is a valid answer — write `Related: none matched (<N> lessons, <M> gotchas searched)` so the gate can see the search happened. The reflector does the semantic pass at review; this is the cheap deterministic one. Concept pages (`knowledge/concepts/`) by name as before.
- The resolved design reference, if any (preflight step 6) — for UI structure, component boundaries, and UI-facing acceptance criteria. Treat it as draft input the gate still reviews, not a binding contract.

Sections to fill:

- **Summary** — what changes, where, why (one paragraph)
- **Blast radius** — table populated from exploration findings. **Include user-facing docs:** if the change alters behavior the repo's docs describe (the paths in `config.yml` → `docs:`, or `README*` + `docs/` by default) — an API signature, a CLI flag, a default, a documented workflow — list those doc files in the blast radius too. They're part of the change, not an afterthought; scoping them in here is what gets them updated in the diff and reviewed instead of going stale. (`/review`'s reflector runs a doc-drift sweep as the backstop, but catching it here is cheaper.)
- **Approach** — how the change is structured. Where the new code lives, what patterns it follows. **Add a diagram when it earns its place** (see below).
- **Task DAG** — tasks broken into dependency tiers; render the dependency graph as a Mermaid `flowchart` (per the template) whenever there's more than a couple of tasks, so what's parallelizable is obvious at a glance
- **Test strategy** — what gets tested at what level
- **Convention alignment** — explicit statement of which conventions apply; call out any deviations with justification
- **Risks** — what could go wrong and mitigations
- **Open questions** — anything that couldn't be resolved

**Diagrams — a judgment call, not a checkbox.** Architecture is the phase where a picture pays off most: a reader should be able to grasp the shape of the change at a glance. Include a Mermaid diagram when the design has shape that's hard to hold in the head from prose — a flow across components, an ordered interaction, a state machine, a data model, or a structural decomposition — and skip it when it would only restate a paragraph. Favor the near-free ones: the **Task DAG graph** (you already have the dependencies) and a **component diagram** when the change spans layers. Add a **sequence diagram** for the one key flow, and an **ER diagram** when schema changes. One diagram, one idea; keep it legible (~7±2 nodes); the prose stays the source of truth. The template carries ready-to-edit examples for each type. Because a stale diagram misleads, a design diagram carries the same `STATUS: needs verification` discipline as any other provisional artifact.

### 3. Create task files

For each task in the DAG, create `.adlc/<REQ_PATH>/tasks/TASK-NNN.md` from `templates/task-template.md`. Substitute `{{REQ_PATH}}` with the resolved vault-relative path and `{{REQ_ID}}` with the bare ID.

Tasks should be:

- **Atomic** — one task touches one logical concern. Don't bundle "add endpoint" and "add migration" into one task.
- **Independently testable** — each task has its own acceptance criteria.
- **Tier-labeled** — tier 0 has no dependencies; tier N depends only on earlier tiers.
- **Right-sized** — too granular (10+ tasks for a small change) is as bad as too coarse (1 mega-task).

Each task file includes:

- Goal (one sentence)
- Files to touch (table) — when a task changes behavior covered by a doc in the blast radius, list that doc file here so the update is implemented and reviewed alongside the code
- Approach (2-3 bullets)
- Acceptance criteria (checklist)
- Dependencies (`depends on: TASK-001, TASK-002`)
- Notes

### 4. Decide if a new ADR is needed

If the architecture introduces a decision that's not already covered by an accepted ADR — choice of library, structural pattern, integration approach — **draft an ADR**.

- Create `.adlc/architecture/adr-NNN-<slug>.md` from `templates/adr-template.md`.
- Status: `proposed`.
- The gate review covers ADR acceptance alongside the architecture itself.
- Update `.adlc/decisions.md` with a new row.

If no new decision: skip this step.

### 5. Update vault stubs

If the change touches a major module that doesn't have a component page, create a stub:

- `.adlc/knowledge/components/<module-name>.md` with at minimum a one-paragraph description and a "Touched by" list including this REQ.

If a concept is being introduced that's worth capturing now (rather than at `/wrapup`), create the concept page stub.

These are stubs — `/wrapup` fills them in with what was actually learned.

### 6. Inline validation

Walk this checklist:

- [ ] **All acceptance criteria from the spec are covered** by at least one task.
- [ ] **No circular dependencies** in the task DAG.
- [ ] **Tasks have clear acceptance** that's mechanically checkable.
- [ ] **Design follows project conventions** or explicitly justifies the deviation.
- [ ] **Blast radius is accurate** — every file in the radius is referenced by at least one task.
- [ ] **Lessons checked are listed** in the "Related" section of architecture.md.
- [ ] **If a new ADR was drafted**, it's linked from architecture.md.
- [ ] **Test strategy is concrete** — specific test files to add, not just "add tests".

### 7. Adversarial hardening (proportional)

Inline validation (step 6) confirms the plan has the right *parts*. This step pressure-tests whether the *decisions* are right — before the gate, so the user reviews a stress-tested plan instead of being the first to find the holes. This is the cheapest point in the pipeline to kill an expensive mistake: an architectural error caught here costs a paragraph; the same error caught at `/review` costs a rebuild.

The cost is proportional to the stakes — don't attack a trivial change.

**Decide the depth.** Run the **full pass** if *any* of these hold:

- A new ADR was drafted in step 4 (a real decision is being made).
- The blast radius is large — roughly 8+ files, or it spans 3+ modules/layers.
- The REQ is cross-repo (`config.yml` declares multiple `repos:` and tasks touch more than one).
- The change touches a sensitive surface: auth, security, secrets, a data/schema migration, a public API contract, or anything irreversible.
- The REQ has a significant **UI surface** — UI-facing acceptance criteria in the spec, frontend files in the blast radius, or a design reference resolved at preflight step 6.

Otherwise run the **quick self-check** (no dispatch): you yourself ask the sharpest questions of the plan — what acceptance criterion has no task, what failure mode is unhandled, what's the rollback story, what decision is implicit, and (when there's a UI) what screen state has no plan — and fix or note anything that surfaces. One short paragraph in the gate prompt; move on.

**Full pass — dispatch the adversary.** Launch the `architecture-adversary` agent (read-only) with the following — again, substitute the resolved path before sending; the agent resolves nothing:

```
REQ: REQ-NNN-<slug>
Work path: <workPath>
Branch: <branch>
Trigger: <new-adr | large-blast-radius | cross-repo | sensitive-surface | ui-surface>
Artifacts:
  - .adlc/<REQ_PATH>/requirement.md
  - .adlc/<REQ_PATH>/architecture.md
  - .adlc/<REQ_PATH>/tasks/*.md
  - .adlc/<REQ_PATH>/exploration.md (if present)
  - <new ADR path, if drafted>
Output file: .adlc/<REQ_PATH>/architecture-adversary.md

Attack the design before the gate. Report findings only — do not edit any artifact.
Follow your skill instructions for lenses, self-refutation, and output format.
```

Dispatch it as a subagent and wait for it to finish (it writes `architecture-adversary.md`).

**Address what survives.** Read the agent's report. For each surviving finding, take exactly one action and record which:

- **Fix** — revise `architecture.md` / `tasks/` to close the gap. Re-run the relevant step-6 checks for anything you changed.
- **Accept + document** — if the risk is acceptable, write it into architecture.md's **Open questions** / **Risks** with the reasoning, so the gate decision is informed rather than blind.

Do not pass an unaddressed `critical` finding to the gate. A critical with no fix and no documented acceptance is a `revise`, not an `approve` — surface it as such.

The gate prompt (step 10) reports what was attacked, what survived, and how each surviving finding was handled. If the quick self-check ran instead, say so in one line.

### 8. Update pipeline state

```json
"currentPhase": 2,
"completedPhases": [0, 1, 2],
"gateState": "awaiting",
"currentPhaseGate": "architect"
```

### 8a. Write the story

Run `/debrief` steps 1–4 for this REQ with `--gate architect` (`$TOOLKIT_PATH/core/skills/debrief.md`): the plan, told as you would walk your lead through it — where the change lives, the component diagram (five nodes or fewer), the blast radius as planned `◆` rows, the tasks and the decisions. It reads what `$TOOLKIT_PATH/core/DEBRIEF-GATES.md` → `## architect` allows — `requirement.md`, `architecture.md`, the tasks' Goal lines, the ADRs and the stress-test's verdict — and nothing more. No ask is put (it comes once, at ship): the trail's defaults, nothing recorded. Do not run debrief's step 5 — the card carries the story's first sentence, and the cockpit draws the rest above the options.

Skipped when this run is driven by `/autopilot` or a `pipeline-runner` under `/sprint`: there the orchestrator writes the story only if the gate pauses for a person (`debrief.md` → *Under /autopilot and /sprint*).

### 9. Write the gate marker

Create `.awaiting-approval` per GATE-PROTOCOL → *The marker*, with the card's options. When an ADR was proposed, the two approve options replace the single one (step 10, **Decision**):

```
Phase: architect
REQ: REQ-NNN-<slug>
Gate: 2/5
Awaiting: review the architecture and tasks, approve to proceed to /implement.
Ask: <the verdict line, as a question>
Options:
  - approve — move on to implementation
  - revise <what> — I change the design, re-check, ask again
  - abort — discards this architecture; the spec stays
Recommended: <label>
Files:
  - .adlc/<REQ_PATH>/architecture.md
  - .adlc/<REQ_PATH>/tasks/*.md
  - .adlc/<REQ_PATH>/exploration.md
  - .adlc/<REQ_PATH>/architecture-adversary.md (if the full pass ran)
  - .adlc/architecture/adr-NNN-<slug>.md (if drafted)
  - .adlc/<REQ_PATH>/debrief.md   (the story, step 8a)
```

### 10. Emit the gate card

Emit the gate per `$TOOLKIT_PATH/core/GATE-PROTOCOL.md` (the shared card format). Map this phase's content into it:

- **Header** — `GATE 2/5 · Architect · REQ-NNN-<slug>`.
- **Verdict** — "ready to review — `<k>` items need your call", or "clean — nothing flagged, recommend approve".
- **IN ONE BREATH** — the story's first sentence (step 8a), one line, right after the verdict (GATE-PROTOCOL → *The story is part of every card*).
- **READY** — `architecture.md` (blast radius, approach); `<N>` tasks / `<M>` tiers; `exploration.md`; new ADR if drafted. Include the task DAG in compact text form: `T1,T2 → T3,T4 → T5` (the rendered diagram lives in `architecture.md` — don't restate it here).
- **NEEDS YOU** — a proposed ADR awaiting accept/reject (the call is on the `Decision →` line); each surviving adversary finding and how it was handled (ask the user to confirm the fix); unresolved open questions from `architecture.md`. Omit the block if none.
- **CHECKS** — the step-6 inline validation as one compact `✓ / ⚠` line (criteria covered · no cycles · conventions · tests concrete · lessons/ADRs referenced), then the adversarial-hardening depth (full pass / quick self-check) and surviving-finding count.
- **YOU SAID** — when a `predict` round was recorded (preflight 5): one line comparing it with the blast radius — `named RetryPolicy, Gateway · not named: Startup.cs, docs/retries.md` — and, if the approach differs from what they expected, three words on how (`you: middleware · design: policy object`). A round noted `unsure` reads `couldn't guess yet` and nothing more. Omit when the ask was skipped (`skip`, or no round). Never grade it; the cockpit draws the two side by side.
- **MY READ** — your recommendation and a one-line why. **Never recommend approve while a critical adversary finding is unaddressed** — that is a `revise`.
- **Decision** — the last line, `Decision →`, with the same options as the marker: **approve** (clear the gate, ready for `/implement`), **revise** (describe what to change), **abort** (discard this architecture, keep the spec). When an ADR was proposed, its accept/reject folds into the options — `approve — move on to implementation; ADR-NNN accepted` · `approve, reject ADR-NNN — move on; the decision is recorded rejected` — one gate, no second question. Mark the one `MY READ` names `(recommended)`. Then end your turn: the user's reply is the answer (GATE-PROTOCOL invariant 5).

Example shape (fill from the real REQ):

```
GATE 2/5 · Architect · REQ-014-payment-retries
   ready to review — 2 items need your call
IN ONE BREATH  Payment calls will retry on a blip, not fail checkout.

READY       architecture.md · 6 tasks in 3 stages · new decision ADR-007
            exploration.md · stress-test ran: full pass
            task order: T1,T2 → T3,T4 → T5

NEEDS YOU   ⚠ ADR-007  retry backoff strategy — accept or reject
            ⚠ fixed    double-charge on retry — the fix is in the
                       Approach section; please confirm it
            ? open     how long should idempotency keys live?

CHECKS      ✓ criteria covered · ✓ no cycles · ✓ conventions · ✓ tests concrete

MY READ     approve — the flagged risk is fixed; the new decision is low-risk

Decision →  approve (recommended — move on; ADR-007 accepted) ·
            approve, reject ADR-007 (move on; recorded rejected) ·
            revise <what> · abort
```

## Gate clearance

**The answer is the user's next message.** Read its first words for the option — `approve`, `approve, reject ADR-NNN`, `revise …`, `abort` — and treat the rest as their note. A reply that names no option is not an answer: respond to it, then end the turn with the `Decision →` line again; the marker stays.

**Record the answer first, whatever it is** — `node $TOOLKIT_PATH/scripts/adlc.mjs trail gate --vault .adlc --req <REQ_PATH> --decision <option> --note "<the reply, verbatim>"` — then take the branch below. The trail (`$TOOLKIT_PATH/core/GATE-PROTOCOL.md` → *The trail*) is how the cockpit and the record know what was decided and in whose words. If the conversation was compacted since the card, re-read this file, GATE-PROTOCOL and the marker first (GATE-PROTOCOL → *Compaction at a gate*).

If `approve` (either form):

1. Delete `.awaiting-approval`.
2. Update `pipeline-state.json`: `gateState: "cleared"`.
3. If an ADR was proposed: on `approve`, mark ADR-NNN `accepted` and add it to `decisions.md`; on `approve, reject ADR-NNN`, mark it `rejected` (keep the file). No second question. Both record `--decision approve`; the reply in `--note` says which.
4. Append to `hot.md`: `## [DATE] architect-gate-cleared | REQ-NNN-<slug>`.
5. Tell the user: ready for `/implement REQ-NNN-<slug>` or `/proceed` to continue.

If `revise: ...`:

1. Apply revisions.
2. Re-run inline validation. If the revision materially changed the approach, task DAG, or blast radius — or was prompted by an adversary finding — re-run step 7 (re-attack the changed surface; a quick re-pass is fine if only a narrow part changed).
3. Rewrite the story (step 8a — no ask is put: the marker is on disk), then rewrite the marker, re-emit the gate card, and end the turn.

If `abort`:

1. Ask once, plainly, and end the turn — "This discards the architecture for REQ-NNN; the spec stays. Abort?" — and act only on a yes in the next reply.
2. Surface the cleanup commands the user must run. The set depends on `pipeline-state.isolation`:

   **`branch` mode** (Claude cannot run any of these — all mutate working-tree or branch state):

   ```
   git -C <repo-path> checkout <base-branch>
   git -C <repo-path> restore .
   git -C <repo-path> clean -fd
   git -C <repo-path> branch -D <branch-name>
   ```

   **`worktree` mode:**

   - Claude runs: `git -C <repo-path> worktree remove --force <worktree-path>`
   - User runs: `git -C <repo-path> branch -D <branch-name>`

3. Delete `architecture.md`, `tasks/`, `exploration.md` from the REQ folder.
4. If an ADR was drafted, mark it `rejected` (don't delete — keep the historical record).
5. Append to `hot.md`: `## [DATE] architect-aborted | REQ-NNN-<slug>`.

## Constraints

- **Branch or worktree creation is the only git mutation** allowed, and only at preflight step 4 (depending on isolation mode). `git checkout -b` for branch mode, `git worktree add` for worktree mode.
- **Working tree must be clean in branch mode.** Refuse to proceed if `git status --porcelain` is non-empty — surface the conflict and let the user choose between cleanup or switching to worktree mode.
- **Branch deletion** on abort is always the user's job — surface the command, don't run it.
- **Never proceed past the gate** without explicit `approve`.
- **Don't write code.** Tasks describe what to write; `/implement` writes it.
- **Cite vault references** for every architectural choice that has prior art.

## Output artifacts

- `.adlc/<REQ_PATH>/architecture.md`
- `.adlc/<REQ_PATH>/exploration.md` (from codebase-explorer)
- `.adlc/<REQ_PATH>/tasks/TASK-*.md`
- `.adlc/<REQ_PATH>/debrief.md` (the story, rewritten for this gate)
- `.adlc/architecture/adr-NNN-<slug>.md` (if a new decision was made)
- Updates to `pipeline-state.json`, `.awaiting-approval`, `hot.md`, `decisions.md`
- New stubs in `knowledge/components/` and `knowledge/concepts/` if applicable
