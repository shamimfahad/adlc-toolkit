# flightdeck-engine-probes

A Claude Code mod that holds a test suite and nothing else. It answers fifteen questions (P1–P13, P15–P16) about engine behaviour that design decisions for `adlc-flightdeck` (the review cockpit in the AbovePrompt band) depend on. Each fixture is small and tests one behaviour, and none of it uses flightdeck's code. Each probe prints a `P<n> VERDICT:` line (a probe with variants prints one per variant, labelled, e.g. `P11 VERDICT (fault):`), so you can read the answer from the test output without reading the code.

## Run

```sh
claude plugin validate /path/to/flightdeck-engine-probes
claude plugin test /path/to/flightdeck-engine-probes
claude plugin test /path/to/flightdeck-engine-probes 2>&1 | grep -E 'P[0-9]+ (FACT|VERDICT)'
```

## Reading the output

- `P<n> FACT: ...` shows what the test observed (drawn texts, atom values, the chain's answers).
- `P<n> VERDICT: ...` gives the answer in one line. When the test kit cannot exercise a behaviour, the line reads `VERDICT: not testable in plugin test — <reason> — check live`, followed by what the type docs say.
- The assertions only check that a probe ran. A pass therefore means "the probe ran and printed its verdict", not "the engine behaves the way flightdeck hoped".

## Fixtures and live checks

The `/probe <id>` slash command sets the `mode` atom. The fixtures are selected by that mode, so you can run any of them by hand in a live session: `claude --plugin-dir <this folder>`, then `/probe p1` (or `p2`, `p3`, `p4`, `p4-await`, `p4-timer`, `p5`, `p6`, `p6-pass`, `p7`, `p8`, `p9`, `p10`, `p11`, `p11-fault`, `p12`, `p13`, `p15 [path]`, `p15-watch`, `p16-today`, `p16-a2ui`). `/probe off` returns the band to the engine, and `/probe readout` opens a pane listing every atom. The P11–P13 live checks are in `../RUNBOOK-live-cards.md`; P14–P16 in `../RUNBOOK-a2ui.md`. P14 (Ink in a mod) has its own fixtures in `../p14-ink-fixtures/`, because a module the engine refuses to load would take this kit down with it. In tests, a `Pane` with the id `readout` draws every atom as `name=<json>`, because the test's `$` has no state noun.

| id | fixture |
|---|---|
| p1 | band Buttons `hotkey="1"` (key `digit`) and `hotkey="a"` (key `letter`) |
| p2 | 30-row band; the mod answers `ui.scroll` itself and draws its own `scroll.bodyRows` window from a `bandOffset` atom |
| p3 | the same 30-row band left to the engine's window, with the decision row (`y`, `9`) last |
| p4 / p4-await / p4-timer | the render calls `update()` on an atom: unawaited, awaited, or deferred to `$.clock.after` |
| p5 | `/probe p5` opens Pane `p5`; its render reports `placement` and calls `$.ui.close` when it is `dock` |
| p6 / p6-pass | two band hooks in one module, the first wrapping `await next(e)`; `p6-pass` lets the chain continue to other plugins |
| p7 | a band Button that calls `$.prompt.submit({ asUser: true })` |
| p8 | `Input rows={3}` that records `onInput` and `onSubmit` |
| p9 | a `session.measure` hook snapshots `context`; the band draws `ctx N%`, `percent-null`, or `no-measure` |
| p10 | a body `Box` 6 rows tall (`overflow="hidden"`) drawing its own slice of 30 lines from a `p10Offset` atom that the mod's `ui.scroll` answer moves, then three option rows (`y`, `r`, `h`); every scroll that reaches the band is logged in `p10Scrolls` |
| p11 / p11-fault | the band draws a `Client` (surface module `hooks/tick.tsx`) whose counter advances by `surface.every(1000, …)`, beside `band renders N` (counted in a module variable, mirrored to the `p11Renders` atom by a `$.clock.after` timer, never read by the band, as P4 requires) and the `ui.fault`s recorded in `p11Faults`; `p11-fault` makes the module throw once its counter reaches 2 |
| p12 | a streaming `turn.step` observer records per loop (`main` or the agentId) the step count, the latest usage (from the stop chunk, else the step result), and whether an agent's first step came before or after its `agent.spawn` resolved; `turn.complete` marks whether usage was seen before the end; the band draws one row per loop (recording runs in `p12` and `p13`) |
| p15 / p15-watch | a minimal A2UI v1.0 processor (`hooks/a2ui.ts`: one pure `apply(state, message)`) tails a JSONL file of A2UI messages: `p15` polls every 200 ms (stat, then a whole-file read when size or mtime moved; the atom is written only when a surface changed), `p15-watch` adds the file to the SessionStart answer's `watchPaths` and reads on each `classic.FileChanged`; the band draws the mapped `band` surface (Band, StatusLine, ContextMeter as Box/Text) and the tail's counters |
| p16-today / p16-a2ui | the same gate twice: `p16-today` builds the buttons by hand as the mod does (letter hotkey, `$.prompt.submit({ asUser: true })`); `p16-a2ui` maps a `gate:REQ-003` GateCard and its GateOptions from the tail into the same Buttons, and an `aside:REQ-003` surface whose smuggled GateOption the mapper drops by ownership; a `prompt.submit` observer logs every submit's origin |
| p13 | an `agent.spawn` observer keeps the latest agentId; Button `m` sends it `$.session.send({ to: { agentId }, … })`, Button `d` dispatches `$.agent.spawn` (general-purpose, "Reply with the single word papaya."); `session.send`, `session.receive` and `turn.complete` observers log to `p13Log`, which the band shows |

## What each probe answers, and the decision it feeds

| Probe | Question | Feeds |
|---|---|---|
| P1 | Does a bare digit in an empty composer press a band Button `hotkey="1"`, and does a letter `hotkey="a"` stay unpressed? | drop digits from band buttons |
| P2 | Can a mod own `ui.scroll` for the band and draw its own window over a tree taller than `maxRows`? Which slice is drawn? | pinned decision footer vs inline gate pane |
| P3 | Do letter hotkeys fire on Buttons scrolled out of the band's window? | can the decision row sit last without pinning |
| P4 | Is an `update()` started in `ui.render` refused or lost? | confirms viewed marks are being dropped |
| P5 | What `placement` does a Pane report, and does a close-when-dock guard work? | inline-gate-pane guard |
| P6 | Do two band contributors compose when one embeds `await next(e)`? | coexisting with other band mods |
| P7 | What does `$.prompt.submit` from a press do while AskUserQuestion is open, or after the user typed? | two-gate-model race until toolkit 1.12.1 |
| P8 | `Input rows=3`: Enter vs Shift+Enter, and what text reaches `onSubmit`? | ship explain-back box |
| P9 | Is `context.percent` on `session.measure`, and what does the event look like after `/compact`? | context % on the band |
| P10 | Can the options stay on screen while a fixed-height body above them scrolls on its own? | REQ-002 debrief view: pinned ship question, or the narrow folded list |
| P11 | Does a `Client` mount in `AbovePrompt` (terminal, desktop), does its own `surface.every` counter advance while the band's `ui.render` does not run, and what reaches `ui.fault`? | animate band elements (timers, connectors) without redrawing the band |
| P12 | Do a subagent's steps reach a plugin's `turn.step` hook with its `agentId`, with token usage before its `turn.complete`? Does the first step come before or after `agent.spawn` resolves? | live per-agent token rows on the band |
| P14 | Can a mod import Ink or `@evanyu/a2ui-ink` and mount its components in the band? (fixtures in `../p14-ink-fixtures/`) | plan v1.17 §4: own mapper vs mounting an Ink renderer |
| P15 | What does tailing an A2UI JSONL file into the band cost at 5 Hz: reads, renders, the 4 MiB read cap? Can the engine push changes (`watchPaths` + `FileChanged`) instead? | plan v1.17 §2: a file as the band's source |
| P16 | Does a mapped A2UI GateOption behave like today's gate button: same element, same submit; and is a GateOption on a model surface stopped? | plan v1.17 §2 guardrails and §4 actions |
| P13 | Does `$.session.send` to a running subagent resolve, and is the text read mid-run or only when it next idles? Does `$.agent.spawn` from a band press work mid-turn and idle? | steer or dispatch agents from the band |

The answers observed on 2.1.318 are in `../results-2.1.318.md`. The P11–P13 kit run on 2.1.319 is in `../test-output-2.1.319-p11-13.txt`; P1–P16 on 2.1.332 in `../test-output-2.1.332-p14-16.txt`.

## Limits of the kit (2.1.318, 2.1.319)

- There is no key routing. `ui.press` presses by element key, and `ui.key` reaches only a `Client` (it rejects with "the drawing holds no Client"). Hotkey arming, composer focus, and the band window are not modelled.
- Nothing is painted. The kit returns the tree the hooks built. It does not show whether the engine also windows that tree.
- Nothing runs beneath the test's hooks. `ui.open`, `ui.close`, `prompt.submit`, `session.measure` and `ui.render` (when a chain reaches its bottom) need answers from the test, and the test supplies `placement` and `viewport` itself.
- The test's engine `$` has no `state` noun. Atoms are read through the `readout` Pane.
- A `Text`'s `key` is not in the description `find` returns; find a Text by its text.
- `ui.advance` moves a `Client`'s frame clock. The test's `$` has no `ui.fault`, but a module that throws while running raises the plugin's `ui.fault` hook.
- On `vscode` and `mobile` the kit still mounts the band, `$.ui.resolve(e)` still lists `Client`, and the `Client` comes out as an empty `Box`. A `'Client' in els` guard is not a surface test there.
- On a stream from the test's `$.turn.step`, `s.result` came back `undefined` after a `for await`; read the generator's own return value (`s.next()` until `done`). A made-up `engine` chunk fails the stream ("no implementation for turn.step").
- A plugin's own `$.agent.spawn` and `$.session.send` (from a band press) skipped every hook of that plugin, although the type docs say only the calling hook is skipped (index.d.ts 3313, 12537-12538). The spawn reached the test's `agent.spawn` hook in the Agent tool's shape (`tool`, `subagent_type`, `run_in_background`), and the press got `{ model: 'inherit' }` with no `agentId`.
- In the kit, a relative `$.fs.read`/`$.fs.stat` path reaches the test's hook resolved against the plugin's folder, not the session's `cwd`; a test's `fs.*` and `classic.*` hooks are the bottom and must answer (`{ value }` for `fs.*`), or the call rejects with "no implementation for …" (2.1.332).
- 2.1.332's band props carry `isCollapsed`, which the 2.1.318 types this kit was written against lack; the older tests still pass.
