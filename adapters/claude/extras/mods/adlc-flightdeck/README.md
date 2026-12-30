# adlc-flightdeck

A Claude Code mod that turns the pipeline into a flightdeck above the prompt: the REQs in
flight, phase by phase. A phase page is the evidence behind the gate — the plan against the
tree, every file a link and a diff, findings as a grid, what approving sets in motion — with
the recommendation last — and the gate's options beside it, to answer from. It reads what the
vault already writes and asks git read-only; it never writes `.adlc/`, never runs a git write,
and never answers a tool call. A gate reply it sends arrives as your own message.

Everything is drawn in the band directly above the prompt (0.7.0), laid out as the flightdeck mockup
draws it (0.8.0): the GATE line first, then the story of the gate (0.11.0, see *The story at the gate*), then
the phase's evidence, one titled block each, and the gate's options last. There is no pane: Claude
Code docks a pane beside the transcript from 110 columns and its placement is the engine's,
so a pane could never sit above the prompt on a wide terminal. The band always does.

The band exists in the terminal and the desktop app only; no other surface draws it. What other
mods draw in the band stays: the flightdeck draws first and theirs follows under it.

## Install

Needs the Claude Code CLI or desktop app (built and tested against Claude Code 2.1.319, `claude --version`), and
the toolkit already installed ([docs/install/claude.md](../../../../../docs/install/claude.md)). Replace
`<toolkit>` below with the toolkit's absolute path.

**1. Add the mod.** Once per machine, inside Claude Code:

```
/plugin marketplace add <toolkit>/adapters/claude/extras/mods
/plugin install adlc-flightdeck@adlc-mods
```

Restart Claude Code. The marketplace is the local folder, named `adlc-mods`; it holds this one mod.

To try it for one session without installing, start Claude Code with the folder instead:

```
claude --plugin-dir <toolkit>/adapters/claude/extras/mods/adlc-flightdeck
```

**2. Wire the hooks in each repo you use it in** (recommended). The mod reads what the vault writes; the trail
hook is what records each gate round, its agents and your answers into `pipeline-state.json`. Without it the
mod falls back to what this machine saw itself.

```
node <toolkit>/scripts/adlc.mjs settings --repo <path-to-repo>
```

This writes `<repo>/.claude/settings.local.json` only (yours, gitignored); `/init` and `/config migrate` offer it
too. See [the extras README](../../README.md#setup).

**3. Optional — diagrams.** Put [`mermaid-ascii`](https://github.com/AlexanderGrooff/mermaid-ascii) on your PATH
(a release binary, or `go build` from its repo) and the story's small Mermaid diagrams draw as boxes. Without it
they show as source; nothing else changes.

**Update** after pulling a new toolkit version: `/plugin` → `adlc-mods` → update, then restart. If you work on the
toolkit itself, rebuild first (`node scripts/adlc.mjs build --tool=claude`), since the marketplace points at
`adapters/`.

**Remove:** `/plugin uninstall adlc-flightdeck@adlc-mods`.

## Use it

You don't have to do anything: run the pipeline as usual (`/proceed`, `/spec`, `/architect`, …) and the band
above the prompt shows the REQ in flight, its phase and whether a gate waits.

- **At a gate** the band opens at full height on the gate's tab: the GATE line, then the story of what happened
  and what approving starts (with its tables and diagrams), then the phase's evidence — files, findings, plan vs
  actual — and the options last. Read top to bottom, then answer:
  - press an option (click it, or focus the band with a click or ctrl+x tab and press its letter), or
  - type your reply in the prompt as before. Either way it arrives as your own message.
- **Sections fold** to `LABEL  gist ›` when the band is short; click a head to unfold it.
- **Paths are links**: ctrl/cmd+click opens the file in your editor (the template is in *Settings*).

| Command | Does |
|---|---|
| `/flight` | open the cockpit on the REQ in flight (or the one waiting at a gate) |
| `/flight REQ-042 review` | open that REQ on that phase's tab (a name or 1–5) |
| `/flight debrief` | open the tab the story was written for, at full height |
| `/flight max` · `/flight close` · `/flight toggle` | full height · back to one row · switch |
| `/flight history` · `/flight settings` | past REQs · editor links, compaction, narrow width, open on start |
| `/flight band` | hide or show the whole flightdeck |

The band is drawn in the terminal and the desktop app; in the VS Code chat panel and on the phone it is not,
and the pipeline's text gate cards still work there as before.

## The band: three heights

**band** — one row about the REQ you are flying:

```
✈ REQ-sf-034 · review · gate: fix all? · 2 in flight · 1 at gate                   ◔ 30%  ⤢ [-]
```

With nothing in flight the row is `✈ flightdeck · nothing in flight` (with the ring and `⤢`), so a band collapsed
with `×` never vanishes; before REQ-006 it drew nothing.

Clicking the text or `⤢` opens the flightdeck. `resume` appears before `⤢` only for a gate this
session has no card for (opened in another session): it runs `/proceed <id>` (`/bugfix <id>` for a
BUG), which re-emits it. It runs the command through `$.command.run`, queued until the session is idle;
if the engine refuses (the command is not installed here, or a limit), a toast says to type it. Before
0.12.0 it sent the text as a prompt, which the engine refuses for a mod, so it never worked.
The context ring (`◔ 30%`, before `resume` and `⤢`) is described under *The context ring* below.
`[-]` is the engine's own mark (ctrl+x ctrl+a): it collapses the band.

**open** — the summary: the controls row, the REQs in flight and the phases (see *The cockpit: three columns*),
and the phase page's GATE line, the story's IN ONE BREATH, a `⤢ FINDINGS · …` line naming what the phase page
holds, and the gate's options. **max** — the story and the evidence too,
folded to fit the band so the options stay in it (see *Fold to fit*). A gate whose story was written for
it opens the band at **max**: the first time the vault scan sees that gate round (a new marker), an
`open` band goes to full height; shrink it to `open` and it stays there for that round. A band collapsed
to its one row is left alone until you open it, and then it opens at full height too. In fullscreen the band is capped at
half the terminal's rows, prompt included; otherwise it may take the terminal's height (the desktop app
sets its own). Only when even the folded page is taller does it scroll in the engine's window (wheel or
keys, with its `n more` row), and the GATE line says so — after the story has collapsed to one row. `⤢` / `⤡` toggles, `×` collapses back to one row; nothing
here removes the band (the engine's own `[-]` and `/flight band` do).

```
✈ ‹ REQ › ‹ phase ›                                     ◔ 30% · history · settings · ⤢ · ×
IN FLIGHT · 3          PHASES                    GATE ● awaiting — review · round 1
  REQ-sf-033 ✓           1 spec ✓                …the phase page
  vertical pane            approve · 1 round
▸ REQ-sf-034 ●           2 architect ✓
  findings grid            approve · 2 rounds
  REQ-sf-035 ○           3 implement ✓
history · 12           ▸ 4 review ●
                           15 findings · 7 need
                           your decision
                         5 ship ○
                         click: ↑↓ ←→ ⏎
```

The top row is the controls (0.13.0): `✈` goes to the REQ in flight (while a sprint runs, its first member still
flying; else the REQ this session is flying; else the first one at a gate); `‹ REQ ›` steps to the previous or next
REQ in flight on this machine by ID, `‹ phase ›` to the previous or next phase, both stopping at the ends. Then the
context ring, `history` and `settings`, which toggle back to the phases. No key hints in the header. Under it, the
REQs, the phases and the phase page: in three columns, or stacked (see *The cockpit: three columns*). History,
settings and the whole REQ list still draw the REQs as chips across the top row.

### In flight

A REQ is in flight when it has started (past phase 0), is not shipped, merged or aborted, and either has not
reached its last phase (ship, or a BUG's last) or is waiting at a gate — so a REQ at the ship gate stays
in the list, and the band stays up for it. Everything else is History, whatever sprint registries it
still carries. The run ends at the ship gate's `approve`: `pipeline-state.json` then says
`status: "shipped"`, and the item is History at once (0.12.2). So is one approved under an older toolkit,
whose ship gate is cleared with no `status`, and one it marked `prState: "merged"`. Merging or closing the
PR changes nothing here.
`k at gate` counts in-flight REQs with a marker. The cockpit lists them by ID, the one shown marked `▸` and
always among those drawn; the rest are counted as `+n more` (in the stacked layout a button that opens the whole
list — every REQ in flight, scrolled to the one shown; a row opens that REQ's phases). On history and settings the
chips never shrink: as many as fit the width, then `+n more ▾`, which opens the same list. Settings → *show all
unshipped* puts every unshipped REQ back in the list.

**REQs in their own worktree (0.12.1, 0.12.3).** In worktree mode a REQ's folder lives in its worktree's own
`.adlc/`, not the main checkout's. The mod asks `git worktree list` from the vault's checkout at most once
a minute, sooner after a tool call writes into a worktree's vault, runs `git worktree`, or runs a shell command naming a path in a
worktree's vault (then on the next scan at least 5 s after the last ask, so within about 15 s). No scan or draw waits for it. It walks each worktree's `specs/` and `bugs/` then. It keeps a folder from a
worktree only when that folder's `pipeline-state.json` names the worktree (`worktree` or `workPath`, letter
case ignored): each worktree also holds its branch's old copies of other REQs, and those are never shown;
nor are records there. Bare and prunable worktrees are skipped. Scans read only the folders kept, so 44
worktrees cost a scan a stat per kept folder. When the main checkout has the same REQ, one entry shows,
chosen by comparing both: the worktree's copy wins only when its `pipeline-state.json` is newer than the
main checkout's (the newest of its states and its record), or as new with both still
running. So a shipped, merged, aborted, archived or record-only main copy stays unless the worktree's state
moved after it, and a shipped worktree copy hides a running main copy only when it is the newer. A session
opened inside a worktree reads its own vault plus the main checkout and the sibling worktrees, taking only
folders whose state names them (in the main checkout, the branch-mode REQs, whose `workPath` is the main
checkout). `ui aside` must be run from the worktree.

## The cockpit: `/flight`

`/flight` (or `/flight REQ-079`) opens the flightdeck on that REQ's live phase; `/flight max` at
full height; `/flight close` collapses it to its row; `/flight toggle` switches; `/flight
history` / `settings` open those views; `/flight debrief` (or `/flight debrief REQ-079`) opens the
REQ's live phase page at full height with the story's first section unfolded (see *The story at the gate*).

### The cockpit: three columns

Since 0.13.0 the open cockpit reads left to right under its controls row: the REQs in flight, the phases of the one
shown, then that phase's page (the details). There are no phase tabs and no REQ chips above them any more.

- **Widths.** The band's columns, less 2 for its frame, are split: REQs a fifth (18–28 columns), phases about a
  quarter (20–30), a one-column gap after each, and the details take the rest. At 84 band columns that is
  18 · 20 · 42, at 120 it is 24 · 28 · 64, at 180 it is 28 · 30 · 118.
- **A page lays out for the details column, not the band.** Wherever this README says "from 110 columns" about a
  page (the options in a row, the Debrief board, the files' `what · why`, the questions as two cells), it means the
  details' width. At 120 band columns the details are 64 wide, so a page takes its narrow forms; the wide ones
  come back from about 180.
- **The REQ column**: `IN FLIGHT · n`, then each REQ as its id and glyph with its title under it (at most two dim
  lines), as many whole REQs as fit the band's height, the one shown among them, then `+n more` and
  `history · n`. A REQ whose folder is not on this machine is dimmed and says so; it does not open.
- **The phase column**: `PHASES`, then each phase as `n name glyph` with its result wrapped under it: the last
  decision and rounds, findings that need a call at review, the viewed count at implement and review. Ids, names
  and results wrap; nothing is cut with `…`.
- **Click a row** to open it: a REQ opens its live phase, a phase opens its page in the details.
- **Arrow keys, after a click.** The two lists are one region (a `Client`; the toolkit's ADR-006), and the engine
  sends keys to it only once you have clicked into it. Then `↑` `↓` move the highlight in a column, `←` `→` or `tab`
  switch column, and `return` opens the highlighted row. Letters are never taken there, so a stray key cannot
  answer a gate. `Escape` hands the focus back. The hint `click: ↑↓ ←→ ⏎` sits under the phases.
- **Keyboard only**: ctrl+x tab focuses the band; Tab then walks `✈`, `‹ REQ ›`, `‹ phase ›` and the page's
  buttons, and Enter presses one.

**When it stacks.** The cockpit draws one column, top to bottom, when the band is below *narrow below* (84
columns by default), when the details would be under 36 columns, in the desktop app (any surface but the terminal),
when the engine has no `Client` element to draw the lists, and for the rest of the session after the navigator
region faults. Then it is the controls row; the REQ list, at
most five rows round the one shown and then a `+n more` button that opens the whole list; the phases with their
results; a rule; and the details at the full width. Nothing hides anything else: the cockpit scrolls past the lists.
The rows are buttons: click them, or Tab / Enter once the band has focus.

### A phase tab

Every tab opens with the **GATE** line: `● awaiting — review · round 2`. A cleared gate says so in one line
(`✓ cleared · approve · round 1 · 10-22 14:05 · viewed 4/7`), a phase in progress says so and lists the
agents flying for it under **SO FAR**, each numbered `#1`, `#2` … (see *Agent numbers*), and a phase not
reached says when it opens and shows nothing else. Then, on the tab of the gate it was written for, the
story (see *The story at the gate*); then the evidence, built from the files the templates already mandate
plus git; and at an open gate, last, under a rule: the summary (findings that need a call, files not
viewed, the marker's ask), the options (`a: fix all (recommended)  b: …` in a row from 110 columns, one per
row with its consequence below), the consequence of the recommended one, and `[⟳ compact first]` with the
context fill. The evidence and the story fold before they push the options out of the band: see *Fold to fit*.

| Tab | Evidence |
|---|---|
| **spec** | `BEHAVIOUR` today / after · `ACCEPTANCE CRITERIA`, numbered, each by its bold lead |
| **architect** | `CLAUDE FOUND` (the Approach), full width · `TASKS` as rails, tiers and parallel lanes |
| **implement** | `FILES` — one row per changed file: viewed mark, link, a dot per task that names it, `+a −d` (opens the diff) |
| **review** | `FINDINGS` grid (id · sev · where · finding · split · pick) · `ACCEPTANCE CRITERIA` met / not · `PLAN VS ACTUAL` |
| **ship** | `WHAT APPROVING SETS IN MOTION`, numbered · `DIFFSTAT` with a `+`/`-` bar per file (opens the diff) — under the ship story, when the story was written at ship |

`/flight REQ-042 review` (or a phase number) opens a tab directly. Press a diff to read it in the flightdeck
(`‹ back`) — that marks the file viewed; Ctrl+click a path to open it in your editor at the line.

### Answering a gate

The gate is the turn: the skill writes the marker, emits the card and ends its turn, and your
next message is the answer. Type it in the prompt as always, or pick it at the foot of the open
gate's page, after the story and the evidence: the options with their consequence, the one `MY READ`
recommends marked `(recommended)`. Once the band has focus (a click, or ctrl+x tab) the letters `a b d e f g i j`
press them in order. There are no digit keys: the engine presses a band Button keyed with a digit
typed into an empty prompt, so a digit there would answer a gate by accident.

- A button sends the option as **your own message** (`$.prompt.submit` with `asUser`). Its last line,
  in plain sight, is its address: which item, which gate and which round it answers (0.12.2).

  ```
  [flightdeck] REQ-sf-033 · verify gate · round 2 · viewed 4/7 files
  [flightdeck] REQ-sf-033 · spec gate · round 1 · pane
  ```

  The first form is sent at implement and review once files have changed, the second elsewhere. The gate is
  the marker's own name for it (`Phase:`), so the review tab's gate is `verify`; the round is the one the
  GATE line shows: the rounds already answered, plus one, asks not counted. In a sprint this is how
  Claude knows which pipeline an `approve` is for. Every reply the mod sends carries it, the composed
  findings and a typed approve held for a compaction included; a reply you type and send yourself has none.
  `trail gate` lifts the trailer out of the note, and the mod still reads the old one without an address.
- An option with an argument (`fix <ids>`, `revise <what>`) fills the prompt with its head, the address
  already under it and the caret between them: type the argument and send it.
- One press, one reply: after a send the GATE line reads *sent* — "Sent to Claude. The flightdeck
  reopens at the next gate for this REQ." — until the turn completes. A reply sent while a background agent runs waits for the
  session to be idle.
- The options come from the marker's `Options:` block (toolkit 1.12.1). With a 1.11 marker they
  come from the captured card's `Decision →` line; with neither, the phase's standard options
  (as its skill defines them) stand in, said so in a faint line. An older marker's `Awaiting:`
  line is read as the ask. The approve-like options name the changed files not yet viewed.
- The mod records its own round for every reply that names an option, typed or sent, with
  `via`; the vault's `phases` block wins where both exist. A reply that names no option (a
  question) records nothing — the gate stays open.
- The AskUserQuestion dialog is no longer touched. 0.5.0 rewrote its answer to carry the viewed
  count, and the option you picked never reached Claude; under a 1.11 toolkit the dialog still
  appears and its answer now arrives intact.

### Compact at a gate

A gate is the cheapest place to compact: the phase is on disk and the next has not started. Under the
options, `[⟳ compact first]` is a toggle: on, the next option you press compacts first — with
instructions built from the REQ (what to keep verbatim, what is on disk, what to re-read after) — and
then sends. Beside it, the context fill.

Settings → *auto compact* does the same without the toggle, for approve answers only (0.9.0):

- `off` (default) — nothing changes.
- `on approve` — an answer that is just `approve` or `approve, reject ADR-NNN` compacts first, then is
  sent. An approve with a note after it (`approve, but rename X first`, or typed
  `approve <but rename X first>`) is rework the next phase needs its context for, so it does not; nor do `revise`, `fix …` and `abort`, and the ship gate never
  does — there is no next phase.
- `past compact at` — the same, but only when the context is at or past *compact at*.

Pressed or typed, it works the same. A typed approve is held for the seconds compaction takes — the
prompt says `compacting first — your reply follows` — and then sent by the mod as your own message;
the round is recorded once. It is held only when no turn is running and no reply is already on its way;
mid-turn the engine queues it as usual. While a compaction runs, another typed gate reply is not sent:
it goes back in the prompt box (`still compacting — your reply is back in the box`), and a pressed
option or the ring is refused with a toast, so a later `revise` can never overtake the held `approve`.
One compaction runs at a time. One still running after 60 seconds is given up on: the held reply goes
back in the box (`compaction is taking too long (it may still finish) — your reply is back in the box`)
and is never sent on its own. Until that compaction does finish, no second one starts — a pressed
answer that would compact, the ring and a typed approve are refused — and when it finishes,
*compact first* is used up as usual.

A reply is never lost. A compaction that is vetoed or refused (a turn running) still sends, with a
toast `not compacted — sent as is (<why>)`. If the send itself fails, the reply goes back in the box
(`not sent — your reply is back in the box`), compacted or not. One case loses it: the mod reloading while a typed
approve is held; type it again.

Settings → *compact mode*: `button` (default), `suggest` (dim until the context is past *compact at*,
60–90%, default 70), `never`. `never` hides the gate page's compact buttons and turns auto compact off;
it does not hide the context ring.

### The context ring

How full the context is, on every header: `○` under 13%, `◔` under 38%, `◑` under 63%, `◕` under 88%,
`●` above, with the percent beside it (`◔ 30%`), narrow mode included. It sits before `history` on the
cockpit's top row, and before `resume` / `⤢` on the one-row band. It turns amber at or past *compact at*. It shows
whenever the engine reports a percent; the percent is asked at most every 5 seconds, and drops at once
after a compaction.

Pressing it compacts now — with the REQ's instructions when a REQ is focused (else the one shown), a bare
compaction with none. Mid-turn it does nothing but say `Claude is working — compact when the turn ends`;
while another compaction runs, or a reply is on its way, it says so and does nothing; a skipped or
refused compaction says `not compacted (<why>)`. Pressing the ring is always your choice, so
`compact mode: never` leaves it in place.

### Agent numbers

Each agent under **SO FAR** is numbered `#1`, `#2` … by its place in the
engine's own agent list, asked at most every 2 seconds. Numbers are worked out when drawing, so when an
earlier agent leaves the list, the later ones move up, as the engine's do. An agent no longer in the
list keeps the last number it was drawn with, dimmed — so a dimmed `#1` and a live `#1` can show
together. If the list cannot be read, no numbers show.

STATUS: needs verification — the engine's types state no order for its agent list; whether it matches
the list under the prompt is checked live, not by the tests.

### The story at the gate

Each phase skill (toolkit 1.15.0) rewrites `debrief.md` in the REQ's working set right before its
gate, and again on every `revise`: the story of the work so far in eight sections — IN ONE BREATH,
WHY, WHAT CHANGED, HOW, WHAT WAS CHECKED, WHAT TO WATCH, SAY IT TO YOUR LEAD, QUESTIONS YOU MAY GET —
told as a developer walking their lead through it, a pointer on every claim, and at most one table or
one small diagram per section. The page reads that file; it never writes it.

- **Where it shows.** On the tab of the gate it was written for (its first line says
  `gate: spec|architect|implement|review|ship`), between the GATE line and the evidence. Every other
  tab shows one faint line, `story written at review — tab 4`, which opens that tab. A file from
  toolkit 1.14 (no `gate:`) is the ship's. No file on the live gate's page: `no story here yet — each
  gate writes debrief.md`. The working set is local to whoever ran the pipeline, so a teammate's REQ
  usually has none. A BUG has none.
- **The head** says who it is for and the reader: `cold` (full story), `warm` (the delta) or
  `handover` (files first), with the evidence — for example `viewed 2/7 at review`. The mod reads the
  reader from the file's first line; the toolkit's trail script works it out.
- **Tense.** At spec and architect nothing has changed yet: WHAT CHANGED reads *WHAT WILL CHANGE*
  and WHAT WAS CHECKED *WHAT WILL BE CHECKED*. The file keeps one label set.
- **Not repeated.** At implement and review the page's own FILES and PLAN VS ACTUAL grids are the
  files table, so the story's `◆/◇` rows are not drawn there.
- **WHAT CHANGED's files**: `◆` planned (named in the architecture's blast radius), `◇` unplanned in
  amber; from 110 columns `mark · path · what · why`, below `mark · path · +a −d` (press it for the
  diff) with the note `what · why dropped below 110 cols`.
- **Tables** draw as a grid, never as Markdown: the header as written, numbers right, paths cut from
  the left so the file name stays, and the rightmost columns dropped (and named) when the width runs out.
- **QUESTIONS YOU MAY GET**: from 110 columns each `Q … → answer (pointer)` line is a row of two cells,
  question · answer, with the trailing pointer an editor link when it reads as `path[:line]`; below 110
  the lines stay as written. In any story line, a trailing `(path:line)` is a link too; a pointer in the
  middle of a line is coloured, not pressable.
- **Diagrams**: a ` ```mermaid ` fence of five nodes or fewer is drawn as boxes by `mermaid-ascii` when
  it is on PATH (see *Diagrams*); a bigger one, or one not drawn yet, shows as its source, one row per line.
- **SAY IT TO YOUR LEAD** is the summary Claude writes for you. It shows whenever the story has it; the
  toolkit's `autonomy.summary: false` leaves it out of the story, and then it is not drawn. Nothing asks
  you for one.
- **YOUR SUMMARY** (ship) shows only for an item whose trail holds a summary an older `/wrapup` asked for:
  beside SAY IT TO YOUR LEAD from 110 columns, under it below, with which of the changed files it names
  and the ones it does not mention, in amber.
- **Widths.** From 110 columns of page width (the details column's, in three columns) the Debrief board: heads in an 18-column gutter, the story beside
  them. Below 110 the narrow board: one row per section, `HEAD  gist ›`, one unfolded in place (the
  first at first); press a row to unfold it, `×` to fold it. Section heads are click only.
- **Open height** shows the GATE line, the story's head and IN ONE BREATH (with no `×`: it is the one
  section there), `⤢` for the rest, and the options.

### Fold to fit

At full height the page folds to fit the band, so the options stay in it; if the band is too short even
with everything folded, the story collapses to one row, then it scrolls and the GATE line says so. Every
row the page draws is one element (prose is pre-wrapped, grids are one row per row, a fence one row per line), so
its height is known before the engine draws it. When it is taller than the band, blocks fold to one
`LABEL  gist ›` row, bottom-up: other evidence first, then the story, IN ONE BREATH and WHY last of the
story, and the interactive grids (FILES, FINDINGS) last of all. A section you unfold folds the others
first; if it alone is still too tall it is cut, ending in `… n more rows`. If even every block folded
does not fit, the `[⟳ compact first]` row goes, then the summary line, then the whole story collapses to
one `STORY · n sections ›` row (press it to bring the story back; the page then scrolls), and only if even
that does not fit does the band scroll, with the GATE line saying so (`taller than the band — it scrolls`).

STATUS: needs verification — that the band cannot keep the options pinned under a body that
scrolls is checked by `claude plugin test` and by Claude Code 2.1.318's live runs, not yet live on
2.1.319 (`docs/plans/probes/results-pin.md` → *To finish it*).

### Narrow

Below 84 band columns (Settings → *narrow below*) the cockpit stacks (see *The cockpit: three columns*),
`history` / `settings` shrink to `h` / `s`, and the chips on history and settings to their number (`034 ●`).
Before 0.13.0 the phases became a list home there, and a row opened its page in the list's place with `‹ back`;
both are gone: the stacked cockpit always shows the page under the lists. `‹ back` now appears only over something opened
from a page (a diff, a file, a diagram's source, a gate card, an agent), to return to the page.

IDs are read whole: `REQ-sf-033` (a `prefixed` vault) is never `REQ-033`, and `L-REQ-035-1` (a
lesson) is not `REQ-035`. A prompt that names an id the vault does not hold leaves the focus alone.

### Plan vs actual

The left column is what `architecture.md`'s blast radius and the task files' *Files to touch*
name; the right is what git says changed on the REQ's own branch (`pipeline-state.json →
branch`, else HEAD) against its base — committed and, when that branch is what the work path
has checked out, not yet committed alike. With another branch checked out (two REQs in `branch`
isolation) the matrix is committed-only and says `committed only — <branch> is not checked out
here`. The base is the merge-base with the branch the work path rides (from hot.md), else
`origin/HEAD`, `main`, `master`, `develop`; with none, HEAD. A planned file nobody touched and a
touched file nobody planned are the two surprises, in amber. Git is asked with
`--no-optional-locks` and never told anything.

### Viewed marks

A mark is the file's blob hash at the moment you opened its diff (or pressed `[ ]`). A file
edited again after that shows `[~] changed since you viewed`. There is no "mark all". At the
implement and review gates the approve-like options on the action bar say `3 of 7 changed files
not viewed`, the page shows the count, and the reply the flightdeck sends carries it. Marks are
per vault in `$.store`; Settings forgets them.

### The findings grid

One row per finding from `verification.md`'s *Findings at a glance*; `your call` and disputed
rows come first. Pick fix / accept / defer per row; *send* (`c`) sends `fix C1,M1 · accept m2`
as your reply (with its address), *edit first* puts it in the prompt box instead, address and all.
`/review` records the verdicts as it always has.

### History

By ID number; every row opens that REQ's phases, the one shown is marked `▸` and scrolled into view.
Every REQ and BUG the vault knows — folders in flight on this clone, kept folders, and the
committed records of finished work (so teammates' shipped items appear with their author and
month from a partitioned vault). Filter by state, author, text. Pick one and the phases and the page
retarget to it; it shows as the REQ marked `▸` in the list. The band's row keeps pointing at the REQ this
session is flying.

### Keys

No header control has a key: the terminal draws a plain Button that has a hotkey as `k: label`, so a
key there would put its hint in the header. Headers are click, or ctrl+x tab then Tab / Enter. Keys
live in the page body and are letters only, which fire once the band has focus: `a b d e f g i j` on
the gate's options by position (they skip `c`, `m`, `h` and `s`, so nothing in one view shares a key),
`c` sends the composed findings reply. `m` is reserved (`KEYS.mermaid`) but bound to nothing: no key
opens a diagram's source. No band Button has a digit: the
engine presses one from an empty prompt. The keys are `KEYS` in `hooks/register.tsx` and `OPTION_KEYS` in
`hooks/surfaces.ts` (the builder hands the letters out).

The one place arrow keys work is the three-column cockpit's REQ and phase lists, after you click into them:
`↑` `↓` `←` `→` `tab` `return`, as in *The cockpit: three columns*. While they hold the focus the letters above
do nothing; `Escape` hands the focus back. No letter steps a phase or a REQ: use `‹ phase ›` / `‹ REQ ›`, a row,
or Tab / Enter.

### Settings

Per user, per machine (`$.store`), never in the vault: the editor link template
(`vscode://file/{path}:{line}:{col}`, Cursor, Rider, `file://`, or your own), compact mode, compact at and
auto compact (`off`, `on approve`, `past compact at`), narrow below, open on session start, gate cards, show all unshipped, and buttons that forget this vault's
trail and its viewed marks — each a row of `[choices]`, the current one in the accent. History's filter
sits on the History view. `/flight band` hides or shows the whole flightdeck.

## How the band and pages are drawn (0.12.0)

Since 0.12.0 the band and every phase page are drawn through the toolkit's A2UI catalog,
`core/ui/adlc-catalog.v1.json` (A2UI is a JSON format for UI; the catalog names the 19 components a
renderer must know). Nothing on screen changed: every page looks and acts as it did in 0.11.0. The
decision is the toolkit's ADR-005.

Each render takes three steps, all in memory:

1. **Build** (`hooks/surfaces.ts`, pure). From what the render already read, the builder makes A2UI
   messages for three surfaces: `band`, `gate:<REQ>` (a gate that is open) and `phase:<REQ>:<n>`
   (any other tab). The layout arithmetic happens here, as data: wrapping at the band's width, the
   fold-to-fit decisions, row counts, which option gets which letter.
2. **Fold** (`hooks/a2ui.ts`, pure). `apply(state, message)` folds the messages into surfaces:
   `createSurface`, `updateComponents`, `updateDataModel`, `deleteSurface` and `{ "@path" }`
   bindings. Ids are kept in prototype-free maps, so an id like `__proto__` is just an id.
3. **Map** (`hooks/mapper.tsx`). One adapter per catalog component turns a surface into the engine's
   elements, with the same keys as 0.11.0. A component carries only an action's name as data; the
   adapter gets the real function from a `ctx` the mod passes in (`choose`, `ref`, `pressRing`,
   `resume`, …). So a pressed option is the same Button with the same press as before. An unknown
   component draws nothing and is counted.

The pages are built for this terminal: text is already wrapped and folds are decided for the band's
height. They are not the renderer-neutral export 1.18 plans.

**Chrome the catalog has no component for** (ADR-005). Some of the page has no catalog name. The
component it sits in draws it, from its own props and from data bound in the surface, so a second
renderer has to follow the same conventions:

| Component | Also draws |
|---|---|
| `Band` | the one-row band around its `StatusLine` and context ring, with `resume` and `⤢` (with no REQ in the data, `req: null`, the StatusLine reads `✈ flightdeck · nothing in flight`: REQ-006); at open and max, the top row with `history · settings · ⤢/⤡ · ×`: on a phase, the controls (`✈ ‹ REQ › ‹ phase ›`, no chips) and, when stacked, the `PhaseStrip` list under it; on history, settings and the REQ list, the `ReqStrip` chips as its left half and a rule under it (0.13.0) |
| `PhaseStrip` | the stacked cockpit's phase list, each result wrapped under its row (0.13.0) |
| `GateCard` | the GATE line (from `/v/root`: glyph, tone, text), SO FAR, the story and blocks in page order, Claude's note, the rule, then the sent line or the card: summary, stacked options, the recommended option's consequence, the standard-options note, the `[⟳ compact first]` row |
| `GateOption` | its Button; the letter (`hotkey`) only while the gate's page is on screen; `needsArg` fills the prompt (its head, then the address) instead of sending |
| `FindingsGrid` | the compose row: `send “…”` and `edit first` |
| `ContextMeter` | the ring; with `showCompact`, pressing it compacts |

The STORY head rows, `story-tab`, `story-collapsed` and the `evidence` row at open height are still
drawn by `register.tsx` and handed to the `GateCard` through `ctx.chrome`.

**The navigator is not a surface** (0.13.0, the toolkit's ADR-006). In three columns the REQ and phase lists are
drawn by `hooks/navigator.tsx`, a `Client` region, from plain data (`FlightNav` in `hooks/model.ts`: at most 100
REQs and titles of 120 characters, because the engine drops the whole band tree when a Client's props pass 100,000
characters). It answers only by posting `{ kind: 'pick', req }` or `{ kind: 'tab', tab }`; `navPost` checks each post
(a REQ id on the deck, a tab 1 to 5, nothing else) before the mod acts on it, and a fault in the region stacks the
cockpit for the rest of the session (`navFault`). The details column stays on the A2UI path above.

**FileLink** draws and opens exactly as 0.11.0's file links do: an editor hyperlink in the terminal, a
`code -g` button in the desktop app. It does **not** mark the file viewed, although the catalog says a
FileLink does. That gap is kept on purpose (parity first) and is an open follow-up.

**The band's state.** The band works out one of seven states (plan v1.17 §3), highest first:
`blocked` › `gate` › `findings` › `fanout` › `running` › `boundary` › `idle`. `blocked` has three
causes, each with its own clear: a main-loop turn that ended in an error or was aborted (cleared by the
next turn that ends with an answer), a `ui.fault` from this mod (same clear), and a vault scan that
threw (cleared by the next good scan). The band looks the same in every state for now. A change of
state writes one line to the debug log, `band: <state> (<cause>)`, with the cause only when blocked.

**Rescans never stop.** If the engine refuses the timer that runs a queued rescan, the mod can't tell
(the timer call returns normally). So a rescan queued more than 5 s ago counts as lost, and the next
trigger queues it again. A wrong guess costs one extra scan. A timer call that throws at once (it does
for a bad wait) clears the queue there and then. A clock that throws or rejects never stops the timer
being asked for; if it failed for the queue and fails again for a later trigger, the queue counts as lost.
The queue lives in `hooks/model.ts` (`scanQueue`), so its tests drive the clock by hand.

**Proof.** `tests/golden/` holds 72 drawn trees (REQ, BUG and `/task` pages, every tab state, every width
class, every fold, the band rows), and `tests/parity.test.tsx` checks today's tree equals each one. A golden
that differs is a bug to fix, never a file to refresh — unless a release changes what a page draws on purpose.
They were captured from 0.11.0 before any of this changed; two releases since have recaptured cells on purpose,
with `CAPTURE=1 node tests/golden/capture.mjs` on a machine that can run the suite. Dropping `YOU SAID` (0.12.2)
changed seven cells (`req-2-*`, `bug-2-plan-gate-max-120`). The three-column cockpit (0.13.0) recaptured every
cockpit cell (56; the six `band-*` rows are unchanged), added nine (three at 180 columns, which still draw the
picks, the compose row, plan vs actual and the task tree, one at 84, and five fold cells moved to sizes that
keep their named outcome) and retired the five old fold cells. The full list is in REQ-005's record. The idle
row (REQ-006) added one, `band-idle-120`. `node tests/golden/capture.mjs` captures them again in a temporary copy and
says whether they are byte-identical (`CAPTURE=1` rewrites them, for a change like that). `tests/golden/buttons.json`
lists every keyed Button in the goldens; `buttons.test.mjs` (run by the toolkit's hook suite) fails when
a Button is pressed by no test. The toolkit's hook suite (`node --test tests/hooks/*.test.mjs`, from the
repo root) also runs `tests/hooks/flightdeck-catalog.test.mjs`: it runs the parity cells and lays out a set
of accepted notes (`buildAside`) in a temporary copy, collects every surface built (171: `band`, `gate:*`,
`phase:*`, `aside:*`), and checks each with the CLI's own `checkSurface` against the catalog: zero
problems, or it fails. It needs `claude` on the PATH; without it the test is skipped with the reason
`catalog check NOT run`, and fails instead when `CI` is set. It finds the two places it hooks into by their text (`apply(emptyState(), ` in
`hooks/register.tsx`, the one `c.setup(on)` in `tests/parity.test.tsx`) and fails with "update this test"
when either changes.

## Claude's note (the aside)

At an open gate the model may add a short note beside the evidence, written only through
`node scripts/adlc.mjs ui aside` into `<REQ>/ui/aside.json`. The mod draws it, but checks it again
itself first (`hooks/aside.ts`), because the model can write that file by other means.

- **Where.** At **max** height only, on the open gate's page: below the evidence, above the options,
  under a dim `Claude's note` label, two columns in. Nothing shows at **open** height. It stays while
  the gate is open, also after you reply.
- **How it is read.** On the usual vault rescan, only while that REQ's gate is open. A file over
  4096 bytes is not read at all. A symlink, or anything that is not a plain file, is skipped. No other
  surface is ever read from disk.
- **Drawn as nothing** when: the JSON does not parse; it is not one v1.0 `createSurface` named
  `aside:<that REQ's id>` with the toolkit's catalog; its stamped gate (`adlc_gate`) is not the gate
  the marker says is open; it was written before the marker (a note from an earlier round of the same
  gate does not come back after a `revise`); it has no root, or its children loop.
- **Drawn as one dim line** when it is over 4096 bytes or over 12 components:
  `Claude's note is … over the limit …, so it is not shown.`
- **Dropped and counted** (`Claude's note · 2 dropped`): any component the catalog does not mark as
  model-allowed (only `Callout`, `Note`, `FileLink`, `DiagramBlock`, `KeyValue` are); a `Callout`
  with no `FileLink` child; any action other than an `openFile` call; any file path that is not
  repo-relative (a leading `/` or `~`, `..`, a scheme or drive letter, `%`, a backtick, control
  characters), checked after bindings are resolved and again once normalised; a `line` that is not a
  whole number from 1; a value that holds any `@`-key but a plain `{"@path"}` binding.
- **Drawn safely.** Control and format characters in text become spaces. Ids are drawn with an
  `aside-` prefix, except the root, which keeps `root` (the catalog's rule), so they never clash with
  the page's own keys. A `DiagramBlock` draws as its source,
  never through `mermaid-ascii`, and at most 8 rows: past that, 7 rows and `… N more rows of the
  diagram`. A `KeyValue` is cut the same way: at most 8 rows, past that 7 pairs and `… N more rows`.
  None of the five components can make a Button that answers the gate.

The mod's copy of these rules is held to the catalog and to `scripts/adlc-ui.mjs` by
`tests/hooks/flightdeck-aside-parity.test.mjs` in the toolkit: the mod may be stricter, never looser.
`tests/hooks/flightdeck-a2ui-parity.test.mjs` does the same for `apply` against the CLI's `fold`.

## Links

Paths are OSC 8 hyperlinks built from the editor template; VS Code's terminal and Windows
Terminal open them with Ctrl+click. In the desktop app, whose links are https-only, the same cell is
a button that runs `code -g path:line`; that needs `$.process`, which the CLI has, so where it is not
available the button does nothing. The in-flightdeck reader is the floor wherever links do not land.

## Diagrams

The story's ` ```mermaid ` fences of five nodes or fewer are piped through `mermaid-ascii --max-width
<story column>` when that binary is on PATH and drawn as Unicode boxes. That runs in the vault scan,
when `debrief.md` changes or the band's width does, never while the band is drawn (a draw only reads);
the drawing is cached by width and source. Until it is drawn, for a bigger diagram, or when the binary
is missing or fails, the fence shows as its source, with one faint note: `mermaid-ascii not found — showing
source`. A missing binary is tried again when `debrief.md` changes. A slow `mermaid-ascii` never holds the
scan: the drawing runs beside it, one run at a time. Task DAGs are always rails, never boxes — boxes outgrow the band past a handful of nodes.

## The trail

What this machine saw, kept per vault in `$.store` so it survives sessions:

- **rounds** — each gate reply, from the pane or typed: the option it names, your words, the viewed count it carried, and `via` (`pane` or `typed`). A reply that names no option is not a round
- **runs** — each subagent that landed: type, task, duration, fresh and written tokens, and the first line of its last message
- **cards** — the last GATE-PROTOCOL card Claude wrote for each phase

It is the stop-gap for the vault's own `phases` block (toolkit 1.10.1, written by the trail hook
and the skills), which wins wherever both exist; the trail stays for what the vault never records.

## Gate cards

The GATE-PROTOCOL text card Claude writes is redrawn in the transcript as a card: the header with
the gate's state (amber while waiting; green once cleared), the phase rail, the verdict, every
section with `✓ ⚠ ?` and severities coloured, MY READ in the accent, and a footer the text card
can't have — what this phase burned, how many agents flew, what the next phase usually costs in
this vault. The stored message is untouched: the model, other tools and ctrl+o still see the text.

## Files

```
adlc-flightdeck/
  .claude-plugin/plugin.json
  hooks/hooks.json
  hooks/register.tsx   the hooks: events, band, cards, /flight, the cockpit and its pages
  hooks/model.ts       pure helpers: phase rail, gate-card parser, story parser and fold-to-fit, tables, timeline, numbers
  hooks/vault.ts       pure readers: hot.md, records, notes[], artifacts per phase, history filters
  hooks/evidence.ts    pure readers: blast radius, task files, findings, acceptance, git's text, plan vs actual, pointers, consequences
  hooks/surfaces.ts    pure builder: the band and page surfaces as A2UI messages, their layout arithmetic, Claude's note's rows
  hooks/a2ui.ts        pure processor: apply(state, message) folds A2UI messages into surfaces
  hooks/mapper.tsx     one adapter per catalog component: surfaces to engine elements, closures from ctx
  hooks/navigator.tsx  the three-column cockpit's REQ and phase lists: a Client region (arrow keys after a click), posts only
  hooks/fit.ts         pure, no imports: fitAround, the "as many as fit round the chosen one" window (chips, navigator REQs)
  hooks/aside.ts       pure, no imports: the checks on Claude's note (a copy of adlc-ui.mjs's rules)
  hooks/theme.ts       no imports: the palette and the story's gutter, shared by the builder and the mapper
  types/index.d.ts     the $.state contract
  tests/               claude plugin test .
  tests/golden/        the drawn trees (0.11.0's, recaptured only on purpose: 0.12.2, 0.13.0), capture.mjs, buttons.json and buttons.test.mjs
```

`claude plugin validate .` · `claude plugin test .` · `tsc -p .` once the engine has laid the types.
