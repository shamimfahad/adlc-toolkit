# Plan v1.16 — live agent cards

`adlc-flightdeck` `0.12.0 → 0.13.0` · toolkit `1.15.0 → 1.16.0` (only if the trail changes in §5 are taken) · version numbers proposed, not settled.

> **Note (2026-12-10, REQ-004).** The A2UI renderer (plan v1.17) landed first as mod 0.12.0, so live cards is now **mod 0.13.0**, and it builds on that renderer: the cards are a `live:<REQ>` surface of `AgentCard`s, built in memory by `hooks/surfaces.ts` and drawn by `hooks/mapper.tsx`, not hand-drawn JSX. Today's `AgentCard` adapter draws only the compact SO FAR row. Messaging an agent and dispatching a new one need catalog functions for message and spawn, which the v1 catalog does not have (its functions are `openFile` and `compactSession`). Where the sections below say 0.12.0 or describe drawing in `register.tsx`, read them through this note.

Written 2026-11-18 from the owner's direction after reading [scasella/claude-flightdeck](https://github.com/scasella/claude-flightdeck) v0.6.1 against this mod at 0.11.0.

**Status: design only. Nothing in `core/` has changed.** The mockup awaits the owner's verdict and the live probes (§4) have not been run. The build starts after both.

## §1 Why

| Seen | Behind it |
|---|---|
| The owner wants what claude-flightdeck does well — the overall result, the agent cards, its purpose — inside the ADLC flightdeck, not as a separate dashboard. | That mod is event-sourced: every figure comes from a session event (`turn.step`, `tool.call`, `agent.spawn`, `turn.complete`). Ours reads the vault. The two are complementary. |
| While a phase runs, an agent is one row under `SO FAR`: number, type, what it is doing. | `register.tsx` builds a lane at `agent.spawn` and updates `doing` at `tool.call`; nothing is drawn beyond that row. |
| A lane's tokens are empty until the agent lands. | Tokens are added at `turn.complete` only. There is no `turn.step` hook. |
| Clocks advance only when the whole band redraws. | The mod has no surface (`Client`) modules; a `now` atom drives every redraw. |
| No way to step in on a running agent, or to bring in another one, without typing to the main loop. | The mod never calls `$.session.send` or `$.agent.spawn`. |

What the mod already holds, so cards need little new data: each lane carries its agent type, TASK id, REQ, phase, start time and a timestamped trail of tool calls (up to 120).

## §2 Decisions

| # | Decision | Source |
|---|---|---|
| D1 | **Cards live in two places.** In the phase tab they replace the `SO FAR` rows while a phase runs. A top-level `live` view beside `history` and `settings` shows every agent across all in-flight REQs. | Owner, 2026-11-18 ("Both") |
| D2 | **A card shows all four groups:** live tokens and steps; latest tool calls; TASK, tier and role; files against the plan, then the verdict on landing. | Owner, 2026-11-18 |
| D3 | **A way to talk to an agent:** `message` on a card sends text to that running agent. | Owner, 2026-11-18 |
| D4 | **Another agent on demand:** `+ agent ▾` dispatches any registered agent type at any time; a card's detail offers `hand to another agent ▾`. | Owner, 2026-11-18, as read by Claude — to confirm at mockup review |
| D5 | **Probe before design depends on it:** surface modules in the band, per-step usage and messaging are probed first (§4). | Owner, 2026-11-18 |
| D6 | **Mockup first, then build.** The mod is reworked only after the mockup is approved. | Owner, 2026-11-18 ("mockup & build"), and the 0.7.0 precedent |
| D7 | **Cards fold into the gate.** When the phase's agents have landed, the gate page shows an `AGENTS` grid (`# · agent/TASK · time · ctx peak · out · verdict · you`) above the existing evidence; options stay last. | Proposed — keeps the standing rule that the gate shows everything needed to explain the work |
| D8 | **Every figure from a real event; anything inferred is labelled.** Tokens only, never money. | Proposed, from claude-flightdeck's rule and the owner's 2026-10-22 ruling on tokens |
| D9 | **Existing layout rules hold:** band only, no pane; header controls click-only with no key hints; letter hotkeys only, never digits; works below 84, at 84–109 and from 110 columns. | Standing rulings (0.7.0, 0.8.0) |

## §3 What the engine allows

Read from the engine's own types (`.claude-plugin/types/claude-code/index.d.ts`, written by Claude Code 2.1.310 / 2.1.318).

| Need | Call | Status |
|---|---|---|
| Live tokens and steps per agent | `turn.step` hook; usage arrives on the step's stop chunk | In the types; kit-confirmed; live check P12 |
| Message a running agent | `$.session.send({ to: { agentId }, text })` | In the types; mid-run or on-idle delivery unknown; live check P13 |
| Dispatch an agent | `$.agent.spawn({ subagentType, prompt, description, model })` | In the types; whether a band press gets the `agentId` back is unknown; live check P13 |
| Self-ticking clocks | A `Client` surface module drawn in `AbovePrompt` | Types name the band as a valid place; kit-confirmed on terminal and desktop; real repaint is live check P11 |
| The agent roster | `$.agent.list()`, `agent.offer` | Already used by the mod for agent numbers |

Limits found:

- **No "stop agent" call.** Handing a task to another agent starts a second one; the first keeps running unless messaged to stop.
- **The mod may not see its own actions.** In the test kit, a `$.session.send` or `$.agent.spawn` fired from a band press skipped every hook of the calling plugin; the type docs say only the calling hook is skipped. Until P13 settles it, the mod records its own messages and dispatches at the press, not in a hook.
- **No band on VS Code or mobile**, as today. The kit still lists `Client` there but draws it empty, so its presence is not a surface test.
- **Team and Enterprise logins:** Claude Code does not run a user-installed mod's `classic.*` or `session.compact` hooks there (per claude-flightdeck's README). This plan uses neither; worth checking the rest of the mod before the hackathon.

## §4 Probes

Added to `docs/plans/probes/flightdeck-engine-probes` (P1–P10 unchanged). Kit run on 2.1.319: 20 pass, 0 fail (`probes/test-output-2.1.319-p11-13.txt`). Live checks: `probes/RUNBOOK-live-cards.md`, about 15 minutes.

| Probe | Question | Kit answer | Live answer | Decides |
|---|---|---|---|---|
| P11 | Does a surface module tick in the band without the band redrawing? | Yes on terminal and desktop; a faulting module reaches `ui.fault` | not run | Self-ticking clocks, or clocks that redraw with the band as today |
| P12 | Do a subagent's steps reach the mod with token usage before it finishes? | Recording works; real subagents not exercised | not run | Live tokens on cards, or tokens only on landing |
| P13 | Is a message delivered mid-run? Does a dispatch from a press return the agent id? Does the mod see its own send and spawn? | Both calls resolve; own hooks skipped; no id returned | not run | Wording of `queued`/`delivered`; where interventions are recorded |

## §5 Shape of the build (proposed, after approval)

Mod only unless noted.

1. **Collect.** A `turn.step` hook adds live context, output tokens, step count and stop reason to each lane. Files touched per lane, set against the architecture's blast radius.
2. **Draw.** Cards in the phase tab (three per row from 110 columns, two at 84–109, stacked two-line cards below 84); swimlanes when they no longer fit; the agent detail; the `live` view; the one-row band's `◐ n flying · n ✗`.
3. **Act.** `message` (an input row, `$.session.send`) and `+ agent` / `hand to another agent` (a small form, `$.agent.spawn`). Each press is recorded on the lane.
4. **Fold.** The `AGENTS` grid at the gate, with the `you` column counting messages and dispatches.
5. **Tick.** Clocks as a surface module, with a `ui.fault` fallback to plain text — only if P11 passes live.
6. **Toolkit (1.16.0, optional).** `adlc-trail.mjs` records interventions in `pipeline-state.json → phases[n]` so they reach the record's `## Trail` and teammates see them. Without it they live in the session only.
7. **Docs with the change:** mod README (new sections for cards, lanes, the live view, messaging, dispatch), CHANGELOG, `docs/install/claude.md` if the minimum Claude Code version moves. Not touched yet, because nothing has shipped.

## §6 Mockup

`docs/plans/flightdeck-live-cards-mockup.html` (also published as the artifact "Flightdeck live cards"). It extends the mockup approved on 2026-10-24.

Checked: no row wider than the terminal at any width from 60 to 160 columns across every scenario, height and interaction state; sending a message, dispatching and handing off work while the animation runs.

Choices in it for the owner to confirm:

1. A card's title sits in its top border and `message · open` in its bottom border, so a card is 6 rows.
2. Only the current tier gets cards; landed tiers fold to one row.
3. Cards switch to lanes above 6 agents from 110 columns, above 4 below that; a click-only `cards · lanes` toggle overrides.
4. At a gate in `open` height the `AGENTS` grid may fold to one row; at `max` it shows in full.
5. A sent message stays `queued` until P13 says when it is delivered.
6. Below 84 columns the header reads `hist` and `set`.
7. Lane colours: blue read, terracotta edit, white shell, grey other; green, amber and red stay for ok, attention and error.

Known sample-data flaws: the gate scenario recommends `approve` despite a failed reviewer and two majors; one row reads "1 findings".

## §7 Open

- Owner's verdict on the mockup, and on D4's reading of "use another agent".
- Live results for P11–P13.
- Sequencing: the 1.15 work is uncommitted on `feat/debrief-in-the-gate`; this goes on a new branch after that commit unless the owner says otherwise.
- Whether to take §5 step 6 (toolkit 1.16.0) with the mod or later.
- An adversarial review of this plan before building, as for 1.15.
