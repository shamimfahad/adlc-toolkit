# On a model-owned surface, allow-list values, not just component types ^L-REQ-003-2

> **File:** `knowledge/lessons/LESSON-REQ-003-2-restrict-values-not-just-types.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-003-2 |
| Captured | 2026-11-25 |
| REQ | REQ-003 |
| Component | adlc-ui |
| Tags | adlc-ui, a2ui, guardrail, aside |
| Severity | trap |
| Lesson | Do restrict prop values (actions, paths, bindings resolved against the data model) on model-owned UI, because an allowed component can carry any action, including a gate answer. |
| Saw in | `scripts/adlc-ui.mjs` |
| Detectable | test — an aside FileLink with an `adlc_gate_answer` event, or an `@path` bound to `/etc/passwd`, is refused |
| Enforced by | `tests/hooks/adlc-ui-validate.test.mjs` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
