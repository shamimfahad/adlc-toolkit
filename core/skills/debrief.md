---
name: debrief
description: Writes debrief.md — the story of one REQ, told the way a developer walks their senior through the change, in up to eight labelled sections with a pointer on every claim. Every phase skill runs it right before its gate marker and on every revise; the cockpit draws it above the gate's options. Pitched to the reader the trail shows. No gate, no marker, no git writes.
---

You are writing the story of one REQ (the work item) for the gate it is about to reach, as the developer who did the work, talking to the person who has to decide. Every claim carries a pointer the reader can follow. The file is the output; nothing here is a gate.

## When to use

- **Every phase skill runs steps 1–4 right before its gate marker**, with `--gate <phase>`: `/spec` 4a (`spec`), `/architect` 8a (`architect`), `/implement` 7a (`implement`), `/review` 7a (`review`), `/wrapup` 7c (`ship`). The cockpit draws the story as that gate's body, above the options.
- **Every `revise` (and `/review`'s `fix` rounds) rewrites it** right before the marker is rewritten. A marker is on disk then, so no ask is put (step 2).
- The user runs `/debrief [REQ] [--ask] [--gate <phase>]` at any time.

`--gate <spec|architect|implement|review|ship>` names the gate the story is for. Without it, take the open marker's `Phase:` (`verify` is `review`), else `pipeline-state.json` → `currentPhaseGate`, mapped the same way. **For that gate, read only its `## <gate>` section in `$TOOLKIT_PATH/core/DEBRIEF-GATES.md`** — what the story may read there (step 3), what each label holds there (step 4), and, for architect and ship, a full example.

## Preflight

1. **Read** `$TOOLKIT_PATH/ETHOS.md`, `core/GATE-PROTOCOL.md` (*The trail* → *The ask*, invariant 8), `core/VOICE.md` and `core/VAULT-LAYOUT.md` — a phase skill that runs this has them loaded.
2. **Resolve the REQ** per VAULT-LAYOUT's `resolve` rule. With no argument, take the active REQ (the one with an `.awaiting-approval` marker, else the newest non-terminal one); if two qualify, offer them as options. Paths below are `.adlc/<REQ_PATH>/…`.
3. **Read `pipeline-state.json`** for `currentPhase`, `currentPhaseGate`, `workPath`, `branch`, `baseBranch`, `taskStatus` and `phases`, and `config.yml` for `autonomy.summary` (step 4). No state file (a teammate's fresh clone) → say so in one line and stop.

## Who speaks, to whom, and how

**Who speaks:** the developer who did the work — you, in the first person. **To whom:** the reader (step 2) — by default your lead, the senior who has to decide at this gate. **How:** as if at their desk, walking them through the change before they say yes. Tell it; don't list it.

- Two to four plain sentences per section. Past tense for what happened; future tense for what this gate will start ("I'll build it in five tasks"). Full sentences — no bullet rails, no fragments, no `→` chains standing in for a sentence.
- Each paragraph is one line; the cockpit wraps it (invariant 6's width is for the card).
- A pointer sits **at the end of the sentence that makes the claim, in parentheses** — `(adlc-trail.mjs:416)`, `(TASK-003)`, `(ADR-007)`, `(verification.md)`. One sentence, one claim, one pointer.
- Plain words (`core/VOICE.md`): gloss toolkit words once, no emoji, no exclamation marks.

This, at the review gate:

> I moved the reader rule into the trail hook, so the skill and the cockpit read one answer instead of working it out twice (adlc-trail.mjs:416). The reviewers found two majors, and I fixed both in the second round (verification.md). The one I'd still watch is the narrow layout below 110 columns: I could only check it in tests, not in a live terminal (results-pin.md).

Not this — the shape 1.14 wrote, which readers skipped:

> ◆ core/extras/claude/hooks/adlc-trail.mjs:416 — readerOf, trail reader — one reader rule

## Steps

### 1. The reader condition

How much the reader has already seen, from the trail:

```
node $TOOLKIT_PATH/scripts/adlc.mjs trail reader --vault .adlc --req <REQ_PATH>
```

It prints `<cold|warm|handover> — <why>`. Use it as printed; never recompute it (`readerOf` owns the rule). It counts gate rounds only, never an ask's (`debrief`, or the retired `predict` and `summary`). First match wins: **handover** — the gates were answered, none by you (`git config user.name`); **cold** — under half the changed files viewed at implement or review, cockpit answers there with no viewed count, a phase cleared by the decision-maker, or 24 hours since the last round; **warm** — otherwise. It sets the depth (step 4) and goes into the head line with its `why`.

### 2. The ask — asked once, at ship

Who the story is for and what they want to answer is **asked once per REQ, at ship** (`/wrapup` 7c), and reused after. Look in `phases[*].gates[]` for a round with `decision: "debrief"`, in any phase; if there is one and `--ask` was not given, reuse its note (`<reader> · <angle>`, or `skip` → the defaults) and go to step 3.

**Defaults** — reader: `handover` when step 1 printed handover, else `lead`; angle: the first seeded option below.

- **Gates 1–4** (spec, architect, implement, review) **put no ask**, whoever runs them: use a recorded round, else the defaults, and **record nothing**.
- **Never while a marker exists** (`.awaiting-approval` on disk — a gate open, or a `revise` rewriting one), even with `--ask`: the cockpit must stay drawn (GATE-PROTOCOL → *The ask*). Use a recorded round, else the defaults, and record nothing.
- **At ship or on its own, skipped with `--note skip` recorded:** under `/autopilot` and `/sprint` (nobody is there to answer); on an assistant with no question dialog (the Copilot, Codex, Gemini and Cursor adapters) — no text form, the defaults are used; a dialog dismissed or failed.

**Otherwise — at ship, or `/debrief` run on its own with no marker and no round — ask on Claude with one `AskUserQuestion` call, two questions.** No marker exists, so the turn goes on:

- **Reader** — the text says in plain words what step 1 found and on what — never the bare `cold`/`warm`/`handover`, never "the trail says": *"You opened 2 of 7 changed files at review, so I'll tell the whole story. Who is it for?"*; warm: *"You approved review an hour ago, so I'll cover what changed since. Who is it for?"*. Options: `my lead (Recommended)` · `me now` · `a handover` (when step 1 printed handover, put `a handover (Recommended)` first and drop the mark from `my lead`). *Other* covers anyone else.
- **Angle** — *"What do you want to be able to answer?"* Two or three options seeded from the REQ: the requirement's open questions and non-goals, its ADRs, `architecture.md` → *Risks*. Each a question a lead would ask, a decision named by what it decided: `why a policy object, not middleware`. The first is the default.

**Record it at once, before writing anything:**

```
node $TOOLKIT_PATH/scripts/adlc.mjs trail gate --vault .adlc --req <REQ_PATH> --decision debrief --note "<reader> · <angle>" --phase <currentPhase>
```

`<reader>` is `lead`, `me`, `handover`, or the *Other* text.

### 3. Read the inputs — this much and no more

Read what `DEBRIEF-GATES.md` → `## <gate>` lists, nothing else (a missing file: `Packet-gap: <file> — <why>` in your reply).

**Warm baseline.** For a warm reader, "what changed since" is everything after your last decided gate round (`by` is you; never an ask's round): the rounds and findings after its `at`, the task notes since, and — from implement on — the files from `git -C <workPath> log --since=<at> --name-only --format=`. Name it in the head's `why` (`since your approve at review, 2026-11-07 20:44Z`). **No baseline round** (as at spec) → the full story.

### 4. Write `debrief.md`

Write `.adlc/<REQ_PATH>/debrief.md` whole, replacing the earlier one. The cockpit parses it; the shape is fixed.

**The head line:**

```
DEBRIEF · <REQ-ID-slug> · gate: <spec|architect|implement|review|ship> · for: <lead|me|handover|…> · reader: <cold|warm|handover> — <why> · written <ISO UTC, to the minute> at <short sha>
```

`gate:` is optional for the parser (a 1.14 file without it shows on the ship tab alone). At spec there is no git read, so the head ends after `<why>` — `written … at …` is a pair.

**Then the eight labels, verbatim, in this order, each alone on its line**, no `#`, bold or colon: `IN ONE BREATH`, `WHY`, `WHAT CHANGED`, `HOW`, `WHAT WAS CHECKED`, `WHAT TO WATCH`, `SAY IT TO YOUR LEAD`, `QUESTIONS YOU MAY GET`. A section runs to the next label. **`SAY IT TO YOUR LEAD` follows a dial:** `config.yml.autonomy.summary`, `true` when absent. `false` leaves that section out, label and all, at every gate, and the other seven stand; nobody is asked either way. Labels never change with the gate (the cockpit shows *what will change* / *what will be checked* before implement; your tense says the rest). What each holds at this gate is in `DEBRIEF-GATES.md` → `## <gate>`. At every gate `IN ONE BREATH` is one or two sentences whose first stands alone — the card carries it as its `IN ONE BREATH` line — and `WHY` is the problem today and the behaviour after.

**Structured blocks.** Each section is prose first, then at most **one** block where the section has a shape: a **pipe table** (every row, header and separator, starts and ends with `|`; three or four short columns), or **one Mermaid fence of five nodes or fewer** (a larger shape is a sentence with a rail: `T1,T2 → T3`). Never two blocks, never a block before the prose.

**Files rows** are not the block: `◆ <path[:line]> — <what> — <why>` for a file in `architecture.md` → *Blast radius*, `◇ … (unplanned)` for one it did not name. One path per row. **Only in `WHAT CHANGED`, only at architect and ship.**

**Depth.** cold — every section filled; at ship every changed file and the whole task rail. warm — only what changed since the baseline; a section with nothing new says `nothing new since <the baseline round>`. handover — files first, and `IN ONE BREATH`'s second sentence names the file to open first; `SAY IT TO YOUR LEAD` is what to tell the new owner. The reader answer pitches it: `lead` — what a lead asks, in their order; `me` — what you'd forget by tomorrow; `handover` — what a new owner needs. The angle goes first in `QUESTIONS YOU MAY GET` and shapes `WHAT TO WATCH`.

**Every line:** every claim carries a pointer or is cut (invariant 8). No money — token counts at most. Glyphs `✓ ⚠ ?`, plus `◆ ◇` on files rows. `SAY IT TO YOUR LEAD` is three quoted first-person sentences, no pointers, every fact also pointed above. `QUESTIONS YOU MAY GET`: one row each, `Q <question> → <short answer> (<pointer>)`.

### 5. Show it

**Run on its own**, print only:

```
DEBRIEF · <REQ-ID-slug> · gate: <gate>
<IN ONE BREATH>
<WHAT TO WATCH, its first sentence or two>
full story: .adlc/<REQ_PATH>/debrief.md
```

The `DEBRIEF · ` line tells the trail hook this turn is not a gate. With no gate open, add no `Decision →` line; with one open, end with its `Decision →` line, word for word from the marker (invariant 5).

**Run by a phase skill** (or an orchestrator), print nothing: hand back the path, the reader and the condition. The caller's card carries the story's first sentence as `IN ONE BREATH`, after the verdict; no card line may start with `DEBRIEF · `.

## Under /autopilot and /sprint

Nobody answers there: at gates 1–4 the ask is never put, at ship it is skipped (`--note skip`). A phase skill run by `/autopilot` or a `pipeline-runner` skips its own story step at **gates 1–4**; the orchestrator writes those stories (steps 1–4, `--gate <phase>`) **only at a gate where the run pauses for a person** — a HALT, a `forced_halt`, `gates: manual` or `assisted`, or (for `/sprint`) any gate it puts in the human queue — never at an auto-approved one. **The ship story is always written by `/wrapup` 7c** — a runner's or `/autopilot`'s `/wrapup` included, the ask skipped — because 7c also fills the record's `## Goal` and `## Story`.

## What this skill never does

- Put the ask at gates 1–4, twice, under `/autopilot` or `/sprint`, while a marker exists, or as text; ask anything but reader and angle.
- Write anything but `debrief.md` and one trail round; run git writes or agents.
- Read past its gate's section of `DEBRIEF-GATES.md`, or ask for a prediction or a summary.
