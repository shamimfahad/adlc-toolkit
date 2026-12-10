# Gotchas

Consolidated list of codebase quirks — things that exist for non-obvious reasons and **should not be simplified, removed, or "cleaned up" without understanding why they're there**.

Each entry has a stable `^g##` block anchor. Reference from other vault pages as `[[knowledge/gotchas#^g05|G05]]`.

## How to add an entry

1. Find the highest existing `^g##` anchor and increment.
2. Append a new entry using the shape in `templates/gotcha-template.md`.
3. Link from relevant spec/concept/component pages.
4. Append a line to `hot.md`: `## [DATE] gotcha | G## — title`.

## Distinction from lessons

- **Gotcha:** "this code does X for non-obvious reason Y — don't simplify it." Describes *existing* weirdness.
- **Lesson:** "next time you do X, remember Y." Describes *future* behavior.

Use both. They serve different purposes.

---

## Entries

<!-- Newest entries below this line. Add new ones at the bottom; existing anchors must not be renumbered. -->

## G12 — The adapters-in-sync sensor misreports on a dirty tree ^g12

| Field | Value |
|---|---|
| Discovered | 2026-11-25 |
| REQ | REQ-003 |
| Component | scripts/adlc.mjs build |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `verify.sensors: adapters-in-sync` ends with `git diff --exit-code -- adapters`, so it fails on any earlier uncommitted adapter edits, not only on yours.

**Where:** `.adlc/config.yml:99`; `scripts/adlc.mjs` (build `--out`).

**Why it's surprising:** A failure reads as "your change left adapters stale" when the tree simply holds someone's uncommitted build output.

**Why it exists:** The sensor is designed for a committed branch.

**Don't:** Don't trust it on a dirty tree. Build to `--out=$TMPDIR/before` and `--out=$TMPDIR/after`, then `diff -rq` both against `adapters/`.

**Related:** [[knowledge/gotchas#^g13|G13]]

## G13 — Core doc edits never change adapters/ ^g13

| Field | Value |
|---|---|
| Discovered | 2026-11-25 |
| REQ | REQ-003 |
| Component | scripts/adlc.mjs build |
| Status | confirmed |
| Severity | trivia (good to know) |

**What:** Editing `core/GATE-PROTOCOL.md` or `core/VAULT-LAYOUT.md` leaves `adapters/` byte-identical: adapters carry pointer stubs to the core docs, not copies.

**Where:** `scripts/adlc.mjs:282` (the stub text points at the core file).

**Why it's surprising:** "Edit core, then build" suggests every core edit shows up in `adapters/`; only skill and agent stubs, hooks and mods do.

**Why it exists:** Docs are read from the toolkit path at run time.

**Don't:** Don't write "regenerated copies of the core docs" into a task's acceptance.

**Related:** [[knowledge/gotchas#^g12|G12]]

## G14 — adlc.mjs and adlc-ui.mjs print usage to different streams ^g14

| Field | Value |
|---|---|
| Discovered | 2026-11-25 |
| REQ | REQ-003 |
| Component | scripts/adlc.mjs, scripts/adlc-ui.mjs |
| Status | confirmed |
| Severity | trivia (good to know) |

**What:** `adlc.mjs` with no arguments prints usage to stdout and exits 0. `adlc-ui.mjs` prints it to stderr and exits 2.

**Where:** `scripts/adlc.mjs:793`, `scripts/adlc-ui.mjs:402`.

**Why it's surprising:** Both are "the usage text"; a test that reads one stream passes or fails depending on which layer printed.

**Why it exists:** `adlc-ui.mjs` treats a missing verb as a usage error (exit 2), like `validate`.

**Don't:** Don't assert usage on one stream; read both.

**Related:** —

## G15 — On macOS, tmpdir and git disagree on /var vs /private/var ^g15

| Field | Value |
|---|---|
| Discovered | 2026-11-25 |
| REQ | REQ-003 |
| Component | tests |
| Status | confirmed |
| Severity | careful (check before touching) |

**What:** `os.tmpdir()` paths start `/var/folders/…`, while git (`--git-common-dir`, worktree lists) reports `/private/var/folders/…` for the same folder.

**Where:** `tests/hooks/adlc-ui-aside.test.mjs` (vault(), the worktree test); `scripts/adlc-ui.mjs` (sprintDirs dedupes by real path).

**Why it's surprising:** String-equal path comparisons fail only on macOS.

**Why it exists:** `/var` is a symlink to `/private/var`.

**Don't:** Don't compare raw temp paths with git's; wrap them in `realpathSync(...)` first.

**Related:** [[knowledge/lessons#^L-REQ-003-4|L-REQ-003-4]]

