# Changelog

All notable changes to the ADLC toolkit. The toolkit version lives in `core/manifest.json` → `version`.

Labels used below: **[breaking]** needs action on update, **[protocol]** changes how a skill behaves, **[vault-format]** changes on-disk vault layout, **[tooling]** install/build only.

## [Unreleased]

### Fixed

- **The flightdeck can see a REQ whose folder lives only in its worktree** (`adlc-flightdeck` v0.12.1, BUG-001) **[tooling]**. In worktree mode the REQ's folder is written inside the worktree, and the mod read only the main checkout's vault, so the band showed another REQ while that one sat at its gate. The mod now asks `git worktree list` (at most once a minute, never while drawing) and takes a worktree's folder only when its `pipeline-state.json` names that worktree; old copies of other REQs in worktrees stay hidden, and a REQ in both places shows once (the worktree's copy while it is active). The compact brief names the worktree's files by their full path. On update: update the mod; nothing to migrate.

### The flightdeck draws through the A2UI catalog, and shows Claude's note at a gate (`adlc-flightdeck` v0.12.0) **[tooling]**

The catalog locked in REQ-003 was a contract nothing drew from, and the note `ui aside` writes at a gate was stored but never shown. Every later UI piece (live cards, the 1.18 export) would have had to be drawn twice.

- **One drawing path.** The band and every phase page are built as A2UI messages in memory (`hooks/surfaces.ts`), folded by a pure processor (`hooks/a2ui.ts`) and drawn by one adapter (a small function that draws one component) per catalog component (`hooks/mapper.tsx`). Actions are data; the mapper hands each adapter the real function, so an option press is the same Button and the same reply as before. The chrome, the parts of the screen no catalog component names (the GATE line, the compact-first row, the compose row, the band's buttons), is drawn by the component it sits in, from bound data (ADR-005, the decision record for this design). Nothing on screen changes.
- **Proven, not assumed.** 67 drawn trees captured from 0.11.0 before the change (REQ, BUG and `/task` pages, every tab state, width class and fold, the band rows) must equal today's; a golden that differs is a bug, never a refresh. A hook-suite test fails when a keyed Button is pressed by no test. Every surface the builder makes for those pages and for Claude's note passes the CLI's own catalog check (`tests/hooks/flightdeck-catalog.test.mjs`, in the hook suite; skipped with `catalog check NOT run` where `claude` is not on the PATH, failing instead when `CI` is set), and a Node test holds the processor to the CLI's `fold`: the same surfaces on valid messages, stricter on four named cases.
- **Claude's note.** At an open gate's page, at max height only, the mod draws `<REQ>/ui/aside.json` under a dim `Claude's note` label, below the evidence and above the options, and keeps it there after a reply while the gate is open. It re-checks the note itself (`hooks/aside.ts`): only `aside:<REQ id>`, only for the gate the marker names and not older than it; over 12 components or 4096 bytes is one dim line; components the model may not use, a `Callout` with no `FileLink`, any action but `openFile`, any path that is not repo-relative, any `line` that is not a whole number from 1 are dropped and counted (`· n dropped`). A symlinked file is not read, control characters become spaces, ids except the root get an `aside-` prefix, a diagram draws as source, and a diagram or a key-value list draws at most 8 rows. A Node test holds the mod's copy of the rules to the catalog and `adlc-ui.mjs`: stricter is allowed, looser fails.
- **The band knows its state** (plan v1.17 §3: blocked › gate › findings › fanout › running › boundary › idle), from the mod's own events. It looks the same in each state for now; a change writes `band: <state> (<cause>)` to the debug log.
- **Fixed:** the band's `resume` never worked — the engine refuses a mod's prompt that starts with `/`. It now runs `/proceed <id>` (or `/bugfix <id>`) through `$.command.run`, with a toast when refused; pressed again while it runs, it runs once.
- **Fixed:** when the engine refused a rescan's timer, rescans stopped for the session, because the mod can't see the refusal. A rescan queued more than 5 s ago now counts as lost and the next trigger queues it again. A timer call that throws at once is still caught, a late clock answer can no longer stamp a newer queue, and a clock that throws or rejects can no longer leave a rescan queued with no timer.
- **Fixed:** the reply-lock test pressed a button 0.11.0 correctly hides; it now checks the button is absent.
- File links keep 0.11.0's behaviour and do not mark a file viewed, though the catalog says they do (a follow-up). Mod tests 202 → 466; hook tests 118 → 125. Mod README *How the band and pages are drawn* and *Claude's note*. Plans: v1.17 `## Applied`; v1.16 live cards is now mod 0.13.0, on this renderer. Adapters regenerated (the goldens are copied too, 1.4 MB). Toolkit version not bumped.
- **On update:** update the mod (`/plugin` → adlc-mods → update). Nothing to migrate. No skill writes an aside yet (that is 1.17.1); one written by hand with `ui aside` now shows.

### `adlc.mjs ui` — check A2UI against the catalog, and the model's note at a gate **[protocol]** **[tooling]**

The cockpit's next renderer will draw from A2UI (a JSON format for UI) described by `core/ui/adlc-catalog.v1.json`, but nothing could check a surface against that catalog, and the model had no checked way to add its own note to a gate.

- **The catalog is locked as v1** (no draft mark). It decides which components a model may use, that an aside's surface is named `aside:<REQ id>`, and the size limits. Three aside rules are fixed in the script instead: the only action is an `openFile` call, file paths must be repo-relative, and a `Callout` needs a `FileLink`.
- **`ui validate [--catalog <path>] [--surface <file>]`** checks the catalog itself, or folds A2UI messages (one JSON message or JSONL) into surfaces and checks each. One line per problem — `<surface> · <component> · <rule> — <sentence>` — then `PASS` or `FAIL (n problems)`. Exit 0 pass, 1 problems, 2 usage.
- **`ui aside --req <id|path>`** is the one way to write an aside: a short note from the model, beside the gate's evidence, never instead of it. `--req` must name a REQ folder inside the vault; `--catalog` is taken only by `ui validate`, so an aside is always checked against the real catalog. Messages on stdin; written to `<REQ_PATH>/ui/aside.json` (one `createSurface` stamped with the gate) and logged to `ui/asides.jsonl`. It refuses, writing nothing, with no open marker, under `/autopilot` or `/sprint` (also when their state cannot be read), for any surface other than `aside:<REQ id>`, for hook-only components, over 12 components or 4096 bytes, for a `Callout` with no `FileLink`, and for any action but `openFile` on a repo-relative path. Rules: `core/GATE-PROTOCOL.md` → *The aside*.
- **`ui stats [--json]`** counts aside writes and bytes per REQ and gate.
- `core/VAULT-LAYOUT.md` names `ui/aside.json` and `ui/asides.jsonl` in the working set. Zero dependencies. Adapters regenerated.
- **On update:** nothing to do. No skill writes an aside yet. When this landed no renderer drew one either; `adlc-flightdeck` v0.12.0, above, now does.

### Planning — the layer above the REQ **[protocol]** **[vault-format]** **[tooling]**

Nothing sat above a single REQ: no roadmap, no dependencies between REQs, nowhere for work that is planned but not started. Planning a project meant a long one-off prompt, and its drafts fought the vault — committed drafts needed a `.gitignore` exception, every planned folder under `specs/` read as work in flight, planning IDs clashed with the ID scheme, and starting one needed a hand-written script.

- **`/roadmap`** — new skill. Reads whatever the project has (an idea, a PRD, an RFQ, an estimate, a tracker backlog, a repo) for the *roles* its parts fill, not for a format, and writes a dependency roadmap and one minimal draft spec per REQ; on request an estimate workbook and a playbook. It sizes itself: a run plan you approve first, and a one-REQ job is handed straight to `/spec` or `/task`. Modes `resync` (a source changed), `next` (what can start now), `issues` (record posted issue references), `challenge`. Its steps are modules in `core/skills/roadmap/`, each loaded only when selected and each overridable from `local/skills/roadmap/`. Guide: `docs/planning.md`.
- **`.adlc/plan/`** — new vault folder, committed: `roadmap.md`, `drafts/pl-NNN-<slug>.md`, `playbook.md`, the registers. Drafts stay out of `specs/` on purpose (`VAULT-LAYOUT.md` → *The plan folder*). Plan IDs are lowercase `pl-NNN`, so one never reads as a tracker key or matches the work-item pattern.
- **`promote(draft)`** — one rule in `VAULT-LAYOUT.md`, followed by `/spec`, `/task`, `/proceed` and `/autopilot`: each accepts `pl-012` (or the draft's path), mints the real REQ ID, opens its first gate on the draft's text without re-drafting, and writes the approved spec back over the draft once the REQ's branch exists. A draft whose `REQ` row is stamped never yields a second REQ; `/sprint` promotes its draft arguments through `/spec` first and its runner does the write-back in the worktree. The record's `Source` row carries the plan ID.
- **Plan gates** (`GATE-PROTOCOL.md`) — a gate with no REQ: marker at `.adlc/plan/.awaiting-approval`, no trail call. Added to the gitignore set, in `/init`'s block, and in this repo's own `.gitignore`.
- **No owners.** A plan never assigns work to people; an item is ready when its dependencies are merged, its inputs mitigated, and nothing in flight shares its `Touches`. For a team that needs a claim everyone can see, which the vault cannot give (working folders are local; `hot.md` union-merges two claims silently) — so `/roadmap` drafts issue text for a human to post and reads issue assignment as the claim. It never posts.
- **`plan-challenger`** — new agent. Attacks a plan through one lens (platform facts, alternatives, sequencing, risk) against current outside information. A finding is reported only with the plan line it contradicts, the evidence, and a pass of the swap test (would it be equally true of an unrelated project?). Rejected findings are logged and not raised again.
- **`pack-chat`** — `node scripts/adlc.mjs pack-chat` packs the same modules into one `SKILL.md` (`dist/chat/plan-with-adlc/`) for planning in a chat before a repo exists. `--check` reports a stale pack.
- **Fixed:** `/spec`, `/task` and `/bugfix` minted IDs off a folders-only scan while `VAULT-LAYOUT.md`'s `mint` rule scans folders and records; a merged item whose working set was deleted could have its number re-minted. All three now follow the rule, and the rule names `bugs/BUG-*`.
- **Fixed:** on a CRLF checkout (`core.autocrlf=true`) `build` and `sync` read no frontmatter — `parseFrontmatter` in `scripts/adlc.mjs` matched Unix line endings only — so every stub's description silently fell back to the manifest's one-line summary. It now normalises first, as `vault-gen.mjs` already did. If you synced from a Windows checkout, re-run `sync` to restore the full descriptions.
- `/status` shows an open plan gate (`.adlc/plan/.awaiting-approval`) above the REQ list. `pack-chat --check` says MISSING when the pack was never built and STALE only when it differs. `/config templates` no longer offers to copy the four planning templates into a vault.
- Templates: `roadmap`, `playbook`, `risk-register`, `gap-register`; the spec template is unchanged — planning rows are added to drafts by `/roadmap`, so an ordinary REQ never carries them. `templates/vault/.gitattributes` union-merges the two registers and the challenge log.
- `core/manifest.json`: 19 skills, 14 agents; `layout.flat` gains `plan`. Adapters regenerated. Version not bumped here.
- **On update:** run `/config migrate` in each project for the new `.gitignore` line and `.gitattributes` rules.

## [1.15.0] — unreleased

### The story at every gate — read it before you decide (`adlc-flightdeck` v0.11.0) **[protocol]** **[tooling]**

A gate showed its options first and its evidence under them, the debrief sat behind an `open ›` link, and the predict ask cost a whole turn right after the spec gate. Developers pressed before they read.

- **Predict is a dialog** (`/architect` preflight 5). One `AskUserQuestion`: *which files do you expect to change, and how?* — type the guess under *Other*, or `skip`, or `not sure` (recorded as `unsure`, shown as "couldn't guess yet"). The explorer flies in the same turn. On an assistant with no question dialog the text form (`ASK · Predict`) stays. `trail stats` tells `answered · unsure · skipped` apart, in folders and in records.
- **One rule for asks** (`core/GATE-PROTOCOL.md` → *The trail*): with a gate marker on disk no ask is put; with none, an ask answered by an option or one short line uses the dialog, an ask answered by a paragraph (the ship summary) is text that ends the turn. Gates never use the dialog. This replaces "the one dialog exception". The story's reader question (who it is for, what they want to answer) stays where 1.14 put it — asked once, at ship (`/wrapup` 7c), as a dialog — and on an assistant with no question dialog it is still not put (defaults, `skip` recorded); only predict keeps a text form there.
- **The story is written at every gate.** Each phase skill runs `/debrief --gate <phase>` right before its marker — spec 4a, architect 8a, implement 7a, review 7a, wrapup 7c — and again on every `revise`. One file, `debrief.md`, rewritten each time; the head says `gate: …`. The stories at spec, architect, implement and review put no ask: they use the trail's defaults (`for: lead`, or `handover`) and record nothing. Under `/autopilot` and `/sprint` the stories at gates 1–4 are written only where a person is paused, never at an auto-cleared gate; the ship story is always written by `/wrapup` 7c — a `pipeline-runner`'s included, with the ask skipped — so the record's `## Goal` and `## Story` are always filled. The card's verdict is followed by the story's `IN ONE BREATH` line at every gate.
- **The voice.** `core/skills/debrief.md` is rewritten: the developer speaks, in the first person, to the reader the ask picked, as if walking a senior through the change — plain sentences, a pointer at the end of the sentence that makes the claim, then one table or one Mermaid fence of five nodes or fewer where the section has a shape. The per-gate part — what each story may read (no git at spec), what each label holds there, and the two full examples — is a new reference, `core/DEBRIEF-GATES.md`, of which the skill reads only the `## <gate>` section it writes for; `debrief.md` stays about 12 KB, as in 1.14, though it is now read at five gates.
- **The mod draws the story above the options**, on the tab of the gate it was written for: GATE line → story → the phase's grids → the options, last. A gate with a story opens the band at full height. Every row is measured before it is drawn, so the page **folds to fit** the band (`fitStory`): sections fold bottom-up to `LABEL  gist ›`, FILES and FINDINGS last; on a band too short even when everything is folded, it collapses the story to one row and then scrolls and says so. Click a head to unfold. Two layouts from the design boards — the 18-column gutter from 110 columns, `SAY IT │ YOUR SUMMARY` side by side at ship; a list with one section open below 110. Tense by gate: `WHAT WILL CHANGE` before implement. The `debrief ›` link, the `open ›` button and the sub-view are gone; `/flight debrief` opens the live gate page at full height.
- **Diagrams and tables are drawn.** `mermaid-ascii` runs during the vault scan when `debrief.md` changes (never while the band draws) and the result is cached; a fence of more than five nodes, or no binary, shows as source with a one-time note. Pipe tables in a story section are drawn as grids with the usual column rules. The mod never actually ran `mermaid-ascii` before this, though the README said it did.
- **`/wrapup` writes the design as built** (new step 1b): the Task DAG in `architecture.md` is marked `done · changed · dropped · added` in place, the diagram redrawn only when a component came or went, and `## As built` appended with the files and the deviations (`planned → built · decided at · why`). `## Blast radius` is never touched — it is the plan the mod compares against.
- **The record carries the design and the story.** `## Design as built` (diagram + deviations) and `## Story` (SAY IT TO YOUR LEAD, WHAT TO WATCH); the budget is 8 KB (was 6; `adlc-budget.mjs`), trimmed in that order if near. The ship `approve` writes the phase-5 Trail line, with asks in their own clause (`· asks: predict "…" · summary "…" · debrief "…"`), never counted as rounds.
- `/implement` step 5 writes `verify-output.md`, so the implement card's checks have a file to point at. Card prose in all five skills says `GATE N/5 ·` (the form the hook and the mod parse). `YOU SAID` on the architect tab reads the prediction from the vault trail (it read the mod's own store and so never showed it).
- `core/manifest.json` → 1.15.0; mod 0.10.0 → 0.11.0; hook tests 37 → 43; mod tests 150 → 201. README, `docs/quickstart.md`, mod README *The story at the gate*. Adapters regenerated. Plan: `docs/plans/plan-v1.15-story.md`.
- **On update:** update the mod (`/plugin` → adlc-mods → update). Every gate now shows the story first; the predict question is a dialog. The story's reader question stays at ship. On Copilot, Codex, Gemini and Cursor, predict stays a text ask and the story's ask is not put. Nothing to migrate.

### Fix: a gate reply holds until the gate moves on (`adlc-flightdeck` v0.11.0) **[tooling]**

A reply pressed in the cockpit unlocked the gate as soon as Claude's turn ended. When Claude sent the work to a background agent (a review `fix all` round) and ended its turn, the marker was unchanged, so the card showed the same gate as awaiting with live options; a second press sent a duplicate reply, which was also counted as a round (`round 4` for round 3).

- The pending reply records the marker it answered. It lets go when the marker is rewritten or removed, when a turn ends with no agent still flying for that REQ, when a turn is aborted, or after 10 min if its turn never started. Typed replies are never held.
- While held, the GATE line reads `sent · <decision> — round N working · m:ss` and the options stay dimmed.
- Mod tests +1 (`gate reply lock`). Patch: `docs/plans/patches/fix-gate-reply-lock.py`.

## [1.14.0]

### The debrief — the story of a REQ, to retell it (`adlc-flightdeck` v0.10.0) **[protocol]** **[tooling]**

At `/wrapup` you approve work you may have skimmed, then have to explain it to your lead or hand it to someone else. Nothing wrote that story down, and nothing said how much of it you had actually seen.

- **`/debrief`** (new skill, `core/skills/debrief.md`) writes `debrief.md` into the REQ's working set (its local folder of pipeline files): IN ONE BREATH, WHY, WHAT CHANGED, HOW, WHAT WAS CHECKED, WHAT TO WATCH, SAY IT TO YOUR LEAD, QUESTIONS YOU MAY GET — a pointer on every claim. Run it at any phase. It writes no code and runs no git.
- **The reader** sets how deep it goes: `cold` (full story), `warm` (what changed since your last answer) or `handover` (files first). `trail reader --req <path>` works it out from the trail — few files viewed, pane-sent answers, a phase the decision-maker cleared, or a day since the last gate make it cold; rounds all by someone else make it a handover. The rule is one function, `readerOf`, in `adlc-trail.mjs`; its tests run under `node --test tests/hooks/*.test.mjs` (now `verify.test`).
- **One question, in a dialog** (the toolkit's decision record ADR-003): who it is for and the angle, asked once per REQ with `AskUserQuestion` and recorded as `trail gate --decision debrief`. It is the one dialog the pipeline puts; it is not a gate, and `trail gate` files it before an open gate round, never into it. Skipped under `/autopilot` and `/sprint`. `core/GATE-PROTOCOL.md` → *The trail* says so; invariant 5 points to it.
- **The reader question never opens while a gate is open** — `/debrief` from a gate's `debrief ›` link keeps the cockpit drawn, uses the defaults for that run and records nothing, so `/wrapup` still asks.
- **Answers you type no longer make the debrief cold** — only the cockpit records how many files you viewed, so a typed answer with no count reads as unknown, not unseen.
- **The trail** treats a turn with a line starting `DEBRIEF · ` as a story, not a gate. `trail stats` gains a `debrief` line and column.
- **`/wrapup`** runs the debrief (new step 7c) after your summary and before the ship card. The record's Goal becomes IN ONE BREATH, in the past tense. The card gains `DEBRIEF` (two lines), and `YOUR SUMMARY` under SAY IT: which changed files your summary names, and which it does not mention. `/autopilot` runs the debrief at the end, with the question skipped.
- **The mod's *Debrief* view** — from `debrief ›` on every GATE line, `open ›` on the ship tab's new DEBRIEF section, or `/flight debrief`. A board from 110 columns; below 110 a list of sections with one unfolded and capped at 8 screen rows (`… N more — widen to 110+ cols or open debrief.md`), drawn in one column from 84 and with columns dropped below the *narrow below* setting. An open gate's options come after the story.
- STATUS: needs verification — probe P10 (can the band keep options pinned under a body that scrolls?) passed `claude plugin test` on 2.1.319, but its live check in tmux was not run. The view is built for the "not pinned" answer. Steps: `docs/plans/probes/results-pin.md` → *To finish it*.
- `core/manifest.json` → 1.14.0; mod 0.9.0 → 0.10.0; README skill table, `docs/quickstart.md`, mod README *Debrief*. Mod tests: 127 → 150. Adapters regenerated.
- **On update:** update the mod (`/plugin` → adlc-mods → update). Your next `/wrapup` asks one more question and writes `debrief.md`; nothing else changes.

### Compact on approve, a context ring, agent numbers (`adlc-flightdeck` v0.9.0) **[protocol]** **[tooling]**

Long `/proceed` runs filled the context and the compact button was easy to forget, so the engine's own auto-compact hit mid-phase. ADR-002 lets the cockpit compact on its own — only when you opt in, only after an approve, and never at the cost of your answer.

- **Settings → _auto compact_** `off` (default) · `on approve` · `past compact at`. An `approve`-like answer (`approve, reject ADR-NNN` included) compacts first, then is sent; `revise`, `fix …`, `abort`, `merged` and the ship gate never compact. Pressed or typed alike: a typed approve is held (`compacting first — your reply follows`), then sent by the mod as your own message, one round recorded. Not held mid-turn or with a reply already pending; while compacting, another typed gate reply goes back in the prompt box so it cannot overtake the approve. `compact mode: never` turns it off.
- **A failed compaction still sends** — on the `compact first` toggle too, with `not compacted — sent as is (<why>)`. Before, a vetoed or refused compaction sent nothing. If the send fails, the reply is filled back into the prompt box.
- **Context ring** (`○ ◔ ◑ ◕ ●` + percent) before `history` on the REQ strip and before `resume` / `⤢` on the one-row band; amber at or past _compact at_; press to compact (bare compaction with no REQ focused; a toast mid-turn). Shown even with `compact mode: never`. The percent is now asked on every draw (5 s cache) and resets after a compaction.
- **Agent numbers** `#1 #2 …` under SO FAR, from the engine's `$.agent.list()` order (2 s cache); an agent that left keeps its last number, dimmed. The list's order against the one under the prompt is checked live, not by tests.
- Fix: the unreachable lane view crashed on any lane with a trail (`.map(h => …)` shadowed the JSX factory `h`).
- **`core/GATE-PROTOCOL.md` → _Compaction at a gate_**: "never on its own" becomes "with _auto compact_ on, it compacts after you approve, then sends your answer." ADR-002.
- Mod 0.8.1 → 0.9.0; README _Compact at a gate_, _The context ring_, _Agent numbers_, _Settings_. Mod tests: 87 → 113. Adapters regenerated.
- **On update:** update the mod (`/plugin` → adlc-mods → update). Nothing changes until you turn _auto compact_ on.

## [1.13.0]

### Where the toolkit lives, and where to get it **[vault-format]** **[tooling]**

A project knew neither. Each developer's toolkit path was baked into their installed stubs and nowhere else, so a project-local install (`--repo`, stubs pointing at `.adlc-toolkit`) broke for any teammate who kept the toolkit elsewhere — and nothing in a project said where the toolkit came from.

- **`.adlc/local.yml` → `toolkit.path`** — new per-developer file, gitignored (added to the `VAULT-LAYOUT.md` pattern set and `/init`'s block). `/init` step 12a writes it from the toolkit root it ran with; `/config migrate` step 9a back-fills it and its `.gitignore` line. Every generated command **and agent** stub, and the memory file, now say: if `Toolkit root:` doesn't exist on this machine, use `local.yml`'s path instead — in a worktree, the main checkout's copy (`git rev-parse --git-common-dir`), since a gitignored file isn't in a fresh worktree; failing both, a command asks and an agent stops and reports. `/sprint` passes each runner an absolute `Toolkit root:`. `/config toolkit.path=<abs>` writes `local.yml`, never `config.yml`. Contract in `VAULT-LAYOUT.md` → _The per-developer file_.
- **`config.yml` → `toolkit.repo`** — committed; `/init` fills `{{TOOLKIT_REPO}}` from the toolkit clone's `origin` (a fork wins), else the new `core/manifest.json` → `repository`. The vault README gains _New to this project?_ with the URL and the `local.yml` shape. `/config migrate` adds the block to existing vaults.
- **Docs** — every `git clone <repo-url>` is now `https://github.com/shamimfahad/adlc-toolkit.git`; the README links the repo at the bottom and gains a _Team setup_ entry.
- `core/manifest.json` → 1.13.0. Adapters regenerated (one added line per stub).
- **On update:** run `/config migrate` in each project to pick up `toolkit.repo`, `local.yml` and its `.gitignore` line.

## [1.12.0]

### The gate is the turn — answer beside the evidence, and nothing in between **[protocol]** **[tooling]**

A gate answered in the dialog at the implement or review gate reached Claude as `User answered Claude's questions: · [flightdeck] viewed 0/74 files` — the trailer and nothing else. The mod's `tool.call` hook set the dialog's `response` to carry the viewed count, and a hook-set `response` replaces the engine's own formatting of the answer, so the option the user picked never arrived. The fix is not a better hook. A gate had four parts that had to agree — the card, the marker, the engine's dialog and the mod's interception of it — and the one the user clicked was the one the cockpit could not draw and could only break. Checked live since (Claude Code 2.1.318): while an `AskUserQuestion` dialog is open the flightdeck band is not drawn at all, so a gate asked that way hides the evidence exactly when the user decides.

- **The gate ends the turn** (GATE-PROTOCOL invariant 5, rewritten). Stamp the state, write the marker, emit the card, stop — never a question dialog. Your next message is the answer, typed or sent from the cockpit. A reply that names no option gets an answer and the gate stays open. Every gate skill (`/spec`, `/architect`, `/implement`, `/review`, `/wrapup`, `/bugfix`, `/task`) and `/proceed`'s loop say so; confirmations inside a clearance (abort, deleting the working set) are one-line questions that end the turn too. `ETHOS.md` principle 6 and the generated memory file keep `AskUserQuestion` for choices that are not gates (`/ux-doctor`, `/config`, `/init`, `/toolkit-update`).
- **The marker carries the options** (`.awaiting-approval` gains `Gate:`, `Ask:`, `Options:` and `Recommended:`; GATE-PROTOCOL → _The marker_). Each option is the card's own `label — consequence`. Readers older than 1.12 ignore the new lines. `/bugfix` and `/task` now write a marker at every gate — they never did, so nothing outside the transcript ever saw a bug or a task at a gate. `pipeline-runner` writes the same block, so `/sprint`'s queue and the cockpit show each sprint gate's real options.
- **Answer from the cockpit** (`adlc-flightdeck` 0.6.0–0.8.1). The flightdeck draws in the band above the prompt; at an open gate its GATE block lists the options with their consequences, the recommended one first. Pressing one — letters `a b d e f g i j` once the band has focus, never digits — sends it as your own message; an option with an argument (`fix <ids>`) takes it in an input. At implement and review the reply carries `[flightdeck] viewed 4/7 files` in plain sight; `trail gate` lifts it into the round (`viewed`, `via pane`) and keeps the note to your words. The mod's dialog branch is deleted; it answers no tool call.
- **The band is the cockpit** (0.7.0–0.8.0): no pane; one row, _open_ or _max_; the REQs in flight as a strip, the one at a gate first; below the narrow breakpoint the phase tabs become a list. Plan vs actual diffs the REQ's own branch (`pipeline-state.json` → `branch`) against its merge-base; with another branch checked out it is committed-only and says so.
- **Compact at the gate, on your say-so.** _compact first_ on the GATE block compacts with instructions built from the REQ's state, then sends; Settings → _compact mode_ `button | suggest | never`. The trail hook counts compactions per round (`SessionStart`, `source: compact`). After any compaction `/proceed` re-reads the phase skill, GATE-PROTOCOL, the state and the marker before acting — a skill comes back cut at about 5,000 tokens — and the knowledge hook's snapshot names those files by absolute path, preferring the REQ at a gate.
- **The trail hook follows the card.** `Stop` takes the REQ from the card's `GATE n/m · … · <ID>` header (two REQs in one checkout land right), copies the marker's options into the round (`ask`), and ignores an `ASK ·` turn. `trail gate --note` takes the reply verbatim: the trailer is lifted out before the 200-character cut (a long reply lost it before), and a note that is only the option is dropped. A vault-relative `--req <REQ_PATH>` resolves exactly.
- **IDs by their full name** in the mod: `REQ-sf-033` is no longer shown as `REQ-035 · not in this vault`, and `L-REQ-035-1` is not `REQ-035`. The trail hook and vault generator side is the _prefixed IDs_ fix below.
- **`/recover` reads the marker.** `.awaiting-approval` is the gate signal; a stale `gateState` is restored from it (`in-sync-at-gate`), and a marker that disagrees with `currentPhaseGate` is `divergent`.
- **Predict and summary end the turn too** (`/architect` preflight 5, `/wrapup` 7b): `ASK · Predict` / `ASK · Summary`, reply or `skip`, no marker, not asked again once recorded; the summary is asked before the ship gate's state and marker are written. A proposed ADR's accept/reject folds into the architect gate's options (`approve` · `approve, reject ADR-NNN`) — one gate, no second question.
- **`trail stats`** (1.12.2) and `/status` 4b gain two lines: _via pane_ — gate answers sent from the cockpit against typed ones, rounds recorded before 1.12 counted apart, never as typed — and _compaction_ — compactions at gates per round, plus any that fell between gates. A record's `## Trail` carries `· via pane` / `· typed` and `· N compactions` after each decision, so finished work counts too; `--all` gains `via p/t` and `cmp`; `--json` has `via` and `compactions`.
- `core/manifest.json` → 1.12.0. Patch scripts: `apply-1.12.1.py` (1.12.1 and 1.12.2; idempotent, line endings preserved per file); the mod: `apply-1.12.0.py`, `apply-0.8.1.py`. Mod tests: 87, unchanged by the toolkit tranches.
- **Deliberately not changed:** `/autopilot` and the decision-maker; the runner's pause-at-the-marker protocol and `/sprint`'s queue replies (both now carry the marker's options); gate semantics; the card's format; no new hook wiring, agent, gate or skill.
- **On update:** update the mod with the toolkit (`/plugin` → adlc-mods → update); a teammate on the 0.5.0 mod keeps working but its gate card points at a dialog that no longer appears.

### Fix: make the record true (`adlc-flightdeck` v0.8.1) **[tooling]**

Mod only. Checked live on Claude Code 2.1.318: a state write made while a band draws is refused and was lost, and a bare digit in an empty prompt presses a band Button keyed with it.

- **A render only reads.** Viewed marks, git facts and the open diff are written from the press or event that asked; `git diff` runs from the press that opens a diff, not while drawing. The narrow layout is derived, not stored.
- **In flight** now also counts a REQ waiting at a gate, so one at the ship gate stays on the strip and keeps the band up.
- **No digit keys.** Gate options take letters by position (`a b d e f g i j`, skipping `c` `m` `h` `s`); the narrow list's rows have no key; header controls stay click-only.
- **Heartbeat**: 4 Hz only while an agent runs; with only gates waiting, the clock moves once a minute.
- The band draws other mods' band content under its own (`next`); the dead `×` is gone (the engine draws `[-]`); every Button key is unique and stable.
- README: the band is terminal and desktop only; `code -g` needs `$.process` (CLI). Tests: 72 → 87.

### Fix: prefixed IDs (`REQ-sf-042`) were invisible to the trail and the vault generator **[tooling]**

Tools matched work items with `REQ-\d+`, so in a `req.id_scheme: prefixed` vault the trail hook never found a REQ: `trail gate --req REQ-sf-042` exited 2, hook stamps went to the wrong item or nowhere, and `trail stats` counted nothing. One pattern now covers every scheme: `(?:REQ|BUG)-(?:[a-z][a-z0-9]{0,7}-)?\d+`.

- **`core/VAULT-LAYOUT.md` → Work-item IDs**: the pattern written down once, with the rule for matching inside text (not after a word char or `-`, so `L-REQ-035-1` never yields `REQ-035`) and a grep that catches a narrower copy creeping back. `core/manifest.json` → `layout.idPattern` carries the same string.
- **`adlc-trail.mjs`**: folder and record discovery, `--req` resolution, the subagent transcript's REQ, and `stats` ids all use it.
- **`scripts/vault-gen.mjs`**: the index no longer lists a prefixed record as `REQ-sf` (from its `# REQ-sf-042 — title` heading or, without one, its file name) or titles a folder `008 band ctx`; lesson ids from file names keep the full work id (`L-REQ-sf-008-1`), and a digit-led slug (`REQ-042-2fa-login`) no longer becomes `REQ-042-2`.
- **`adlc-flightdeck`**: architecture `## Related` lines naming a prefixed lesson (`L-REQ-sf-031-2`) now count as knowledge hits. Test added.
- Not covered: a `ticket` native key (`PROJ-842`) is still outside every `REQ-*` scan; see VAULT-LAYOUT.

## [1.11.0] — 2026-10-24

### The gate as evidence — the pane shows what a developer must have seen, and the recommendation last **[tooling]**

Mod only; no skill or vault change. A developer who approves a gate is the one accountable for the code, so a phase tab stops redrawing the 20-line card and becomes the long form: structure before prose, every file a link and a diff, surprises in amber, the recommendation at the bottom. Research behind the shape (automation-complacency and code-review studies, 2026-10-22 brainstorm): explanation beside a verdict produces no learning; verifiable evidence does; on agent PRs, file structure predicts outcomes where description text does not; and reminders, timers and extra gates measure as useless.

- **Tokens: three counts, not one** (`adlc-flightdeck` v0.5.0). The old number summed `cache_read_input_tokens` on every API response, so a long turn reported the whole context per tool call (20M for a four-minute phase). Now `fresh` = input + output + cache writes (the band and the tab header), `wrote` = output, `read` = cache reads, labelled _context re-read_ and drawn only as a bar. Stored fuel from older versions reads as `fresh`.
- **Lanes under the current phase.** An agent still flying after the REQ moved on (dispatched in `fix`, landing in `verify`) drew under neither tab; it draws under the current one with `from <phase>`.
- **Links.** Every path in a table, finding, task, blast radius or diff header is an OSC 8 link (Ctrl+click) built from the Settings template — `vscode://file/{path}:{line}:{col}` by default, Cursor, Rider and `file://` presets, or a custom one. On a surface whose links are https-only the same cell is a button that runs `code -g`.
- **Plan vs actual** (implement, review, ship): the files `architecture.md`'s blast radius and the task files name, beside what git says changed against the branch's base (merge-base with the branch it rides, else origin/HEAD, main, master, develop; HEAD when none) — committed and not. Planned-but-untouched and touched-but-unplanned in amber. Git is asked read-only (`status`, `diff`, `log`, `hash-object`, `merge-base`), with `--no-optional-locks`, throttled.
- **File matrix with viewed marks**: one row per changed file — mark, link, `+n −m`, the task, the test that names it, who last touched it (_not yours lately_ when it was someone else). Opening the diff in the pane (`Code` unified; a new file as source) marks the file; a mark is the blob hash, so a file edited again shows _changed since you viewed_. No "mark all". The count rides on the approve option's own text at implement and review gates (_3 of 7 changed files not viewed_), in the header, and in the mod's trail round.
- **Findings grid** (review): one row per finding from _Findings at a glance_, `needs-decision` and disputed rows first, each `where` a link, a fix / accept / defer pick per row; _compose_ puts `fix C1,M1 · accept m2` in the prompt box for the user to send — `/review` stays the only writer. Claims in the card with a `path:line` draw as links; those without are dim with _no evidence named_. The acceptance-criteria check draws as pass / partial / fail with its evidence linked.
- **Architect**: blast radius with risk and last author, the task DAG as rails (`├ │ ●` per tier, never a box diagram at pane width), the first Mermaid fence drawn through `mermaid-ascii` when it is on PATH (source fence otherwise), knowledge hits, test strategy, risks. When the trail holds a `predict` round (1.11.1) the page opens with _you said / Claude found_ and names the files you did not.
- **Spec**: acceptance criteria as a numbered list, non-goals beside out-of-scope, open questions, the flow diagram; a `## Behaviour` today/after pair when the template carries one (1.11.1).
- **Ship**: _what approving sets in motion_ first — commits to run and where, the PR's target, migrations/dependency/pipeline files, files outside the plan, deletions — then the diffstat with a diff per file, the merge checklist, lessons; when the trail holds a `summary` round (1.11.1), your words beside the files they did not mention.
- **Settings** gains the editor template and _forget viewed marks_. Tests: 41 (parsers for tables, task files, findings, porcelain/numstat, plan-vs-actual, pointers, consequences; the pages on terminal and desktop).
- **Predict first** (`/architect` preflight 5, 1.11.1) **[protocol]**: before the explorer flies, one question — which files do you expect this touches, and how would you approach it — recorded as a `predict` round; the card gains `YOU SAID` (the files you named, the files you did not) and the cockpit draws _you said / Claude found_ side by side. The best-evidenced lever against rubber-stamping (the generation effect; Green & Chen 2019, Buçinca 2021). Dial `autonomy.predict_first` (default on); skipped under `/autopilot` and `/sprint`.
- **Claims name where to look** (GATE-PROTOCOL invariant 8; `/implement`, `/review` CHECKS): a count or a pass carries `path:line`, `verify-output.md:14` or an id, or it does not go in the card. Invariant 7 is rescoped: the card stays ≤ 20 lines; `/flight` is the long form; the card ends `full view: /flight`.
- **`Disagreement` column** in _Findings at a glance_: a severity the reviewers did not agree on (`quality: minor`), `reflector unsure`, `needs-decision`. `Where` is mandatory and a pointer. The cockpit lists these rows first.
- **Review summary** (`/wrapup` 7b): before the ship gate, the change in the user's own words — two to four lines — recorded as a `summary` round, compared with the diff (files not mentioned, contradictions), the card gains `YOUR SUMMARY`, and `pr-draft.md` gains `### Reviewed by <name>` with the lines verbatim (keep or cut when opening the PR). Commits stay as drafted, in the repo's convention. Dial `autonomy.review_summary` (default on); skipped under `/autopilot` and `/sprint`.
- **`## Behaviour`** in `requirement.md` (`/spec`, `templates/spec-template.md`): _Today_ / _After_, three observable lines each, or one line saying nothing user-visible changes. The cockpit draws it as two columns.
- **`trail gate --viewed n/m`** (`adlc-trail.mjs`): the cockpit appends `[flightdeck] viewed 4/7 files` to a dialog answer at the implement and review gates; the skill passes it as `--viewed` and strips it from `--note`. The record's Trail line carries it (`approve · viewed 4/7`); `predict` and `summary` rounds are quoted in full.
- `core/manifest.json` → 1.11.0. Patch script: `apply-1.11.1.py` (idempotent, line endings preserved).
- **`trail stats`** (`adlc-trail.mjs`, 1.11.2) and `/status` 4b **Gate evidence**: across in-flight folders and committed records — viewed ratios on implement/review answers and approvals under 50%, predict-first asks per architect gate, review summaries per ship gate, findings whose `Where` is not a location, specs with `## Behaviour`. `--all` per item, `--json` for tools. The number that says whether any of this changed behaviour; a pre-1.10 vault prints zeros.

## [1.10.0] — 2026-10-24

### The cockpit — the pipeline as a pinned view, and a trail of what was decided **[protocol]**

- **`adlc-flightdeck` mod rewritten** (`core/extras/claude/mods/adlc-flightdeck`, v0.4.0): `/flight` is a pinned pane with a tab per phase, History and Settings. A phase tab shows the gate with its rounds and the user's words, the agents that flew and the first line each one said, the decisions (record `## Decisions`, `notes[]`, the findings table), the phase's files, and the gate card. History lists every REQ and BUG from folders and records — teammates' merged items included — with author and month; Settings are per user, per machine. The band and the gate-card redraw stay.
- **The trail** (`core/extras/claude/hooks/adlc-trail.mjs`, wired by `settings`): `SessionStart`, `SubagentStart`, `SubagentStop` and `Stop` stamp `pipeline-state.json` → `phases[<n>]` with sessions, agents (type, task, verdict, transcript path) and open gate rounds; the skills close each round with `node scripts/adlc.mjs trail gate --decision … --note …` and `/review` records per-finding verdicts with `trail findings`. One lock, disjoint keys, bounded, read by no preflight. `GATE-PROTOCOL.md` → _The trail_ has the rule; every gate skill points at it.
- **Record `## Trail`** (`templates/record-template.md`, `/wrapup` step 3): one line per phase — rounds, agents, duration — and the findings decisions, so finished work carries its decisions across clones. `/recover` treats the block as advisory.
- Not in this cut: the raw-row reader (an agent's transcript drawn in the pane) — 1.10.2.

## [1.9.1] — 2026-10-02

### The harness — conventions that load by path, knowledge that arrives unasked, checks before reviewers **[protocol]**

The second tranche of the 1.9 plan. 1.9.0 changed the shape of the vault; this cut changes how its contents reach an agent. Three facts drove it (audit of 2026-09-30): `conventions.md` (64KB) was read 91 times in a month by implementers whatever they touched; four read-only reviewers passed code a lint run would have caught, each re-reading a 300–500KB packet per round; and 511 failed tool calls in a month, four of them the same command retried unchanged. Verified against the Claude Code docs before building: a non-fork sub-agent receives "every level of the CLAUDE.md hierarchy… including project rules", path-scoped rules trigger on **Read** of a matching file (so a brand-new file never triggers one), hooks in `settings.json` fire inside sub-agents with `agent_type`, and `SubagentStart` accepts `additionalContext`.

- **Path-scoped conventions.** New `context/conventions-paths.md` — one `##` section per path family, each with a `<!-- paths: glob, glob -->` line — is the hand-written source; `node scripts/adlc.mjs rules --vault .adlc` generates one `.claude/rules/adlc-<slug>.md` per section (write-blocked, removed when its section goes, `--check` for drift, 2KB soft budget per rule). `conventions.md` stays the always-on cross-cutting rulebook under its 8KB budget. New `/config rules` (mode H) offers to move per-area sections out of `conventions.md` verbatim with a glob list per section, then generates; `/config budgets` offers that bucket first for `conventions.md`; `/init` step 12b generates after seeding; `/wrapup` step 1 regenerates when the diff touched the source. Reviewers read a packet, not files, so a rule never auto-loads for them: `/review` step 1.5 computes **Rules in scope** once (sections whose globs match the diff) and quality-/architecture-reviewer read exactly those. Other assistants: the skills grep `conventions-paths.md` by directory (fidelity matrix rows added).
- **`adlc-knowledge.mjs` — the fourth Claude extra.** One script, five events, same silent-on-error contract as the budget hook, tested case by case against a fake vault. `PreToolUse` on a source file injects the `lessons.md` / `gotchas.md` lines whose path shares the file's directory (ancestor within two levels) or whose tag is a path segment — once per session per directory, ≤8 lines / 3KB, worst severity first, `enforced:` and superseded skipped — and, on the first **Write of a new file** in a family, the matching generated rule's body. `SubagentStart` (`task-implementer`, `pipeline-runner`) opens every dispatch with the `critical` lessons — the always-read flag the tiered ADR asked for. `SessionStart` with `source: compact` injects a recomputed working-state snapshot (newest non-terminal `pipeline-state.json`, `.awaiting-approval`, `git status`, last commits, the `verify:` run lines) instead of trusting the summary — 18 manual compactions in the measured month resumed at 300–750k context. A Write/Edit to a `<!-- GENERATED` file is denied with the regenerate command. Two advisories close the failed-call analysis: a search piped through `head`/`tail`/`-m` is not evidence of absence (once per session), and the same shell command failing twice unchanged gets the four Windows/bash rules instead of a third attempt. State in `os.tmpdir()/adlc-knowledge/<session>`; emitted as `additionalContext` JSON **and** stderr. Wiring in `adapters/claude/extras/README.md`.
- **`/review` step 0 — the deterministic gate.** Before any reviewer is dispatched, run `config.yml → verify:` (`format`, `lint`, `typecheck`, `test`, `sensors[]`) from the work path; raw output to `<REQ_PATH>/verify-output.md` (working set). A `halt_on` failure (default `typecheck`, `test`) blocks the phase and hands back to `/implement` — no reviewer round on code that does not build, and no retry (first failure escalates). Everything else enters the packet as **Deterministic findings**, ≤20 verbatim lines per command; a sensor's `enforces: [L-…]` IDs ride in its heading so the reflector skips those lessons. Reviewer prompts gain one paragraph: deterministic findings are facts — cite, never re-derive, never restate as your own. The gate card's CHECKS line leads with `verify: typecheck ✓ · test ✓ (412) · lint ✗ 3 · sensors 2/2 ✓`. Same step in `/task`, `/bugfix` Phase 4 and `pipeline-runner`.
- **The explorer flags legacy before recommending it.** `codebase-explorer` §1 reports a neighbour that contradicts `architecture.md` / `conventions.md` / a matching `conventions-paths.md` section as `legacy — <what the doc says instead>`, never as the pattern to copy; pairs with the implementer's docs-win paragraph from 1.9.0.
- **Deliberately not changed:** no new agent, no new gate, no new skill; the generated rules are an adapter concern — the source file is plain markdown any assistant can grep; no `.claude/rules` are hand-written by the toolkit (a repo's own rules are never touched: the generator writes and removes only `adlc-*.md`). The `InstructionsLoaded` probe that confirms rules reach `task-implementer` on your Claude Code version is a five-minute check to run once (`v1.9-drafts/rules-generation.md` §6); the hook's write-time injection covers new files either way.
- **The extras are wired per repo, per developer — never globally.** New `scripts/claude-settings.mjs` (`node scripts/adlc.mjs settings --repo <path>`) merges the four extras into `<repo>/.claude/settings.local.json`: the developer's own project-scoped file, gitignored (added to the VAULT-LAYOUT pattern set), active only in that repo — so the other Claude Code sessions on the machine and whatever hooks or statusline the developer keeps in `~/.claude/settings.json` are untouched. `/init` step 12c and `/config migrate` step 9b offer it — and only they do: `sync` installs the toolkit and never touches a settings file in either scope, because installing is machine-level and turning hooks on is a per-repo decision that belongs with the vault. `--global` exists as an explicit opt-in for someone who wants the extras everywhere. The merge is keyed on the script names: adds what is missing, repoints entries when the toolkit moved, removes an entry for a script no longer shipped, reuses an existing entry with the same matcher rather than adding a sibling, never touches a hook or statusline that is yours; one-time `.adlc-backup` first; invalid JSON is left alone with the snippet printed. Tested against a hand-authored file with a custom hook, an old-path budget hook and a user statusline, from a subdirectory, with no repo, and with `--global`.
- **On update:** `node scripts/adlc.mjs settings --repo <repo>` in each ADLC repo (or say yes when `/config migrate` offers it); `/config migrate` copies `conventions-paths.md` into the vault and regenerates rules; run `/config rules` once to move per-area sections out of `conventions.md`.

## [1.9.0] — 2026-10-02

### The shape — one record per finished item, one line per lesson, generated indexes **[protocol]** **[vault-format]**

Third audit of `vantagewebapps/.adlc` (94 REQs, 12 bugs; `D:\v-proj\adlc\plan-v1.9-harness.md`, audit artifact of 2026-09-30) found the vault keeping everything at full fidelity forever: 312 lesson files read whole by the reflector on every REQ (908KB), `index.md` at 216KB hand-copying three other files, `specs/` at 95MB of which 72MB was screenshots and review packets of merged work, and nothing distinguishing _the record of what happened_ from _the working set that produced it_. Session start read ≈150KB before any REQ file opened. The second input was a colleague's agent harness (`colleagues_system`): what carried over is four mechanisms, not its React-specific machinery — always-on stays tiny and everything else loads by relevance; deterministic checks run before inferential review; a guide seen twice becomes a sensor; generated files are write-blocked.

- **One committed file per finished item.** `/wrapup` step 3b (and `/task`'s wrapup-lite, `/bugfix` Phase 5, `/recover`) writes the **record** `<REQ_PATH>.md` beside the folder — `specs/REQ-042-slug.md` next to `specs/REQ-042-slug/`, Obsidian's folder-note shape; the same under `month-author` buckets. ≤6KB, enforced by `adlc-budget.mjs`: goal, criteria, what changed (paths), decisions, verdict, knowledge **IDs**, follow-ups, and an append-only `## Later` that `/bugfix` adds a line to when a bug traces back. Written once; never edited otherwise. `templates/record-template.md`; grammar `core/VAULT-LAYOUT.md` → `record(ID)`.
- **The folder is the working set, and it is local.** Two new gitignore patterns (`.adlc/specs/**/REQ-*/`, `.adlc/bugs/**/BUG-*/` — verified on a scratch repo to leave the sibling `REQ-*.md` tracked at both depths) make everything the pipeline produces per-developer scratch; the record is what the team and the PR receive. At `merged`, `/wrapup` asks one question with the numbers in it — _delete the working set (N files, M MB) or keep it?_ — default keep; `_archive/` is now only for kept folders; `/analyze` lists kept working sets older than 30 days with their size. `/sprint` and `pipeline-runner` are unaffected (the vault stays in the main checkout). `mint`, `enumerate`, `/status`, `/spec`'s prior-art search and `/recover` read records too, so a merged-and-cleaned item is still an item on any clone.
- **`knowledge/lessons.md` replaces `lesson-ledger.md`, and carries the whole minimal lesson.** One list item per lesson — `- **L-REQ-042-1** · critical · \`payments\` · <the sentence> — \`src/…:31\` · REQ-042 [· enforced: …] [· ↗] ^L-REQ-042-1`— a list, not a table, because Obsidian block anchors attach to list items. Generated by a real generator,`node scripts/adlc.mjs lessons --vault .adlc` (`scripts/vault-gen.mjs`: header lines only, no dependencies, reads the new stub and the legacy 40-line template alike, `--check`exits 1 on drift). **Every reader now reads this file and never the folder**:`task-implementer`, `codebase-explorer`, `correctness-`/`quality-reviewer`, `/spec`, `/task`, `/bugfix`, `pipeline-runner`grep it by path and tag; the reflector reads it whole (≈40KB on the measured vault instead of 908KB) and opens a lesson file only for a`↗`line it needs or cites;`/architect`step 2 gains the deterministic grep (blast-radius directories + component names + every`critical`) and lists hits under **Related**, writing `none matched (N searched)` when nothing does. This is the tiered-vault-loading ADR, accepted and implemented by a different route than it proposed (its status row says how).
- **The lesson file is a 9-row stub.** `Lesson`, `Saw in`, `Detectable`, `Enforced by` join the table (`templates/lesson-template.md`); the grown sections sit below a rule and stay empty until the lesson recurs (the generator marks such a line `↗`). `critical` severity means always-read. Legacy files need nothing — the generator reads both shapes; `/config migrate` **offers** the cosmetic header rewrite.
- **Promotion starts at the verdict.** `/wrapup` step 3's verdict table gains a `Detectable` column (`no | grep | lint | test`); anything but `no` goes on the gate card under **Promotion candidates** with the one-line check written out, and into the stub. When the user gives it a home — a `verify.sensors` entry, a rule line in `conventions.md`, a lint rule — the stub's `Enforced by` is filled and the lesson leaves the reflector's repeated-mistake pass (now `sensor-gap` if it still slips) and the knowledge hook. `health-auditor` reports lessons cited twice without `Enforced by` as the promotion queue. ETHOS §4 gains the sentence: knowledge a machine can check becomes a check; prose keeps only what needs judgment.
- **`index.md` and `decisions.md` are generated.** `node scripts/adlc.mjs index --vault .adlc` builds `index.md` from the records (plus in-flight folders), the ADR headers and the knowledge pages' first lines, keeping everything under `## Reference` verbatim (the one hand-maintained section), and `decisions.md` as the ADR ledger with supersession columns. All three generated files carry `<!-- GENERATED` in their first lines; the 1.9.1 knowledge hook refuses a hand edit. Skills that used to "add rows to index.md" call the generator instead. Measured target: 216KB → ~12KB.
- **`config.yml` gains `verify:`** — `format` / `lint` / `typecheck` / `test` (each `run` + `scope: changed|project`) and project-owned `sensors[]` with `enforces: [L-…]`. `/init` seeds it from the tree and marks guesses. `task-implementer`'s report and `/implement`'s final check **quote each command's last line**; a `scope: changed` command never earns "types pass". `/review` step 0 (runs them before dispatch; `halt_on` stops the phase) is 1.9.1.
- **One paragraph for legacy repos** in `task-implementer`: when code conflicts with `context/architecture.md` or `conventions.md`, the docs win — production code is history, not guidance; report `legacy-pattern:` rather than copying the neighbour.
- **Deliberately not changed:** no new agent, no new gate, no new skill (`/config` gains `lessons`/`index`, `ledger` stays as the alias; `scripts/adlc.mjs` gains two subcommands). Lesson files stay as the write side — a single hand-written lessons file was rejected in 1.8.0 on team-merge grounds and nothing here reopens that; the read side is what changed. The review packet cap, fork-dispatch and `qmd` stay sequenced behind the 1.9.1 numbers.
- **On update:** run `/config migrate` once per vault — it regenerates `lessons.md` / `index.md` / `decisions.md`, archives `lesson-ledger.md`, appends the two gitignore patterns (shown first; files already tracked under the folders stay tracked until you `git rm -r --cached` them — the command is printed, never run), and offers records for merged folders that have none. Then wire the updated `adlc-budget.mjs` (unchanged events, one new budget row).

## [1.8.0] — 2026-09-23

### Team-safe lessons — IDs that can't collide, a ledger that can't conflict, a dedup that looks past your branch **[protocol]** **[vault-format]**

The lesson layer was designed solo-first: `/wrapup` minted the next `LESSON-NNN` from an `ls` count, added a row to `index.md`, and checked candidates for duplicates against the lessons on the current branch. With two developers landing REQs in the same week, all three break — and the first one breaks _silently_: both branches see 41 files, both write `LESSON-042-<their-slug>.md`, git merges the two different filenames cleanly, and the vault ends up with two `LESSON-042`s and an ambiguous `[[LESSON-042]]` everywhere. Plan and review record: `docs/plans/2026-09-23-team-safe-lessons.md`.

- **Lesson IDs are namespaced under the work item that produced them.** `LESSON-<REQ_ID>-<n>` — `LESSON-REQ-042-1`, `LESSON-BUG-017-1`, `LESSON-PROJ-1234-2` under a `ticket` scheme; anchor `^L-REQ-042-1`, short form `L-REQ-042-1`. The scan is scoped to the one REQ, so uniqueness is inherited from `req.id_scheme` and nothing is shared across branches. Grammar and the (POSIX-safe) scan command in `core/VAULT-LAYOUT.md` → `mint(lesson)`. **Nothing to migrate**: existing `LESSON-NNN` files are frozen as-is, never renumbered, and the two grammars can't collide — same both-shapes-readable-forever rule as `layout.partition`.
- **`knowledge/lesson-ledger.md` replaces the Lessons table in `index.md`.** Generated one row per lesson from the files' header lines (one `grep`, never a read), rebuilt whole by `/wrapup`, `/task`, `/bugfix`, `/recover`, `/config migrate`, and the new `/config ledger`; `index.md` just links to it. It carries `merge=union`; `index.md` deliberately does not — verified on a scratch repo that union merges two branches' _rewrites_ of the same row with exit 0, no markers, and both versions kept, which is fine in a file that gets regenerated and a silent duplicate in one that doesn't. This is also the ledger the tiered-vault-loading ADR asked for, built ahead of its trigger.
- **Candidates are checked against `origin/<base-branch>`, not just the working tree.** `/wrapup` step 2 (and `/task`, `/bugfix`, `pipeline-runner`) lists the base branch's lesson filenames with `git -C <workPath> ls-tree` — a read, not a mutation — and discards a candidate a teammate already promoted. Two traps found by running it, now stated inline: from a subdirectory `ls-tree` exits 0 with empty output (so always `-C <workPath>`), and the base branch is `pipeline-state.json`'s, never a hardcoded `main`. The gate card prints `dedup vs origin/<base> as of <age>` so a stale fetch is visible; the merge checklist starts with `git fetch`. Post-merge, `health-auditor` gains **near-duplicate lessons**, **untagged lessons**, and **stale ledger** findings.
- **Supersession is a two-line edit.** Lesson template gains an optional `Supersedes` row; the old file gets a `STATUS: superseded by …` banner; the reflector skips banner-marked lessons (and counts them), the ledger strikes them through. Nothing is deleted.
- **`Tags` is now a required lesson field** — the tiered-loading ADR filters on it, and a team hits that ADR's 30-lesson trigger in months. `/analyze`'s readout adds `<N> untagged · <N> near-duplicate pairs`.
- **Deliberately not changed:** no digest file (the ADR rejected it, and a single shared lessons file is the highest-conflict shape there is); no per-developer lessons in the shared vault; the reflector still reads every lesson; who decides (`/wrapup`'s operator, then the PR reviewer who sees the new file in the diff).
- **On update:** run `/config migrate` once — it generates `knowledge/lesson-ledger.md`, appends the missing `.gitattributes` line (the live `.adlc/.gitattributes` was never covered by the template refresh — fixed as an additive migrate step), and offers the `index.md` template diff via mode E. Existing lessons need nothing.

## [1.7.0] — 2026-09-08

### The diet — the pipeline writes half as much and reads what it writes less often **[protocol]** **[vault-format]**

Second token audit, on the same vault two months on (83 REQs, 61MB of spec artifacts, `D:\vantagewebapps\.adlc`). The packet is still the largest single artifact, but five things had grown past it, and three of them were the toolkit's own budgets being ignored: `now.md` at 68KB against 1KB, `hot.md` at 3,860 lines against 500, `context/conventions.md` at 63KB against 8KB — all loaded at every phase preflight, ~190k tokens per REQ spent re-reading a merged sprint's retrospective. Agents were writing 4–8KB commit bodies against a template that said "one paragraph", ~1KB lesson candidates against "three lines", and 500-character `pipeline-state.notes` entries by the hundred. And 20–30% of every review packet was one generated file (`frontend/src/types/api/index.ts`, 72–127KB) read in full by five reviewers. Findings: `token-diet-2-findings.md`; platform survey: `toolkit-landscape-2026-09.md`.

- **The review packet excludes generated code and line-ending noise.** New `config.yml → review.packet.exclude` (globs; `/init` seeds lockfiles, snapshots, and any generated client it finds). Excluded files never enter the packet — the manifest carries `<path> (+N/−M)` and a reviewer who needs one reads it directly. The diff runs with `--ignore-cr-at-eol` (a CRLF flip put a 127KB README into a packet for five changed lines). The protocol now states the uncommitted-working-tree form (`git diff <baseCommit>` plus untracked files under `## New files`) that the runtime had been improvising on every `git.mode: manual` REQ. Re-review rounds rebuild only the diff for the files the fix touched, under a `## Round N` header — measured 140KB against a 566KB round 1.
- **Budgets are enforced, not reported.** `/wrapup` step 4 rotates `hot.md` past 500 lines into `hot-archive-<YYYY>.md` and keeps `now.md` to its active table (narrative moves to `sprints/` or the REQ folder). `/status` prints a budget strip. New `/config budgets` repairs a drifted vault gated per file — every byte moves, nothing is summarized; `context/*.md` splits into the rulebook and `*-rationale.md`. And a new Claude-adapter hook, `adlc-budget.mjs` (SessionStart · PreToolUse Read · PostToolUse Write/Edit · SubagentStop), refuses an over-budget write to `now.md` / `CLAUDE.md` / `context/*.md`, denies a `Read` of an excluded generated file or of `hot.md` without a limit, blocks a reviewer whose section passes 12KB, and prints the strip at session start. Other adapters keep the same rules as prose; the fidelity matrix says so.
- **Hard write caps, with the reason inline so they don't drift back.** Commit body ≤10 lines + file list. Lesson candidate = Claim · one `file:line` · ≤2 lines context, ≤12 per agent per REQ. `pipeline-state.notes` ≤160 characters, one per task; narrative goes in the task file's `## Notes`. Implementer status report ≤15 lines. Reviewer section: summary ≤5 lines, finding ≤8 lines after its field table, ≤12KB, dispatch questions answered in one line each, no quoting code the packet carries. Applied to every reviewer, the reflector, the adversary, the ui-reviewer, the implementer, and `pipeline-runner`'s inline lenses.
- **The reflector stops auditing the README.** Repo-documentation drift moves from the review-phase reflector to `/wrapup` step 1 (and `/task`'s wrapup-lite, `/bugfix`'s Phase 5), where the doc gets edited once the user approves the list — the one non-vault write `/wrapup` makes. On a measured `/task`, six of nine reflection findings were doc/vault staleness, each costing a fix round to move prose. Reflector vault findings (`vault-stale`, `concept-drift`, `missing-vault-page`, `diagram-stale`) are needs-decision and route to `/wrapup` step 3; they never trigger an implementer. `repo-doc-stale` is no longer a category.
- **Slim pipelines split verdict from narrative from round 1.** `/task` and `/bugfix` reviewers write to `review-log.md` like everyone else; `verification.md` is the digest. Single-pass `/task` verdict files measured 43–51KB against the 8KB budget under the old "create the log at the first re-review" rule.
- **Deliberately not changed:** no new agent, no new gate, no reviewer cut; `--unified=99999` stays in the protocol (the runtime has been choosing `-U3..10` on its own — measured, context isn't the lever, generated files were); fork-dispatched reviewers and `qmd` retrieval are 1.8.0 and gated on a spike each.
- **On update:** `/config migrate` adds `review.packet.exclude`; `/config budgets` repairs an existing vault; wire `adlc-budget.mjs` per `adapters/claude/extras/README.md`.

## [1.6.1] — 2026-09-08

### The review packet learns its own size **[protocol]**

Audit of 38 real `review-packet.md` files across a 68-REQ vault: median **274KB**, largest **942KB**, 12MB across the corpus. Every dispatched reviewer reads the packet **in full**, so its cost is multiplied by four or five — a median review phase spends ~342k tokens of reviewer context, the largest ~1.2M. It is the biggest artifact the toolkit produces and the only one with no budget, no ceiling, and no measurement. Written 2026-07-31 as 1.4.6 and never committed; rebased onto 1.6.0 unchanged. The diff-context change was later measured to be the wrong lever — see 1.7.0.

- **The packet is assembled with shell redirection, not `Read` + `Write`.** Composing it by reading each source into context and writing it back out put a full extra copy of the largest artifact in the system into the main session — the one context the packet exists to protect. Heredoc the manifest, then `git diff >>` and `cat >>`. Identical bytes out, nothing through the context window.
- **The packet measures itself.** Size goes in its header line and in `verification.md`'s Summary. Target ≤120KB, ceiling 250KB, both added to `health-auditor`'s over-budget sweep in `/analyze` alongside the existing vault budgets. A 942KB packet should not be able to happen quietly.
- **Only reflector gets the exploration narrative.** The packet keeps `exploration.md`'s blast radius and vault references — small, broadly useful. The long recon write-up (~27KB on a measured REQ) goes to `reflector` alone via its dispatch prompt, since it is the only agent whose mandate covers it. Four fewer copies to serve one reader.
- **`Packet-gap` is narrowed until it means something.** `context/conventions.md` was the runaway top gap at **13 occurrences** — structurally, because it is quality-reviewer's declared source of truth and the packet never carried it. Adding it to the packet would have raised its cost from 2× to 5×; instead, required reading is now explicitly _expected_ — in the packet manifest and in all three reviewer agents. A gap note now means the packet's own contents fell short, which is narrow enough to act on.
- **Re-review rounds stop accumulating in the verdict file.** `verification.md` was over its 8KB budget on **52 of 60** REQs — not because v1.4.0's split failed (it works where it runs) but because each `fix` round appended a full narrative, and slim pipelines had no log to divert into. One REQ reached round 5 at 149KB. Now the log keeps every round uncollapsed, the verdict file collapses resolved findings to one digest line, `/task` and `/bugfix` create a log at the first re-review, and from round 3 the gate card leads with the round number and the verdict file's size. The loop is still yours to run — it just stops being silent.
- **Deliberately not changed:** no new agent (`/review` already delegates correctly — every `Written by:` line in the corpus confirms real dispatch at `balanced` tier); no per-reviewer packets (that re-introduces the N× authoring cost the shared packet was built to remove); no cut to reviewer count or tier.

## [1.6.0] — 2026-08-13

### `specs/` stops being one long list **[protocol]** **[vault-format]** **[tooling]**

- **The problem, from real usage:** a year into a project with two or three people, `.adlc/specs/` is a flat list of a hundred-plus folders and nothing ever leaves it. `specs/_archive/` (1.4.3) helped by moving merged REQs out of the way, but it relocated the same pile one level down — the archive became the long list. Obsidian's file tree, `ls`, and your own eye pay for it on every lookup. `bugs/` has the same shape; `sprints/` is a flat heap of dated JSON.
- **Work records bucket by month and author.** `.adlc/config.yml` → `layout.partition: month-author` puts a new REQ at `specs/2026-08/sf/REQ-042-payment-retries/` — the month it was created, then who created it. `bugs/` takes the same shape; `sprints/` takes the month only, no author folder. The month is set once and never moves: a REQ opened 2026-07-30 and merged 2026-08-05 stays in `2026-07/` forever, and archiving preserves whatever bucket the folder had instead of re-bucketing it by merge date. The shipped default stays `none`, so **existing vaults are untouched and keep working** — that's why this isn't a breaking change. All four shapes (flat, bucketed, archived-flat, archived-bucketed) resolve in the same vault, permanently. That's the guarantee that makes migrating optional rather than mandatory.
- **The durable half: path knowledge moves into one file.** `specs/REQ-` appeared literally in 23 files plus two scripts — every phase skill, eleven agents, two templates, the vault README and rulebook, and a `.gitignore` block. That's why a folder change felt expensive. New `core/VAULT-LAYOUT.md`, a peer of `ETHOS.md` and `GATE-PROTOCOL.md` loaded at preflight, owns the path grammar and three named operations: `resolve(ID)`, `mint(scheme)`, `enumerate(active | archived)`. Skills and agents resolve a REQ's folder once and then treat it as opaque. Shipping only the buckets would put us back here in six months; this is the part that makes the _next_ layout question a one-file edit.
- **The `.gitignore` globs go from `*` to `**`.** A single `*`matches exactly one path segment, so the moment a REQ folder gains a level all 15 per-developer globs stop matching — and the symptom is everyone's`pipeline-state.json`and`.awaiting-approval`markers turning up in everyone's diffs, with no error anywhere.`\*\*` matches *zero\* or more directories, so one 18-line block covers every shape, flat included. The block also gains `bug-fix-pr-draft.md`, which `/bugfix` has always written and git has therefore always committed.
- **The statusline and the gate notifier stop going blank.** Both walked one level under `specs/` and skipped any directory with no `pipeline-state.json` in it. Under a bucketed vault every entry is a month folder, so both skipped everything and exited having printed nothing — an empty statusline, and no gate notification ever firing, with nothing to say why. That's worse than a crash. Both now walk to the full bucket depth, take the display ID from the REQ folder's own name (not the child of `specs/`, which would read `2026-08`), skip `_archive/`, and print a dim `ADLC: layout?` when they hit a folder they can't account for. A vault whose work is all merged stays quiet — zero active REQs is a normal state, not a fault.
- **`[[specs/{{REQ_ID}}/requirement]]` has never worked, and is fixed here.** Four templates built wikilinks that way: lesson, architecture, task, assumption. `{{REQ_ID}}` is `REQ-042`; the folder is `REQ-042-payment-retries`. Every one of those links has pointed at a directory that doesn't exist, in every vault, since they shipped — this is a pre-existing bug fix and it lands whether or not you ever bucket anything. `merge-checklist-template.md` carried the same broken path inside the `gh pr create --body-file …` line `/wrapup` hands you to run, so that one failed at the terminal.
- **Durable artifacts name a REQ by ID, never by path.** Lessons and ADRs outlive the REQ they came from, so they now record `REQ-042` and the folder is resolved when the page is read. Artifacts that live and die inside the REQ folder — tasks, assumption pages, the merge checklist — keep the path. This is the whole answer to link rot: a durable page holds nothing to sweep on archive or migration, so there's no sweep to eventually get wrong. `index.md`'s Specs table gains a `Path` column as the one place a REQ's folder is written down, repointed by `/wrapup` on archive and by `/config migrate`.
- **`knowledge/` is deliberately not bucketed** — nor `architecture/`, `context/`, or `audits/`. Nobody asks which month they learned the auth-token thing; they ask whether there's a lesson about auth tokens. A flat folder and a search answer that well; a dated tree answers it badly. It would also save nothing, because the reflector reads every lesson on every REQ — a hundred lessons cost the same in twelve folders as in one. Lesson volume is a loading problem, not a folder problem, and `docs/adr-tiered-vault-loading.md` is the armed answer to it.
- `bugs/_archive/` is still deliberately absent: `/bugfix` has no `merged` terminal state to hang an archive step on. Deferred to its own release rather than half-built here.

### The README says what the toolkit is for **[tooling]**

- The README now leads with the problem the pipeline solves — building with AI without losing credibility: gated decisions, independent read-only reviews, a paper trail by construction, compounding knowledge — instead of leading with which tools it runs on. A chip-link row at the top navigates to every section.
- Install, updating, the AI-assistant install prompt, and adapter regeneration move to their own page, **`docs/install/README.md`** — the README keeps the three-line install and links out. Mermaid maps replace prose-only descriptions of the pipeline (phases + gates), the `core/`→`local/`→adapters→vault seam, and skill→agent dispatch.
- The inspiration credits line is gone; the toolkit has diverged far enough that it no longer described the relationship.

### Update notes

- Re-run `node scripts/adlc.mjs build --tool=all` (or `sync`).
- **Existing vaults need nothing.** They stay flat, every path still resolves, and the pipeline behaves as before.
- To bucket an existing vault: run `/config migrate` once to pick up the new `layout` block (added as `none`, changing nothing), set `layout.partition: month-author`, then run `/config migrate` again for the layout step. It shows the whole move plan first — old path, new path, and where each month came from, with guessed rows grouped at the top — moves active work and `_archive/` in the same pass, and is safe to re-run: a second run simply finds no work left to do.
- `/config migrate` offers the `**` `.gitignore` replacement as its own separately gated diff. Take it even if you stay flat.
- New vaults from `/init` get `month-author`, plus `req.id_scheme: prefixed` if you give it your initials.

## [1.5.0] — 2026-07-31

### Wrap-up stops paying for what it doesn't read **[protocol]** **[vault-format]**

- **The problem, from real usage:** `/wrapup` was burning ~11% of a session's tokens — against `/implement`'s 1% and `/review`'s 2%. Those two are thin dispatchers; their cost sits in subagent context that never lands in the main thread. `/wrapup` was the one heavy phase delegating nothing, doing agent-sized work at main-thread prices and holding it through every gate revise-loop.
- **Preflight loads four things, not eleven.** `requirement.md`, `verification.md`, `architecture.md`'s blast-radius section, and the git log. `tasks/*.md` and `exploration.md` are no longer loaded at all — no step below reads them, and `exploration.md` is typically the largest file in the REQ folder. `commits-draft.md` is opened only if the commit subjects plus `--stat` don't already tell the change story.
- **The vault write targets are opened at the step that writes them.** `hot.md`, `index.md`, `now.md`, `decisions.md`, `glossary.md` are step 4's _outputs_; a typical REQ touches two. Each sub-step now says to read only the section being edited — and `decisions.md` says to skip the file entirely when no ADR status changed.
- **The two unbounded scans are bounded.** "Scan existing lesson files" for the next ID is now `ls .adlc/knowledge/lessons/`; "scan the file" for the next `^g##` is now a `grep -o … | tail -1`. Both targets grow forever, so the old wording made wrap-up cost _more_ with every REQ — penalizing the vault for working. The reason is stated inline so it doesn't drift back.
- **`pr-draft.md` and `merge-checklist.md` templates move out of the skill** into `templates/pr-template.md` and `templates/merge-checklist-template.md` — 113 lines that were paid on every invocation and are now read at their own step. They were the only two output shapes still inlined; every other template already lived in `templates/`. As a side effect both become per-project customizable (PR body shape, merge strategy).
- **No new agent, no behavior change, no gate change.** If a cut file turns out to be needed, the skill opens it at that step and adds a `**Packet-gap:**` line to the gate card — the same signal `/review`'s packet already uses — so a wrong cut surfaces instead of silently degrading.
- **On update:** existing vaults get the two new templates via `/config templates` (gated, per file). Until then `/wrapup` falls back to `$TOOLKIT_PATH/templates/`, so nothing breaks if you skip it. `/init` copies both for new vaults.

## [1.4.4] — 2026-07-22

### Review sweep — closing the gaps the v1.4.x series left **[tooling]**

- **Slim pipelines declare their single file.** `/task` and `/bugfix` reviews stay in one `verification.md` (two or three reviewers don't need a verdict/narrative split), but the reviewer agents' own instructions now default to `review-log.md` — so both skills' dispatch prompts state "single-file review, write to the output file" explicitly. Without this, a dispatched reviewer could follow its skill default into a file the slim pipeline never reads.
- **ETHOS principle 3 caught up with 1.4.0**: reviewers' findings artifact is "a section of `review-log.md`" now, not `verification.md`. Same fix in the Claude install guide and the fidelity matrix.
- **`/init`'s committed-files list gains `review-log.md`** — it's the narrative why-trail; it belongs in history alongside the verdict.
- **Archived REQs are recognized, not "missing."** `/sprint` drops an archived REQ from the launch list with a one-line explanation instead of offering to re-create it; `/proceed` reports an archived REQ's final state and stops instead of failing the existence check. Both close loose ends of 1.4.3's archive step.
- Verified clean in the same sweep: budget numbers agree everywhere (5KB rulebook · 8KB context/verdict · 60KB/30-lesson trigger); `/config`'s `### Git policy` sync target survived the rulebook diet; the generated per-tool memory files never referenced the split files; README, quickstart, gate-cards, and GATE-PROTOCOL carry no stale references; `pipeline-runner`'s static-tier UI checklist stays in the verdict file on purpose (the user must run it).

## [1.4.3] — 2026-07-22

### Merged REQs move out of the way **[protocol]** **[vault-format]**

- `/wrapup`'s `merged` step now offers to move the finished REQ folder to **`specs/_archive/`** — whole, nothing deleted, `index.md` repointed, one `req-archived` line in `hot.md`. Declining is fine; `/analyze`'s vault-health re-surfaces it as an archive candidate after 30 days.
- Why: old REQ folders are write-once, read-never — they cost no tokens, but they crowd `specs/`, Obsidian search, and `/status`. The active surface of `specs/` now stays roughly one folder per REQ in flight, however old the project gets.
- **The co-ship that makes it safe:** `/spec` and `/task` mint IDs by scanning `specs/` **and** `specs/_archive/` (sequential and prefixed schemes; explicit IDs collision-check both) — without this, archiving REQ-007 would eventually re-mint REQ-007. `/status` and `/recover` skip the archive; a named archived REQ is read-only history.
- Archived folders are never auto-deleted — git history is the deep archive, `_archive/` is the browsable one. The vault README gains the `_archive/` layout row and an Obsidian _Excluded files_ tip.

## [1.4.2] — 2026-07-22

### The vault learns to watch its own weight **[protocol]**

- `/analyze` gains a **Vault health** section, run by the health-auditor alongside its usual audit: files over their size budget, lessons no exploration or verification has cited in the last 5 REQs ("still earning its place?" — the user decides), gotchas whose file no longer exists, `STATUS: needs verification` older than 30 days, superseded ADRs still wikilinked as if in effect, and merged REQ folders sitting under `specs/` past 30 days.
- The report now carries a **footprint readout** — bytes and estimated tokens per vault layer — plus the distance to the tiered-loading trigger, so growth is a number you watch, not a surprise.
- Size budgets are documented in the vault README ("Size budgets"): CLAUDE.md 5KB · context files 8KB each · now.md 1KB · hot.md 500 lines · verification.md 8KB per REQ · knowledge/ 60KB soft trigger. Soft — flagged by `/analyze`, never enforced silently. No config key for now; the defaults live in one place on purpose.
- New `docs/adr-tiered-vault-loading.md` (**proposed**, trigger-armed): when `knowledge/` crosses 60KB or 30 lessons, the reflector and architect switch to a ledger-first read. Deliberately **not** implemented now — the reflector's unfiltered pass is its value; the ADR exists so the flip is a planned decision with the trade written down.

## [1.4.1] — 2026-07-22

### The vault rulebook goes on a diet **[vault-format]**

- `templates/vault/CLAUDE.md` drops from ~11KB to under 5KB. It's loaded at every phase entry — it was the single highest-frequency file in the vault, and more than half of it restated what the running skill already enforces.
- Gone as tables, kept as pointers: the three-mode git matrix (the skill enforces `git.mode`; the rulebook keeps the one-paragraph summary and the full **never** list), the isolation-mode explainer (three sentences now), and the phase-by-phase artifact map (each phase skill and the vault README carry it).
- Kept in full: identity, read order, the authority table and contradiction rule, provisional-content rules, file conventions, capture triggers, when-in-doubt rules, and the per-project tail.
- `/config`'s derived-file sync is untouched: the `### Git policy` section survives as the sync target, and its canonical body still comes from this template.
- Existing vaults keep their current CLAUDE.md until refreshed — run `/config templates` (gated, per-file, shows the diff) to adopt the slim rulebook.

### Update notes

- Re-run `node scripts/adlc.mjs build --tool=all` (or `sync`).
- Existing repos: `/config migrate` then accept the CLAUDE.md template refresh if you want the slim rulebook; skip it to keep your current file.

## [1.4.0] — 2026-07-22

### The review verdict and the review narrative part ways **[protocol]** **[vault-format]**

- `/review` now writes two files. `verification.md` becomes the compact **verdict file** — digest table, consolidated findings, summary, acceptance-criteria check; target ≤8KB. A new `review-log.md` holds the full per-finding narratives, re-review threads, and packet-gap notes.
- Why: the verdict file is what `/wrapup` and the gate packets actually load. On a real REQ, `verification.md` ran to 40KB, of which the acted-on part was ~7KB — the other 33KB is useful history that now lives **off the load path** instead of being re-read at every wrap-up. First shipped piece of the long-run vault maintenance plan.
- All five reviewer agents write their sections to the log; the `/review` orchestrator distills the verdict (reflector's `repo-doc-stale` / `vault-stale` / `adr-conflict` tags survive the distillation — wrap-up's doc-staleness backstop keys off them). `pipeline-runner` does the same split inline in sprint mode.
- `fix` loops unchanged: re-run reviewers append to the log, the verdict's digest and counts refresh, the gate card re-emits.
- `/recover` and `/proceed` know both files. **No migration:** an old REQ with one fat `verification.md` and no log is recognized as the pre-1.4.0 shape and left alone.

### Update notes

- Re-run `node scripts/adlc.mjs build --tool=all` (or `sync`).
- Nothing to change in existing vaults; the split applies from the next `/review` onward.

## [1.3.9] — 2026-07-22

### Sprint gets an adjudicated gate queue **[protocol]**

- `/sprint`'s queue now follows `autonomy.gates` — the same dial `/autopilot` reads; `--gates=<manual|assisted|auto>` overrides it per sprint. `manual` is exactly today's behavior. `assisted` attaches the decision-maker's recommendation and confidence to every gate — you still clear each one, but a clean gate is one keystroke. `auto` turns the queue into an **exception queue**: the orchestrator fast-paths clean gates (no agent call), sends the ambiguous middle to the decision-maker on a size-capped packet, routes REWORK back to the runner under the rework caps, and surfaces only what needs a human — hard-stops, critical/major findings, HALTs and confidence-floor trips, exhausted caps, blocked runners, and every REQ's final review. Merges stay yours in every mode.
- **Runners are untouched.** `pipeline-runner` still pauses at every gate; what changed is who clears it. The decision-maker runs as a true sub-agent of the orchestrator (`Judged independently: yes`) — the only fresh pair of eyes in sprint mode, since runners review inline by design.
- Auto-cleared gates render as a no-reply **ledger** in the queue view (`CLEARED FOR YOU`), and every verdict — approvals included — lands in that REQ's `gate-decisions.md`. Visibility without interruption.
- The "approve all is not a valid command" rule holds in every mode, and the old "you're using the wrong tool" answer is gone — the right tool for queue overwhelm is the `gates` dial.

### The review gate learns `fix all` **[protocol]**

- The verify gate's fix vocabulary is now `fix all` · `fix all-major` · `fix <ids>` — in `/review`, `/proceed`'s routing, and the sprint queue (`fix <N>: all`). `fix all` dispatches a task-implementer for every **actionable** finding at any severity, re-runs the affected reviewers, and brings the gate back. It's always offered when at least one actionable finding exists.
- Findings are now classified **actionable** vs **needs-decision** (a reflector `vault-stale`, an `adr-conflict`, a proposed ADR, an open question). `fix all` never touches the latter — an implementer "fixing" an ADR conflict would be making your decision for you. Excluded findings come back named on the re-emitted card ("fixed 6 of 8 — 2 need your call: m1, m3"), and the findings table gains a `Fix` column (`yes` / `your call`) so the scope is visible before you reply.

### Update notes

- Re-run `node scripts/adlc.mjs build --tool=all` (or `sync`).
- To opt a sprint into the adjudicated queue, set `autonomy.gates` in `.adlc/config.yml` or pass `--gates=assisted|auto`. With no `autonomy` block, `/sprint` behaves exactly as before.

## [1.3.8] — 2026-07-21

### Review sweep — closing the gaps the series left **[tooling]**

- **Seven principles, everywhere.** ETHOS gained "Speak Plainly" in 1.3.2, but four surfaces still said six — ETHOS's own intro, README's principle list, the vault CLAUDE.md authority table, and the generated memory file (which now also carries principle 7 and the renamed principle 6).
- **`docs/gate-cards.md` caught up with the card format it documents**: plain `GATE n/N` headers instead of rulers, the current architect example (stages, stress-test, task order, options with consequences), "a menu of sections" instead of "a palette", and no more "surviving finding".
- "Terminal review" is now the **final review** everywhere ("terminal" read as a CLI or as fatal); the decision-maker's REWORK verdict carries `{fixes}`, matching its "Fixes requested" output.
- Leftover wording caught by the sweep: toolkit-update's "idempotent installer", config's "derived twin" / "edit friction" / "decision-maker bias" / "inert", sprint's "verify-phase", proceed's "reconciles state-vs-reality", implement's "edit posture" (and a quote it attributed to ETHOS that ETHOS never said), the dense ui-reviewer / design-system-auditor / adversary descriptions, and small template fixes (lesson "manifestation", spec "provisional", bug/index/decisions glosses).
- The quickstart glossary gains its seventh term: **ADR**, finally expanded.

## [1.3.7] — 2026-07-21

### Docs pass — the reading surfaces speak plainly too **[tooling]**

- README and quickstart lose their jargon: "base model" → "starting point", "pointer-stub adapters" → "a small adapter file that just points at core/", "idempotent reconciler" → "safe to run again and again", "resolves local/ over core/" → "files in local/ win", and the every-mode git rules are now a parseable sentence instead of a noun/verb pile-up.
- The fidelity matrix is retitled **"What works on each tool"** (same filename); "hermetic" and "degrades" are gone; the reviewer-Write paragraph reads like an explanation instead of a legal clause.
- ETHOS grounds its aphorisms ("Auto-fix is borrowed time" now says what actually goes wrong) and principle 6 is titled "Offer Choices, Don't Ask Open-Ended Questions".
- Template fields a person had to guess at are named for what they want: `Anchored on` → `Based on`, `Validates by` → `Check by`, assumption status `provisional|validated|invalidated` → `unverified|confirmed|disproven`, design-system status `de facto|ratified` → `as-found|agreed`, task `Tier` gets a gloss, and hot.md leads with the one rule that matters (only add entries).
- Vault docs: CLAUDE.md is a "rulebook" not a "schema doc"; "tombstoned" is explained; config comments drop "minted", "hermetic", "invariants", and the unexplained Karpathy reference.

## [1.3.6] — 2026-07-21

### Claude extras — statusline + gate notifications **[tooling]**

- New optional **statusline** for Claude Code: a persistent terminal line showing the active REQ, its phase, and `GATE WAITING` when the pipeline is paused for you (`ADLC REQ-014 · phase 3 (implement) · GATE WAITING`; with several in flight, a count of waiting gates). Zero tokens; reads `.adlc/` pipeline state and the `.awaiting-approval` markers; prints nothing when there's nothing to say and stays silent on any error.
- New optional **gate notification hook**: on Claude Code's `Notification` event, if a gate marker exists, emits an OSC 9 desktop toast (`ADLC gate ready: REQ-014 (review)`) — supported by Windows Terminal, iTerm2, WezTerm, Ghostty. Look away during long phases; the gate finds you.
- Both live in `core/extras/claude/` with a plain-language setup README (two `settings.json` snippets) and are passed through to `adapters/claude/extras/` by the build — which previously wiped anything hand-placed in `adapters/`. `local/extras/` overrides work like everywhere else. Claude-only by nature; other tools lose nothing.

### Update notes

- Re-run `node scripts/adlc.mjs build --tool=all` (or `sync`), then follow `adapters/claude/extras/README.md` to wire the two snippets into `~/.claude/settings.json` if you want them.

## [1.3.5] — 2026-07-21

### Model discipline — the right model for every job **[protocol]**

- **No more silent inline fallback.** Skills must dispatch agents by exact registered name; if an agent isn't installed (stale sync), they stop and say so instead of quietly doing the work in the main session. That fallback was how a haiku-priced exploration became an opus-priced one — and how review lost its independence (the context that wrote the code was reviewing it). New rule in ETHOS §3 and at every dispatch site; `/autopilot` HALTs on a missing agent. The one deliberate exception stays: `pipeline-runner` reviews inline in sprint mode by design, and now labels its review sections accordingly.
- **Every agent report says who wrote it.** First line: `Written by: <agent-name> (tier: <tier>)` — with an explicit note when running inline instead of as a sub-agent. `verification.md` carries a reviewer roster line, so a model-tier leak is visible at the gate instead of on the invoice.
- **Current model IDs baked into the adapters** (verified 2026-07-21; `tierVerified` in the manifest, re-verify quarterly): Codex agents get `gpt-5.4-mini` / `gpt-5.3-codex` / `gpt-5.5` per tier plus a new `model_reasoning_effort` line (low/medium/high); Gemini's fast-tier agents get `gemini-3-flash-preview` in frontmatter (balanced/deep inherit the session default). Claude keeps `haiku`/`sonnet`/`opus` aliases on purpose — they track the latest models automatically. New optional `tierEffort` manifest block; `local/manifest.json` can override everything as before.

### Update notes

- Re-run `node scripts/adlc.mjs build --tool=all` (or `sync`) — Codex and Gemini adapters change; verify the Codex model IDs against your Codex version before relying on them.

## [1.3.4] — 2026-07-21

### Terminal-readable cards — structure over decoration **[protocol]**

- Gate cards no longer draw fixed-width rulers (`── … ──────`) — they break at narrow terminal widths. The header is now a short plain line (`GATE 2/5 · Architect · REQ-014-payment-retries`); user-facing lines stay at or under ~72 characters; cards target 20 lines or fewer, with long content offered on demand ("say `show findings` for the full list"). All example cards updated to match.
- `verification.md` now leads with a **findings-at-a-glance table** — one row per finding with an ID (C1/M1/m1), severity, one-line summary, location, and fix effort — so triage happens before any detail. Review agents gained an `Effort: small | medium | large` field to feed it; `fix <ids>` replies use the IDs.
- `/proceed --resume` **leads short**: a three-line catch-up plus the menu; the full breakdown (activity, changed files, drift checks) only on `details`. The person coming back from a break no longer gets a wall of text.
- The implementer's out-of-scope stop now has a scripted, plain-words ask: "I need to touch `<file>`, which isn't in the plan, because `<reason>`. OK to proceed, or should I find another way?"
- `pipeline-runner` must pair every machine tag with a human sentence (`gate-blocked:review` + "Review finished: 2 major findings — waiting for your call"). On Claude, each gate option's consequence now rides in its `AskUserQuestion` description.
- `/spec` asks its 2–3 highest-impact clarifying questions first, not a questionnaire; `/init`'s discovered-docs list is grouped by destination in short lines instead of a 118-character-wide table.

## [1.3.3] — 2026-07-21

### Plain-language pass 2 — gate-card examples and queues **[protocol]**

- Every example gate card rewritten in the VOICE register: severities spelled out, options carry their consequence (`approve (move on to implementation)`), no more symbol soup (`vault: 4 candidates → L-042 promoted, ^g14 gotcha` is now `knowledge saved: lesson L-042 · gotcha g14 · ADR-007 confirmed`), "red→green" spelled out as "fails without the fix, passes with it", `✓ blast radius` is now `✓ changed files match the plan`, and "hard-stop-eligible" reads "always stops for your OK — even under `/autopilot`".
- `/recover`'s queue leads with a plain status line per entry ("records are behind — this actually shipped") with the class slug in parentheses; the `resume` reply is renamed `leave` (it never resumed anything — it leaves the entry as-is).
- One payoff-for-effort phrasing across `/analyze`, `/optimize`, and `/ux-doctor` (was three different formulas, one of them contradictory).
- `/init` explains the committed-vs-gitignored split in two sentences instead of a taxonomy lecture; "hermetic" is gone; reflector's severity rules define `landmine` / `trap` / `careful` inline.

## [1.3.2] — 2026-07-21

### Plain-language layer — `core/VOICE.md` **[protocol]**

- New **`core/VOICE.md`**: the rules for every word the pipeline puts in front of the user — everyday words over academic ones (decide, not adjudicate), toolkit terms glossed on first use, machine tags always beside a plain sentence, every gate option stating its consequence, concrete over abstract, short sentences in cards. Loaded at preflight by all nine gate-bearing skills; every agent carries a short Voice digest. New ETHOS principle 7 — **Speak Plainly**: a gate the user can't cheaply read is a gate they'll rubber-stamp.
- Findings vocabulary made plain: `Locus` → `Where`, `Authority` → `Rule broken`, `Surviving refutation` → `Why this holds up`, `Escalation tolerance` → `Caution level`, `Independence` → `Judged independently (yes/no)`, `Directives` → `Fixes requested`, `Evidence considered` / `Rationale` → `What I looked at` / `Why`. One severity scale everywhere: `critical | major | minor | trivial`, spelled out on cards (no more `crit`/`maj`/`min`), trivial shown as a count.
- "Reconnaissance/recon" → **exploration** everywhere (now matches the artifact name `exploration.md`); "decision dossier" → "catch-up summary"; the shared Packet-gap instruction rewritten in plain words.
- New gate-card invariant: **every option states its consequence** (`approve — moves on to implementation`), never a bare `approve · revise · abort`.
- `docs/quickstart.md` now opens with a six-term glossary (REQ finally expanded to "requirement"); gotcha/lesson severity words defined inline in their templates.

### Update notes

- Re-run `node scripts/adlc.mjs build --tool=all` (or `sync`) so agent/skill descriptions pick up the new wording.

## [1.3.1] — 2026-07-21

### Renames — `/ship` → `/autopilot`, phase labels match skill names **[protocol]** **[breaking]**

- **`/ship` is now `/autopilot`.** "Ship" is the word users reach for when they mean "finish this piece of work" (which is `/wrapup`'s job) — typing it launched the autonomous pipeline instead. `/autopilot` says what it is, and no longer collides with the `workflow.isolation: auto` config value. Its final artifact is `run-report.md` (was `ship-report.md`). Machine state values are unchanged (`currentPhaseGate: "ship"` and friends), so in-flight REQs, `/status`, and `/recover` keep working.
- Phase display labels now match the skills that run them: Phase 4 gates read **Review** (was "Verify"), Phase 5 **Wrap up** (was "Ship").
- Doc accuracy fixes: vault README no longer claims "Claude never runs git" (it contradicted `git.mode`); SDLC → ADLC in three files; spec-template's phase row matches the real pipeline; "status machine" → "state machine"; broken sentence in `now.md`.

### Update notes

- Re-run `node scripts/adlc.mjs build --tool=all` (or `sync`) — the `ship` adapters are replaced by `autopilot` ones.

## [1.3.0] — 2026-07-20

### UX layer — `/ux-doctor`, design-system-auditor, UX adversary lens **[protocol]**

- New standalone skill **`/ux-doctor`**: whole-app UX & design-system audit, shaped like `/analyze` (no gates, dated report, trends). Two passes run in parallel — the new **`design-system-auditor`** agent audits the UI _source_ (token compliance and hardcoded values, scale coherence, component duplication, naming, cross-screen consistency, drift vs `design-system.md` with the cause classified), while the **`ui-reviewer`** gains a `standalone-audit` trigger and walks the _running app_ (heuristic evaluation, cross-screen-consistency screenshots, design-system match — on top of its existing browser tiers). Findings consolidate into `.adlc/audits/ux-YYYY-MM-DD.md` with a severity × effort matrix (quick wins first) and gated routing of fixes into `/task` or `/spec`. No auto-REQs; read-only on source. **Large apps segment:** the skill sizes the UI surface first and, past roughly a session's worth, proposes a gated **segment plan** (`ux-plan-*.md`, feature-area segments) run in phases — a cheap global _system pass_ first (which is also when the design-system synthesis is offered, so segments audit against the contract), then per-segment passes with the plan updated at every segment boundary (a dead session loses one segment; `/ux-doctor resume` continues in a fresh one), then consolidation with a **cross-segment consistency** lens that catches misalignment between features that no per-segment pass can see. `/ux-doctor <feature|route|path>` scopes a single run instead; coverage is never silently thinned — unaudited segments stay `pending` in the plan.
- **`architecture-adversary` gains a UX & design consistency lens** and a fifth full-pass trigger, **`ui-surface`** (UI-facing ACs, frontend files in the blast radius, or a resolved design reference) — UI-heavy REQs now get attacked pre-gate: unplanned screen states, irreversible flows, design-reference contradictions, bespoke components where the system already has one. `/architect`'s quick self-check adds "what screen state has no plan."
- **`ui-reviewer`: chrome-first + auth story.** Claude in Chrome is explicitly the first-choice browser tier (it drives the user's real, signed-in session, so login walls often vanish). For apps behind a login, new optional `ui.auth` config (`login_url`, `env_file` — default `.adlc/ui-auth.env`, per-developer and gitignored) lets the headless tier authenticate from a local dotenv; with no credentials the review degrades to public surfaces and says so. Credential values never appear in reports, logs, or screenshots, and `/init`'s proposed `.gitignore` block covers the env file.

### Design-system contract **[vault-format]**

- New `templates/design-system-template.md` → `.adlc/context/design-system.md`, created **gated** by `/ux-doctor` and seeded from the observed de facto system (`STATUS: needs verification`, born minimal). One contract, three consumers: `/ux-doctor` measures drift from it, the `ui-reviewer` design-matches against it in `/review`, and the adversary's UX lens checks plans against it in `/architect`.

### Update notes

- Run `node scripts/adlc.mjs build --tool=all` (or `sync`) once to generate the new skill/agent adapters.
- In each active project, `/config templates` picks up `design-system-template.md`.

## [1.2.0] — 2026-07-02

### Visual layer — Mermaid diagrams **[protocol]**

- Diagrams are now a first-class, **judgment-call** part of specs and architecture. The architecture template ships component / sequence / ER examples and renders the task DAG as a Mermaid graph; the spec template gains an optional user-flow `stateDiagram`. `/architect`, `/spec`, and the `codebase-explorer` recon agent add a diagram when structure is hard to grasp from prose (and skip it when it would just restate a paragraph). `/status` shows a Mermaid pipeline/gate board when 2+ REQs are in flight. All text-first and portable (Obsidian, GitHub, IDE preview) — no Obsidian-only Dataview dependency.

### Shared gate protocol — consistent gate cards **[protocol]**

- New `core/GATE-PROTOCOL.md` defines one base **gate card** every human gate adapts: it separates _what's done_ from _what needs you_, always gives a recommendation, and puts the decision last (delivered as an `AskUserQuestion` on Claude). Wired into every gate-bearing skill — `/spec`, `/architect`, `/implement`, `/review`, `/wrapup`, `/bugfix`, `/task`, and `/ship`'s terminal review — replacing the old ad-hoc `Gate:` prompts.

### Vault template refresh **[tooling]**

- `/config` gains a gated, per-file template refresh (`/config templates`, also offered at the end of `migrate`): it diffs each `.adlc/templates/` file against the toolkit's current templates and updates only the ones you approve, so template changes (like the new diagram sections) reach existing vaults without clobbering local edits. `/toolkit-update` advises it per project.

### Read-only reviewers write their own findings **[protocol]**

- All 10 read-only agents (the reviewers plus `codebase-explorer`, `architecture-adversary`, `health-auditor`, `performance-scanner`, `decision-maker`) are granted `Write`/`Edit`, scoped **by instruction** to their own findings/report artifact (e.g. `verification.md`, an audit report, `gate-decisions.md`) — never source, config, or any repo file, and never a git mutation. Fixes reviewers having to write reports through `Bash`. Consequence: read-only-on-source is now enforced by instruction on every tool, not the tool sandbox (reviewers always carried `Bash`, which could write regardless). ETHOS principle 3 and the fidelity matrix say so.

### Update notes

- Run `node scripts/adlc.mjs build --tool=all` (or `sync`) once to regenerate adapters — reviewers now get `Write`, and Codex agents `read_only = false`.
- In each active project, run `/config migrate` and accept the template refresh to pick up the new diagram sections.

## [1.1.0] — 2026-06-26

### Install / update system — rebuilt **[tooling]**

- **One idempotent command** for install _and_ update: `node scripts/adlc.mjs sync --tool=<...>`. Re-running reconciles against a saved receipt — newly added skills/agents are linked, removed ones are pruned, content changes flow through automatically. `--pull` git-pulls the toolkit first.
- `scripts/install.mjs` and `scripts/build.mjs` are now thin aliases for `adlc.mjs sync` / `adlc.mjs build`; existing commands keep working.
- **Pre-commit hook** (`scripts/hooks/pre-commit`, activated with `node scripts/adlc.mjs hooks` → `core.hooksPath`): rebuilds and stages `adapters/` whenever a commit touches `core/`, `local/`, or the generator, so the committed snapshot never drifts from the source. No npm/husky dependency. Bypass with `git commit --no-verify`.
- Fixed the corruption mode where re-running the installer onto a symlinked target produced self-referential symlinks and `.bak` litter. `dist/` is now wiped and regenerated cleanly each run, the linker refuses any destination that resolves back inside the toolkit, and old flat-file skill installs are auto-migrated to `SKILL.md` folder form.
- **Auto-heal legacy directory-symlinks.** If a prior corrupted install left a whole tool-config dir symlinked into the toolkit (e.g. `~/.claude/skills` → `dist/claude/skills`), `sync` now replaces it with a real directory and links the per-skill children back in, instead of stopping at the loop guard. `--dry-run` previews the heal and changes nothing.

### Engine / overlay seam **[tooling]**

- New **`local/`** overlay directory, resolved _over_ `core/` by the generator. Add a skill (`local/skills/<name>.md` + a `local/manifest.json` entry), override a core skill (same filename), or disable one (`{"name":x,"disabled":true}`). Customizations live only in `local/`, so `git pull upstream` merges with no conflicts. See `local/README.md`.

### New skill **[protocol]**

- **`/toolkit-update`** — guided upstream pull + adapter reconcile that also flags any `local/` override shadowing an engine file the update changed.

### Teams **[protocol]**, **[vault-format]**

- **Configurable REQ/BUG IDs** via `config.yml` → `req.id_scheme`: `ticket` (derive from your tracker — collision-proof, recommended for teams), `prefixed` (`REQ-<initials>-NNN`, offline), `sequential` (default). Honored by `/spec`, `/task`, `/bugfix`.
- **Conflict-free shared history.** `.adlc/.gitattributes` gives `hot.md`, `decisions.md`, and `glossary.md` git's `merge=union` driver, so parallel branches' appends combine instead of conflicting — these are now committed for team visibility. Mutable `now.md` and per-developer pipeline state stay gitignored and are regenerated from each REQ's `pipeline-state.json`. `/init` proposes the split.

### Tool-neutral naming **[protocol]**

- Agent tiers renamed `haiku`/`sonnet`/`opus` → **`fast`/`balanced`/`deep`**. Vendor model IDs now live only in `manifest.tierToModel` (on Claude: fast→haiku, balanced→sonnet, deep→opus). No behavior change; override per project in `config.yml`.

### Update notes

- Run `node scripts/adlc.mjs sync --tool=all` once after updating to pick up the new skill and the cleaned install.
- In each existing project, run `/config migrate` to scaffold the new `req:` block, and let `/init`'s gitignore guidance (or a manual edit) adopt the new committed-log split. No existing vault data changes.

## [1.0.0]

- Initial release: tool-agnostic spec-driven pipeline (`spec → architect → implement → review → wrapup`) with a human gate at every phase boundary, the `.adlc/` knowledge vault, per-tool adapters for Claude Code / Cursor / Copilot / Codex / Gemini CLI, and orchestrators (`/proceed`, `/ship`, `/sprint`), slim pipelines (`/bugfix`, `/task`), and utilities (`/status`, `/recover`, `/config`, `/analyze`, `/optimize`).
