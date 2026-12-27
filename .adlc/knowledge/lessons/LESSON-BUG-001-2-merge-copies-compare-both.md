# Two copies of one work item: compare both, never let one win on its own flag ^L-BUG-001-2

> **File:** `knowledge/lessons/LESSON-BUG-001-2-merge-copies-compare-both.md` — write side only; `knowledge/lessons.md` is generated from this table.

| Field | Value |
|---|---|
| ID | LESSON-BUG-001-2 |
| Captured | 2026-12-27 |
| REQ | BUG-001 |
| Component | flightdeck |
| Tags | flightdeck, worktree, merge, state |
| Severity | trap |
| Lesson | When two copies of the same work item can exist (main checkout and worktree), pick by comparing both sides' state and age; a rule that lets one side win on its own 'active' or 'shipped' flag brings back old gates and hides running work. |
| Saw in | `wins` in `withWorktrees`, `core/extras/claude/mods/adlc-flightdeck/hooks/register.tsx` |
| Detectable | no |
| Enforced by | — |
| Supersedes | — |

---

## Grown on demand — fill only when the lesson recurs
