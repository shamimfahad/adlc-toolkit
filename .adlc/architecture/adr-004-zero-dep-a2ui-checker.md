# ADR-004 — A hand-written A2UI checker; ajv only as a conformance probe ^ADR-004

| Field | Value |
|---|---|
| Status | accepted |
| Decided | 2026-11-25 (accepted at REQ-003's architect gate) |
| Author | Shamim Fahad |
| Supersedes | (none) |
| Superseded by | (none) |
| Based on | REQ-003 · `docs/plans/plan-v1.17-a2ui.md` (Probe results, review M4) · `docs/plans/probes/a2ui-catalog-check/` |

## Context

The flightdeck's UI contract is an A2UI v1.0 catalog (`core/ui/adlc-catalog.v1.json`). Something must check catalogs and surfaces against it: the model's aside before it is written, and later the renderer. A2UI's schemas are JSON Schema 2020-12 with `unevaluatedProperties`, `oneOf` and cross-file `$ref`, which only a real validator such as ajv handles faithfully.

The toolkit has no `package.json`; every script and hook imports only `node:` builtins, and installs copy files rather than run `npm`. The probe measured ajv at +47 ms per call, 42 ms of it compiling the catalog. It also showed that A2UI itself cannot express our ownership rules: a model aside holding a fake approve button is valid A2UI.

## Considered options

### Option 1 — ajv in the toolkit

Add `package.json` with ajv, validate every surface against the official schemas. **Pros:** exact conformance. **Cons:** first npm dependency for a zero-install toolkit; +47 ms per call; still needs our own code for ownership, budget and the FileLink rule.

### Option 2 — vendor ajv

Copy ajv's bundle into `scripts/`. **Pros:** no `npm install`. **Cons:** a large third-party file to keep current; same cost per call; same need for our own rules.

### Option 3 — a hand-written checker over our 19 components, ajv as a probe

`scripts/adlc-ui.mjs` checks what our catalog declares: component names, declared props, required props, value shapes from each prop's schema (const, enum, type, pattern, the `common_types` refs we use), child references, `root`, ownership, budget, FileLink. It rejects anything it does not know. ajv stays in `docs/plans/probes/a2ui-catalog-check` as the conformance check, run by hand on the catalog and on written snapshots. **Pros:** zero dependencies; fast; one place for A2UI's and our rules; strict by default. **Cons:** can drift from A2UI on corners we don't model (dynamic value shapes, function args).

## Decision

**We chose Option 3.** Our rules are the ones A2UI can't check, so we need our own code either way. It is not a full A2UI validator: function `args` and values nested inside `DynamicValue` are not checked. That drift risk is what the probe covers, run whenever the catalog changes. Keeping the toolkit dependency-free outweighs exact conformance at write time.

## Consequences

| Consequence | Type |
|---|---|
| `adlc-ui.mjs` must be updated when the catalog gains a component or prop shape | new work |
| Conformance is checked by hand (probe), not on every write | trade-off |
| The aside snapshot is a plain `createSurface` message, so the probe can validate it directly | follow-up |
| If a renderer needs dynamic-value validation, revisit (ajv in the renderer, not the CLI) | follow-up |

## Open questions

- [ ] Should the conformance probe run in CI once the toolkit has CI?

## Related

- Components: [[knowledge/components/adlc-ui]]
- ADRs: [[architecture/adr-001-tiered-vault-loading]]
