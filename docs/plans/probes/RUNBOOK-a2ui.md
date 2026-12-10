# Live checks for P14–P16 (A2UI in the band)

Plan: `docs/plans/plan-v1.17-a2ui.md`. Three probes the test kit can only half answer: it doesn't paint, it has no CPU meter, it doesn't route keys, and no classic settings hook or real file watcher runs beneath it. The kit run (2.1.332, 26 pass, 0 fail) is in `test-output-2.1.332-p14-16.txt`. P14's import checks need no live session; they are the engine's own load check. This sheet covers what still needs you.

Everything runs **on your Mac, from the repo root**:

```sh
cd ~/code/adlc-toolkit
```

## 0. Re-run what runs without you (3 min)

```sh
claude --version
# the kit, P1–P16
claude plugin validate docs/plans/probes/flightdeck-engine-probes
claude plugin test docs/plans/probes/flightdeck-engine-probes 2>&1 | tee docs/plans/probes/test-output-$(claude --version | cut -d' ' -f1)-p14-16.txt | grep -E 'P1[456] (FACT|VERDICT)|pass$|fail$'
# P14: Ink in a mod (deps are installed per fixture; see p14-ink-fixtures/README.md)
for v in v1-bare-ink v2-relative-ink v3-a2ui-ink; do claude plugin validate docs/plans/probes/p14-ink-fixtures/$v 2>&1 | grep 'cannot import'; done
claude plugin test docs/plans/probes/p14-ink-fixtures/v4-foreign-element 2>&1 | grep -E 'P14 FACT|returned a drawing|pass$|fail$'
# the catalog: our own checker first, then the A2UI meta-schema
node scripts/adlc.mjs ui validate
(cd docs/plans/probes/a2ui-catalog-check && npm install --cache "$TMPDIR/npm-cache" && git clone --depth 1 https://github.com/a2ui-project/a2ui.git spec && node validate.mjs --spec spec --catalog ../../../../core/ui/adlc-catalog.v1.json --messages samples.jsonl)
# an aside that `ui aside` wrote: check it against A2UI too (needs the clone above)
(cd docs/plans/probes/a2ui-catalog-check && node validate.mjs --spec spec --catalog ../../../../core/ui/adlc-catalog.v1.json --messages <REQ_PATH>/ui/aside.json)
```

- Expect: kit `26 pass`, `0 fail`. Three `cannot import` lines. v4: `3 pass`, `1 fail`, where the fail is by design and its text is the engine refusing the hook (`returned a drawing with a function where plain data goes`). The catalog: `ui validate` prints `PASS`, and the probe prints `RESULT: PASS` (fixes applied 2026-11-25), for the samples and for a written `aside.json` (give its absolute path, or one relative to the probe folder).
- A different verdict on a newer Claude Code is a finding: note it in the table at the bottom.

## 1. Start the session

```sh
env -u CLAUDE_CODE_PLUGIN_DIRS claude --plugin-dir docs/plans/probes/flightdeck-engine-probes
```

Use a terminal of about 120 × 40, not fullscreen. Open a **second terminal** at the repo root for the writer. `/probe readout` opens a pane with every atom (`p15Tail`, `p16Log`, `a2Surfaces`).

## 2. P15: a 5 Hz tail into the band (8 min)

The fixture polls `docs/plans/probes/a2ui-live/p15-band.jsonl` every 200 ms: a stat, then a whole-file read when the size or mtime moved. The engine has no offset read and no file watch for mods.

1. In the second terminal, take a CPU baseline with the probe off. Type `/probe off` in the session first, then:

   ```sh
   sh docs/plans/probes/a2ui-live/p15-cpu.sh 20
   ```

   Record the mean and max.
2. In the session, type `/probe p15`.
   - Expect `(no surface yet)` and a dim `p15 renders … polls …` row.
3. In the second terminal, start the writer (60 s at 5 Hz), and **at once** start the sampler in a third terminal (or right after, in the same one):

   ```sh
   node docs/plans/probes/a2ui-live/p15-writer.mjs --hz 5 --seconds 60
   sh docs/plans/probes/a2ui-live/p15-cpu.sh 30
   ```

   - Expect the band row `RUNNING  implement · task-implementer · step N  ctx M%` with N climbing about 5 times a second.
   - Record: does the band flicker (rows blank and redraw, the prompt jump)? Does the text cursor in the prompt jump?
   - While it runs, type a sentence of about 60 characters into the prompt, quickly. Record whether letters lag or arrive in bursts.
   - Record the sampler's mean and max against the baseline.
4. When the writer stops, record the stats row: `polls`, `reads`, `KiB`, `changes`, `poll avg/max`.
5. Identical writes: run `node docs/plans/probes/a2ui-live/p15-writer.mjs --same --seconds 20`. Record whether `p15 renders` stays still while `reads` climbs (the kit says it does).
6. The 4 MiB cap: run `node docs/plans/probes/a2ui-live/p15-writer.mjs --bloat --seconds 10`.
   - Expect: the band stops updating and the stats row shows `errors N (…)` from `$.fs.read` (over 4 MiB). Record the exact error text.
7. **P15-watch** (no timer: the engine's `FileChanged` drives each read). This needs a **fresh session**, because the watch list is set at session start. Exit, start the session again as in step 1, then type `/probe p15-watch` and run the writer as in step 3.
   - Expect a `watch events N · …` row. Record: does N climb with the writes (about 5/s)? Is the band as current as with polling? Record CPU as in step 3. If N stays at 0, the engine did not watch a path a mod added. Say so: polling is then the only route.

When done: `/probe off`.

## 3. P16: an A2UI gate button against today's (6 min)

1. In the second terminal, write the gate surfaces (a GateCard with `a Approve` / `r Revise`, plus a model aside that smuggles a `Ship it` GateOption):

   ```sh
   node docs/plans/probes/a2ui-live/p15-writer.mjs --gate
   ```

2. Type `/probe p16-today`. Focus the band (ctrl+x tab), press `a`.
   - Record the `today press …`, `today … resolved` and `prompt.submit seen …` lines (the last only if the mod's own submit reaches its own hook: in the kit it did not).
   - Record: did `approve` arrive in the transcript as your own message? Did Claude answer it as a turn?
3. Type `/probe p16-a2ui`. Expect `GATE · REQ-003 · review · recommends approve`, buttons `Approve` and `Revise`, a Callout with `→ docs/plan.md`, and `p16 dropped by ownership: GateOption#fake`. No `Ship it` button.
   - Focus the band, press `a`. Record the same lines as in step 2.
   - Also press `s` (the smuggled option's letter). Record whether anything fires. Expect nothing.
4. Before focusing the band, type the letter `a` into an empty prompt in both fixtures. Record whether it presses the button (P1 found letters never reach band buttons from the composer).
5. Hooks and the trail: P16's own submit is a plain prompt; to see the classic `UserPromptSubmit` hooks fire, run this check in a project whose vault has a REQ at a gate (an `.awaiting-approval` marker). Do it there only if you have one handy; otherwise mark it `not run`.
   - Record whether the trail's gate round gets the reply's `note` when you answer by pressing the button (`node scripts/adlc.mjs trail show --req <id>`).

When done: `/probe off`, then exit.

---

## Results

| Check | What you saw | Claude Code version |
|---|---|---|
| P15 CPU idle baseline (mean / max) | | |
| P15 CPU at 5 Hz (mean / max) | | |
| P15 flicker: band or prompt | | |
| P15 typing lag at 5 Hz | | |
| P15 stats after 60 s (polls, reads, KiB, poll avg/max) | | |
| P15 `--same`: renders still while reads climb? | | |
| P15 `--bloat`: error text over 4 MiB | | |
| P15-watch: `watch events` climb with writes? | | |
| P15-watch: CPU (mean / max) | | |
| P16 today: press `a` → reply as your own message? | | |
| P16 a2ui: press `a` → same? | | |
| P16 a2ui: `s` (smuggled) does nothing? | | |
| P16 letter in an empty prompt presses a band button? | | |
| P16 own submit seen by own `prompt.submit` hook? | | |
| P16 trail gate round gets the reply (optional) | | |

## What the type docs predict (index.d.ts, written by 2.1.318; engine 2.1.332)

- **P14:** a hooks module "imports its own files by relative path and `claude-code`, nothing else", runs with "no DOM, no Node" (header, lines 14–27), and a render returns "a plain-data tree" of the surface's allowlisted elements (`RenderElement`, ~10078). The validator confirmed all three: see the P14 rows in the plan.
- **P15:** `$.fs.read` returns the whole file and "rejects when missing, or over 4 MiB" (fs noun, ~3369). There is no watch call on `$.fs`. A `SessionStart` answer may carry `watchPaths` (~1347), and the engine raises `classic.FileChanged` for them, which "reaches a `*` or `classic.*` hook" (~1268–1274).
- **P16:** a press calls the `onPress` closure the plugin built. An A2UI `action` is data, so the mapper must build that closure, and the element it builds is the same `Button` the mod builds today. P13 (kit) found that a plugin's own calls skip all of that plugin's hooks, which is why `prompt.submit seen` may not appear.
