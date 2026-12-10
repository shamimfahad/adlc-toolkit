# Live checks for P11–P13 (band Client, per-agent usage, talking to agents)

Three probes the test kit can only half answer: it doesn't paint, it doesn't run real subagents, and in the kit a plugin's own `$.agent.spawn` and `$.session.send` skip that plugin's hooks, which contradicts the type docs. The kit run is in `test-output-2.1.319-p11-13.txt`. This sheet covers the live part.

Everything runs **on your Mac, from the repo root**:

```sh
cd ~/code/adlc-toolkit
```

## 0. Re-run the suite (2 min)

```sh
claude --version
claude plugin validate docs/plans/probes/flightdeck-engine-probes
claude plugin test docs/plans/probes/flightdeck-engine-probes 2>&1 | tee docs/plans/probes/test-output-$(claude --version | cut -d' ' -f1).txt | grep -E 'P1[123] VERDICT|pass$|fail$'
```

- Expect `Validation passed with warnings`, then `20 pass`, `0 fail`.
- Compare the P11–P13 verdicts with `test-output-2.1.319-p11-13.txt`. A difference is a finding: note it in the table at the bottom.

## 1. Start the session

```sh
env -u CLAUDE_CODE_PLUGIN_DIRS claude --plugin-dir docs/plans/probes/flightdeck-engine-probes
```

Use a terminal of about 120 × 40, not fullscreen. `/probe readout` opens a pane with every atom, including the full `p13Log`, of which the band shows only the last 8 lines. To press a band button, click it, or focus the band (ctrl+x tab) and press its letter. P1 found that a digit typed into an empty prompt presses band buttons, so these use letters only.

## 2. P11: a ticking Client in the band (5 min)

1. Type `/probe p11`.
   - Expect one row: `p11 tick N (module calls M)`, `band renders R`, `terminal: Client in table yes`, `faults 0`.
2. Don't type anything. Watch the band for 10 seconds.
   - Record: does `tick` go up about once a second? Does `band renders` stay at the same number?
3. Send `say hi` and watch the band while Claude answers.
   - Record: does `band renders` go up, which is expected because the band's `isWorking` changes? Does `tick` keep counting, or reset to 0?
4. Type `/probe p11-fault`. Within about 3 seconds the module throws.
   - Expect: `no Client (faulted here)` and `faults 1 · last terminal/<phase>: p11 tick module threw on purpose at tick …`.
   - Record the phase and reason. (The kit gave `render`.)
5. Optional: if you use the band in the Claude desktop app, repeat steps 1–4 there. Expect `desktop: …` in the row.

## 3. P12: per-agent token rows from `turn.step` (3 min)

1. Type `/probe p12`.
   - Expect: `p12 loops 0 · waiting for a model request`.
2. Paste this prompt. It makes a model-spawned subagent run about 30–60 seconds using read-only tools only:

   ```
   Use the Agent tool to start ONE general-purpose subagent and wait for it. Its task: "Read README.md, then read each file in docs/plans/probes/ one at a time with a separate Read call, writing one sentence about each file before reading the next. Finish with the word done." When it finishes, tell me its last word.
   ```

3. While the subagent runs, watch the band.
   - Expect a `main · …` row and a row keyed by the subagent's id: `<agentId> · steps N · in … out … cr … cw … (stop-chunk) · first step … · completes 0`.
   - Record: does the agent row appear while it is still running? Do `steps` and the token figures change after each step? Which `first step` label does it show: `after-spawn-resolved`, `before-spawn-resolved` or `no-spawn-seen`?
4. When the subagent ends:
   - Expect `completes 1 (usage before end: yes)` on its row.
   - Record what you see.

## 4. P13: message a running agent, dispatch one (8 min)

**A. Message a running subagent**

1. Type `/probe p13`.
   - Expect: `p13 target none yet · main idle` and the buttons `m Message latest agent` and `d Dispatch papaya agent`.
2. Paste the P12 prompt again. Wait until the band reads `p13 target <agentId>`; a `spawn resolved <id> …` line appears with it.
3. While the subagent is still running, press `m`.
   - Record the `m: …` line: `m: resolved {"isDelivered":true}`, `isDelivered:false` with a reason, or `rejected`.
   - Record whether a `session.send to=… origin=plugin:flightdeck-engine-probes … (seen)` line appears. In the kit it did not; the type docs say it should.
   - Record whether a `session.receive for=<agentId> … steps N, completes 0` line appears, and when. While the agent is still running (`completes 0`, with steps continuing afterwards), delivery is mid-run. Only after it ends (`completes 1`), delivery happens when the agent idles.
4. When the subagent ends, read its final answer in the transcript, or the `complete <id> … answer=…` line in `/probe readout`.
   - Record: does the answer mention **pineapple**? Did it carry on with the file reads after that?
5. Optional: press `m` again now that the agent has finished. The type docs say a finished subagent "is resumed from its transcript with the message". Record whether it runs again.

**B. Dispatch from the band**

6. Mid-turn: paste the P12 prompt again, and while main is working (the band reads `main working`), press `d`.
   - Record the `d: …` line: `d: agentId <id> model <m>`, `d: deny …`, or `d: rejected …`. In the kit it was `d: agentId undefined model inherit`.
   - Record whether a `spawn resolved <id> (general-purpose, "probe p13")` line appears. In the kit, the plugin's own `agent.spawn` hook did not see its own dispatch.
   - Record whether a `complete <id> (dispatched by d) … answer="papaya"` line appears.
7. Idle: when main is idle (`main idle`), press `d` again. Record the same three things.

When done: `/probe off`, then exit.

---

## Results

| Check | What you saw | Claude Code version |
|---|---|---|
| P11 tick advances while idle, ~1/s | | |
| P11 `band renders` stays still while idle | | |
| P11 tick during a turn: keeps counting or resets | | |
| P11-fault: phase / reason shown | | |
| P11 desktop (optional) | | |
| P12 subagent row appears while it runs | | |
| P12 tokens change per step before the end | | |
| P12 first step label | | |
| P12 `usage before end` at completion | | |
| P13 `m` result line | | |
| P13 `session.send … (seen)` from own `m`? | | |
| P13 `session.receive` timing: mid-run or after end | | |
| P13 answer mentions pineapple? continued after? | | |
| P13 `m` after the agent ended resumes it? (optional) | | |
| P13 `d` mid-turn: result / `spawn resolved` seen / papaya answer | | |
| P13 `d` idle: result / `spawn resolved` seen / papaya answer | | |

## What the type docs predict (index.d.ts, 2.1.318 types)

- **P11:** `AbovePrompt` is raised on terminal and desktop only (line 11060). Both tables carry `Client` (3979–4018). `surface.every` runs "on the surface's frame clock" (1616–1619), so the band shouldn't need to redraw.
- **P12:** every hook but the one that called `$.agent.spawn` sees a subagent's steps (14706–14713). The stop chunk carries `usage` (14825–14829). A spawn "resolves once the subagent started" (248–249), so a first step may come before or after it resolves.
- **P13:** `isDelivered` means "queued … never read" (12552–12553). `session.receive` fires for the receiver "inside its turn" (12301–12303). `$.agent.spawn` "runs every hook but the calling one" (3313), and a plugin's own send is one "its other hooks still see" (12537–12538). The kit disagreed with the last two.
