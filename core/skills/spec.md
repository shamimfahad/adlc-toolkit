---
name: spec
description: Draft and validate a requirement spec for a new REQ. Phase 1 of the /proceed pipeline. Ends in the spec gate — user must approve before /architect can run. Writes the REQ's requirement.md and pauses for review.
---

You are running Phase 1 of the ADLC pipeline: drafting and validating a requirement spec.

## When to use

- The user wants to start a new feature or change.
- A bug is large enough to warrant a full spec (smaller bugs use `/bugfix`).
- An existing REQ's spec needs to be redrafted because requirements changed.

## Inputs

- The user's feature description (free text in chat), **or** a source reference — a bare issue number (`#8`), a tracker key (`PROJ-8`), or a full issue URL — when `sources.issues` is configured. The reference seeds the draft; the user still reviews it at the gate.
- **Or** a planned draft written by `/roadmap` — a path under `.adlc/plan/drafts/`, a draft's file name (`pl-012-payment-retries.md`), or a bare plan ID (`pl-012`). The draft is the spec; preflight step 2a promotes it.
- An optional REQ ID (if the user is overwriting an existing spec). Default: assign a new sequential ID.

## Preflight

1. **Read the toolkit ETHOS** and **gate protocol.** Load `$TOOLKIT_PATH/ETHOS.md`, `$TOOLKIT_PATH/core/GATE-PROTOCOL.md`, `$TOOLKIT_PATH/core/VOICE.md`, and `$TOOLKIT_PATH/core/VAULT-LAYOUT.md` (where work records live on disk — never hard-code a path under `specs/`, `bugs/`, or `sprints/`) into context (`$TOOLKIT_PATH` is the toolkit install dir, stamped into your command/adapter as a "Toolkit root:" line). The gate protocol is the shared gate-card format used at step 6.
2. **Read the vault basics.** Load `.adlc/CLAUDE.md`, `.adlc/now.md`, `.adlc/hot.md` (last 20 entries), `.adlc/config.yml`, `.adlc/context/project-overview.md`, `.adlc/context/conventions.md`.
2a. **A planned draft?** If the input is a planned draft (see Inputs), follow VAULT-LAYOUT's `promote(draft)`. It drives steps 3–5: the ID is minted by step 3's scan (under `ticket`, from the draft's `Issue` row), the slug comes from the draft's file name, and the folder is created as step 5 says, with the draft copied in as `requirement.md`. Skip step 6 — the draft already carries its `Source` and `Issue` rows. If `promote` returns a REQ that already exists (the draft was promoted before), mint and create nothing: say in one line where that REQ stands, and treat this run as the existing-REQ case — its `requirement.md` is not overwritten without explicit confirmation.
3. **Determine the REQ ID.** Read `config.yml` → `req.id_scheme` (default `sequential` if absent) and `req.prefix`. Every scheme mints off the one scan in VAULT-LAYOUT's `mint` rule — folders **and** records, to depth 4 — which covers every month bucket, every author folder, `_archive/`, and finished items whose working set was deleted, in a single pass. Archived REQs and records still own their numbers; other people's folders hold live ones.
   - If the user passed an explicit ID, run the same scan first and refuse if it collides.
   - Otherwise mint one per the scheme:
     - **`sequential`** — highest `REQ-NNN` in that scan, increment, pad to 3 digits → `REQ-NNN`. (Solo default; numbers can collide across people's branches.)
     - **`prefixed`** — `REQ-<prefix>-NNN`, where `<prefix>` is `req.prefix` (e.g. your initials) and `NNN` is max+1 within that prefix — same scan, `-name 'REQ-<prefix>-*'`. Keep the depth: narrowing it to your own author folder re-mints IDs that are live under someone else's. Per-person namespace — safe for teams without a shared tracker, works offline.
     - **`ticket`** — derive from the tracker issue this REQ implements: invoked as `/spec #842` (or an issue URL) with `sources.issues` set → the ID is the issue's key (`REQ-842` for a bare number; the native key like `PROJ-842` for Jira/Linear). Globally unique by construction — the recommended team default. If the scheme is `ticket` but no issue ref was given, fall back to `prefixed` (if `req.prefix` set) else `sequential`, and say so in one line.
   - **Throughout the rest of this protocol, `REQ-NNN` denotes whatever ID the scheme produced** (e.g. `REQ-842`, `REQ-sf-007`) — substitute accordingly.
4. **Determine the slug.** Short kebab-case description from the user's input (e.g., `firestore-composite-indexes`). Keep ≤40 chars.
5. **Create the REQ folder.** Read `config.yml` → `layout.partition`: `none` gives `specs/REQ-NNN-<slug>`; `month-author` gives `specs/<YYYY-MM>/<author>/REQ-NNN-<slug>`, where `<YYYY-MM>` is today's month (the month the REQ is created — it never changes afterwards) and `<author>` is the first of `layout.author`, `req.prefix`, initials from `git config user.name`, or `_`. `mkdir -p` the parents, then create the folder. **That vault-relative path is `<REQ_PATH>` for the rest of this protocol** — it carries no `.adlc/` prefix, so every path below reads `.adlc/<REQ_PATH>/…`.
6. **Resolve a source reference (optional).** If the user invoked with an issue reference (e.g. `/spec #8`) or pasted an issue URL, and `config.yml.sources.issues` is set (not `none`):
   - **Resolve the mechanism, first that works wins:** a dedicated CLI if installed and authed (for `github`, `gh issue view <n> --json title,body,labels,comments,author,createdAt`, defaulting the repo to `sources.repo`); else an attached MCP server for that service; else a plain fetch if the reference is a full URL. A full URL may point at a different repo/service than the default — honor it.
   - **If a mechanism resolves,** read the issue title/body/labels/linked discussion and carry them into step 1 as draft material (problem framing, goal, candidate acceptance criteria). Record provenance: add the issue link to the spec's "Related" section so the vault stays traceable.
   - **If nothing resolves** (no CLI, no MCP, not a fetchable URL) or no service is configured, print one line — `couldn't reach <service> for <ref> — drafting the spec manually` — and continue. The seed is strictly additive; its absence never blocks.
   - Seeded content is a **draft, not truth**: every field still passes inline validation (step 4) and the human gate (step 6). Never copy issue prose verbatim into acceptance criteria without making each one testable.

## Steps

### 1. Draft the spec

**Promoting a planned draft:** skip this step — the draft is the spec. `promote(draft)` already copied it to `requirement.md` with `REQ` set and `Status: drafting`. Do not re-draft or re-fill its sections; steps 2–6 run on it as written, and anything they flag goes on the card for the user to `revise`.

Copy `.adlc/templates/spec-template.md` to `.adlc/<REQ_PATH>/requirement.md`. Substitute the placeholders using:

- `{{TITLE}}` — one-line summary of the REQ
- `{{REQ_ID}}` — `REQ-NNN`
- `{{REQ_PATH}}` — the vault-relative folder path from preflight (e.g. `specs/2026-08/sf/REQ-042-payment-retries`). Templates use `{{REQ_ID}}` where the reference must outlive the REQ (lessons, ADRs) and `{{REQ_PATH}}` where it dies with the folder — see `$TOOLKIT_PATH/core/VAULT-LAYOUT.md`.
- `{{DATE}}` — today
- `{{REPO_ID}}` — primary repo from `config.yml`
- `{{REPO_LIST}}` — touched repos (if cross-repo)

Fill the content sections based on the user's description:

- **Problem** — what hurts today, who feels it. Pull this from the user's words; don't editorialize.
- **Goal** — the state of the world after this ships. Concrete.
- **Behaviour** — two short lists, *Today* and *After*: what a user (or a caller) sees now, and what they will see. Three lines each at most, observable things only — no components, no sequencing. When nothing user-visible changes, say so in one line (`no user-visible change — <why the REQ exists>`). The cockpit draws the two side by side; it is the fastest way for a reader to tell what the REQ is for.
- **Non-goals** — adjacent things this explicitly does not cover.
- **Acceptance criteria** — testable statements. Each one should be answerable yes/no after implementation.
- **Assumptions** — anything you're treating as true. Mark provisional ones with `STATUS: needs verification`.
- **Open questions** — anything ambiguous that affects scope or design.
- **Out of scope (for now)** — tempting adjacencies that are filed but separate.
- **Flow (optional)** — a small Mermaid diagram, but only when it earns its place: the behavior has user-visible states or branches that are hard to hold in the head from prose (a multi-step journey, a status machine, a decision with several outcomes). Skip it for plain CRUD or a single happy path. Keep it at the *what* level — user-visible states and transitions — and leave components and sequencing to `/architect`. The template carries an example; delete the section if it doesn't help.

If the user's description is too thin to fill any section, **ask follow-up questions in chat** rather than guessing — but ask the 2–3 highest-impact questions first, not a questionnaire; follow up only if the answers open real gaps. Don't proceed to validation until you have enough.

### 2. Vault consultation

Before locking the spec, scan the vault for relevant prior work:

- Grep `.adlc/knowledge/lessons.md` for the affected domain or component (one line per lesson — never the folder), and the records `.adlc/specs/**/REQ-*.md` for prior work on the same area — a record's Goal and Follow-ups are the cheapest prior art there is
- Grep `.adlc/knowledge/gotchas.md` for gotchas in the area
- Check `.adlc/architecture/adr-*.md` for accepted ADRs that constrain the design space
- Check `.adlc/knowledge/concepts/` for relevant patterns

If you find anything, add the wikilinks to the "Related" section of the spec. If a lesson directly affects the acceptance criteria or assumptions, surface it in the chat and adjust the spec.

### 3. Initialize pipeline state

Create `.adlc/<REQ_PATH>/pipeline-state.json`:

```json
{
  "req": "REQ-NNN-<slug>",
  "createdAt": "<ISO timestamp>",
  "currentPhase": 1,
  "completedPhases": [0, 1],
  "gateState": "awaiting",
  "currentPhaseGate": "spec",
  "isolation": null,
  "workPath": null,
  "worktree": null,
  "branch": null,
  "blockers": [],
  "notes": []
}
```

When promoting a planned draft, add one field, `"plan": "pl-NNN"` (`promote(draft)` step 5). Nothing else changes.

`notes[]` is a log line per phase event, ≤160 characters each — `spec-gate-cleared 2026-09-08`, `TASK-003 done: 41 passed · hatch precedes translator`. It is read in full by every phase preflight and by `/status`, `/proceed --resume`, and `/recover`, so a paragraph here is paid dozens of times. Narrative belongs in the artifact it describes (task file, `verification.md`, `hot.md` entry).

Isolation, workPath, worktree, and branch get filled when the user moves to `/architect` (the architect skill or `/proceed` orchestrator creates them).

### 4. Inline validation

Before writing the gate marker, walk this checklist yourself:

- [ ] **Acceptance criteria are testable.** Each one can be confirmed or denied by inspection.
- [ ] **Goal is specific.** A reviewer reading the goal can tell whether the spec achieves it.
- [ ] **Assumptions are explicit.** Any "given that X" has its own line, with `STATUS: needs verification` if not yet validated.
- [ ] **Open questions don't block the spec gate.** If a question must be answered to validate the spec, it's not an open question — it's a blocker. Surface it.
- [ ] **No design.** The spec describes what, not how. If the draft creeps into how, push the design content into a TODO for `/architect`.
- [ ] **Non-goals exist.** If the draft has none, you haven't thought enough about scope. Add at least one.

Each item is reported in the gate prompt with a tick or a flag.

### 4a. Write the story

Run `/debrief` steps 1–4 for this REQ with `--gate spec` (`$TOOLKIT_PATH/core/skills/debrief.md`): the story of what you are about to build, told to your lead, from `requirement.md` and the step-4 checklist only — no git. No ask is put: the story's ask (who it is for, what they want to answer) comes once, at ship (`/wrapup` 7c), so this story uses the trail's defaults and records nothing (debrief step 2). Do not run debrief's step 5 — the card below carries the story's first sentence, and the cockpit draws the rest above the options.

Skipped when this run is driven by `/autopilot` or a `pipeline-runner` under `/sprint`: there the orchestrator writes the story only if the gate pauses for a person (`debrief.md` → *Under /autopilot and /sprint*).

### 5. Write the gate marker

Create `.adlc/<REQ_PATH>/.awaiting-approval` per GATE-PROTOCOL → *The marker*, with content:

```
Phase: spec
REQ: REQ-NNN-<slug>
Gate: 1/5
Awaiting: review the requirement and approve to proceed, or reply with revisions.
Ask: <the verdict line, as a question>
Options:
  - approve — ready for /architect
  - revise <what> — I change requirement.md, re-check, ask again
  - abort — deletes this REQ's folder
Recommended: <label>
Files:
  - .adlc/<REQ_PATH>/requirement.md
  - .adlc/<REQ_PATH>/debrief.md   (the story, step 4a)
```

When promoting a planned draft, the `approve` and `abort` lines also say what happens to the draft — `approve — ready for /architect; the planned draft pl-NNN is updated to match on the REQ's branch` and `abort — deletes this REQ's folder; the planned draft pl-NNN is left as it was` — and `Files:` lists the draft too.

### 6. Emit the gate card

Emit the gate per `$TOOLKIT_PATH/core/GATE-PROTOCOL.md`. A spec gate is one of the leanest — often just verdict + `CHECKS` + `MY READ` + decision, since there's nothing structural to show. Map:

- **Header** — `GATE 1/5 · Spec · REQ-NNN-<slug>`.
- **Verdict** — "clean — nothing flagged, recommend approve", or "ready — `<k>` item(s) need your call".
- **IN ONE BREATH** — the story's first sentence (step 4a), one line, right after the verdict (GATE-PROTOCOL → *The story is part of every card*).
- **From the plan** (promoted drafts only) — one line under the verdict and the IN ONE BREATH line: `from planned draft pl-NNN — once approved, the spec is copied back to it on the REQ's branch`.
- **NEEDS YOU** (only if any) — open questions that bear on scope, or a vault lesson that should change an acceptance criterion. Omit when there are none.
- **CHECKS** — the step-4 inline validation, one compact line: criteria testable · goal specific · assumptions explicit · no design · non-goals present. Note any vault references found (`[[…]]`) here or under READY.
- **MY READ** — your recommendation + one-line why.
- **Decision** — the last line, `Decision →`, with the same options as the marker: **approve** (ready for `/architect`), **revise** (describe the change), **abort** (deletes this REQ's folder). Mark the one `MY READ` names `(recommended)`. Then end your turn: the user's reply is the answer (GATE-PROTOCOL invariant 5).

Example shape:

```
GATE 1/5 · Spec · REQ-NNN-<slug>
   clean — nothing flagged, recommend approve
IN ONE BREATH  Payment calls will retry on a blip, not fail checkout.

CHECKS   ✓ criteria testable · ✓ goal specific · ✓ assumptions explicit · ✓ no design · ✓ non-goals present

MY READ  approve — spec is tight; the one open question is non-blocking

Decision →  approve (recommended — ready for /architect) · revise <what> ·
            abort (deletes this REQ's folder)
```

## Gate clearance

**The answer is the user's next message.** Read its first words for the option — `approve`, `revise …`, `abort` — and treat the rest as their note. A reply that names no option is not an answer: respond to it, then end the turn with the `Decision →` line again; the marker stays. A reply whose last line is a cockpit address for another item, another gate or an older round is not an answer either (GATE-PROTOCOL → *The address*): say so in one line, re-emit the card, and end the turn.

**Record the answer first, whatever it is** — `node $TOOLKIT_PATH/scripts/adlc.mjs trail gate --vault .adlc --req <REQ_PATH> --decision <option> --note "<the reply, verbatim>"` — then take the branch below. The trail (`$TOOLKIT_PATH/core/GATE-PROTOCOL.md` → *The trail*) is how the cockpit and the record know what was decided and in whose words. If the conversation was compacted since the card, re-read this file, GATE-PROTOCOL and the marker first (GATE-PROTOCOL → *Compaction at a gate*).

If the user replies `approve`:

0. **Promoted from a plan** (`pipeline-state.json` has a `plan` field): if `workPath` is already set (an `/autopilot` run, a `/sprint` runner), write the approved spec back now, per `promote(draft)` step 7 — copy `requirement.md` over the draft file under `<workPath>`, with `Status: promoted` and the `REQ` row stamped. If `workPath` is null, write nothing to the draft here: `/architect` does the write-back when it establishes the work path, so the edit lands on the REQ's branch and not in the base checkout.
1. Delete `.awaiting-approval`.
2. Update `pipeline-state.json`: `gateState: "cleared"`.
3. Append to `.adlc/hot.md`: `## [DATE] spec-gate-cleared | REQ-NNN-<slug>`.
4. Inform the user: spec gate cleared. Next: run `/architect REQ-NNN-<slug>` (or `/proceed REQ-NNN-<slug>` to continue the full pipeline).

If the user replies with `revise: ...`:

1. Apply the requested revisions to `requirement.md`.
2. Re-run inline validation.
3. Rewrite the story (step 4a — no ask is put: the marker is on disk), then rewrite the marker, re-emit the gate card, and end the turn.

If the user replies `abort`:

1. Ask once, plainly, and end the turn — "This deletes `.adlc/<REQ_PATH>/`. Abort?" — and act only on a yes in the next reply. For a promoted draft, say that only the REQ folder goes: "This deletes `.adlc/<REQ_PATH>/` only — the planned draft `<draft path>` is not touched. Abort?"
2. On that yes, delete the REQ folder.
3. Append to `hot.md`: `## [DATE] spec-aborted | REQ-NNN-<slug>`.
4. For a promoted draft, leave the draft untouched (`promote(draft)` step 8) and say so in one line: it is still `planned` and can be promoted again. If its `Issue` row names an issue assigned to this developer, remind them to unassign it — on a team the assignment is the claim (`/roadmap` → *Next*), and this skill never writes to the tracker.

## Constraints

- **Never run git.** Work path creation (branch or worktree) is `/architect`'s or `/proceed`'s job.
- **Never overwrite an existing requirement.md** without explicit confirmation.
- **One edit under `.adlc/plan/`, and only one:** the write-back of a promoted draft, after `approve` and only under the REQ's work path (`promote(draft)` step 7). Nothing else there — `roadmap.md`, the registers, other drafts — is touched.
- **Never proceed past the gate** without an `approve` response.
- **Don't draft architecture or implementation details.** Resist the urge.

## Output artifacts

- `.adlc/<REQ_PATH>/requirement.md`
- `.adlc/<REQ_PATH>/debrief.md` (the story for this gate; rewritten at every later gate)
- `.adlc/<REQ_PATH>/pipeline-state.json`
- `.adlc/<REQ_PATH>/.awaiting-approval` (until gate cleared)
- New entry in `.adlc/hot.md` (on gate clearance or abort)
- The planned draft under `.adlc/plan/drafts/`, written back after `approve` (only when promoting; here if the work path exists, else by `/architect`)
