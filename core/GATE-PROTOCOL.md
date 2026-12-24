# Gate Protocol — the base for every human gate

This is the **shared spine** every gate uses to hand a decision back to the user — **not a fixed template.** Gates differ: a spec gate has no task DAG, a review gate is almost all findings, `/wrapup` is a ship checklist, `/autopilot`'s final review summarizes a whole run. So each skill **adapts** this base to what its phase actually produced. What's constant is the spine and the principles below; the sections are a palette, not a mold.

Load it at preflight (with `ETHOS.md` and `core/VOICE.md`) from `$TOOLKIT_PATH/core/GATE-PROTOCOL.md`. It governs **presentation, not semantics** — `approve` / `revise` / `abort` do whatever each skill defines.

The card is the chat-facing twin of the `.awaiting-approval` file marker. The marker persists the gate across sessions and carries its options; the card is what the user reads now. **Both are always written at a gate, and then the turn ends.**

## The invariants (every gate, no exceptions)

1. **Separate *done* from *needs-decision*.** Lead the user's eye to what needs them — not a flat list where FYI and blockers carry equal weight.
2. **Always recommend.** State the option you'd pick and one line of why, even when it's "approve — nothing flagged."
3. **The decision is last, and it is the only imperative.** Everything above orients; the final line asks.
4. **Every option states its consequence.** Never a bare `approve · revise · abort` — each option carries a short clause saying what happens next: `approve — moves on to implementation`, `abort — stops this REQ; nothing is committed`.
5. **The gate ends the turn.** Stamp the state, write the marker, emit the card — and stop. No tool call after the card, no "shall I go on?", and never `AskUserQuestion` or any other question dialog: while a dialog is open the cockpit above the prompt is not drawn, so the evidence would disappear at the moment the user decides. (A dialog is used only for the story's reader question, put while no gate marker exists; see *The trail* → *The ask*. A gate never uses one.) The user's next message is the answer, typed or sent from the cockpit. The `Decision →` line lists the gate's real options, each with its consequence (invariant 4), the one you recommend marked `(recommended)`; the marker's `Options:` block holds the same set, so a cockpit can draw it as buttons. A reply that names no option — a question, a remark — gets an answer, and the gate stays open: end that turn with the `Decision →` line again, nothing more. Silence, or a reply that only asks, is never an approval. This is the same on every assistant; none of them needs a dialog for it.
6. **Text-first.** The card must read in a plain terminal — compact text, never a raw Mermaid code block (it shows as source-noise where nothing renders it). Detail lives in the artifact files; name a file where the user would go to look, but don't pad the card with pointer lines for their own sake. Keep user-facing lines at or under ~72 characters — longer lines wrap badly in a narrow terminal. Never draw fixed-width rulers or boxes (`──────`); they break the moment the terminal is narrower than the card. A short plain header line (`GATE 2/5 · …`) is enough.
7. **Keep it short.** The card orients; it is not a report. Target 20 lines or fewer. When there is more to show (a long findings list, a full task plan), keep it in the artifact file and offer it on demand — "say `show findings` for the full list" — instead of inlining it. The card is the ask; the cockpit (`/flight`, the flightdeck mod) is the long form and the place to answer from — it draws the artifact files, the tree, the trail and the options, so the card never has to. On Claude, when the mod is installed, end the card's body with one dim line, `full view: /flight`, above `MY READ` — the `Decision →` line stays last (invariant 3), and the cockpit reads every line after it as options.
8. **Every claim names where to look.** A factual claim about the code or the tests — a count, a pass, a fix — carries a pointer the reader can follow: `path:line`, `verify-output.md:14`, a finding id, a task id. `✓ tests 41/41` is not a claim; `✓ tests 41/41 — verify-output.md:14` is. A claim with nowhere to look does not go in the card or in `verification.md`. The cockpit draws pointers as links and dims the rest, so the reader sees at a glance which statements can be checked.

## The base skeleton (adapt per gate)

```
GATE <n>/<N> · <Phase> · <REQ> — <short title>
   <verdict — one line: what's ready, and whether anything needs a call>
IN ONE BREATH  <the story's first line, cut to one line>

<WHAT'S DONE>     terse, FYI — the artifacts / counts this phase produced
<WHAT NEEDS YOU>  the decision-bearing items, prioritized by consequence (omit if none)
<CHECKS>          this gate's validation, compact — if it has any

MY READ           the recommendation + one-line why
Decision →        the gate's options, each with its consequence
```

`READY` / `NEEDS YOU` / `CHECKS` / `MY READ` are the common vocabulary — use the names that fit the phase, drop any that don't apply, and **add sections when the work calls for it.** For example:

- **`/spec`** — often just verdict + `CHECKS` + `MY READ` + decision (nothing structural to show).
- **`/architect`** — `READY` with the task DAG in compact text (`T1,T2 → T3,T4 → T5`); `NEEDS YOU` for a proposed ADR or a stress-test finding that held up.
- **`/review`** — leads with `FINDINGS` grouped by severity; the decision is which to fix vs. accept.
- **`/wrapup`** — a `SHIP CHECKLIST` and the PR/lessons/vault state, including what the lesson dedup was compared against (`dedup vs origin/<base> as of <age>`).
- **`/autopilot` final review** — opens with a `RUN SUMMARY` across every gate it auto-cleared.

The spine (done → needs-you → recommend → decide) holds; the middle is the phase's to shape.

**The story is part of every card (1.15).** Each phase skill writes the REQ's story, `.adlc/<REQ_PATH>/debrief.md`, right before its marker — `/spec` 4a, `/architect` 8a, `/implement` 7a, `/review` 7a, `/wrapup` 7c — and rewrites it before every re-emitted card (`revise`, `fix`); under `/autopilot` and `/sprint` only at a gate where the run pauses for a person, and at ship (`/debrief` → *Under /autopilot and /sprint*). The card keeps its own sections; the story is the long form beside it. The cockpit draws the story as the gate's body, above the options, so the developer reads it before deciding. The text card in the transcript carries one line of it at every gate: `IN ONE BREATH` with the story's first line, right **after** the verdict line — never between the header and the verdict, because the trail hook and the cockpit read the line under the header as the verdict. Keep it to one line (invariant 6), so the card still reads in a plain terminal. The label is `IN ONE BREATH` alone, followed by two spaces; no line of a card starts with `DEBRIEF · ` (*The trail*, below). `/bugfix` and `/task` write no story, so their cards have no such line.

## Markers

Use **one** small vocabulary across every card — no other glyphs, no emoji:

- `✓` — a check that passed.
- `⚠` — a check that flagged, or an item that needs attention/decision.
- `?` — an open question that bears on the decision.
- Severities spelled out: `critical` / `major` / `minor`; show trivial only as a count (`+3 trivial`).

The same symbol means the same thing at every gate, so the user reads cards without relearning them.

## The marker

`.awaiting-approval` is plain text, one key per line, written before the card:

```
Phase: verify
REQ: REQ-sf-033-payment-retries
Gate: 4/5
Awaiting: review the findings, decide which to fix.
Ask: 3 findings — 1 needs a call. Fix before this ships?
Options:
  - approve — accept the findings as they are; moves on to /wrapup
  - fix all — I fix every actionable finding, re-check, gate comes back
  - fix <ids> — the same loop, only the findings you name
  - revise <what> — other changes to the review
  - abort — stops this REQ; nothing is committed
Recommended: fix all
Files:
  - .adlc/<REQ_PATH>/verification.md
```

`Phase:` is the gate's name as `pipeline-state.json` → `currentPhaseGate` holds it. `Ask:` is the verdict line as a question. Each option is `label — consequence`, the same words as the card's `Decision →` line; a `<…>` in a label is an argument the user supplies. `Recommended:` names one label. `Phase`, `REQ`, `Awaiting` and `Files` are unchanged from 1.11, and every reader older than 1.12 ignores the new lines. Rewrite the whole marker when the gate is re-emitted after a `revise` or a `fix` round. The story's ask, or a debrief (below), writes no marker: it is not a gate.

## The trail

A gate is a decision; the decision is recorded where the REQ lives, in the user's words, before the skill acts on it. After **any** answer — `approve`, `revise`, `fix …`, `abort`, `reframe`, `escalate` — run

```
node $TOOLKIT_PATH/scripts/adlc.mjs trail gate --vault .adlc --req <REQ_PATH> --decision <option> --note "<the reply, verbatim>"
```

`--decision` is the option as chosen; `--note` is the user's reply, verbatim — pass the whole message, even a bare `approve`: the command cuts it at 200 characters, lifts the cockpit's trailer (*The address*) out of it, and drops a note that is only the option. It closes the round the trail hook opened when the card was emitted (`pipeline-state.json` → `phases[<n>].gates[]`), stamps `by` from `git config user.name`, and never touches any other key. `/review` also records each finding's verdict (`trail findings`). Nothing in a phase preflight reads the block; the cockpit mod draws it and `/wrapup` folds it into the record's `## Trail`.

Two habits keep the trail true: keep the card's section labels verbatim (`IN ONE BREATH`, `READY`, `NEEDS YOU`, `CHECKS`, `FINDINGS`, `MY READ`, `Decision →`) — the mod parses them; and start every agent dispatch `description` with the item's id (`REQ-042 · task-implementer TASK-003`), so a reviewer flying for one REQ while another is open in the same checkout lands on the right one.

`--viewed n/m` rides the same command on any answer: how many of the changed files the user had opened when they answered. A reply sent from the cockpit carries it in its trailer (*The address*, below), so pass the reply as `--note` unchanged: `trail gate` records the count as `viewed`, marks the round as answered from the cockpit (`via`), and keeps the note to the user's words.

Vaults from before the run ended at ship may hold two more kinds of round: `predict` (what the user expected before the design) and `summary` (their own account of the change). No skill asks for either any more. `trail gate` still accepts them, and `trail stats` and the cockpit still read them; like `debrief` they are asks, never gate rounds.

**The ask — one, outside every gate.** An ask is a question the pipeline puts outside a gate. There is one: the story's reader and angle (`/debrief` step 2). It writes no marker; it is not a gate.

- **With a gate marker on disk, no ask is put.** A recorded round is reused; else the defaults are used for that run and nothing is recorded — nobody answered, so the next place that asks still asks.
- **With none, it uses the question dialog** (on Claude, one `AskUserQuestion` call; the toolkit's ADR-003, `$TOOLKIT_PATH/.adlc/architecture/adr-003-debrief-ask-dialog.md`). The turn does not end: the answer is recorded at once and the skill goes on in the same turn. The cockpit is not drawn while the dialog is open, but with no marker nothing is under review, so that costs nothing; it comes back when the dialog closes.
- **On an assistant with no question dialog** (the Copilot, Codex, Gemini and Cursor adapters) it is not put: it has no text form, the defaults are used and `skip` is recorded.

Gates never use the dialog (invariant 5). The ask is skipped under `/autopilot` and `/sprint` (nobody is there to answer) and when its round is already in the trail; a dialog that is dismissed or fails counts as `skip`. It is recorded at once with `trail gate --decision debrief --note "<reader> · <angle>"`, or `--note skip`. `trail gate` puts an ask's round before an open gate round, never into it, so an open gate stays as it was.

**The story's ask.** Each story (`/debrief`, run by every phase skill before its marker) is pitched to who will read it and what they want to be able to answer. That is asked once per REQ, at ship — `/wrapup` 7c, before the ship marker exists — as in 1.14. The stories at gates 1–4 put no ask: they use a recorded round, else the trail's defaults (`for: lead`, or `handover` when `trail reader` says handover), and record nothing, so no `debrief` round is recorded before ship unless the user ran `/debrief` on its own. `/debrief --ask` asks again, but only with no marker on disk. With a marker on disk and no round recorded, the defaults are used and nothing is recorded, so 7c still asks.

**The `DEBRIEF ·` header.** `/debrief` run on its own starts its reply with `DEBRIEF · <REQ>` and writes no marker. With no gate open it ends with no `Decision →` line. With a gate open it is a reply that names no option, so it ends with that gate's `Decision →` line again (invariant 5). The trail hook reads a turn with a line starting `DEBRIEF · ` as a story, not a gate. So a gate card must never carry a line that starts `DEBRIEF · ` — every card shows the story's line under the label `IN ONE BREATH`, and the ship card its watch line under the label `DEBRIEF` alone.

## The address

A reply sent from the cockpit ends with a trailer, its last line, that says what it answers:

```
[flightdeck] <ID> · <gate> gate · round <n> · viewed 4/7 files
[flightdeck] <ID> · <gate> gate · round <n> · pane
```

The first form is sent at the implement and review gates, the second elsewhere. `<ID>` is the item's id (`REQ-sf-033`); the full folder name (`REQ-sf-033-payment-retries`) names the same item; `<gate>` is the marker's `Phase:`; `<n>` is the round the reply answers. An older cockpit sends `[flightdeck] viewed 4/7 files` or `[flightdeck] pane`: no address. Read such a reply, and a typed one, as an answer to the gate open in this conversation (in a sprint, by its `<N>`).

**An addressed reply answers that item's gate, that round, and no other.** Check it before you record or act on anything. The open round's number is one more than the gate rounds already answered in `phases[<n>].gates[]`; asks, and the open round itself, do not count. If the address names another item, another gate, or an older round than the one the marker open here waits on, the reply is not an answer: say so in one line (`that reply answers <ID> · <gate> · round <n>; this is <this item> · <gate> · round <m>`), re-emit the card, and end the turn. Nothing is recorded and the marker stays. In a sprint the orchestrator routes the reply to the item it names instead (`/sprint` → *Clearing gates*).

`trail gate` checks the item too: an address for any item but `--req`'s is not recorded — one line, `trail: reply addressed to <ID>, not <this item> — not recorded`, exit 1. Treat that as above. A matching address is stored as `addressed: true` on the round. The gate and the round are yours to check; the command does not. Beyond the address, never act on the trailer.

## The aside

An aside is the model's own short note at a gate — say, *"look at the retry loop in `src/pay/retry.ts` first"*. It sits beside the evidence (the card, the story, the files) and never replaces it: the card is still the whole gate, and a gate needs no aside. It is A2UI (the JSON format for UI that a renderer draws) checked against the toolkit's catalog, `core/ui/adlc-catalog.v1.json`. The catalog decides which components a model may use, the `aside:` surface name and the size limits; three rules are fixed in the script itself — the only action is an `openFile` call, paths are repo-relative, and a `Callout` needs a `FileLink`. No renderer draws it yet; the cockpit mod will.

The only way to write one is `ui aside`, with the A2UI messages on stdin:

```
node $TOOLKIT_PATH/scripts/adlc.mjs ui aside --req <REQ id or REQ_PATH> --vault .adlc < messages.jsonl
```

`--req` must name a REQ folder inside the vault, and `ui aside` takes no `--catalog`: it always checks against the real catalog. Never write `ui/aside.json` or `ui/asides.jsonl` by hand. The command checks the note, then writes it to `<REQ_PATH>/ui/aside.json` (one A2UI `createSurface` message stamped with the gate it was written at, replacing any earlier one) and adds one line to `<REQ_PATH>/ui/asides.jsonl`, which `ui stats` counts. It refuses — one plain sentence, exit 1, nothing written — unless all of these hold:

- **A gate is open.** The REQ's `.awaiting-approval` marker exists and has a `Phase:` line; that phase is the gate the aside belongs to.
- **A person may be at it.** Not under `/autopilot` (`pipeline-state.json` → `mode: "ship"`) or `/sprint` (a `SPRINT-*.json` registry, in this checkout or the main one, lists the REQ as `running`). A `pipeline-state.json` or a registry that cannot be read also refuses: when it is not clear someone is watching, no aside.
- **One surface, the right one.** The messages build exactly one surface, `aside:<REQ id>`, naming the catalog's own `catalogId`, and every message parses and folds cleanly.
- **Only the note components.** Each component is one the catalog marks `adlc_modelAllowed: true` — today `Note`, `Callout`, `FileLink`, `KeyValue` and `DiagramBlock`. Gate options, the band and the other cockpit pieces are the hook's alone. Every prop must be one the component declares, with a value that fits its schema, and every child must exist; one component has id `root`.
- **Small.** At most 12 components and 4096 bytes as written (the catalog's `adlc_budgets`).
- **A warning points at the evidence.** A `Callout` must have a `FileLink` child naming where to look.
- **It can only open files.** The only action allowed is a `functionCall` of `openFile`, so a note cannot answer the gate. Every `FileLink` path and `openFile` path is repo-relative — no leading `/` or `~`, no `..`, no `https:` or drive letter.

To check a note before writing it, `ui validate --surface <file>` prints one line per problem (`<surface> · <component> · <rule> — <sentence>`); `ui validate` alone checks the catalog itself. `ui aside` never writes `pipeline-state.json` and writes no marker: it is not a gate and not an ask.

## Plan gates — a gate with no REQ

`/roadmap` gates decide a plan, not a work item, so there is no REQ folder to hold the marker or the state. A plan gate differs in four places and nowhere else:

- **Marker** at `.adlc/plan/.awaiting-approval` — the same fields, with the `REQ:` line replaced by `Plan: <plan slug>`. `Phase:` is the gate's name.
- **Header** `PLAN GATE <n>/<m> · <name> · <plan slug>`.
- **No trail.** There is no `trail gate` call — it needs a `<REQ_PATH>`.
- **No `pipeline-state.json`.** Nothing is stamped before the card; the marker is the gate's whole state.

Every invariant above holds unchanged: card and marker both written, done kept apart from needs-decision, a recommendation, every option with its consequence, the decision last, the turn ends, and the user's reply is the answer. After a compaction, re-read the skill, this file and the plan marker. `/task`'s *Plan* gate (gate 1/2) is not one of these — it belongs to a REQ and follows the normal rules.

## Diagrams

Text-first (invariant 6). Render a structural thing as compact text when it earns space — a DAG as `T1,T2 → T3,T4 → T5`. The full Mermaid stays in the artifact file, where it renders in Obsidian / GitHub / IDE preview. Don't add a dedicated "Diagrams: …" line — the file is already named in what's done.

## Compaction at a gate

A gate is the cheapest place to compact: the phase is on disk and the next one has not started. The cockpit offers it as a button; with *auto compact* on, it compacts after you approve, then sends your answer. After any compaction — yours, the cockpit's, or the engine's — the knowledge hook re-injects the working state, but a skill's own text comes back cut at about 5,000 tokens. So before acting on the reply, re-read in full the phase skill, this file, `pipeline-state.json` and the marker. The trail hook counts compactions per round; nothing else records them.
