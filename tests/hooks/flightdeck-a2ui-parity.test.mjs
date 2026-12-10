// The flightdeck mod folds A2UI with its own processor (core/extras/claude/mods/adlc-flightdeck/hooks/a2ui.ts `apply`
// — no imports, so Node 24 loads it by stripping its types). This test holds it to `fold()` in scripts/adlc-ui.mjs
// (L-REQ-003-6, REQ-004 REFL-002): on valid messages both give the same surfaces; where they differ, apply is the
// stricter on the four differences named below (and in a2ui.ts's header). Run: node --test tests/hooks/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fold } from '../../scripts/adlc-ui.mjs';
import * as a2 from '../../core/extras/claude/mods/adlc-flightdeck/hooks/a2ui.ts';

const CAT = 'https://example.com/catalog.json';
const create = (surfaceId, components = [{ id: 'root', component: 'Note', text: 'x' }], dataModel) =>
  ({ version: '1.0', createSurface: { surfaceId, catalogId: CAT, components, ...(dataModel === undefined ? {} : { dataModel }) } });
const upd = (surfaceId, components) => ({ version: '1.0', updateComponents: { surfaceId, components } });
const data = (surfaceId, path, value) => ({ version: '1.0', updateDataModel: { surfaceId, path, value } });
const del = (surfaceId) => ({ version: '1.0', deleteSurface: { surfaceId } });

/** What both sides keep of a surface: id, catalog, components by id, data. */
const shape = (s) => JSON.parse(JSON.stringify({ id: s.id, catalogId: s.catalogId, components: s.components instanceof Map ? Object.fromEntries(s.components) : { ...s.components }, data: s.data }));
function cli(msgs) {
  const { surfaces, problems } = fold(msgs);
  return { surfaces: Object.fromEntries(Object.entries(surfaces).map(([k, s]) => [k, shape(s)])), problems };
}
function mod(msgs) {
  let state = a2.emptyState();
  const errors = [];
  for (const m of msgs) {
    const r = a2.apply(state, m);
    if (r.error) { errors.push(r.error); assert.equal(r.state, state, 'a refused message leaves the state as it was'); }
    state = r.state;
  }
  return { surfaces: Object.fromEntries([...state].map(([k, s]) => [k, shape(s)])), errors };
}

const VALID = [
  ['create with components and data', [create('band', [{ id: 'root', component: 'Section', title: 'A' }, { id: 'n', component: 'Note', text: 'x' }], { a: { b: 1 }, list: [1, 2] })]],
  ['updateComponents upserts and adds', [create('band'), upd('band', [{ id: 'root', component: 'Note', text: 'y' }, { id: 'k', component: 'KeyValue', pairs: { a: 1 } }])]],
  ['updateDataModel sets, nests, removes', [create('band', undefined, { a: { b: 1 } }), data('band', '/a/c', 'x'), data('band', '/z/y', 2), data('band', '/a/b', null)]],
  ['updateDataModel replaces and empties the root', [create('band', undefined, { a: 1 }), data('band', '', { b: 2 }), data('band', '/', { c: 3 }), data('band', '', null)]],
  ['pointer escapes', [create('band'), data('band', '/a~1b/~0c', 1)]],
  ['delete, then create again', [create('band'), create('gate:REQ-1'), del('band'), create('band', [{ id: 'root', component: 'Note', text: 'again' }])]],
  ['__proto__ and constructor are ids and keys', [create('band', [{ id: 'root', component: 'Note', text: 'x' }, { id: '__proto__', component: 'Note', text: 'p' }, { id: 'constructor', component: 'Note', text: 'c' }], JSON.parse('{"__proto__":{"x":1}}')), data('band', '/constructor', 2)]],
];

/** Both say no: the CLI with a problem, apply with an error. */
const BOTH_REFUSE = [
  ['bad version', [{ version: '0.9', createSurface: { surfaceId: 'band' } }]],
  ['unknown message', [{ version: '1.0', beginRendering: { surfaceId: 'band' } }]],
  ['no surfaceId', [{ version: '1.0', createSurface: { surfaceId: '' } }]],
  ['create twice', [create('band'), create('band')]],
  ['update before create', [upd('band', [])]],
  ['delete a missing surface', [del('band')]],
  ['components not a list', [create('band'), upd('band', { id: 'x' })]],
  ['a component with no id', [create('band'), upd('band', [{ component: 'Note' }])]],
];

test('flightdeck a2ui.ts apply: the same surfaces as adlc-ui.mjs fold on valid messages', () => {
  for (const [name, msgs] of VALID) {
    const c = cli(msgs);
    const m = mod(msgs);
    assert.deepEqual(c.problems, [], `${name}: the CLI should accept this`);
    assert.deepEqual(m.errors, [], `${name}: apply should accept this`);
    assert.deepEqual(m.surfaces, c.surfaces, `${name}: apply and fold disagree`);
  }
  for (const [name, msgs] of BOTH_REFUSE) {
    assert.ok(cli(msgs).problems.length > 0, `${name}: the CLI should flag this`);
    assert.ok(mod(msgs).errors.length > 0, `${name}: apply should refuse this`);
  }
});

test('flightdeck a2ui.ts apply: stricter than fold on the four known differences', () => {
  const base = [create('band', undefined, { list: ['a', 'b'], keep: 1 })];
  const stricter = (name, msg) => {
    const c = cli([...base, msg]);
    const m = mod([...base, msg]);
    assert.deepEqual(c.problems, [], `${name}: the CLI accepts this today (if it now refuses, strike it from the list in a2ui.ts's header)`);
    assert.equal(m.errors.length, 1, `${name}: apply should refuse this`);
    assert.deepEqual(m.surfaces, mod(base).surfaces, `${name}: apply kept the state`);
    return c.surfaces.band;
  };
  // 1. A repeated id in one message: fold keeps the last; apply refuses the message.
  assert.equal(stricter('repeated id', upd('band', [{ id: 'x', component: 'Note', text: '1' }, { id: 'x', component: 'Note', text: '2' }])).components.x.text, '2');
  // 2. A component with no name: fold takes it; apply refuses.
  assert.deepEqual(stricter('no component name', upd('band', [{ id: 'x', text: 'nameless' }])).components.x, { id: 'x', text: 'nameless' });
  // 3. A root value that is not an object: fold empties the data; apply refuses (CORR-002).
  assert.deepEqual(stricter('root not an object', data('band', '', 5)).data, {});
  // 4. An update into a list: fold turns the list into an object (an adlc-ui.mjs bug, a follow-up); apply keeps it a
  //    list at a whole-number index, and refuses any other step.
  assert.deepEqual(cli([...base, data('band', '/list/1', 'B')]).surfaces.band.data.list, { 1: 'B' });
  assert.deepEqual(mod([...base, data('band', '/list/1', 'B')]).surfaces.band.data.list, ['a', 'B']);
  assert.deepEqual(stricter('a list step that is not an index', data('band', '/list/x', 'B')).data.list, { x: 'B' });
});
