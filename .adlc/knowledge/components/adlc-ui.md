# adlc-ui — the A2UI contract checker

| Field | Value |
|---|---|
| Path | `scripts/adlc-ui.mjs` (reached as `node scripts/adlc.mjs ui …`) |
| Status | built in REQ-003 |
| Tests | `tests/hooks/adlc-ui-{validate,aside,cli}.test.mjs`, `tests/hooks/work-id-parity.test.mjs` |

Checks `core/ui/adlc-catalog.v1.json` and A2UI v1.0 surfaces against it, with no dependencies ([[architecture/adr-004-zero-dep-a2ui-checker|ADR-004]]).

- `ui validate [--catalog <p>] [--surface <file>]` checks the catalog: names, `$ref` targets, coverage, ownership, budgets. With `--surface`, it folds the messages into surfaces and checks components, props, values, children and `root`, plus the aside rules.
- `ui aside --req <id|path>` writes the model's note as `<REQ>/ui/aside.json`: one `createSurface` message, stamped `adlc_gate`. It also appends a line to `ui/asides.jsonl`. It writes only to a live REQ folder at an open gate, never under `/autopilot` or `/sprint`, and refuses everything else, writing nothing.
- `ui stats [--json]` reports aside writes and bytes per REQ and gate, for REQs still on disk.

**Rule sources.** The catalog sets ownership (the `aside:` prefix from `adlc_ownership.model`, and which components the model may use) and the budgets (12 components, 4096 bytes). Three aside rules are fixed in code: the only action allowed is `openFile`; paths must be repo-relative, with no `%`, control or format characters; and a Callout needs a FileLink. The renderer (mod 0.12.0, [[knowledge/components/flightdeck-renderer]]) mirrors them in `hooks/aside.ts`, stricter on paths (no backticks), and `tests/hooks/flightdeck-aside-parity.test.mjs` holds the copies together.

## Touched by

- REQ-003 — created
- REQ-004 — the mod's copy of the aside rules; every built surface checked with `checkSurface` in the hook suite
