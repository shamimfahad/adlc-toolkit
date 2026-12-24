---
name: wrapup
description: Final phase of /proceed. Drafts the PR (title, body, change summary), updates the vault (lessons, gotchas, index, hot, decisions, concepts, components), and prints the git/gh checklist for the user to run. Claude does NOT commit, push, PR, or merge.
---

You are running Phase 5 of the ADLC pipeline: drafting the PR, capturing knowledge, and preparing the merge checklist.

## When to use

- The verify gate has been cleared.
- The user invokes `/wrapup REQ-NNN-<slug>` directly, or `/proceed` is moving past the verify gate.

## Preflight

1. **Resolve the REQ folder, then verify the verify gate cleared.** Resolve the REQ per `$TOOLKIT_PATH/core/VAULT-LAYOUT.md`'s `resolve` rule. The result is `<REQ_PATH>` — vault-relative, no `.adlc/` prefix — and every path below is written `.adlc/<REQ_PATH>/…`. Read `.adlc/<REQ_PATH>/pipeline-state.json`: `currentPhase >= 4`, `gateState: "cleared"` for verify. A finished item (VAULT-LAYOUT → *Finished*: `status: "shipped"`, or an older run's cleared `ship` gate) has nothing left to do: say so in one line and stop.
2. **Read the toolkit ETHOS** (`$TOOLKIT_PATH/ETHOS.md`) **, the gate protocol** (`$TOOLKIT_PATH/core/GATE-PROTOCOL.md`)**, the voice guide** (`$TOOLKIT_PATH/core/VOICE.md`)**, and the vault layout** (`$TOOLKIT_PATH/core/VAULT-LAYOUT.md` — where work records live on disk; never hard-code a path under `specs/`, `bugs/`, or `sprints/`) — the shared gate-card format used at step 8.
3. **Load only what the steps below actually read.** `requirement.md` (goal + acceptance criteria), `verification.md` (reflector findings, follow-ups), and `architecture.md`'s **blast-radius section only**. `commits-draft.md` is step 2's input — but run the git-log check (next item) first; if the commit subjects plus `--stat` already tell the change story, don't open the draft. Do **not** load `tasks/*.md`, `exploration.md`, or `review-log.md`: no step below reads them, and `exploration.md` is usually the largest file in the REQ folder. **The one exception is step 1b** (the design as built), which reads, at that step, `architecture.md` whole, each task's *Goal* line (not the task file) with `taskStatus` from state, `commits-draft.md`, and `verification.md` up to and including "Findings at a glance" — still never `review-log.md` or `exploration.md`. If a step turns out to need one, open it *at that step* and add a `**Packet-gap:**` line to the gate card so this list gets tightened.

   **Do not pre-load the vault write targets.** `hot.md`, `index.md`, `now.md`, `decisions.md`, and `glossary.md` are step 4's *outputs*, and a typical REQ touches two of them. Open each at the step that writes it, and read only the section being edited. Pre-loading the set costs the same tokens on every REQ and grows as the vault does — exactly backwards: wrap-up must not get more expensive the better the vault gets.
4. **Verify the commits exist.** Read `pipeline-state.json.workPath` and `.branch`. `git -C <workPath> log <base-branch>..<branch> --oneline` should show all the drafted commits actually committed by the user. If any draft isn't in the log, halt and ask the user to finish committing.

## Steps

### 1. Final diff sanity check

Run `git -C <workPath> diff <base-branch>..<branch> --stat` and compare against architecture.md's blast radius. Surface any mismatch — files changed that weren't in the architecture, or files in architecture that weren't actually touched.

**Generated-file check.** If the diff touched `.adlc/context/conventions-paths.md`, run `node $TOOLKIT_PATH/scripts/adlc.mjs rules --vault .adlc` so the `.claude/rules/adlc-*.md` files match it, and say so in the gate card.

**Repo documentation sweep.** This is where user-facing docs get checked and fixed — one place, at the end, instead of a review finding plus a fix round. Read `config.yml` → `docs:` for the doc surface (files/dirs/globs); absent means `README*` at the repo root plus `docs/` if it exists; `docs: []` skips the sweep, say so on the gate card. Two passes, grep scopes and you judge:

1. **Candidate-find.** From `git diff --stat` and the commit subjects, list the changed surface: renamed/removed/added symbols, CLI flags, config keys, env vars, routes, file paths, defaults, test counts a README quotes. `grep` the doc surface for each. Every hit is a candidate.
2. **Judge.** Grep only finds docs that name the symbol. Also read each doc in the changed area's neighbourhood and ask whether what it *claims* still matches what the code now *does*. The reflector's summary may carry a `docs likely affected:` line — start there.

For each stale claim, write the corrected fact. Then, **after the user approves the list at the gate** (it appears under NEEDS YOU as `docs: <file> — <claim> → <fact>`, one line each), apply the edits directly — prose docs are not source code, and this is the one repo write `/wrapup` makes. Append a `docs(...)` commit to `commits-draft.md` for them. Also confirm the cheap case: any doc file `architecture.md` listed in the blast radius that the diff didn't touch is a likely missed update — same list. Skip the sweep on a diff that touches no behaviour (pure refactor, tests only) and say so.

Check for residual artifacts one more time:

- No `console.log`, `print(`, debug logging
- No `TODO` without a tracking link
- No `.skip()` or `xit(`
- No `--no-verify` traces
- No commented-out code from this REQ

Surface any findings. The gate prompt will ask the user to clean them up before the PR opens.

### 1b. Write the design as built

`architecture.md` is the plan the gates approved; by now tasks have changed at implement and review has changed more. This step brings the file up to date **beside** the plan, never over it, so the design is right when someone reads it — and so the record (3b) can carry it into the repo, since the working set is local and may be removed once the run is over.

Read, here and not at preflight: `architecture.md` whole; each task's *Goal* line (`tasks/TASK-*.md`, the Goal line only) with `taskStatus` from `pipeline-state.json`; `commits-draft.md`; `verification.md` up to and including "Findings at a glance". Never `review-log.md` (preflight 3 names this exception). Step 1's `--stat` gives the files and their +/-.

Then edit `.adlc/<REQ_PATH>/architecture.md`:

1. **Leave `## Blast radius` untouched.** It is the plan. The cockpit's planned-vs-actual pages, the story's `◆`/`◇` rule and step 1's own mismatch check on a re-run all read it as the plan; rewriting it would mark every file planned.
2. **Mark the Task DAG in place.** Each task's line ends with its outcome — `· done`, `· changed — <how, one clause>`, `· dropped — <why>`. A task or fix round the plan did not have goes in as a new line under the tier it ran in, ending `· added — <why>`. Never rewrite a task's planned text.
3. **Redraw the Mermaid diagram only if a component was added or removed.** A changed file inside a component the diagram already shows is no reason to redraw it.
4. **Fill `## As built`** — the template's last section; append it to a file that has none — with two tables:

   ```markdown
   ## As built

   | path | planned? | +/- |
   |---|---|---|
   | src/api/payments/RetryPolicy.cs | yes | +88/-0 |
   | tests/helpers/FakeProvider.cs | no | +41/-0 |

   | planned → built | decided at | why |
   |---|---|---|
   | key store in payments/ → in payments/gateway/ | TASK-002 | payments keeps its stores there |
   | — → FakeProvider test helper | TASK-004 | the retry tests needed a provider that fails on demand |
   ```

   `planned?` is `yes` when the path is in `## Blast radius`. `decided at` is the task, finding or ADR where the change was decided (`TASK-003`, `M1`, `ADR-007`). A build that matched the plan gets one deviations row: `as planned | — | —`.

On a re-run (a `revise` at the ship gate), redo the marks and replace `## As built`; never add a second one.

### 2. Draft the PR

Write `.adlc/<REQ_PATH>/pr-draft.md` from `.adlc/templates/pr-template.md` — read the template *here*, not at preflight. (Fall back to `$TOOLKIT_PATH/templates/pr-template.md` if this vault predates it; `/config templates` adds the vault copy.)

Filling notes the template can't carry:

- **Title** — match the project's commit/PR title convention from `context/conventions.md`. Conventional Commits if the project uses it; otherwise mirror recent merged PRs.
- **Summary** — the spec's Goal, rewritten in past tense. Step 7c adds the story's `SAY IT TO YOUR LEAD` under it, unless `config.yml.autonomy.summary` is `false`.
- **Acceptance criteria** — reproduce the spec's checklist, each item marked ✓ with a short note on how `/review` verified it.
- **Changes** — grouped by module or file group; structural, not a file-by-file diff.
- **Lessons captured / Vault references consulted** — leave until after step 3; the verdicts don't exist yet.

### 3. Update the vault — knowledge

Knowledge capture happens in two halves: candidates were surfaced upstream (during /implement and /review) into `.adlc/<REQ_PATH>/lesson-candidates.md`. This step issues a verdict on each candidate and writes the resulting lessons, gotchas, and other vault entries.

#### Process candidates

1. **Read `lesson-candidates.md`.** If the file doesn't exist, do a sweep over `verification.md` and `commits-draft.md` asking "did anything recurring or instructive surface that should become a candidate?" (Open `review-log.md` only if a verdict entry lacks the detail to judge.) Append any to `lesson-candidates.md`, then continue. A complete REQ that genuinely produced zero candidates is rare — the more common cause of an empty file is missed capture upstream.

2. **Check each candidate against what already exists — on this branch and on the base branch.** Existing lessons are found by filename, not by reading them: `ls .adlc/knowledge/lessons/` for the working tree, and for the team's merged state:

   ```sh
   git -C <workPath> ls-tree --name-only origin/<base-branch>:<vaultDir>/knowledge/lessons/
   git -C <workPath> log -1 --format=%cr origin/<base-branch>      # how stale that view is — goes in the gate card
   ```

   `<workPath>` and `<base-branch>` come from `pipeline-state.json` (you already used them at step 1). **Always the `git -C <workPath>` form**: run from a subdirectory, `ls-tree` exits 0 with *empty* output and the check silently passes everything. If `origin/<base-branch>` does not exist (no remote, not fetched) git exits 128 and touches nothing — skip this half and say so in the gate card (`cross-branch dedup skipped: origin/<base> not found`). These are git **reads**; the git-mutation ban does not cover `ls-tree` or `log`. Fetching is the user's job — the toolkit never runs a network git op — which is why the merge checklist starts with `git fetch`.

   A candidate whose Claim matches a lesson that exists only on `origin/<base-branch>` is a duplicate of something a teammate already promoted: `discard — duplicate of LESSON-… (on <base>, not merged here yet)`.

3. **For each candidate, issue exactly one verdict:**
   - **`promote`** — write a full lesson. See "Lessons" below.
   - **`demote-to-gotcha`** — write a file-scoped gotcha. See "Gotchas" below.
   - **`discard`** — explain in one line why (trivial, already captured by LESSON-…, duplicate of CAND-M, etc.).

4. **Append verdicts** to `lesson-candidates.md` under a `## Candidate verdicts` heading at the bottom:

   ```markdown
   ## Candidate verdicts

   | Candidate | Verdict | Target / Reason | Detectable |
   |---|---|---|---|
   | CAND-001 | promote | LESSON-REQ-042-1 | no |
   | CAND-002 | promote | LESSON-REQ-042-2 | grep — `firestore.indexes.json` must list every compound `where` |
   | CAND-003 | demote-to-gotcha | ^g14 | no |
   | CAND-004 | discard | duplicate of LESSON-REQ-031-2 (on main, not merged here yet) | |
   | CAND-005 | discard | trivial — one-off, no recurring pattern | |
   ```

   `Detectable` asks one question of every `promote` and `demote-to-gotcha`: could a machine catch a violation — a grep over the diff, a lint rule, a test? Anything but `no` goes on the gate card under **Promotion candidates** with the one-line check written out, and into the stub's `Detectable` row. The user decides whether it becomes a `verify.sensors` entry in `config.yml`, a rule line in `context/conventions.md`, or a lint rule they write; when one exists, the lesson's `Enforced by` row is filled and the lesson leaves the reflector's repeated-mistake pass and the knowledge hook — a sensor owns it now. Knowledge a machine can check becomes a check; prose keeps only what needs judgment.

#### Lessons

- For each `promote` verdict, draft a new `.adlc/knowledge/lessons/LESSON-<REQ_ID>-<n>-<slug>.md` from `templates/lesson-template.md`. The ID is namespaced under this REQ — grammar and scan in `$TOOLKIT_PATH/core/VAULT-LAYOUT.md` → `mint(lesson)`:

  ```sh
  ls .adlc/knowledge/lessons/ | sed -n 's/^LESSON-<REQ_ID>-\([0-9][0-9]*\)-.*/\1/p' | sort -n | tail -1
  ```

  → that + 1, or `1`. Never a vault-wide count, and never by reading the lesson files. Legacy `LESSON-NNN` files in the vault are frozen; do not continue their sequence. Fill the `^L-<REQ_ID>-<n>` anchor.
- Fill the **table only** — title with anchor, then the 9 rows (`Tags` 2–5 tokens naming the component or domain as the blast radius names them; `Lesson` is the one sentence, written as a do/don't; `Saw in` is a repo-relative `path:line` — the knowledge hook matches on its directory, so name the real one; `Detectable` from the verdict table; `Enforced by` is `—` until a sensor exists). Nothing below the rule: the grown sections are filled when the lesson recurs in a future REQ, per the template's "born minimal, grown on demand" instruction. `critical` severity means *always-read* — every implementer sees it at dispatch — so reserve it for what must never repeat, not for what merely hurt.
- If the new lesson replaces an existing one, fill `Supersedes` and add the `STATUS: superseded by …` banner to the top of the old file (template header says how). Never delete the old file.
- `knowledge/lessons.md` is rebuilt at step 4 — no `index.md` row to add, and nothing to edit in `lessons.md` by hand.

If the verify phase produced reflector findings tagged `vault-stale`, draft updates to existing lessons (don't auto-apply — show them to the user as part of the gate prompt). When the finding says a lesson is outdated rather than wrong, supersession is usually the right shape.

#### Gotchas

- For each `demote-to-gotcha` verdict, **plus** any "non-obvious codebase behavior we discovered or preserved" that emerged this REQ (even if not in `lesson-candidates.md`), append a new entry to `.adlc/knowledge/gotchas.md`.
- Get the next `^g##` anchor by grepping anchors only — `grep -o '\^g[0-9]\+' .adlc/knowledge/gotchas.md | tail -1` — not by reading the file. `gotchas.md` is consolidated and grows forever; reading it whole makes wrap-up cost more with every REQ it succeeds at.
- Use the shape from `templates/gotcha-template.md`.

#### Concepts

- If a new pattern was introduced, draft `.adlc/knowledge/concepts/<slug>.md`.
- If a stub was created during `/architect`, fill it in now with what was actually learned.

#### Components

- If the REQ touched a major module without a component page, draft `.adlc/knowledge/components/<slug>.md`.
- If a stub exists, update it: add this REQ to the "Touched by" list, refresh the architecture summary if it changed.

#### ADRs

- If an ADR was proposed during `/architect` and the user accepted it at the architect gate, confirm its status is `accepted` and it's in `decisions.md`.
- If an ADR needs to be superseded by something this REQ established, draft the supersession.

### 3b. Write the record

The record is the one file about this REQ that outlives its folder. It lives **beside** the folder, not in it — `.adlc/<REQ_PATH>.md` (`specs/REQ-042-slug.md` next to `specs/REQ-042-slug/`; `VAULT-LAYOUT.md` → `record(ID)`). It is committed; the folder is the local working set. Write it once, here. After this step only these edit it: step 7c, which replaces the `## Goal` body and fills `## Story` later in this same run; the ship gate's `approve`, which adds the phase-5 line to `## Trail` and fills the header's `Status` and ship date (*Gate clearance*); and the append-only `## Later` section (`/bugfix` adds a line when a bug traces back).

Copy `.adlc/templates/record-template.md` (toolkit fallback `$TOOLKIT_PATH/templates/record-template.md`, same rule as step 2) to `.adlc/<REQ_PATH>.md` and fill it from what you already have open — do not open anything new for it:

| Section | Source |
|---|---|
| Header table | `pipeline-state.json` (path kind, branch, rounds, PR), `git log --oneline <base>..HEAD` and `--shortstat` (commits, lines), `usage.json` if present. `Status` is `at the ship gate` and the second date in `Opened → shipped` is `—` until the ship gate's `approve`. `Source` gets ` · plan pl-NNN` after the issue link when `pipeline-state.json` has a `plan` field |
| Goal | `requirement.md` Goal, past tense (you wrote this for the PR body at step 2 — reuse it). A stand-in: step 7c replaces it with the debrief's `IN ONE BREATH`, past tense |
| Acceptance criteria | `requirement.md`, ticked from `verification.md`'s cross-check |
| What changed | `architecture.md` blast-radius table, paths only; two to four sentences of approach |
| Design as built | step 1b: the Mermaid diagram from `architecture.md` (as redrawn, or as planned) and the deviations table from `## As built` (`planned → built · decided at · why`). Not the files table — What changed has the paths |
| Story | a stand-in line, `_(filled at step 7c from the ship story)_` — step 7c replaces it with the ship story's `SAY IT TO YOUR LEAD` (when the story has it) and `WHAT TO WATCH` |
| Decisions | ADRs touched this REQ; gate decisions from `pipeline-state.notes` |
| Trail | `pipeline-state.phases` (1.10): one line per phase, phases 1–4 here (the ship line is added at the ship gate's `approve`) — `3 implement · 2 rounds (revise · typed → approve · viewed 4/7 · via pane) · 6 agents · 14m` — then the findings decisions as a short table (`id · severity · decision · reason`). Rounds and agents counted from the block; a round's `viewed`, then its `via` (1.12: `· via pane` when it was answered from the cockpit, `· typed` otherwise; nothing for a round without `via`, which predates 1.12) and its `compactions` (`· 1 compaction`) ride after its decision, in that order — `trail stats` reads them back. **Asks are never rounds** (1.15): a `debrief` round goes in its own clause after the rounds of the phase it was recorded in, its note quoted in full — `5 ship · 1 round (approve · via pane) · asks: debrief "lead · why retry in the gateway" · 3 agents · 11m`; a `"` inside a note becomes `'`. An item that began on an older toolkit may also hold `predict` or `summary` rounds; write them in the same clause. `trail stats` counts `"skip"` as skipped. Durations from `startedAt` to the last round. No paths, no session ids. Absent block → `Trail: not recorded (pre-1.10)`. |
| Verification | `verification.md` verdict line, tests added, the `verify:` runs it quotes, the ui line |
| Knowledge | IDs from step 3's verdict table and the gotcha/concept/component pages you touched |
| Follow-ups | `verification.md` follow-ups + anything deferred at a gate |

**Budget 8KB** — the budget hook refuses more. If you are near it, trim in this order: `## Design as built` down to the diagram and the deviations table (drop any prose under them), then `## Story` down to `SAY IT TO YOUR LEAD`, then the Goal and What-changed prose — not the other tables. Links go to `knowledge/…` by anchor and to work items by ID; never link into `<REQ_PATH>/` — on a teammate's clone that folder does not exist.

### 4. Update the navigation files

#### `.adlc/hot.md`

**Never load the whole file.** Entries go at the top, so read at most its first few lines to match the format — the body below is never needed to write a new entry.

Append one entry per artifact created:

```markdown
## [YYYY-MM-DD] lesson | L-REQ-NNN-1 — <title>
## [YYYY-MM-DD] gotcha | G-NN — <title>
## [YYYY-MM-DD] adr-accepted | ADR-NNN — <title>
## [YYYY-MM-DD] concept | <name> — first captured
```

The REQ's own line, `req-shipped`, is written at the ship gate's `approve`, not here.

**Rotate past 500 lines — here, every time.** After appending, `wc -l`. If the file is over 500 lines, cut everything from the 501st line down (the oldest entries — newest are at the top) and prepend it to `.adlc/hot-archive-<YYYY>.md` (the year of the oldest cut entry; create with a one-line header if absent). Add or keep one row for the archive in `index.md`. Nothing is deleted; Obsidian still searches both. Measured before this rule: 3,860 lines, 754KB, "truncate when unwieldy" never fired because nobody was the one to call it unwieldy.

#### `.adlc/knowledge/lessons.md`, `.adlc/index.md`, `.adlc/decisions.md` — generated, never edited

Run the generators; do not open these files:

```sh
node $TOOLKIT_PATH/scripts/adlc.mjs lessons --vault .adlc    # one line per lesson, from the stubs' header tables
node $TOOLKIT_PATH/scripts/adlc.mjs index   --vault .adlc    # index.md (records, in-flight folders, ADRs, concepts, components) + decisions.md (ADR ledger)
```

Each prints a one-line summary (`lessons.md rebuilt: 312 lessons · 4 critical · …`, `index: 94 REQ · 12 BUG · …`) — put both lines in the gate card. They rewrite the **whole file** from header lines only, so cost does not grow with the vault; a `merge=union` duplicate on `lessons.md` is cleared by the rebuild. The Claude adapter refuses a hand edit to any of the three (they carry `<!-- GENERATED`); on another adapter the rule is the same, just unenforced. `index.md` keeps everything under its `## Reference` heading verbatim — that section is the one hand-maintained part.

#### `.adlc/now.md`

Keep this REQ's row in the active table at phase 5; the ship gate's `approve` removes it.

**Budget: 1KB, and this step is where it holds.** `now.md` is the active-REQ table plus a one-line focus, read at every phase start by every skill. If it holds anything else — a sprint retrospective, a merge plan, notes — move that text verbatim to `sprints/<SPRINT-ID>.md` or the REQ folder it describes and leave a one-line pointer. A measured vault carried a 680-line retrospective here for two months after the REQs merged; every preflight paid ~17k tokens to read it. (The Claude adapter's budget hook refuses the write otherwise.)

#### `.adlc/glossary.md`

If new project-specific terms emerged, add them — test each candidate term with `grep` rather than reading the file to find out. Mark provisional definitions with `STATUS: needs verification`.

### 5. Draft the merge checklist

Write `.adlc/<REQ_PATH>/merge-checklist.md` from `.adlc/templates/merge-checklist-template.md` — read it *here*, not at preflight, same toolkit fallback as step 2. Substitute every `<placeholder>` with real values from `pipeline-state.json` and `config.yml`, and keep **only** the post-merge cleanup block matching `pipeline-state.isolation`: the template carries both `worktree` and `branch`, the written file carries one. A vault copy from an older toolkit may end with a *Notify Claude* section asking for a `merged` reply: leave it out, and offer `/config templates`.

### 5a. Draft source write-back (optional, gated)

Only if `config.yml.sources.write` includes the issue tracker **and** this REQ was seeded from (or links to) an issue. Otherwise skip this step entirely.

- **Draft, don't send.** Write the proposed write-back into `.adlc/<REQ_PATH>/source-writeback.md`: the target issue, the comment text (e.g. "Addressed in PR <link> — REQ-NNN-<slug>"), and any status transition (e.g. `→ In Review`). Use the PR link only if one exists yet; otherwise leave a placeholder the user fills after opening the PR.
- **Never auto-submit.** This is surfaced at the wrap-up gate as a proposed action and executed only on explicit approval, using the resolved mechanism (`gh issue comment` / MCP / etc.). External writes always stop for your explicit OK — even under `/autopilot`.
- **Capped.** Under `/proceed`, the user approves it at the gate like everything else. Under `/autopilot`, it is additionally capped by `autonomy.sources` (default `read-only` ⇒ never auto-sent) and `sources.write`.

### 6. Update pipeline state

```json
"currentPhase": 5,
"completedPhases": [0, 1, 2, 3, 4, 5],
"gateState": "awaiting",
"currentPhaseGate": "ship"
```

### 7. Write the gate marker

Per GATE-PROTOCOL → *The marker*, after step 7c has written the debrief:

```
Phase: ship
REQ: REQ-NNN-<slug>
Gate: 5/5
Awaiting: review the PR draft and vault updates, then approve to end the run.
Ask: <the verdict line, as a question>
Options:
  - approve — ends the run; you commit and open the PR from the checklist
  - revise <what> — I change the PR draft or vault updates, ask again
  - abort — stops this REQ before the PR; nothing is finalized
Recommended: <label>
Files:
  - .adlc/<REQ_PATH>/pr-draft.md
  - .adlc/<REQ_PATH>/merge-checklist.md
  - .adlc/<REQ_PATH>.md   (the record)
  - .adlc/<REQ_PATH>/debrief.md   (the story, step 7c)
  - New / updated vault files (see below)
```

### 7c. Write the debrief

**This runs before steps 6, 7 and 8**: with no marker on disk yet, the story's ask can be put.

1. Run `/debrief` steps 1–4 for this REQ with `--gate ship` (`$TOOLKIT_PATH/core/skills/debrief.md`): the reader condition from the trail, the inputs, and the full story in `debrief.md`, replacing the review gate's. This is where the story's ask is put, once per REQ, as in 1.14: unless a `debrief` round already exists (reuse it), ask who it is for and what they want to answer (debrief step 2) — no gate marker exists yet at this point, so on Claude it is one question dialog and the turn goes on. It is skipped, with `skip` recorded and debrief step 2's default reader (`handover` when the trail says handover, else `lead`), under `/autopilot` and `/sprint` — a `pipeline-runner`'s `/wrapup` runs this step all the same, so the ship story and step 2's record sections are always written here — and on an assistant with no question dialog. Do not run its step 5: this card shows the story's first sentence, and no line of it may start with `DEBRIEF · `.
2. Lift `IN ONE BREATH` from `.adlc/<REQ_PATH>/debrief.md`, put it into the past tense, and replace the body of the record's `## Goal` with it (the record from step 3b). Then replace the `## Story` stand-in with two short paragraphs from the same story: `SAY IT TO YOUR LEAD` as written, and `WHAT TO WATCH` with its pointers. Touch nothing else in the record, and keep it under the 8KB cap (3b's trim order).
3. **The summary, shown by default.** Copy the story's `SAY IT TO YOUR LEAD`, as written, into `pr-draft.md` under `### Summary`, as its own paragraph after the one from step 2; on a re-run, replace that paragraph. With `config.yml.autonomy.summary: false` the story has no such section (debrief step 4), so the PR draft and the record's `## Story` carry none. Nobody is asked for a summary either way.

Then, in the same turn, write the state (step 6), the marker (step 7) and the card (step 8).

### 8. Emit the gate card

Emit the gate per `$TOOLKIT_PATH/core/GATE-PROTOCOL.md`. A wrap-up gate's body is the **PR + vault capture + merge checklist**. Map:

- **Header** — `GATE 5/5 · Wrap up · REQ-NNN-<slug>`.
- **Verdict** — e.g. "PR + vault ready — approve to end the run", or flag if the final sanity check surfaced anything.
- **IN ONE BREATH** — the story's first sentence (step 7c), one line, right after the verdict (GATE-PROTOCOL → *The story is part of every card*).
- **READY** — PR title + `pr-draft.md` (files changed, +/-); `merge-checklist.md`; the record (`<REQ_PATH>.md`, size); `architecture.md` brought up to date (step 1b: `<k>` deviations, or `as planned`); vault capture in one compact line (candidates considered `<N>`; promoted `<L-REQ-NNN-n>`; gotchas `<^gNN>`; ADRs/concepts/components/glossary/hot as applicable), then the dedup basis: `dedup vs origin/<base> as of <age>` or `cross-branch dedup skipped: origin/<base> not found`. The age is the honest signal — a week-old fetch makes the check weaker, and the card shows it rather than hiding it.
- **NEEDS YOU** — only genuine calls: the repo-doc list from step 1 (`docs: <file> — <claim> → <fact>`, applied on approve); **Promotion candidates** from step 3 (`L-REQ-NNN-n — detectable by <grep|lint|test>: <the check>` — pick a home for the check, or `later`); a drafted issue-tracker write-back awaiting your OK (never auto-sent); a "no knowledge captured — is that right?" confirmation; any unresolved final-sanity item. Omit if none.
- **CHECKS** — final diff sanity as one compact `✓ / ⚠` line: blast radius matches architecture · user-facing docs swept (`N` stale claims listed / none / skipped) · no debug artifacts · no `--no-verify` · commit drafts all in git log.
Every section label in the card is followed by **at least two spaces** before its text (or ends the line): the cockpit's card parser reads a label only then, and with one space the line joins the section above. Continuation lines start with spaces.

- **DEBRIEF** — the first sentence of the story's `WHAT TO WATCH` (step 7c), with a `⚠` in front, wrapped to two lines at most; the story's first sentence is already on the card as `IN ONE BREATH`. The marker's `Files:` names the full story. The label is `DEBRIEF` alone — never `DEBRIEF · `, which the trail hook reads as a story turn, not a gate.
- **SAY IT** — the story's `SAY IT TO YOUR LEAD`, its three sentences as written, wrapped to the card's width. Omit when the story has no such section (`autonomy.summary: false`).
- **MY READ** — recommendation + one-line why.
- **Decision** — the last line, `Decision →`, with the same options as the marker: **approve** (ends the run — the user commits and opens the PR from the checklist), **revise** (adjust PR draft or vault updates), **abort** (stop before the PR; nothing is finalized). Mark the one `MY READ` names `(recommended)`. Then end your turn: the user's reply is the answer (GATE-PROTOCOL invariant 5).

Example shape (each label is followed by at least two spaces — the mod's parser needs them — and every label's text starts at the same column):

```
GATE 5/5 · Wrap up · REQ-NNN-<slug>
   PR + vault ready — approve to end the run
IN ONE BREATH  Payment calls now retry with backoff, not fail checkout.

READY         PR: feat(pay): retry with backoff — pr-draft.md · 9 files, +240/-37
              merge-checklist.md · architecture.md as built: 2 deviations
              knowledge saved: lesson L-REQ-042-1 · gotcha g14 · ADR-007 confirmed
              dedup vs origin/main as of 2 days ago · 1 candidate already on main
NEEDS YOU     ⚠ drafted, not sent: comment on issue #842 and a move to
              'In Review' — see source-writeback.md

CHECKS        ✓ changed files match the plan · ✓ docs updated · ✓ no debug
              ✓ no --no-verify · ✓ commits in log

DEBRIEF       ⚠ The retry cap lives in config, so it can be raised without
              a code review (appsettings.json:22).
SAY IT        "I made payment calls retry with backoff, so a blip no
              longer fails checkout. I checked the retry tests and the
              timeout path. The one thing to watch is the cap in config."

MY READ       approve — clean wrap; the write-back is the only thing awaiting you

Decision →    approve (recommended — ends the run; you open the PR) ·
              revise <what> · abort (stops before the PR)
```

## Gate clearance

**The answer is the user's next message.** Read its first words for the option — `approve`, `revise …`, `abort` — and treat the rest as their note. A reply that names no option is not an answer: respond to it, then end the turn with the `Decision →` line again; the marker stays. A reply whose last line is a cockpit address for another item, another gate or an older round is not an answer either (GATE-PROTOCOL → *The address*): say so in one line, re-emit the card, and end the turn.

**Record the answer first, whatever it is** — `node $TOOLKIT_PATH/scripts/adlc.mjs trail gate --vault .adlc --req <REQ_PATH> --decision <option> --note "<the reply, verbatim>"` — then take the branch below. The trail (`$TOOLKIT_PATH/core/GATE-PROTOCOL.md` → *The trail*) is how the cockpit and the record know what was decided and in whose words. If the conversation was compacted since the card, re-read this file, GATE-PROTOCOL and the marker first (GATE-PROTOCOL → *Compaction at a gate*).

If `approve` — **the run ends here**, so do all of it before the turn ends:

1. **Apply what the gate approved.** The repo-doc edits listed under NEEDS YOU (step 1), with their `docs(...)` commit appended to `commits-draft.md`; and the issue-tracker write-back, only if the user OK'd it (step 5a). One that still needs the PR's link is the user's to post once the PR is open.
2. **Finish the record** (`.adlc/<REQ_PATH>.md`). Three edits, nothing else:
   - **The ship line in `## Trail`**, now that the ship round is decided: the phase-5 line, after phase 4's and before the findings table, in 3b's grammar — rounds, then the asks clause, then agents and duration: `- 5 ship · 1 round (approve · via pane) · asks: debrief "lead · why retry in the gateway" · 3 agents · 11m`. The `debrief` ask goes on the line of the phase it was recorded in — normally this one, since 7c puts it (phase 5).
   - Header `Status` → `shipped`.
   - Header `Opened → shipped` → both dates: the `—` becomes today. A record made from an older template calls that row `Opened → merged`; rename it.
3. Update `pipeline-state.json`: `gateState: "cleared"`, phase 5 in `completedPhases`, `status: "shipped"`, `shippedAt: "<now>"`.
4. Append one line to `hot.md`: `## [DATE] req-shipped | REQ-NNN-<slug> | <one-line description>`.
5. Remove this REQ from `now.md`: its row in the active table, and the focus line if it was the focus.
6. Rebuild `index.md` (`node $TOOLKIT_PATH/scripts/adlc.mjs index --vault .adlc`), so the item shows as shipped.
7. Delete `.awaiting-approval`.
8. In `commit`/`commit+push`, make the vault and docs commits now (*Constraints*), and push them in `commit+push`: everything above has to be on the branch before the PR opens. In `manual` it goes in the user's final commit, the checklist's first item.
9. **Tell the user the run is over.** Run the merge checklist (`merge-checklist.md`): commit, open the PR. What is in the PR is final for this REQ; merging or closing it decides whether it goes in, and nothing more is written here. Then say once: *"The working folder `.adlc/<REQ_PATH>/` is local and gitignored; remove or archive it whenever you like — the record stays."* It is a statement, not a question: never ask, never delete it yourself.

**Nothing is recorded after this.** Never look the PR up (`gh pr view`) or write its state down. A later `merged` reply is not an option: answer in one line — *"nothing is recorded after ship; the PR decides whether it goes in"* — and write nothing.

If `revise: ...`:

1. Apply revisions to pr-draft.md or vault updates. A revision that changes the code or the design re-runs step 1b.
2. Rewrite the story (step 7c's run of `/debrief` with `--gate ship` — the ask is reused, never put: the marker is on disk) and the record's `## Goal` and `## Story` and the PR draft's `### Summary` from it (7c items 2 and 3), then rewrite the marker, re-emit the gate card, and end the turn.

If `abort`:

1. Ask once, plainly, and end the turn — "This stops REQ-NNN before its PR. Abort?" — and act only on a yes in the next reply. Then roll back what makes sense.
2. Append to `hot.md`: `## [DATE] ship-aborted | REQ-NNN-<slug>`.

## Constraints

- **Git follows `git.mode`** (`.adlc/config.yml`, default `manual`). In `manual`, NEVER run `git add/commit/push` — the merge checklist exists because you don't run those. In `commit`/`commit+push`, you may commit the vault/lesson updates on the REQ's feature branch (and push it, ff-only, in `commit+push`) after the wrapup gate is approved. In **every** mode, NEVER run `gh pr create`, `gh pr merge`, branch deletes, force-pushes, or anything touching a protected branch — opening and merging the PR is always the user's.
- **Vault updates** go on the REQ's feature branch: committed by you in `commit`/`commit+push`, or left for the user's final commit in `manual`.
- **`pr-draft.md` is a draft.** The user can paste it into `gh pr create --body-file` or copy/paste into a web form. Don't auto-submit anywhere.
- **Source write-back is off unless `sources.write` lists the tracker, and always gated.** Even when configured, the comment/transition is drafted to `source-writeback.md` and sent only on explicit approval — never as a silent side effect. It's an external write: it always stops for your OK, and under `/autopilot` it is further limited by `autonomy.sources`.
- **Lessons are team artifacts.** They are namespaced under this REQ (never a vault-wide count), checked against the base branch before promotion, and land in the PR diff under `knowledge/lessons/` where the reviewer can push back on them like on code. A lesson that duplicates one already on the base branch is a discard, not a second copy.
- **Capture liberally as candidates, prune deliberately at verdict.** Candidates are cheap — one line in a scratch file. Lessons are precious — the vault stays high-signal because the verdict step is rigorous, not because the candidate bar is high. Silent zero-capture is a failure mode: if no candidates surfaced upstream and the sweep over `verification.md` finds nothing either, ask the user at the gate — "We didn't capture any lessons from this one. Does that sound right, or should I take another look?" — don't pass silently.

## Output artifacts

- `.adlc/<REQ_PATH>/architecture.md` — brought up to date at step 1b: the Task DAG marked, `## As built` filled; `## Blast radius` left as planned
- `.adlc/<REQ_PATH>/debrief.md` — the ship story (step 7c)
- `.adlc/<REQ_PATH>/pr-draft.md`
- `.adlc/<REQ_PATH>/merge-checklist.md`
- `.adlc/<REQ_PATH>/lesson-candidates.md` (now includes the `## Candidate verdicts` table appended at the bottom; retained after wrapup as decision history)
- `.adlc/<REQ_PATH>/source-writeback.md` (only when `sources.write` is configured and a write-back was drafted at step 5a)
- `.adlc/<REQ_PATH>.md` — the record (new, ≤8KB, committed; its `## Design as built` from step 1b, its `## Story` and Goal from step 7c, its phase-5 Trail line, `Status` and ship date at `approve`)
- New / updated vault files: `lessons/` stubs, `knowledge/lessons.md` (generated), `gotchas.md`, `concepts/`, `components/`, `architecture/`, `index.md` + `decisions.md` (generated), `hot.md`, `now.md`, `glossary.md`
- Updates to `pipeline-state.json` — the last one, `status: "shipped"`, at `approve`
