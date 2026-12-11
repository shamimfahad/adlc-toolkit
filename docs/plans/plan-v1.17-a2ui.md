# Plan v1.17: A2UI as the flightdeck's UI contract

> **Status:** DESIGN APPROVED 2026-11-25 ("fix all & go with recommendations"). Review findings fixed in §2–§7; §6 decisions taken. Next: `/spec` for tranche 1.17.0.
> **Numbering (settled 2026-12-10):** 1.17 landed first, so the renderer is **mod 0.12.0** (REQ-004) and live cards move up one, to mod 0.13.0 (plan v1.16). The toolkit version was not bumped for the renderer; its CHANGELOG entry sits under `[Unreleased]`. What shipped: `## Applied` below.
> **Decisions given (2026-11-25):** hybrid authoring · the terminal first, with the catalog as the shared UI contract across tools · build on the probe results and the review.

---

## 1. Goal

| Want | How A2UI gives it |
|---|---|
| A band above the prompt that adapts to whatever state the pipeline is in | One `band` surface. Its `Band.state` and children are rebuilt by the mod on every state change, from the vault and from live engine events (§3) |
| The same cockpit outside the Claude Code terminal | The catalog is renderer-neutral. **Later (1.18):** the mod exports snapshots for a webview renderer. Honest limit: only Claude Code has hooks and a mod, so other tools get what the vault holds (§5, 1.18) |
| A versioned UI spec in `core/` | `core/ui/adlc-catalog.v1.json` is the contract (19 components, validated against A2UI v1.0). The mod is one renderer of it |

**Not a goal:** letting the model decide what a gate shows. Gates show **everything** (standing rule, 2026-10-22). The catalog carries every section today's gate page draws (`Section`, `Markdown`, `Checklist`, `DiffStat`, `FindingsGrid`, `PlanVsActual`, …).

---

## 2. Architecture

```
  vault files ─┐                     model (skill prose, architect + review gates)
  (spec, tasks,│                        │  only via `node scripts/adlc.mjs ui aside`
  review, debrief,                      │  (fast feedback: ownership, budget, Callout→FileLink,
  marker, pipeline-state)               │   refuses under /autopilot and /sprint)
               │                        ▼
  engine events┤               <REQ>/ui/aside.json   (one surface snapshot, replaced whole,
  (agent.spawn, turn.step,     │                      ≤12 components / 4 KB, gitignored)
  turn.complete, ui.fault)     │                        │
               ▼                                        │  read on the mod's rescan
        flightdeck mod ── builds A2UI messages in memory │  (turn.complete, 15 s heartbeat)
        (band, gate:<REQ>, phase:<REQ>:<n>, live:<REQ>)  │
               │                                        ▼
               └────────► processor  apply(state, msg) ◄┘   (hooks/a2ui.ts, pure, unit-tested)
                                 │
                                 ▼
                    mapper: catalog → engine primitives
                    ENFORCES ownership: per source, modelAllowed, budget, Callout→FileLink
                                 │
                                 ▼
             action → $.prompt.submit / $.session.compact / openFile(editorUri)

  1.18 (later): the mod also writes .adlc/ui/<surface>.json snapshots for a webview renderer.
```

### Surfaces and who owns them

| Surface id | Built by | Source | Content |
|---|---|---|---|
| `band` | mod | vault + engine events | `Band` (state-driven), `ReqStrip`, `StatusLine`, `ContextMeter` |
| `gate:<REQ>` | mod | marker (options), vault evidence (the mod's existing parsers) | `GateCard` + `Section`/`Markdown`/`Checklist`/`DiffStat`/`FindingsGrid`/`PlanVsActual` + `GateOption`s |
| `phase:<REQ>:<n>` | mod | vault + trail | agents, outputs, trail, `PlanVsActual` |
| `live:<REQ>` | mod | `turn.step` / `agent.spawn` (P12) | `AgentCard`s (live-cards plan) |
| `aside:<REQ>` | **model** | `<REQ>/ui/aside.json` | `Callout`, `Note`, `FileLink`, `DiagramBlock`, `KeyValue` only |

**No hook writes a surface.** The review showed that a hook-written band can't know three of the seven states (§3), can't carry live agent cards (no hook event has per-step usage), and would have to port about 965 lines of the mod's evidence parsers to Node. The mod already holds all of it.

### Hybrid guardrails (enforced where they can't be bypassed)

The model has Write, Edit and Bash, so it can write any file (P16, review C2). The guardrails therefore live in the **reader**:
1. **One file, one owner.** The mapper accepts only an `aside:<REQ>` surface from `aside.json`, and only from the REQ folder it names. Every other surface is built in memory and never read from disk, so there is no file to forge.
2. **Only `modelAllowed` components draw.** Anything else in the aside (a `GateOption`, a `Band`, a `Markdown`) is dropped and counted (P16 kit: `GateOption#fake` dropped). None of the five allowed components maps to a Button, so an aside can never add an answer to a gate.
3. **Budget and evidence rule at render:** over 12 components or 4 KB draws nothing but a one-line notice. A `Callout` with no `FileLink` child is dropped (GATE-PROTOCOL invariant 8).
4. **Beside, never in place of.** The aside draws below the gate's evidence and above its options, with a dim `Claude's note` label.
5. `adlc.mjs ui aside` runs the same checks before writing, so the model gets an error to fix rather than a silent drop. It also refuses when no gate is open (no `.awaiting-approval` marker with a `Phase:` line), and under `/autopilot` and `/sprint`, mirroring the predict and summary asks. Refusals fail closed: if `pipeline-state.json` or a sprint registry cannot be read, it writes nothing. Each write also adds one line to `<REQ_PATH>/ui/asides.jsonl`, which `ui stats` counts.

---

## 3. The adaptive band: state machine

Each state names where it comes from. "Mod" means engine events this session saw, as 0.11 already tracks them (lanes, `busy`).

| `Band.state` | Source | Set when | Row 1 | Row 2–3 (when expanded) |
|---|---|---|---|---|
| `idle` | default | no in-flight REQ, nothing running | ReqStrip (empty) · `/proceed` hint | — |
| `running` | **mod** (`prompt.submit` → `turn.complete`, lanes) | the main loop or one agent is working | phase chip · agent · step · ctx % | last tool calls |
| `fanout` | **mod** (lanes with `endedAt === null`) | ≥2 subagents live this session | phase · `n agents` · ctx % | compact AgentCards side by side |
| `gate` | marker (`.awaiting-approval`) | the marker exists | **GATE** · REQ · recommendation · viewed n/m (mod store) | options (letter hotkeys after focus) |
| `findings` | vault (review findings, mod parsers) + mod picks | review done, rows not yet adjudicated | crit/maj/min counts | FindingsGrid preview |
| `boundary` | `pipeline-state.json` (`gateState: cleared`, phase 2–4) | after architect/implement/review | phase done · ctx % · **compact** button | — |
| `blocked` | **mod** (`turn.complete` reason error/abort, `ui.fault`, a scan that fails) | the last turn failed or the cockpit can't read the vault | red line · reason | `/recover` |

Precedence, highest first: `blocked` › `gate` › `findings` › `fanout` › `running` › `boundary` › `idle`. The trail's agent list is **not** a source for `fanout` (an agent that never stops stays open there, and the 20-per-phase cap evicts entries).

---

## 4. Rendering in the mod: our own mapper

Option A, **our own mapper (catalog → engine primitives)**, is the only route: P14 closed option B. The engine refuses to load Ink or `@evanyu/a2ui-ink`, and a render may only return the surface's plain-data elements. Option C (Vercel `@json-render/ink`) is not A2UI.

- **Processor:** one pure `apply(state, message) → state` with no engine calls (`hooks/a2ui.ts`, grown from the probe kit's), unit-tested like `hooks/vault.ts`.
- **Mapper:** one adapter per catalog component (19). Actions are data, so the mapper builds the closures: `GateOption` → the same `Button` and `sendReply` path as today (P16: identical element and submit); `needsArg` → `$.prompt.fill`; `FileLink` → `openFile` (editorUri, marks viewed); `ContextMeter.showCompact` → `compactSession`.
- **Exit check:** every gate page drawn by today's code and by build → map is the same tree (snapshot tests over the existing fixtures).

---

## 5. Tranches

| Tranche | Scope | Exit check |
|---|---|---|
| **1.17.0-a: probe** | P14–P16 in the kit; catalog validated | **Done** (kit 26/0). Live checks in `RUNBOOK-a2ui.md` still open; none blocks 1.17.0 |
| **1.17.0: contract** | Lock `adlc-catalog.v1.json` (drop `adlc_draft`). `scripts/adlc-ui.mjs`, zero-dependency: `ui validate` (a hand-written checker for our 19 components: names, required props, ChildList refs resolve, ownership, budget, Callout→FileLink) and `ui aside --req <id>` (validates, writes the snapshot, refuses under autopilot/sprint). `ui stats` counts aside writes and bytes, read from each REQ's `ui/asides.jsonl`; it sees only REQs whose folder is still on disk, so a wrapped-up REQ drops out. ajv conformance against the official meta-schema stays in `docs/plans/probes/a2ui-catalog-check` as a test, never in a hook. **No hook changes.** | `adlc.mjs ui validate` passes on the catalog and on sample surfaces; `ui aside` rejects the hostile samples; the ajv conformance check passes |
| **mod 0.12.0: renderer** (REQ-004, see `## Applied`) | Processor + mapper. The mod builds its surfaces in memory from its existing model and renders through the mapper; reads and enforces the aside | Snapshot tests: mapped gate pages equal today's; a live `/proceed` looks identical to the version before |
| **1.17.1: hybrid** | Skill prose for `aside` at the architect and review gates | `ui stats` shows aside writes and bytes per gate |
| **1.18 (later)** | The mod exports `.adlc/ui/<surface>.json` snapshots (on `watchPaths` if P15-watch passes live); a VS Code webview renderer. The non-Claude adapters have no hooks or mod, so they would render vault-derived states only, or need writers of their own | The same REQ renders in both |

---

## 6. Decisions (taken 2026-11-25, on the recommendations)

1. **Model-written aside:** at the architect and review gates only.
2. **`aside.json` in git:** gitignored working set, like the other in-flight files. It is a snapshot, replaced whole, not an append-only log, and is not rolled into the record at `/wrapup`: the debrief and the trail already carry the story. Revisit if asides prove useful.
3. **a2ui-ink / non-Claude terminal path:** dropped. P14 shows it can't run in the mod, it targets v0.9, and a Node CLI would give the zero-dependency toolkit its first npm dependencies.
4. **Catalog URI:** a URL that resolves, `https://github.com/shamimfahad/adlc-toolkit/blob/main/core/ui/adlc-catalog.v1.json`, as both `$id` and `catalogId`.
5. **Band source of truth:** the mod drives `running`, `fanout` and `blocked` from live events. No new trail stamps.
6. **Gate surface writer:** the mod, with its existing evidence parsers. No Node port.

## 7. Known gaps

- ~~Catalog not validated~~ Done: passes A2UI v1.0 (structure, names, `$ref` targets, coverage) and 9 sample messages. See "Catalog answers".
- ~~`DynamicValue` etc. assumed~~ All exist in v1.0 `common_types.json`.
- Token cost of the aside path: unmeasured; 1.17.1 counts writes and bytes (the trail sees no tokens).
- Live P15 (CPU, flicker, lag; whether `watchPaths` fires) and P16 (focus-then-letter, own-message reply): `RUNBOOK-a2ui.md`. Only 1.18 depends on P15; P16's kit result already holds for the mapper's design.
- ~~How `/autopilot` and `/sprint` are detected by `ui aside`~~ Resolved in 1.17.0: `/autopilot` is `pipeline-state.json` → `mode: "ship"`; `/sprint` is any `SPRINT-*.json` registry that lists the REQ as `running`, read in this checkout and in the main checkout (found through git's common dir, so a worktree sees it). Unreadable state refuses.

## Applied

**mod 0.12.0: renderer — REQ-004, 2026-12-10.** Built as §2 and §4 describe, with the decisions below. Toolkit version not bumped (owner); CHANGELOG under `[Unreleased]`.

What shipped:
- **Build per render, in memory** (`hooks/surfaces.ts`): `band`, `gate:<REQ>`, `phase:<REQ>:<n>`. Processor `apply()` (`hooks/a2ui.ts`, pure, prototype-free). Mapper with one adapter per catalog component (`hooks/mapper.tsx`), closures from a `ctx`. The surfaces are terminal-shaped (wrapped at the band's width, folds decided for its height); 1.18 builds its own.
- **Chrome with no component** is drawn by the component it sits in, from bound data (ADR-005): `GateCard` the GATE line, card and compact-first row; `FindingsGrid` the compose row; `Band` `resume`, `⤢` and the level-1 row. No catalog change.
- **Parity:** 67 golden trees from 0.11.0, captured before any change and never regenerated, equal today's (REQ, BUG and `/task` pages, every width class and fold, the band rows). Byte-identical on re-capture, also under two other time zones. A hook-suite test fails on a keyed Button no test presses.
- **Band state** (§3) computed from the mod's own events. `blocked` has three causes, each with its own clear (turn error or abort, `ui.fault`, a scan that threw). The band looks the same in every state; a change writes one debug-log line `band: <state> (<cause>)` (owner: keep).
- **The aside** (§2 guardrails 1–4), checked again in the mod (`hooks/aside.ts`, a copy of `adlc-ui.mjs`'s rules with no imports, held to it by a Node parity test; stricter, never looser). Drawn at max height only, below the evidence and above the options, under a dim `Claude's note` label with `· n dropped`; it stays drawn after a reply while the gate is open. Also refused, beyond §2: a symlinked `aside.json`; a note written before the marker (stale round); any `@`-key but `{"@path"}`; backticks in a path. Control characters become spaces; ids except the root get an `aside-` prefix (the root keeps `root`, which `checkSurface` requires; review round 2); a `DiagramBlock` draws as source, capped at 8 rows with `… N more rows of the diagram` (owner). A `KeyValue` is capped the same way: at most 8 rows, the last one `… N more rows` (review, CORR-004). A `line` (on a `FileLink` or in `openFile`'s args) must be a whole number from 1, stricter than the CLI's any finite number; anything else is dropped and counted (review, CORR-003).
- **Tests added at review:** `tests/hooks/flightdeck-catalog.test.mjs` runs every surface the builder makes (the parity cells' pages and band, and Claude's note for a set of accepted notes) through `adlc-ui.mjs`'s `checkSurface` (hook suite; skipped with `catalog check NOT run` without `claude` on the PATH, failing instead when `CI` is set). `tests/hooks/flightdeck-a2ui-parity.test.mjs` holds `hooks/a2ui.ts` `apply()` to the CLI's `fold`: the same surfaces on valid messages, stricter on four named cases.

Decisions taken at architect and implement (owner):
- **FileLink keeps 0.11.0's link** (editor hyperlink, `code -g` on desktop) and does **not** mark the file viewed, against §4's "marks viewed". Parity first.
- **Task REQ pages** join the parity fixtures.
- **`queueScan`:** `$.clock.after` returns normally when the engine refuses a timer, so the planned try/catch alone can't see it. A rescan queued more than 5 s ago counts as lost and the next trigger re-queues; this is added to the try/catch, not instead of it. The catch stays for a timer call that throws at once (the engine does for a bad wait). The queue moved to `hooks/model.ts` `scanQueue` at review (fix round 1), so its tests drive the clock by hand; each queue is numbered, so a late clock answer can't stamp a newer one.
- **`resume`** never worked in 0.11.0 (the engine refuses a mod's prompt that starts with `/`). It now runs `/proceed` or `/bugfix` through `$.command.run`, with a toast when refused.
- **ADR-005** accepted: build per render; the owning adapter draws the chrome; golden trees prove parity.

Not run (the owner has not confirmed them):
- **AC12**, a live `/proceed` gate looking and acting as in 0.11.0: **not run**.
- **Live P15 and P16** in `probes/RUNBOOK-a2ui.md`: **not run**. Only the kit results above hold.

Still open:
- FileLink's viewed mark (the catalog's "marks it viewed").
- `scripts/adlc-ui.mjs` accepts a path with backticks (`` `..`/`..`/etc/hosts ``) that the opener's normalisation turns into `../..` (REQ-004 ADV-001). The mod refuses it; the CLI still writes it.
- `scripts/adlc-ui.mjs` accepts an `{"@call": …}` in a text value and never checks its path (REQ-004 CAND-008). The mod drops it.

## Review findings and where each was fixed

| Finding | Fix |
|---|---|
| C1 states not derivable from trail + marker | §3 source column; live states from the mod |
| C2 model can bypass `ui aside` | §2 guardrails enforced in the mapper (P16) |
| M1 hooks can't write live cards | §2 `live:` built by the mod |
| M2 catalog can't draw today's gate | catalog + `Section`, `Markdown`, `Checklist`, `DiffStat`, `GateOption.consequence`/`needsArg` |
| M3 evidence parsers duplicated | §6.6 the mod builds the gate surface |
| M4 validator needs a dependency | §5 zero-dep `ui validate`; ajv only as a conformance test |
| M5 unbounded `band.jsonl` | §2 no band file; the aside is a ≤4 KB snapshot |
| M6 cross-tool claim | §1 and §5 (1.18) state the limit |
| m1 a2ui-ink CLI | §6.3 dropped |
| m2 Callout→FileLink not expressible | §2 guardrail 3 (writer and mapper) |
| m3 autopilot skip was prose | §2 guardrail 5, `ui aside` refuses |
| m4 viewed n/m live | §3 from the mod store |
| m5 race outside the lock | moot: no hook writes |
| m6 `openFile` unused | catalog: `FileLink.action` |
| m7 `catalogId` not resolvable | §6.4 |
| m8 numbering | header note |
| m9 aside tokens in trail stats | §5: `ui stats` counts writes and bytes |

## Probe results

Run 2026-11-25 on Claude Code 2.1.332 (probe types written by 2.1.318). Kit: `docs/plans/probes/flightdeck-engine-probes`, **26 pass, 0 fail** (`probes/test-output-2.1.332-p14-16.txt`). Live checks still to run: `probes/RUNBOOK-a2ui.md`, about 20 minutes.

**Up front (as found).** The adaptive band can still be built, but not the way the first draft's §3 said. Three of its seven states (`running`, `blocked`, and `fanout` when an agent dies) have no trail stamp, so they must come from the mod's own engine events, as they do in 0.11. A file the hooks write cannot be the band's only source.

| Probe | Result | Evidence | What it changes in the plan |
|---|---|---|---|
| Catalog (§7) | The draft **fails** the v1.0 meta-schema in 4 ways: catalog `metadata` keys, component `metadata.modelAllowed`, the shape of `functions`, and no `$defs.anyComponent`/`anyFunction`. The fixed draft passes all checks, and band/gate/aside sample messages validate against `agent_to_renderer.json` | `probes/a2ui-catalog-check/` (ajv 2020-12, mirrors A2UI's `run_tests.py`; the official basic catalog passes and the invalid-key fixture fails as controls) | §7 gaps resolved: see "Catalog answers" below. Fixes applied to `core/ui/adlc-catalog.v1.json` on 2026-11-25 (owner approved); the pre-validation draft is in `_to_delete/` |
| P14 Ink in a mod | **No.** The engine refuses to load a module that imports `ink` or `@evanyu/a2ui-ink` (*"a hooks module imports its own files by relative path and "claude-code", nothing else"*). Ink by relative path is refused one level down (`node:stream`). Even bundled, a render may only return the surface's plain-data elements: a function component, a React-shaped element or an off-allowlist prop drops the mod's whole tree, and the React shape is refused outright (*"returned a drawing with a function where plain data goes"*) | `probes/p14-ink-fixtures/` (v1–v4) | §4 option B is closed. Option A (own mapper) is the only route. §2's "a2ui-ink CLI" is a separate Node program, not part of the mod, and `a2ui-ink` 0.1.0 is v0.9 throughout |
| P15 re-render cost | Kit: a 200 ms stat-then-read tail applies every change and redraws once per changed poll; identical writes cost no render. Each change **re-reads the whole file**: 300 changes of a 93 KB file read 13.7 MB. `$.fs.read` rejects over 4 MiB, which is about 13,500 band lines of 310 B. A second route works in the kit: a mod adds the file to the SessionStart answer's `watchPaths`, and `classic.FileChanged` then drives each read, with no timer and no reads while idle. Flicker, CPU and typing lag: **live** | P15 FACT lines; `p15` / `p15-watch` fixtures; `a2ui-live/p15-writer.mjs`, `p15-cpu.sh` | §2: band and gate surfaces are built in memory, so nothing is tailed at 5 Hz. The one file (the aside) is a small snapshot read on the mod's existing rescan. `watchPaths` stays in reserve for the 1.18 export |
| P16 action parity | Kit: a mapped GateOption is **the same Button** (key, letter hotkey, label) as today's, and its press makes **the same** `$.prompt.submit` (text, origin, `asUser`). A GateOption smuggled into `aside:*` is dropped by the mapper, though A2UI itself accepts it. The mod's own submit skips its own `prompt.submit` hook, as in P13. Focus-then-letter, the classic `UserPromptSubmit` hooks and the trail's gate stamp: **live** | P16 FACT line; `p16-today` / `p16-a2ui` fixtures | Parity holds only because the mapper builds the closure (an A2UI action is data). Ownership must be checked in the mapper, not only in `adlc.mjs ui aside` |
| Dual-write cost | Per hook event: node startup 17.2 ms; trail hook today 21.3 ms. Building and appending the band line in the same process: +0.08 ms. As a separate hook script: about +20 ms. With ajv validation per event: +47 ms (42 ms compiling the catalog) and the toolkit's first npm dependency. 40 rounds × 8 parallel `SubagentStop`: no torn lines, no stale final state | `a2ui-catalog-check/dualwrite-proto.mjs`; timings in this round's transcript | Moot after review: no hook writes a surface (§2). Kept as the measured cost of the road not taken |
| Band states from trail + marker | `idle`, `gate` and `boundary` can be derived. `running` (the main loop with no subagent) has no stamp. `blocked` has none: the hook exits 0 and writes nothing on error, and `StopFailure` is not wired. `fanout` goes stale: an agent that never stops keeps no `endedAt`, and the 20-per-phase cap evicts entries (30 starts left 20 phantom "open" agents) | real `adlc-trail.mjs` driven in a scratch vault | Fixed in §3: each state names its source; the live ones come from the mod |

**Catalog answers (§7).**
- `metadata` inside a component is allowed, but it holds only `extensions` (`additionalProperties: false`). `modelAllowed` becomes `metadata.extensions.adlc_modelAllowed`. The catalog-level `draft`, `ownership` and `budgets` move to `metadata.extensions.adlc_*`. A2UI renderers **must ignore** extension keys they don't know (protocol §"Parser Conformance"), so these marks are enforced only by our own writer and mapper.
- A `functions` entry is a JSON Schema that validates the wire `FunctionCall`: `type: "object"`, `properties: { "@call": { const }, "args": {…} }`, `required: ["@call", …]`, plus `returnType` and optionally `allowedCallers` and `requiresUserActivation`.
- `DynamicValue`, `DynamicNumber`, `DynamicBoolean` and `Action` all exist in v1.0 `common_types.json`. A child list is `ChildList`, not an array of strings. The message schemas also need `$defs.anyComponent` and `$defs.anyFunction`.

## Sources
- A2UI spec v1.0: https://a2ui.org/specification/v1.0-a2ui/
- Renderer list (a2ui-ink, a2tea): https://a2ui.org/ecosystem/renderers/
- Quickstart: https://a2ui.org/quickstart/
