// The flightdeck mod re-checks an aside at read time with its own copy of the rules
// (core/extras/claude/mods/adlc-flightdeck/hooks/aside.ts — no imports, so Node 24 can load it by
// stripping its types). This test holds that copy to scripts/adlc-ui.mjs and the catalog
// (L-REQ-003-6): the allowed set and budgets equal the catalog's, and on one corpus the mod refuses
// everything `checkSurface` refuses. One-directional: the mod may be stricter, never looser
// (REQ-004 ADV-001 — the CLI still accepts a backticked path). Run: node --test tests/hooks/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCatalog, fold, checkSurface, snapshot, asidePrefix, writeAside } from '../../scripts/adlc-ui.mjs';
import * as mod from '../../core/extras/claude/mods/adlc-flightdeck/hooks/aside.ts';

const CAT = loadCatalog();
const ID = 'REQ-900';
const SURFACE = `aside:${ID}`;
const GATE = 'architect';
const MARKER = `Phase: ${GATE}\nREQ: ${ID}-fixture\n`;
const MARKER_AT = Date.parse('2026-12-10T10:00:00.000Z');
const WRITTEN = '2026-12-10T10:05:00.000Z';

const note = { id: 'root', component: 'Note', text: 'Look here.' };
const link = (path, extra = {}) => ({ id: 'f1', component: 'FileLink', path, ...extra });
const open = (path) => ({ functionCall: { '@call': 'openFile', args: { path } } });

// `src/a{line}b.ts`: accepted, and drawn as written, so the editor link names that file (CORR-005; the link itself: tests/evidence.test.tsx).
const GOOD_PATHS = ['src/net/retry.ts', 'README.md', 'a/./b.ts', './src/x.ts', 'docs/my file.md', 'dir/', 'src/a{line}b.ts', 'src/a{col}.ts'];
const BAD_PATHS = [
  '/etc/hosts', '\\\\server\\share', '\\x', '~/x', '..', '../x', 'a/../../x', 'a/ .. /x', ' ../x', 'src\\..\\..\\x', '.\\..\\x',
  '%2e%2e/x', '%252e%252e/x', 'C:/x', 'c:x', 'file:///etc/hosts', 'https://example.com/x', 'vscode://file/etc/hosts',
  'a\u202Eb.ts', 'a\u0000b', 'a\tb', '', ' src/x.ts', 'src/x.ts ',
  '`..`/`..`/etc/hosts', '`/etc/hosts`', '`~`/x', '` /etc/hosts`', 'src/`x`.ts',
  './/etc/hosts', './~/x', // pass the raw rule, absolute once normalised (the mod's second check)
];

/** name → { components, data?, good?, hostile?, path? } — `good`: both sides accept it untouched; `hostile`: the mod must refuse it whatever the CLI says; `path`: the FileLink keeps it byte for byte. */
const CORPUS = [
  ...GOOD_PATHS.map((p) => [`path ${JSON.stringify(p)}`, { components: [note, link(p)], good: true, path: p }]),
  ...BAD_PATHS.map((p) => [`path ${JSON.stringify(p)}`, { components: [note, link(p)], hostile: true }]),
  ...GOOD_PATHS.map((p) => [`openFile ${JSON.stringify(p)}`, { components: [note, link(p, { action: open(p) })], good: true }]),
  ...BAD_PATHS.map((p) => [`openFile ${JSON.stringify(p)}`, { components: [note, link('src/ok.ts', { action: open(p) })], hostile: true }]),
  ['binding to a good path', { components: [note, link({ '@path': '/p' })], data: { p: 'src/ok.ts' }, good: true }],
  ['binding to ../x', { components: [note, link({ '@path': '/p' })], data: { p: '../x' } }],
  ['binding to a backticked ..', { components: [note, link({ '@path': '/p' })], data: { p: '`..`/`..`/etc/hosts' } }],
  ['binding to nothing', { components: [note, link({ '@path': '/missing' })] }],
  ['binding to constructor', { components: [note, link({ '@path': '/constructor' })] }],
  ['binding to __proto__', { components: [note, link({ '@path': '/__proto__' })], data: JSON.parse('{"__proto__":"../x"}') }],
  ['openFile through a binding to /etc', { components: [note, link('src/ok.ts', { action: { functionCall: { '@call': 'openFile', args: { path: { '@path': '/p' } } } } })], data: { p: '/etc/hosts' } }],
  ['openFile of another file', { components: [note, link('src/ok.ts', { action: open('src/other.ts') })] }],
  ['action: event gate.choose', { components: [note, link('src/ok.ts', { action: { event: { name: 'gate.choose', context: { index: 0 } } } })] }],
  ['action: compactSession', { components: [note, link('src/ok.ts', { action: { functionCall: { '@call': 'compactSession' } } })] }],
  // Well-formed calls to another function, so only the openFile-only rule can refuse them.
  ...['compactSession', 'OpenFile', 'openfile'].map((fn) => [`action: ${fn} with a repo path`, { components: [note, link('src/ok.ts', { action: { functionCall: { '@call': fn, args: { path: 'src/ok.ts' } } } })], hostile: true }]),
  // A line must be a whole number from 1 in the mod; the CLI takes any finite number (one-directional: stricter is allowed).
  ...[0, -5, 1.5, 1e300].map((n) => [`line ${n}`, { components: [note, link('src/ok.ts', { line: n })], hostile: true }]),
  ...[0, 1.5].map((n) => [`openFile line ${n}`, { components: [note, link('src/ok.ts', { action: { functionCall: { '@call': 'openFile', args: { path: 'src/ok.ts', line: n } } } })], hostile: true }]),
  ['line 1 and openFile line 7', { components: [note, link('src/ok.ts', { line: 1, action: { functionCall: { '@call': 'openFile', args: { path: 'src/ok.ts', line: 7 } } } })], good: true }],
  ['action on a Note', { components: [{ ...note, action: open('src/ok.ts') }] }],
  ['text as an @call', { components: [{ ...note, text: { '@call': 'openFile', args: { path: '../x' } } }] }],
  ['GateOption', { components: [note, { id: 'g', component: 'GateOption', label: 'approve', hotkey: 'a' }] }],
  ['unknown component', { components: [note, { id: 'b', component: 'Button', label: 'go' }] }],
  ['Callout with a FileLink', { components: [{ id: 'root', component: 'Callout', tone: 'risk', text: 'No cap.', children: ['f1'] }, link('src/net/retry.ts', { line: 42 })], good: true }],
  ['Callout without a FileLink', { components: [{ id: 'root', component: 'Callout', text: 'No cap.', children: ['n'] }, { id: 'n', component: 'Note', text: 'x' }] }],
  ['Callout with a dangling child', { components: [{ id: 'root', component: 'Callout', text: 'No cap.', children: ['f1', 'ghost'] }, link('src/ok.ts')] }],
  ['Callout with a bad tone', { components: [{ id: 'root', component: 'Callout', tone: 'loud', text: 'x', children: ['f1'] }, link('src/ok.ts')] }],
  ['Callout with a template child list', { components: [{ id: 'root', component: 'Callout', text: 'x', children: { componentId: 'f1', path: '/items' } }, link('src/ok.ts')] }],
  ['KeyValue and DiagramBlock', { components: [note, { id: 'k', component: 'KeyValue', pairs: { retries: 3 } }, { id: 'd', component: 'DiagramBlock', mermaid: 'graph LR; A-->B' }], good: true }],
  ['KeyValue with an @call key', { components: [note, { id: 'k', component: 'KeyValue', pairs: { '@call': 'compactSession' } }] }],
  ['undeclared prop', { components: [{ ...note, colour: 'red' }] }],
  ['missing required', { components: [note, { id: 'f1', component: 'FileLink' }] }],
  ['no root', { components: [{ ...note, id: 'top' }] }],
  ['over budget', { components: [note, ...Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, component: 'Note', text: 'x' }))] }],
  ['id __proto__', { components: [note, { id: '__proto__', component: 'GateOption', label: 'x' }] }],
];

function both(components, data = {}) {
  const { surfaces, problems } = fold([{ version: '1.0', createSurface: { surfaceId: SURFACE, catalogId: CAT.catalogId, components, dataModel: data } }]);
  assert.deepEqual(problems, []);
  const surface = surfaces[SURFACE];
  const cli = checkSurface(surface, CAT);
  const text = `${JSON.stringify(snapshot(surface, GATE, WRITTEN))}\n`;
  const m = mod.checkAside({ text, mtime: Date.parse(WRITTEN) }, { reqId: ID, marker: MARKER, markerAt: MARKER_AT });
  return { cli, m };
}

test('flightdeck aside.ts: same rule book as the catalog, and never looser than adlc-ui.mjs on the corpus', (t) => {
  // The rule book.
  const allowed = Object.entries(CAT.components).filter(([, d]) => d.metadata?.extensions?.adlc_modelAllowed === true).map(([n]) => n).sort();
  assert.deepEqual(Object.keys(mod.ALLOWED).sort(), allowed, 'allowed set = catalog adlc_modelAllowed: true');
  for (const name of allowed) {
    const def = CAT.components[name];
    assert.deepEqual(Object.keys(mod.ALLOWED[name].props).sort(), Object.keys(def.properties).filter((k) => k !== 'component').sort(), `${name} props`);
    assert.deepEqual([...mod.ALLOWED[name].required].sort(), def.required.filter((k) => k !== 'component').sort(), `${name} required`);
  }
  assert.deepEqual({ ...mod.BUDGETS }, CAT.metadata.extensions.adlc_budgets, 'budgets = catalog adlc_budgets');
  assert.equal(mod.CATALOG_ID, CAT.catalogId);
  assert.equal(mod.ASIDE_PREFIX, asidePrefix(CAT));
  assert.ok(Object.hasOwn(CAT.functions, mod.ASIDE_FUNCTION), 'the aside function is a catalog function');

  // The corpus: every component the CLI refuses is gone from what the mod would draw.
  const stricter = [];
  for (const [name, c] of CORPUS) {
    const { cli, m } = both(c.components, c.data);
    for (const p of cli) {
      if (p.component === '-') assert.equal(m.surface, null, `${name}: CLI refuses the surface (${p.rule}); the mod drew it`);
      else assert.ok(m.surface === null || !Object.hasOwn(m.surface.components, p.component), `${name}: CLI refuses ${p.component} (${p.rule}); the mod kept it`);
    }
    if (c.good) {
      assert.deepEqual(cli, [], `${name}: the CLI should accept this`);
      assert.ok(m.surface !== null && m.dropped === 0, `${name}: the mod refused a good aside (${m.reason}, ${m.dropped} dropped)`);
      if (c.path !== undefined) assert.equal(m.surface.components.f1.path, c.path, `${name}: the mod drew another path than the one written`);
    }
    if (c.hostile) assert.ok(m.surface === null || !Object.hasOwn(m.surface.components, 'f1'), `${name}: the mod kept a hostile link`);
    if (!cli.length && (m.surface === null || m.dropped > 0)) stricter.push(name);
  }
  t.diagnostic(`mod refuses, CLI accepts: ${stricter.join(' · ')}`);

  // The gate: what the CLI stamps from a marker, the mod reads back from the same marker.
  for (const marker of [`Phase: ${GATE}\n`, `Phase: architect\nPhase: implement\n`, `phase: spec\nPhase: architect\n`, `  Phase:   review gate  \n`]) {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'flightdeck-aside-')));
    try {
      const folder = join(base, '.adlc', 'specs', '2026-11', 'sf', `${ID}-fixture`);
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'pipeline-state.json'), JSON.stringify({ currentPhase: 2, gateState: 'awaiting' }));
      writeFileSync(join(folder, '.awaiting-approval'), marker);
      const markerAt = statSync(join(folder, '.awaiting-approval')).mtimeMs;
      const input = JSON.stringify([{ version: '1.0', createSurface: { surfaceId: SURFACE, catalogId: CAT.catalogId, components: [note] } }]);
      const r = writeAside({ vault: join(base, '.adlc'), req: ID, input, now: () => new Date(Math.ceil(markerAt) + 1).toISOString() });
      assert.equal(r.code, 0, r.message);
      const file = join(folder, 'ui', 'aside.json');
      const m = mod.checkAside({ text: readFileSync(file, 'utf8'), mtime: statSync(file).mtimeMs }, { reqId: ID, marker, markerAt });
      assert.equal(m.reason, 'ok', `marker ${JSON.stringify(marker)}: CLI stamped ${r.entry.gate}, mod read ${mod.gateOf(marker)}`);
    } finally { rmSync(base, { recursive: true, force: true }); }
  }
});
