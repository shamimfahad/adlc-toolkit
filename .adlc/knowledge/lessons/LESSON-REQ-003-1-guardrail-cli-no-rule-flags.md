# A guardrail CLI the model runs takes no rule-choosing flags ^L-REQ-003-1

> **File:** `knowledge/lessons/LESSON-REQ-003-1-guardrail-cli-no-rule-flags.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-003-1 |
| Captured | 2026-11-25 |
| REQ | REQ-003 |
| Component | adlc-ui |
| Tags | adlc-ui, guardrail, cli, aside |
| Severity | trap |
| Lesson | Don't give a command the model runs any flag that picks its own rules, limits or target root; confine targets by real path and take identity from the resolved folder, refusing on mismatch. |
| Saw in | `scripts/adlc-ui.mjs:672`, `scripts/adlc-ui.mjs:496` |
| Detectable | test — `aside --catalog` is a usage error; `--req` outside the vault, `_ARCHIVE`, or a mismatched alias are refused |
| Enforced by | `tests/hooks/adlc-ui-aside.test.mjs` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
