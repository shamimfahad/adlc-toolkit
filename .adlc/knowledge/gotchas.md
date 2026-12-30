# Gotchas

Consolidated list of codebase quirks — things that exist for non-obvious reasons and **should not be simplified, removed, or "cleaned up" without understanding why they're there**.

Each entry has a stable `^g##` block anchor. Reference from other vault pages as `[[knowledge/gotchas#^g05|G05]]`.

## How to add an entry

1. Find the highest existing `^g##` anchor and increment.
2. Append a new entry using the shape in `templates/gotcha-template.md`.
3. Link from relevant spec/concept/component pages.
4. Append a line to `hot.md`: `## [DATE] gotcha | G## — title`.

## Distinction from lessons

- **Gotcha:** "this code does X for non-obvious reason Y — don't simplify it." Describes *existing* weirdness.
- **Lesson:** "next time you do X, remember Y." Describes *future* behavior.

Use both. They serve different purposes.

---

## Entries

<!-- Newest entries below this line. Add new ones at the bottom; existing anchors must not be renumbered. -->

## G12 — The adapters-in-sync sensor misreports on a dirty tree ^g12

| Field | Value |
|---|---|
| Discovered | 2026-11-25 |
| REQ | REQ-003 |
| Component | scripts/adlc.mjs build |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `verify.sensors: adapters-in-sync` ends with `git diff --exit-code -- adapters`, so it fails on any earlier uncommitted adapter edits, not only on yours.

**Where:** `.adlc/config.yml:99`; `scripts/adlc.mjs` (build `--out`).

**Why it's surprising:** A failure reads as "your change left adapters stale" when the tree simply holds someone's uncommitted build output.

**Why it exists:** The sensor is designed for a committed branch.

**Don't:** Don't trust it on a dirty tree. Build to `--out=$TMPDIR/before` and `--out=$TMPDIR/after`, then `diff -rq` both against `adapters/`.

**Related:** [[knowledge/gotchas#^g13|G13]]

## G13 — Core doc edits never change adapters/ ^g13

| Field | Value |
|---|---|
| Discovered | 2026-11-25 |
| REQ | REQ-003 |
| Component | scripts/adlc.mjs build |
| Status | confirmed |
| Severity | trivia (good to know) |

**What:** Editing `core/GATE-PROTOCOL.md` or `core/VAULT-LAYOUT.md` leaves `adapters/` byte-identical: adapters carry pointer stubs to the core docs, not copies.

**Where:** `scripts/adlc.mjs:282` (the stub text points at the core file).

**Why it's surprising:** "Edit core, then build" suggests every core edit shows up in `adapters/`; only skill and agent stubs, hooks and mods do.

**Why it exists:** Docs are read from the toolkit path at run time.

**Don't:** Don't write "regenerated copies of the core docs" into a task's acceptance.

**Related:** [[knowledge/gotchas#^g12|G12]]

## G14 — adlc.mjs and adlc-ui.mjs print usage to different streams ^g14

| Field | Value |
|---|---|
| Discovered | 2026-11-25 |
| REQ | REQ-003 |
| Component | scripts/adlc.mjs, scripts/adlc-ui.mjs |
| Status | confirmed |
| Severity | trivia (good to know) |

**What:** `adlc.mjs` with no arguments prints usage to stdout and exits 0. `adlc-ui.mjs` prints it to stderr and exits 2.

**Where:** `usage()` in `scripts/adlc.mjs`; the missing-verb branch in `scripts/adlc-ui.mjs`.

**Why it's surprising:** Both are "the usage text"; a test that reads one stream passes or fails depending on which layer printed.

**Why it exists:** `adlc-ui.mjs` treats a missing verb as a usage error (exit 2), like `validate`.

**Don't:** Don't assert usage on one stream; read both.

**Related:** —

## G15 — On macOS, tmpdir and git disagree on /var vs /private/var ^g15

| Field | Value |
|---|---|
| Discovered | 2026-11-25 |
| REQ | REQ-003 |
| Component | tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `os.tmpdir()` paths start `/var/folders/…`, while git (`--git-common-dir`, worktree lists) reports `/private/var/folders/…` for the same folder.

**Where:** `tests/hooks/adlc-ui-aside.test.mjs` (vault(), the worktree test); `scripts/adlc-ui.mjs` (sprintDirs dedupes by real path).

**Why it's surprising:** String-equal path comparisons fail only on macOS.

**Why it exists:** `/var` is a symlink to `/private/var`.

**Don't:** Don't compare raw temp paths with git's; wrap them in `realpathSync(...)` first.

**Related:** [[knowledge/lessons#^L-REQ-003-4|L-REQ-003-4]]


## G16 — A mod test has no fs, env or dynamic import ^g16

| Field | Value |
|---|---|
| Discovered | 2026-12-10 |
| REQ | REQ-004 |
| Component | flightdeck tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** Under `claude plugin test`, the test `$` has no `fs`, `env` or `ui.fault`, dynamic `import()` and `.json` imports are refused, and a `console.error` inside a render never reaches stderr.

**Where:** `core/extras/claude/mods/adlc-flightdeck/tests/` (goldens are `.ts` modules; `tests/golden/capture.mjs`); `hooks/register.tsx` (`band: <state>` debug log).

**Why it's surprising:** The mod's own code runs with all of these at runtime.

**Why it exists:** The test kit runs the mod in a closed harness that answers only the hooks a test registers.

**Don't:** Don't read data files or env in a mod test; import data as `.ts` modules, and observe undrawn state with `$.ui.log(text, { to: 'debug' })` read back by a test `on('ui.log')`. A fault raised only by a drawn `Client` can't be driven from a test.

**Related:** [[knowledge/gotchas#^g17|G17]], [[knowledge/gotchas#^g18|G18]]

## G17 — Mod test stubs that silently break the code under test ^g17

| Field | Value |
|---|---|
| Discovered | 2026-12-10 |
| REQ | REQ-004 |
| Component | flightdeck tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** Stubbing an atom (`state.get`) that the code writes with `update()` makes the write throw; a `prompt.submit` hook returning `{}` is skipped; fixture paths like `D:/repo` resolve under the plugin folder; a second `on('clock.after')` beside `mock.clock` stops the hooks module loading; a Button drawn by a test's own `ui.render` can't be pressed as the mod's; an `expect` in a helper run at `describe` time has no test to fail.

**Where:** `core/extras/claude/mods/adlc-flightdeck/tests/band.test.tsx` (world), `tests/mapper.test.tsx` (evWorld), `tests/flightdeck.test.tsx` (the AC13 clock test).

**Why it's surprising:** Each fails as "nothing happened" or a load error, far from the stub that caused it.

**Why it exists:** Stubs answer with a fixed version and shape; the engine checks both.

**Don't:** Don't stub atoms a press or scan writes (open a phase with a `home-<n>` press in the stacked pane or `step-phase-next`/`-prev` at any width, instead of seeding `view`; the wide pane's phase list is a Client, G26) — unless the stub is versioned: it answers `state.get` with a version it keeps, and `state.set` itself with `{ value: { isSet, version } }`, honouring `ifVersion` and not calling `next` (REQ-006's idle-row test in `tests/flightdeck.test.tsx`); return `{ text: e.text }` from `prompt.submit`; match stubbed paths with `endsWith`; write the clock hooks yourself to refuse a timer; test adapters through the mod's own render; throw, don't `expect`, in describe-time helpers.

**Related:** [[knowledge/gotchas#^g16|G16]]

## G18 — press and drawn() quirks in the mod test kit ^g18

| Field | Value |
|---|---|
| Discovered | 2026-12-10 |
| REQ | REQ-004 |
| Component | flightdeck tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** Pressing a key that isn't drawn throws, and the engine appends unrelated refusals (an unanswered `clock.after`) to the error. `drawn()` carries `press.handle`, a per-run number. `{`${a}${b}`}` and `{a}{b}` draw the same but give different trees. `ui.find({ text })` can match a parent Text. A parity mismatch can surface only as "the file did not load". The heartbeat rescan moves the clock 16 s, so trees from either side of it differ.

**Where:** `core/extras/claude/mods/adlc-flightdeck/tests/parity.test.tsx` (`plain`), `tests/aside.test.tsx` (the rescan trigger), `hooks/mapper.tsx` (GateOption label).

**Why it's surprising:** The error text blames the wrong cause, and equal-looking output is not an equal tree.

**Why it exists:** `drawn()` is the raw element tree, and the engine joins every pending refusal into one error.

**Don't:** Assert a withheld control with `find(...)` toBeUndefined, never `press` it; read the first clause of a failure, not the last; strip `press.handle` before comparing; keep text children exactly as they were when moving JSX for a golden; use `findAll` and check props; read the summary line, not a grep for `(fail)`; trigger a rescan with a `.adlc` Bash `tool.call` plus a 200 ms advance.

**Related:** [[knowledge/gotchas#^g19|G19]]

## G19 — The flightdeck goldens: only the six older band cells are 0.11.0's; the rest are recaptured on purpose and listed ^g19

| Field | Value |
|---|---|
| Discovered | 2026-12-10 |
| REQ | REQ-004 |
| Component | flightdeck tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `tests/golden/*.ts` are `drawn()` trees first captured from mod 0.11.0; two releases recaptured cells on purpose. 0.12.2 recaptured seven (the `YOU SAID` removal): `req-2-architect-gate-max-80`, `-max-100`, `-max-120`, `req-2-architect-gate-open-120`, `req-2-cleared-max-80`, `req-2-cleared-max-120`, `bug-2-plan-gate-max-120` (and `buttons.json`). Mod 0.13.0 (REQ-005, the three-column cockpit) recaptured on purpose every cockpit golden: 56 cells (REQ spec/architect/implement/review/ship, BUG, `/task` and fold cells at 80, 100 and 120, the two `-desktop` cells and `req-3-implement-home-80`), added 9 (`req-2-architect-gate-max-180`, `req-4-review-gate-max-180`, `req-4-review-picked-max-180`, which keep the picks, compose row, plan vs actual and task tree drawn; `req-3-implement-gate-max-84`; five fold cells moved to sizes that keep their named outcome) and retired 5 (`fold-collapsed-120x12`, `fold-drop-compact-80x22`, `fold-drop-summary-120x20`, `fold-drop-summary-80x21`, `fold-scrolls-80x12`), with `index.ts` and `buttons.json` rewritten: 71 then. REQ-006 (the idle band row) added `band-idle-120`, with `index.ts` and `buttons.json` rewritten again: 72 in all. The six older `band-*` goldens are unchanged and are the only cells still 0.11.0's. The full per-cell list is in REQ-005's record ([[REQ-005]], the `.md` beside its folder, written at wrap-up), not in its gitignored working set. `capture.mjs` re-runs the current hooks, so "byte-identical" proves determinism, not provenance. `timeOf` in `hooks/vault.ts` prints local time, so any golden with a clock time ties to the capturing machine's time zone.

**Where:** `core/extras/claude/mods/adlc-flightdeck/tests/golden/`, `timeOf` in `hooks/vault.ts`.

**Why it's surprising:** A refreshed golden looks like a fix and silently changes the contract.

**Why it exists:** Parity with the last deliberate capture is the renderer's proof (ADR-005); every recapture is listed here, and any other golden that differs is a bug.

**Don't:** Never regenerate a golden to make a test pass. Keep clock times out of fixtures, check capture under `TZ=UTC` too, and prove provenance by replaying the parity test against `git show HEAD:` copies of the old hooks in a scratch copy.

**Related:** [[architecture/adr-005-mod-a2ui-mapper|ADR-005]]

## G20 — claude plugin test does not typecheck ^g20

| Field | Value |
|---|---|
| Discovered | 2026-12-10 |
| REQ | REQ-004 |
| Component | flightdeck |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** A mod can pass every test with strict-mode type errors; `claude plugin validate` reports only warnings.

**Where:** `core/extras/claude/mods/adlc-flightdeck/.claude-plugin/types/tsconfig.json`.

**Why it's surprising:** The tests import TypeScript, so they look like a type check.

**Why it exists:** The test kit strips types and runs.

**Don't:** Don't trust a green run for types; run `npx -p typescript@5 tsc --noEmit -p .` in the mod, with `npm_config_cache=$TMPDIR/npm` if `~/.npm` has root-owned files.

**Related:** —

## G21 — A plugin can't submit a slash command as a prompt ^g21

| Field | Value |
|---|---|
| Discovered | 2026-12-10 |
| REQ | REQ-004 |
| Component | flightdeck |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `$.prompt.submit` of text starting with `/` is refused by the engine (an unhandled rejection if not caught); `$.command.run` runs it.

**Where:** `core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx` (resumeGate).

**Why it's surprising:** 0.11.0's resume button looked like it worked and never sent `/proceed`.

**Why it exists:** The engine keeps slash commands off the prompt path.

**Don't:** Don't submit `/…` as a prompt; use `$.command.run` and say a refusal in a toast.

**Related:** [[knowledge/lessons#^L-REQ-004-8|L-REQ-004-8]]

## G22 — `adlc.mjs build --help` rebuilds adapters/ ^g22

| Field | Value |
|---|---|
| Discovered | 2026-12-10 |
| REQ | REQ-004 |
| Component | scripts |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** Unknown flags to `build` are ignored, so `--help` runs a full build and rewrites `adapters/` in place.

**Where:** `scripts/adlc.mjs:473`.

**Why it's surprising:** Every other CLI prints help for `--help`.

**Why it exists:** Only `adlc.mjs` with no arguments prints usage ([[knowledge/gotchas#^g14|G14]]).

**Don't:** Don't pass `--help` to a subcommand; run `node scripts/adlc.mjs` alone for usage.

**Related:** [[knowledge/gotchas#^g12|G12]], [[knowledge/gotchas#^g14|G14]]

## G23 — `git worktree list` includes the main checkout ^g23

| Field | Value |
|---|---|
| Discovered | 2026-12-27 |
| REQ | BUG-001 |
| Component | flightdeck |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `git worktree list --porcelain` lists the main checkout as its first entry, from any worktree. Branch-mode REQs name the main checkout as their `workPath`, so they pass a "state names this worktree" check there too.

**Where:** `parseWorktreeList` and `worktreeRoots` in `core/extras/claude/mods/adlc-flightdeck/hooks/vault.ts`.

**Why it's surprising:** Run from a worktree, "every entry but mine" includes the main checkout, so it is not the same as "the other worktrees".

**Why it exists:** Git treats the main working tree as one of the worktrees.

**Don't:** Don't treat the list as the other worktrees only. Skip the entry for your own checkout by path, and expect branch-mode folders from the main checkout.

**Related:** [[knowledge/lessons/LESSON-BUG-001-1-vault-readers-see-worktrees|L-BUG-001-1]]

## G24 — A throwing hook is skipped in `claude plugin test` ^g24

| Field | Value |
|---|---|
| Discovered | 2026-12-27 |
| REQ | BUG-001 |
| Component | flightdeck tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** In a mod test, a hook (`on('state.set', …)` etc.) that throws is logged as "hook was skipped" and the call goes on as if the hook were not there.

**Where:** The test engine behind `claude plugin test`; worked around in the `scanFailed` test in `core/extras/claude/mods/adlc-flightdeck/tests/band.test.tsx`.

**Why it's surprising:** Throwing from a stub looks like the obvious way to make the mod's call fail.

**Why it exists:** The engine isolates a faulty hook rather than letting it break the session.

**Don't:** Don't fail a mod action with a throwing hook. Break what it reads instead (for example a sprint file whose `reqs` is not a list).

**Related:** [[knowledge/gotchas#^g18|G18]], [[knowledge/gotchas#^g20|G20]]

## G25 — The flightdeck's `cached()` cuts files at 60 KB ^g25

| Field | Value |
|---|---|
| Discovered | 2026-12-27 |
| REQ | BUG-001 |
| Component | flightdeck |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `cached()` returns at most `DOC_MAX` (60,000) characters of a file. One measured `pipeline-state.json` was 77 KB, so `JSON.parse` on a cached read throws.

**Where:** `cached` and `DOC_MAX` in `core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx`.

**Why it's surprising:** The name says "cached", not "truncated".

**Why it exists:** It serves documents drawn on screen, where a cap protects the render.

**Don't:** Never read JSON through `cached()`. Read `pipeline-state.json` with `$.fs.read`, and keep only the fields you need when caching across many folders.

**Related:** [[knowledge/lessons/LESSON-BUG-001-3-newer-run-wins-every-effect|L-BUG-001-3]]

## G26 — A mod `Client` in the test kit: drawn only by the mod, posts unseen by tests ^g26

| Field | Value |
|---|---|
| Discovered | 2026-12-28 |
| REQ | REQ-005 |
| Component | flightdeck tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** A `Client` drawn by a test's own `ui.render` hook is refused at mount ("loaded no surface module"); a test's `on('ui.message')` never sees the Client's posts; a post's `e.module` is the path under the plugin folder (`hooks/navigator.tsx`), not the literal `./navigator.tsx`; the drawn tree drops a `Text`'s `key`; the kit has no way to raise `ui.fault`, and a hook's `.catch(...)` changes nothing a test can see. A Client takes keys only after a click and is not in the Tab ring.

**Where:** `core/extras/claude/mods/adlc-flightdeck/tests/navigator.test.tsx`, `hooks/navigator.tsx`, the `ui.message` hook in `hooks/register.tsx`.

**Why it's surprising:** Each looks like a broken Client or a missing post, not a kit rule.

**Why it exists:** The kit loads a test's hooks as a separate `test:` plugin, and Client posts go only to the plugin that drew the Client.

**Don't:** Draw a Client from a test; assert on a post from a test hook (assert what the mod's hook did: state, redraw, a log line); match `e.module` on `./…`; find a Text by `key`; expect a test to prove a fault path or a `.catch` — keep the decision pure (LESSON-REQ-005-3) and live-check the wiring; leave any action Client-only (give it a Button).

**Related:** [[knowledge/gotchas#^g24|G24]], [[knowledge/gotchas#^g27|G27]]

## G27 — Client props past 100,000 characters drop the whole band ^g27

| Field | Value |
|---|---|
| Discovered | 2026-12-28 |
| REQ | REQ-005 |
| Component | flightdeck |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** When a `Client`'s `props` serialise to more than 100,000 characters, the engine refuses the whole band tree: the `ui.render` hook is skipped, the pane disappears, and no Client fault fires.

**Where:** `NAV_REQS_MAX` and the navigator props in `core/extras/claude/mods/adlc-flightdeck/hooks/model.ts` and `hooks/register.tsx`.

**Why it's surprising:** Nothing errors; a large deck just draws nothing.

**Why it exists:** The engine caps a Client's props (`ClientProps`, `.claude-plugin/types/claude-code/index.d.ts`).

**Don't:** Pass a model-sized list to a Client uncapped; window it hooks-side (100 REQs) — see LESSON-REQ-004-5.

**Related:** [[knowledge/gotchas#^g26|G26]]

## G28 — `capture.mjs` never removes a golden whose cell was renamed ^g28

| Field | Value |
|---|---|
| Discovered | 2026-12-28 |
| REQ | REQ-005 |
| Component | flightdeck tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `CAPTURE=1 node tests/golden/capture.mjs` writes a golden for every cell but never deletes the file of a cell that was renamed or dropped, and a line diff of the JSON trees runs to thousands of lines.

**Where:** `core/extras/claude/mods/adlc-flightdeck/tests/golden/capture.mjs`.

**Why it's surprising:** Stale goldens stay beside the new ones, and the parity test's name check is the only thing that notices.

**Why it exists:** The script writes; it does not own the folder.

**Don't:** Recapture in place to review a layout change. Run `CAPTURE=1` in a copy of the mod under `$TMPDIR`, word-diff the details subtree per page kind, then move retired goldens to `_to_delete/` by hand (G19 lists them).

**Related:** [[knowledge/gotchas#^g19|G19]]
