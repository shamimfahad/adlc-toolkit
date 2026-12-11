# A2UI catalog check (probe-only)

Validates `core/ui/adlc-catalog.v1.json` against the A2UI v1.0 catalog meta-schema with ajv (draft 2020-12), mirroring the A2UI repo's own runner (`specification/v1_0/test/run_tests.py`): structure, UAX #31 names, allowed `$ref` targets, `anyComponent`/`anyFunction` coverage, plus sample messages against `agent_to_renderer.json`. ajv lives here only; the toolkit and the mod gain no dependency.

```sh
npm install --cache "$TMPDIR/npm-cache"
git clone --depth 1 https://github.com/a2ui-project/a2ui.git spec   # checked at a23b19c4 (2026-11-25)
node validate.mjs --spec spec --catalog ../../../../core/ui/adlc-catalog.v1.json --messages samples.jsonl
node validate.mjs --spec spec --catalog spec/catalogs/basic/v1/catalog.json                       # control: PASS
node validate.mjs --spec spec --catalog spec/conformance/test_data/catalogs/component_metadata_invalid_key_catalog_v1_0.json --expect-fail   # control: FAIL as expected
```

- `samples.jsonl`: a band, a gate and an aside surface, written the way plan v1.17 §2 proposes.
- `samples-hostile.jsonl`: a model aside that holds a `Band` and a fake `GateOption`, and a Callout with no FileLink. **It passes A2UI validation**: A2UI cannot enforce the ownership rules; only our writer and our mapper can. Each line is an `updateComponents` with no `createSurface`, so to feed one to `ui validate` or `ui aside`, put the aside's `createSurface` message (as in `samples.jsonl`) before it; on its own it folds into no surface.
- `dualwrite-proto.mjs`: what a hook event costs if it also writes the band surface (plan §5 dual-write), with or without ajv validation.
