# Untrusted ids never key a plain object ^L-REQ-003-7

> **File:** `knowledge/lessons/LESSON-REQ-003-7-prototype-safe-maps.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-003-7 |
| Captured | 2026-11-25 |
| REQ | REQ-003 |
| Component | adlc-ui |
| Tags | adlc-ui, javascript, security |
| Severity | guideline |
| Lesson | Don't key untrusted ids into a plain `{}` or test them with `in`; use `Object.create(null)` or a Map and `Object.hasOwn`, since `__proto__` and `constructor` hit the prototype. |
| Saw in | `scripts/adlc-ui.mjs:183`, `scripts/adlc-ui.mjs:365` |
| Detectable | test — a component id `__proto__` and a child `constructor` are refused |
| Enforced by | `tests/hooks/adlc-ui-validate.test.mjs` |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
