# The story, gate by gate

The per-gate reference for `/debrief` (`$TOOLKIT_PATH/core/skills/debrief.md`). A story is written for one gate, named by `--gate <phase>`; **read only that gate's `## <gate>` section** — what the story may read there, and what each label holds there. Everything that holds at every gate — the voice, the head line, the eight labels, the structured-block rule, the reader rule, the ask, the `autonomy.summary` dial — is in `debrief.md`, not here.

Each section's *Read* list is complete for its gate: it already includes what the gates before it read. Read nothing else. A file the story needs that is not on its list goes in your reply as `Packet-gap: <file> — <why>`, so this file gets fixed. Every gate also has `trail reader`'s line (debrief step 1) and the time now (UTC) for the head line.

A label this section does not name holds what `debrief.md` says for every gate: `IN ONE BREATH` is one or two sentences whose first stands alone, and `WHY` is the problem today and the behaviour after, from `requirement.md`. *SAY IT TO YOUR LEAD* is left out at every gate, label and all, when `config.yml.autonomy.summary` is `false` (debrief step 4). A label with nothing to say at this gate says so in one sentence (`Nothing is built yet; the tasks bring their own tests.`) — the label stays.

## spec

**Read**

- `requirement.md` — *Problem*, *Goal*, *Behaviour*, *Non-goals*, the acceptance criteria, *Open questions*;
- the step-4 checklist `/spec` just walked — what it ticked and what it flagged;
- `pipeline-state.json` — the trail (`phases`).

**Git:** none — no branch exists yet, so the head line ends after `<why>` (no `written … at …`).

**What each label holds** — the story of what you are about to build:

- *IN ONE BREATH*: the ask in one sentence.
- *WHAT CHANGED*: the scope, then the table `AC · what · how we'll know`, one row per acceptance criterion.
- *HOW*: the approach if the spec names one, else "decided at architect" and the open decisions.
- *WHAT WAS CHECKED*: what `/spec` validated (the step-4 checklist) and what it flagged.
- *WHAT TO WATCH*: the non-goals and the risks.
- *SAY IT TO YOUR LEAD*: what you are about to build.
- *QUESTIONS YOU MAY GET*: why this, why now, what it does not do.

## architect

**Read**

- `requirement.md` — *Problem*, *Goal*, *Behaviour*, *Non-goals*, the acceptance criteria, *Open questions*;
- `pipeline-state.json` — the trail (`phases`);
- `architecture.md` — the field table (Related ADRs), *Summary*, *Blast radius*, *Approach*, *Task DAG*, *Risks*, *Open questions*;
- `tasks/TASK-*.md` — each task's *Goal* line only;
- the ADRs this REQ drafted or cites;
- `architecture-adversary.md`'s verdict lines, if the full pass ran.

**Git:** `rev-parse --short HEAD`, for the head line.

**What each label holds** — the plan:

- *WHAT CHANGED*: two or three sentences on where the change lives, then **one Mermaid fence of the component change** (five nodes or fewer), then the blast radius (the files this change will touch) as `◆` rows — every one planned.
- *HOW*: the order of the work in a sentence with the task rail (`T1,T2 → T3 → T4,T5`), the decisions and their ADRs, then the table `T · what · files · tier`.
- *WHAT WAS CHECKED*: the step-6 checklist and the stress-test, and what the tasks will test.

**Example**

````
DEBRIEF · REQ-014-payment-retries · gate: architect · for: lead · reader: warm — since your approve at spec, 2026-11-09 09:40Z · written 2026-11-09T10:12Z at 4c1e9a2
IN ONE BREATH
Payment calls that fail on a network blip will retry three times with backoff instead of failing checkout. I've planned it as one retry policy in the gateway, built in five tasks.
WHY
Today a single timeout from the card provider fails the whole checkout, and support sees about forty of those a week (requirement.md). After this ships, a blip costs the customer a second of waiting, and only a real decline reaches them as an error (requirement.md).
WHAT CHANGED
Nothing is built yet; this is the plan. The change stays inside the payments module: a new retry policy wraps the gateway's call to the provider, and the controller keeps calling the gateway as it does today (architecture.md). I'm also changing the README's timeouts section, because what it says will stop being true (architecture.md).
```mermaid
flowchart LR
  C[PaymentsController] --> G[Gateway]
  G --> R[RetryPolicy]
  R --> P[card provider]
  R --> K[IdempotencyKeys]
```
◆ src/api/payments/RetryPolicy.cs — new: three attempts with backoff — the one place the retry rule lives
◆ src/api/payments/Gateway.cs — wraps the provider call in the policy — callers do not change
◆ src/api/payments/IdempotencyKeys.cs — new: one key per payment attempt — a retry never charges twice
◆ src/api/Startup.cs — registers the policy — wiring only
◆ README.md — the timeouts section — it describes today's behaviour
HOW
I'll build it in five tasks over three stages, T1,T2 → T3 → T4,T5, so the policy and the key store go in side by side before the gateway uses them (architecture.md). The one real decision is retrying in a policy object rather than in middleware; I wrote it up as ADR-007, and accepting it is part of this gate (ADR-007).
| T | what | files | tier |
|---|---|---|---|
| T1 | retry policy with backoff | RetryPolicy.cs | 0 |
| T2 | idempotency key per attempt | IdempotencyKeys.cs | 0 |
| T3 | gateway wraps the call | Gateway.cs | 1 |
| T4 | register the policy | Startup.cs | 2 |
| T5 | timeouts section | README.md | 2 |
WHAT WAS CHECKED
Every acceptance criterion has a task, the task graph has no cycles, and the plan follows the payments conventions (architecture.md). I ran the full stress-test because the change touches payments; it found a double-charge path on retry, and T2's key store is the fix (architecture-adversary.md). Each task will bring its own tests, and the implement gate re-runs the whole suite (architecture.md).
WHAT TO WATCH
The retry cap will live in config, not code, so someone could raise it without a review (architecture.md). If the provider ever treats a retried request as a new one, the idempotency key is the only thing between a customer and a double charge (ADR-007).
SAY IT TO YOUR LEAD
"I'm about to make payment calls retry with backoff, so a network blip stops failing checkout. It's one policy in the gateway, five tasks, and a key on every attempt so a retry can't charge twice. The call I need from you is ADR-007: a policy object, not middleware."
QUESTIONS YOU MAY GET
Q Why a policy object and not middleware? → Middleware would retry every call, refunds included, and a refund must never repeat (ADR-007).
Q What stops a retry from charging twice? → Every attempt carries the same idempotency key, and the provider drops a repeat (architecture.md).
Q How long can a customer wait? → Three attempts with backoff take about seven seconds before checkout shows today's error (architecture.md).
````

## implement

**Read**

- `requirement.md` — *Problem*, *Goal*, *Behaviour*, *Non-goals*, the acceptance criteria, *Open questions*;
- `pipeline-state.json` — the trail (`phases`) and `taskStatus`;
- `architecture.md` — the field table (Related ADRs), *Summary*, *Blast radius*, *Approach*, *Task DAG*, *Risks*, *Open questions*;
- `tasks/TASK-*.md` — each task's *Goal* line only;
- the ADRs this REQ drafted or cites;
- `architecture-adversary.md`'s verdict lines, if the full pass ran;
- `commits-draft.md`;
- `verify-output.md` (`/implement` step 5 writes it).

**Git** (reads only): `git -C <workPath> diff --numstat <baseBranch>..HEAD`, plus `git -C <workPath> diff --numstat HEAD` and `ls-files --others --exclude-standard` for work not yet committed; `rev-parse --short HEAD`; for a warm reader, the baseline's `log --since=<at> --name-only --format=`.

**What each label holds** — what was built:

- *WHAT CHANGED*: a short paragraph on how the build went against the plan, then the deviations table `planned → built · decided at` (the task where it was decided). No files rows: the cockpit's interactive FILES grid on this page is the file list.
- *HOW*: what was built in which order, and how many implementer agents flew.
- *WHAT WAS CHECKED*: the `verify:` results, each pointed at its line (`verify-output.md:9`).

## review

**Read**

- everything the implement gate reads (the list above);
- `verification.md` — **up to and including the "Findings at a glance" section**, then stop; the findings' detail below it is not read. Never `review-log.md`.

**Git** (reads only): as at implement.

**What each label holds** — what the reviewers found:

- *WHAT WAS CHECKED*: a paragraph on what each reviewer looked for, and the acceptance-criteria status. No findings table: the cockpit's FINDINGS grid on this page is the list, and its ids are what `fix <ids>` takes.
- *WHAT TO WATCH*: the findings accepted or deferred, by id, and why.
- *WHAT CHANGED*, *HOW*: as at implement, brought up to date by the fix rounds.

## ship

**Read**

- everything the review gate reads (the implement list, plus `verification.md` up to "Findings at a glance");
- the record's `## Design as built`, if `/wrapup` step 3b wrote it.

**Git** (reads only): as at implement.

**What each label holds** — the full story, pitched by the reader rule:

- *WHAT CHANGED*: a paragraph on what was built against the plan, then every changed file as a `◆` / `◇` row.
- *HOW*: the order the work went in and the decisions that held.
- *WHAT WAS CHECKED*: tests, findings and acceptance, often as one small table.
- *SAY IT TO YOUR LEAD* and *WHAT TO WATCH* also go into the record's `## Story` (`/wrapup` 7c step 2), and the first into the PR draft's `### Summary`, so write them to stand alone.

**Example**

````
DEBRIEF · REQ-014-payment-retries · gate: ship · for: lead · reader: cold — viewed 2/7 at review · written 2026-11-10T16:05Z at 9b31f07
IN ONE BREATH
Payment calls now retry three times with backoff, so a network blip no longer fails checkout. Open RetryPolicy.cs first; everything else hangs off it.
WHY
Before this, a single timeout from the card provider failed the whole checkout, about forty times a week (requirement.md). Now a blip costs the customer a second, and only a real decline reaches them as an error (requirement.md).
WHAT CHANGED
I built what the plan said, with two changes. The key store moved into the gateway's folder, because payments already keeps its stores there (TASK-002). I also touched one file the plan didn't name, a fake provider the retry tests needed (TASK-004).
◆ src/api/payments/RetryPolicy.cs:12 — the retry rule — three attempts with backoff
◆ src/api/payments/Gateway.cs:48 — wraps the provider call — callers did not change
◆ src/api/payments/gateway/IdempotencyKeys.cs — one key per attempt — a retry never charges twice
◆ src/api/Startup.cs:31 — registers the policy — wiring only
◆ README.md — the timeouts section — now says what a blip does
◇ tests/helpers/FakeProvider.cs — a provider that fails on demand — the retry tests need it (unplanned)
HOW
Five implementer agents built the five tasks in three stages: the policy and the key store side by side, then the gateway, then the wiring and the docs (architecture.md). ADR-007 was accepted at the architect gate, so retries live in a policy object and a refund is never retried (ADR-007).
WHAT WAS CHECKED
The whole test suite passed, with eight new tests on the retry paths (verify-output.md:9). Four reviewers looked for logic errors, code quality, layering and repeats of past mistakes; they found three things, and I fixed two and kept one on purpose (verification.md). Every acceptance criterion is met (verification.md).
| check | result | where |
|---|---|---|
| tests | 412/412, 8 new | verify-output.md:9 |
| findings | 3 — 2 fixed, m1 accepted | verification.md |
| acceptance | 5/5 met | verification.md |
WHAT TO WATCH
The retry cap lives in config, so it can be raised without a code review; I left a comment beside it saying why it is three (appsettings.json:22). I accepted m1, the second copy of the backoff helper, because it goes away with the queue rewrite (verification.md).
SAY IT TO YOUR LEAD
"I made payment calls retry with backoff, so a network blip no longer fails checkout. It's one policy in the gateway, and every attempt carries a key, so a retry can't charge twice. The tests and four reviewers passed it; the one thing to watch is that the retry cap sits in config."
QUESTIONS YOU MAY GET
Q Why not retry in middleware? → It would retry refunds too, and a refund must never repeat (ADR-007).
Q What stops a retry from charging twice? → Every attempt carries the same idempotency key, and the provider drops a repeat (src/api/payments/gateway/IdempotencyKeys.cs).
Q What if the provider is down for a minute? → Three attempts take about seven seconds, then checkout shows the same error as before (src/api/payments/RetryPolicy.cs:12).
````
