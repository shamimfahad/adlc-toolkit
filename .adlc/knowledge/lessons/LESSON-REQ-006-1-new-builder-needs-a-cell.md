# A new surface builder needs a parity cell in the same change ^L-REQ-006-1

> **File:** `knowledge/lessons/LESSON-REQ-006-1-new-builder-needs-a-cell.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-REQ-006-1 |
| Captured | 2026-12-30 |
| REQ | REQ-006 |
| Component | flightdeck goldens |
| Tags | flightdeck, a2ui, catalog, goldens, tests |
| Severity | guideline |
| Lesson | When you add a surface builder, or a data-shape branch to one, add a parity cell that reaches it in the same change: the catalog check (L-REQ-004-2) only sees the surfaces the golden cells and notes build, so a new builder passes unchecked. |
| Saw in | `core/extras/claude/mods/adlc-flightdeck/hooks/surfaces.ts` (`buildIdleBandRow`), `tests/parity.test.tsx` (`band-idle-120`) |
| Detectable | partly — a test could compare the exported `build*` functions against the cells that call them |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
