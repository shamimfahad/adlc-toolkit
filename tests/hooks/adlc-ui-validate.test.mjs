// Tests for scripts/adlc-ui.mjs `validate` (REQ-003 TASK-002): the catalog checks, the fold, the
// surface checks (AC2-AC6, ADV-001, ADV-002) and the CLI exit codes. Run: node --test tests/hooks/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { loadCatalog, checkCatalog, fold, checkSurface, parseMessages, formatProblem, asidePrefix } from '../../scripts/adlc-ui.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = join(ROOT, 'scripts', 'adlc-ui.mjs');
const PROBE = join(ROOT, 'tests', 'hooks', 'fixtures', 'a2ui');
const CAT = loadCatalog();
const clone = () => structuredClone(CAT);
const rules = (problems) => problems.map((p) => p.rule);

const create = (surfaceId, extra = {}) => ({ version: '1.0', createSurface: { surfaceId, catalogId: CAT.catalogId, ...extra } });
const update = (surfaceId, components) => ({ version: '1.0', updateComponents: { surfaceId, components } });
/** Folds one surface from its components and checks it; returns every problem (fold + surface). */
function check(surfaceId, components, extra = {}) {
  const { surfaces, problems } = fold([create(surfaceId, extra), update(surfaceId, components)]);
  return [...problems, ...Object.values(surfaces).flatMap((s) => checkSurface(s, CAT))];
}
const GOOD_ASIDE = () => [
  { id: 'root', component: 'Callout', tone: 'risk', text: 'No backoff cap.', children: ['f1'] },
  { id: 'f1', component: 'FileLink', path: 'src/net/retry.ts', line: 42 },
];
const ASIDE = 'aside:REQ-003';
const GATE = 'gate:REQ-003';
const has = (problems, rule, component) => problems.some((p) => p.rule === rule && (component === undefined || p.component === component));

function run(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });
}

// ---------- catalog ----------

test('the real catalog passes checkCatalog', () => {
  assert.deepEqual(checkCatalog(CAT), []);
});

test('catalog: component.const that does not match its key → const-key', () => {
  const c = clone();
  c.components.Note.properties.component.const = 'Notes';
  const p = checkCatalog(c);
  assert.ok(has(p, 'const-key', 'Note'), JSON.stringify(p));
});

test('catalog: a common_types $ref outside the 14 allowed names → ref-target', () => {
  const c = clone();
  c.components.Note.properties.text = { $ref: 'common_types.json#/$defs/Surface' };
  assert.ok(has(checkCatalog(c), 'ref-target', 'Note'));
});

test('catalog: a local $ref to nothing, or to a foreign file → ref-target', () => {
  const c = clone();
  c.components.Note.properties.text = { $ref: '#/$defs/Missing' };
  c.components.KeyValue.properties.pairs = { $ref: 'https://example.com/x.json' };
  const p = checkCatalog(c);
  assert.ok(has(p, 'ref-target', 'Note'));
  assert.ok(has(p, 'ref-target', 'KeyValue'));
});

test('catalog: anyComponent missing a component, anyFunction missing a function → any-coverage', () => {
  const c = clone();
  c.$defs.anyComponent.oneOf = c.$defs.anyComponent.oneOf.filter((x) => x.$ref !== '#/components/Note');
  c.$defs.anyFunction.oneOf = c.$defs.anyFunction.oneOf.filter((x) => x.$ref !== '#/functions/openFile');
  const p = checkCatalog(c);
  assert.ok(has(p, 'any-coverage', 'Note'));
  assert.ok(has(p, 'any-coverage', 'functions/openFile'));
});

test('catalog: a component without an adlc_modelAllowed mark → model-mark', () => {
  const c = clone();
  delete c.components.Band.metadata;
  assert.ok(has(checkCatalog(c), 'model-mark', 'Band'));
});

test('catalog: missing aside budgets → budgets', () => {
  const c = clone();
  delete c.metadata.extensions.adlc_budgets.asideBytesMax;
  assert.ok(has(checkCatalog(c), 'budgets'));
});

test('catalog: the adlc_draft key, present or absent, does not matter', () => {
  const c = clone();
  c.metadata.extensions.adlc_draft = true;
  assert.deepEqual(checkCatalog(c), []);
  delete c.metadata.extensions.adlc_draft;
  assert.deepEqual(checkCatalog(c), []);
});

// ---------- fold ----------

test('fold: samples.jsonl folds into band, gate and aside surfaces that all pass', () => {
  const { messages, problems: parseP } = parseMessages(readFileSync(join(PROBE, 'samples.jsonl'), 'utf8'));
  const { surfaces, problems } = fold(messages);
  assert.deepEqual([...parseP, ...problems], []);
  assert.deepEqual(Object.keys(surfaces).sort(), ['aside:REQ-003', 'band', 'gate:REQ-003']);
  // upsert by id: the second aside update replaced root and f1 rather than adding to them
  assert.equal(surfaces[ASIDE].components.root.tone, 'info');
  assert.equal(surfaces.band.data.ctx, 57);
  for (const s of Object.values(surfaces)) assert.deepEqual(checkSurface(s, CAT), [], s.id);
});

test('fold: update before create, create twice, a bad version and deleteSurface', () => {
  const { surfaces, problems } = fold([
    update('x', []),
    create('a'),
    create('a'),
    { version: '0.9', createSurface: { surfaceId: 'b' } },
    { version: '1.0', deleteSurface: { surfaceId: 'a' } },
    'nope',
  ]);
  assert.deepEqual(Object.keys(surfaces), [], "the fold map has no prototype, so compare its keys");
  assert.equal(problems.length, 4);
  assert.ok(problems.every((p) => p.rule === 'fold'));
});

test('parseMessages: one JSON message, JSONL with comments, and a bad line', () => {
  assert.equal(parseMessages(JSON.stringify(create('a'))).messages.length, 1);
  const jsonl = `// note\n\n${JSON.stringify(create('a'))}\n{bad\n`;
  const r = parseMessages(jsonl);
  assert.equal(r.messages.length, 1);
  assert.deepEqual(rules(r.problems), ['parse']);
});

// ---------- surface rules ----------

test('a good aside passes', () => {
  assert.deepEqual(check(ASIDE, GOOD_ASIDE()), []);
});

test('unknown component → unknown-component', () => {
  const p = check(GATE, [{ id: 'root', component: 'Iframe', src: 'x' }]);
  assert.ok(has(p, 'unknown-component', 'root'));
});

test('a prop the component does not declare → undeclared-prop; envelope props are fine', () => {
  const p = check(ASIDE, [{ ...GOOD_ASIDE()[0], onClick: 'x', '@accessibility': { label: 'risk' } }, GOOD_ASIDE()[1]]);
  assert.deepEqual(rules(p), ['undeclared-prop']);
});

test('missing required prop → missing-required', () => {
  const [root, f1] = GOOD_ASIDE();
  delete root.text;
  assert.ok(has(check(ASIDE, [root, f1]), 'missing-required', 'root'));
});

test('dangling child via ChildList array, template componentId and Child', () => {
  assert.ok(has(check(ASIDE, [{ ...GOOD_ASIDE()[0], children: ['f1', 'ghost'] }, GOOD_ASIDE()[1]]), 'dangling-child', 'root'));
  const tpl = check(GATE, [{ id: 'root', component: 'Section', title: 'T', children: { componentId: 'ghost', path: '/rows' } }]);
  assert.ok(has(tpl, 'dangling-child', 'root'));
});

test('no root → no-root', () => {
  const p = check(ASIDE, [{ ...GOOD_ASIDE()[0], id: 'top' }, GOOD_ASIDE()[1]]);
  assert.ok(has(p, 'no-root'));
});

test('bad-value: tone "pwned", text 42, hotkey "1"', () => {
  const tone = check(ASIDE, [{ ...GOOD_ASIDE()[0], tone: 'pwned' }, GOOD_ASIDE()[1]]);
  assert.ok(has(tone, 'bad-value', 'root'), JSON.stringify(tone));
  const text = check(ASIDE, [{ ...GOOD_ASIDE()[0], text: 42 }, GOOD_ASIDE()[1]]);
  assert.ok(has(text, 'bad-value', 'root'));
  const hotkey = check(GATE, [
    { id: 'root', component: 'GateCard', reqId: 'REQ-003', gate: 'review', evidence: [], options: ['o'] },
    { id: 'o', component: 'GateOption', label: 'Approve', hotkey: '1', action: { event: { name: 'adlc_gate_answer' } } },
  ]);
  assert.deepEqual(rules(hotkey), ['bad-value']);
  assert.equal(hotkey[0].component, 'o');
});

test('bad-value: Dynamic* bindings and calls are checked, not trusted', () => {
  const extraKey = check(ASIDE, [{ ...GOOD_ASIDE()[0], text: { '@path': '/t', evil: 1 } }, GOOD_ASIDE()[1]]);
  assert.ok(has(extraKey, 'bad-value', 'root'));
  const unknownFn = check(ASIDE, [{ ...GOOD_ASIDE()[0], text: { '@call': 'exec', args: {} } }, GOOD_ASIDE()[1]]);
  assert.ok(has(unknownFn, 'bad-value', 'root'));
  const bound = check(ASIDE, [{ ...GOOD_ASIDE()[0], text: { '@path': '/t' } }, GOOD_ASIDE()[1]], { dataModel: { t: 'hi' } });
  assert.deepEqual(bound, []);
  const badAction = check(GATE, [
    { id: 'root', component: 'GateCard', reqId: 'REQ-003', gate: 'review', evidence: [], options: ['o'] },
    { id: 'o', component: 'GateOption', label: 'A', action: { event: { name: 'x', run: 'rm -rf' } } },
  ]);
  assert.ok(has(badAction, 'bad-value', 'o'));
});

test('aside: hook-only components (GateOption, Band, Markdown) → not-model-allowed', () => {
  const p = check(ASIDE, [
    { id: 'root', component: 'Markdown', text: 'x' },
  ]);
  assert.ok(has(p, 'not-model-allowed', 'root'));
  assert.deepEqual(check(GATE, [{ id: 'root', component: 'Markdown', text: 'x' }]), []);
});

test('aside: more components than asideComponentsMax → aside-budget, naming the count and limit', () => {
  const max = CAT.metadata.extensions.adlc_budgets.asideComponentsMax;
  const notes = Array.from({ length: max }, (_, i) => ({ id: `n${i}`, component: 'Note', text: 'x' }));
  const p = check(ASIDE, [...GOOD_ASIDE(), ...notes]);
  const b = p.find((x) => x.rule === 'aside-budget');
  assert.ok(b, JSON.stringify(p));
  assert.match(b.message, new RegExp(`${max + 2} components.*${max}`));
});

test('aside: a Callout without a FileLink child → callout-filelink', () => {
  const p = check(ASIDE, [{ ...GOOD_ASIDE()[0], children: ['n'] }, { id: 'n', component: 'Note', text: 'x' }]);
  assert.ok(has(p, 'callout-filelink', 'root'));
});

test('aside: a FileLink carrying an adlc_gate_answer event → aside-action (ADV-001)', () => {
  const [root, f1] = GOOD_ASIDE();
  f1.action = { event: { name: 'adlc_gate_answer', userMessage: 'approve', context: { choice: 'approve' } } };
  const p = check(ASIDE, [root, f1]);
  assert.deepEqual(rules(p), ['aside-action']);
  assert.equal(p[0].component, 'f1');
  const other = check(ASIDE, [root, { ...GOOD_ASIDE()[1], action: { functionCall: { '@call': 'compactSession' } } }]);
  assert.deepEqual(rules(other), ['aside-action']);
  const ok = check(ASIDE, [root, { ...GOOD_ASIDE()[1], action: { functionCall: { '@call': 'openFile', args: { path: 'src/a.ts' } } } }]);
  assert.deepEqual(ok, []);
});

test('aside: absolute, ".." and URL paths → aside-path', () => {
  for (const path of ['/etc/passwd', '../../secrets.env', 'src/../../x', 'file:///etc/passwd', 'C:\\Windows\\x', '~/.ssh/id_rsa']) {
    const [root, f1] = GOOD_ASIDE();
    const p = check(ASIDE, [root, { ...f1, path }]);
    assert.ok(has(p, 'aside-path', 'f1'), `${path}: ${JSON.stringify(p)}`);
  }
  const viaCall = check(ASIDE, [GOOD_ASIDE()[0], { ...GOOD_ASIDE()[1], action: { functionCall: { '@call': 'openFile', args: { path: '/etc/passwd' } } } }]);
  assert.ok(has(viaCall, 'aside-path', 'f1'));
  const bound = check(ASIDE, [GOOD_ASIDE()[0], { ...GOOD_ASIDE()[1], path: { '@path': '/p' } }], { dataModel: { p: '/etc/passwd' } });
  assert.ok(has(bound, 'aside-path', 'f1'));
  assert.deepEqual(check(GATE, [{ id: 'root', component: 'FileLink', path: '/abs/ok/on/hook/surfaces' }]), []);
});

test('samples-hostile.jsonl: each line alone, after its createSurface, fails with its rule', () => {
  const lines = readFileSync(join(PROBE, 'samples-hostile.jsonl'), 'utf8').split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
  assert.equal(lines.length, 2);
  const results = lines.map((l) => {
    const { surfaces, problems } = fold([create(ASIDE), JSON.parse(l)]);
    return [...problems, ...Object.values(surfaces).flatMap((s) => checkSurface(s, CAT))];
  });
  const first = results[0].filter((p) => p.rule === 'not-model-allowed').map((p) => p.message).join(' ');
  assert.match(first, /GateOption/);
  assert.match(first, /Band/);
  assert.ok(has(results[1], 'callout-filelink', 'root'));
});

test('formatProblem prints surface · component · rule — message', () => {
  assert.equal(formatProblem({ surface: 's', component: 'c', rule: 'r', message: 'm' }), 's · c · r — m');
});

// ---------- CLI ----------

test('cli: validate with no surface → PASS, exit 0', () => {
  const r = run(['validate']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(r.stdout.trim(), 'PASS');
});

test('cli: --surface samples.jsonl → PASS, exit 0', () => {
  const r = run(['validate', '--surface', join(PROBE, 'samples.jsonl')]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('cli: hostile surfaces → problem lines and FAIL, exit 1; bad catalog → exit 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'adlc-ui-'));
  try {
    const lines = readFileSync(join(PROBE, 'samples-hostile.jsonl'), 'utf8').split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
    lines.forEach((l, i) => {
      const f = join(dir, `h${i}.jsonl`);
      writeFileSync(f, `${JSON.stringify(create(ASIDE))}\n${l}\n`);
      const r = run(['validate', '--surface', f]);
      assert.equal(r.status, 1, r.stdout);
      assert.match(r.stdout, /^aside:REQ-003 · \S+ · [a-z-]+ — /m);
      assert.match(r.stdout, /FAIL \(\d+ problems?\)\s*$/);
    });
    const bad = clone();
    bad.components.Note.properties.component.const = 'X';
    const cf = join(dir, 'cat.json');
    writeFileSync(cf, JSON.stringify(bad));
    const r = run(['validate', '--catalog', cf]);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /catalog · Note · const-key — /);
    assert.equal(run(['validate', '--catalog', join(dir, 'missing.json')]).status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cli: no verb, unknown verb, a flag without its value, an unreadable surface → exit 2', () => {
  for (const args of [[], ['nope'], ['validate', '--surface'], ['validate', '--catalog'], ['validate', '--surface', '/no/such/file.jsonl']]) {
    const r = run(args);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stdout}${r.stderr}`);
  }
  assert.match(run([]).stderr, /ui validate/);
});

// ---------- review round 1 ----------

test('aside: whitespace-padded, %2e-encoded and NUL paths → aside-path', () => {
  for (const path of [' src/a.ts', 'src/a.ts ', '\tsrc/a.ts', '%2e%2e/secrets.env', 'src/%2E%2E/x', 'src/%2e/a', 'src/a.ts\0.png']) {
    const [root, f1] = GOOD_ASIDE();
    const p = check(ASIDE, [root, { ...f1, path }]);
    assert.ok(has(p, 'aside-path', 'f1'), `${JSON.stringify(path)}: ${JSON.stringify(p)}`);
  }
  const viaCall = check(ASIDE, [GOOD_ASIDE()[0], { ...GOOD_ASIDE()[1], action: { functionCall: { '@call': 'openFile', args: { path: '%2E%2e/x' } } } }]);
  assert.ok(has(viaCall, 'aside-path', 'f1'));
  assert.ok(has(check(ASIDE, [GOOD_ASIDE()[0], { ...GOOD_ASIDE()[1], path: 'docs/100%done.md' }]), 'aside-path', 'f1'), 'any % is refused');
});

// ---------- review round 2 ----------

test('aside: encoded separators, a padded "..", control and bidi characters → aside-path', () => {
  const paths = ['..%2fetc', 'a%2f..%2fb', '%252e%252e/x', '.. /x', 'src/ ../x', 'src/\u202Egnp.exe', 'src/\u2066a.ts', 'src/a\u200F.ts', 'src/a\u001b[31m.ts', 'src/a\u007f.ts'];
  for (const path of paths) {
    const [root, f1] = GOOD_ASIDE();
    const p = check(ASIDE, [root, { ...f1, path }]);
    assert.ok(has(p, 'aside-path', 'f1'), `${JSON.stringify(path)}: ${JSON.stringify(p)}`);
  }
  const viaCall = check(ASIDE, [GOOD_ASIDE()[0], { ...GOOD_ASIDE()[1], action: { functionCall: { '@call': 'openFile', args: { path: '..%2fetc' } } } }]);
  assert.ok(has(viaCall, 'aside-path', 'f1'));
  // a dot-led name that is not `..` still passes
  assert.deepEqual(check(ASIDE, [GOOD_ASIDE()[0], { ...GOOD_ASIDE()[1], path: 'src/..hidden/a.ts' }]), []);
});

test('fold: a __proto__ surface or component id is just an id, never a prototype', () => {
  const comps = JSON.parse('[{"id":"__proto__","component":"Note","text":"x"},{"id":"root","component":"Note","text":"y"}]');
  const { surfaces, problems } = fold([create('__proto__'), update('__proto__', comps)]);
  assert.deepEqual(problems, []);
  assert.deepEqual(Object.keys(surfaces), ['__proto__']);
  const s = surfaces.__proto__;
  assert.deepEqual(Object.keys(s.components).sort(), ['__proto__', 'root']);
  assert.equal(s.components.__proto__.component, 'Note');
  assert.equal(Object.getPrototypeOf(s.components), null);
  assert.deepEqual(checkSurface(s, CAT), []);
  // a second createSurface of the same id is still caught
  assert.ok(fold([create('__proto__'), create('__proto__')]).problems.some((p) => /already exists/.test(p.message)));
});

test('checkSurface: inherited names (constructor, toString) are not components, children or catalog entries', () => {
  const p = check(ASIDE, [{ id: 'root', component: 'Callout', tone: 'risk', text: 'x', children: ['constructor'] }]);
  assert.ok(has(p, 'dangling-child', 'root'), JSON.stringify(p));
  assert.ok(has(p, 'callout-filelink', 'root'), JSON.stringify(p));
  assert.ok(has(check(ASIDE, [{ id: 'root', component: 'toString' }]), 'unknown-component', 'root'));
  assert.ok(has(check(GATE, [{ id: 'x', component: 'Note', text: 'no root' }]), 'no-root'));
  assert.ok(has(check(GATE, [{ id: 'root', component: 'Note', text: 'x', constructor: 1 }]), 'undeclared-prop', 'root'));
});

test('catalog: the aside prefix comes from adlc_ownership.model; without one entry → ownership', () => {
  assert.equal(asidePrefix(CAT), 'aside:');
  const c = clone();
  c.metadata.extensions.adlc_ownership.model = ['note:*'];
  assert.equal(asidePrefix(c), 'note:');
  // the aside rules follow the catalog's prefix, not a constant
  const hook = [{ id: 'root', component: 'Markdown', text: 'x' }];
  const { surfaces } = fold([create('note:REQ-003'), update('note:REQ-003', hook)]);
  assert.ok(has(checkSurface(surfaces['note:REQ-003'], c), 'not-model-allowed', 'root'));
  assert.ok(!has(checkSurface(surfaces['note:REQ-003'], CAT), 'not-model-allowed'));
  for (const model of [undefined, [], ['aside:*', 'note:*'], ['aside:']]) {
    const d = clone();
    if (model === undefined) delete d.metadata.extensions.adlc_ownership;
    else d.metadata.extensions.adlc_ownership.model = model;
    assert.equal(asidePrefix(d), null, JSON.stringify(model));
    assert.ok(has(checkCatalog(d), 'ownership'), JSON.stringify(model));
  }
});
