#!/usr/bin/env node
/**
 * ADLC A2UI checker — the catalog is the rule book, this script enforces it.
 *
 *   node scripts/adlc.mjs ui validate [--catalog <path>] [--surface <file>]
 *   node scripts/adlc.mjs ui aside --req <id|path> [--vault <dir>]  < messages
 *   node scripts/adlc.mjs ui stats [--json] [--vault <dir>]
 *
 * (also runnable directly: node scripts/adlc-ui.mjs validate …)
 *
 * `validate` with no --surface checks the catalog itself. With --surface it reads one A2UI
 * message or a JSONL file (blank and `//` lines skipped), folds the messages into surfaces and
 * checks the catalog plus every folded surface. Prints PASS, or one line per problem —
 * `<surface> · <component id> · <rule> — <sentence>` — then `FAIL (n problems)`.
 * Exit 0 pass, 1 problems, 2 usage error.
 *
 * `aside` reads A2UI messages on stdin, folds them into the one surface `aside:<REQ id>`, checks
 * it, and — only at an open, attended gate — writes it to <REQ_PATH>/ui/aside.json as one
 * createSurface message (metadata.extensions.adlc_gate = the marker's Phase:), then appends one
 * line to ui/asides.jsonl. Any refusal: one plain sentence, exit 1, nothing written. It never
 * writes pipeline-state.json. `stats` counts asides.jsonl per live REQ and gate.
 *
 * Ownership and budgets come from the catalog; three aside rules are fixed in code. Read from
 * core/ui/adlc-catalog.v1.json: components, props, required, adlc_modelAllowed, functions,
 * adlc_budgets, and the aside surface prefix (adlc_ownership.model, e.g. "aside:*"). Fixed here:
 * the one function an aside may call (openFile), the Callout-needs-a-FileLink pair, and the
 * repo-relative path rule. A2UI's own constants live here too: the 14 common_types names a
 * catalog may reference, and the shapes of the ones the catalog uses. `aside` always checks
 * against the shipped catalog — it takes no --catalog, so a caller cannot swap the rule book.
 * No dependencies: node: built-ins only. The CLI runs only when this is the main module, so
 * the tests import the pure functions without spawning.
 */
import { readFileSync, realpathSync, readdirSync, statSync, existsSync, mkdirSync, writeFileSync, renameSync, appendFileSync, rmSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_CATALOG = join(HERE, '..', 'core', 'ui', 'adlc-catalog.v1.json');

const COMMON = 'common_types.json#/$defs/';
/** A2UI v1.0's allowed external $ref targets (its run_tests.py list; spec AC2). */
export const ALLOWED_COMMON = new Set([
  'ComponentId', 'Child', 'ChildList', 'DynamicString', 'DynamicNumber', 'DynamicBoolean',
  'DynamicStringList', 'DynamicValue', 'AccessibilityAttributes', 'CheckRule', 'Checkable',
  'Action', 'DataBinding', 'FunctionCall',
]);
/** A2UI ComponentCommon: props every component carries beside its own. */
const ENVELOPE_PROPS = new Set(['id', '@catalogId', '@accessibility', '@metadata']);
/** Schema keywords whose values are data, not schemas, when collecting $refs. */
const NON_SCHEMA_KEYS = new Set(['metadata', 'examples', 'const', 'default', 'enum', 'description']);
/** Fixed in code (not in the catalog): the one function an aside may call (ADV-001) — opening a file is all a note needs to do. */
const ASIDE_FUNCTION = 'openFile';
/** Fixed in code: an aside Callout must carry a FileLink child (GATE-PROTOCOL invariant 8). */
const ASIDE_EVIDENCE = { container: 'Callout', child: 'FileLink' };

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const problem = (surface, component, rule, message) => ({ surface, component, rule, message });
export const formatProblem = (p) => `${p.surface} · ${p.component} · ${p.rule} — ${p.message}`;
const show = (v) => { const s = JSON.stringify(v); return s === undefined ? String(v) : s.length > 60 ? `${s.slice(0, 57)}...` : s; };
const extensionsOf = (node) => (isObj(node?.metadata?.extensions) ? node.metadata.extensions : {});
const has = (obj, key) => obj !== null && typeof obj === 'object' && Object.hasOwn(obj, key);

/**
 * The aside surface prefix, from the catalog's model-owned surfaces (adlc_ownership.model): the one
 * `<prefix>*` entry, e.g. "aside:*" → "aside:". Null when the catalog names none, or more than one.
 */
export function asidePrefix(cat) {
  const model = extensionsOf(cat).adlc_ownership?.model;
  const wild = (Array.isArray(model) ? model : []).filter((m) => typeof m === 'string' && m.length > 1 && m.endsWith('*'));
  return wild.length === 1 ? wild[0].slice(0, -1) : null;
}

// ---------- catalog ----------

/** Reads and parses the catalog. Throws with a plain message when it is missing or not JSON. */
export function loadCatalog(path = DEFAULT_CATALOG) {
  let text;
  try { text = readFileSync(path, 'utf8'); } catch (e) { throw new Error(`cannot read the catalog at ${path} (${e.code ?? e.message})`); }
  try { return JSON.parse(text); } catch (e) { throw new Error(`the catalog at ${path} is not JSON (${e.message})`); }
}

function collectRefs(node, out) {
  if (Array.isArray(node)) { for (const n of node) collectRefs(n, out); return out; }
  if (!isObj(node)) return out;
  if (typeof node.$ref === 'string') out.push(node.$ref);
  if (isObj(node.properties)) for (const v of Object.values(node.properties)) collectRefs(v, out);
  for (const [k, v] of Object.entries(node)) if (k !== 'properties' && !NON_SCHEMA_KEYS.has(k) && typeof v === 'object') collectRefs(v, out);
  return out;
}

/** Problems with the catalog itself: const = key, $ref targets, anyComponent/anyFunction coverage, model marks, budgets. */
export function checkCatalog(cat) {
  const out = [];
  const add = (component, rule, message) => out.push(problem('catalog', component, rule, message));
  if (!isObj(cat)) { add('-', 'catalog-shape', 'the catalog is not a JSON object'); return out; }
  const comps = isObj(cat.components) ? cat.components : {};
  const funcs = isObj(cat.functions) ? cat.functions : {};
  const defs = isObj(cat.$defs) ? cat.$defs : {};
  if (!Object.keys(comps).length) add('-', 'catalog-shape', 'the catalog declares no components');

  for (const [name, def] of Object.entries(comps)) {
    const c = def?.properties?.component?.const;
    if (c !== name) add(name, 'const-key', `component.const is ${show(c)}, but the key is "${name}"`);
    if (typeof extensionsOf(def).adlc_modelAllowed !== 'boolean') add(name, 'model-mark', 'has no metadata.extensions.adlc_modelAllowed true/false mark');
  }

  const sections = [['components', comps], ['functions', funcs], ['$defs', defs]];
  for (const [sec, obj] of sections) {
    for (const [name, def] of Object.entries(obj)) {
      for (const ref of collectRefs(def, [])) {
        const bad = refProblem(ref, comps, funcs, defs);
        if (bad) add(sec === 'components' ? name : `${sec}/${name}`, 'ref-target', bad);
      }
    }
  }

  const listed = (d) => new Set((Array.isArray(d?.oneOf) ? d.oneOf : []).map((x) => x?.$ref));
  const anyC = listed(defs.anyComponent);
  const anyF = listed(defs.anyFunction);
  for (const n of Object.keys(comps)) if (!anyC.has(`#/components/${n}`)) add(n, 'any-coverage', `$defs.anyComponent does not list ${n}`);
  for (const n of Object.keys(funcs)) if (!anyF.has(`#/functions/${n}`)) add(`functions/${n}`, 'any-coverage', `$defs.anyFunction does not list ${n}`);

  if (asidePrefix(cat) === null) add('-', 'ownership', 'metadata.extensions.adlc_ownership.model must list exactly one model surface pattern ending in "*" (e.g. "aside:*")');
  const b = extensionsOf(cat).adlc_budgets;
  for (const k of ['asideComponentsMax', 'asideBytesMax']) {
    if (!Number.isInteger(b?.[k]) || b[k] <= 0) add('-', 'budgets', `metadata.extensions.adlc_budgets.${k} is not a positive whole number`);
  }
  return out;
}

function refProblem(ref, comps, funcs, defs) {
  if (ref.startsWith('#/components/')) return has(comps, ref.slice(13)) ? null : `$ref ${ref} names no component`;
  if (ref.startsWith('#/functions/')) return has(funcs, ref.slice(12)) ? null : `$ref ${ref} names no function`;
  if (ref.startsWith('#/$defs/')) {
    const t = ref.slice(8);
    if (t === 'anyComponent' || t === 'anyFunction') return `$ref ${ref} may not point at the union itself`;
    return has(defs, t) ? null : `$ref ${ref} names no $defs entry`;
  }
  if (ref.startsWith(COMMON)) return ALLOWED_COMMON.has(ref.slice(COMMON.length)) ? null : `$ref ${ref} is not one of A2UI's allowed common types`;
  return `$ref ${ref} is outside the allowed list`;
}

// ---------- fold ----------

/** Own-property write that is safe for a `__proto__` key (it stays data, never a prototype). */
const put = (obj, key, value) => Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
const pointer = (path) => (path === '' || path === '/' ? [] : path.replace(/^\//, '').split('/').map((p) => p.replace(/~1/g, '/').replace(/~0/g, '~')));

export function getPath(data, path) {
  let cur = data;
  for (const key of pointer(path)) {
    if (!has(cur, key)) return undefined;
    cur = cur[key];
  }
  return cur;
}

function setPath(data, path, value) {
  const keys = pointer(path);
  if (keys.length === 0) return isObj(value) ? { ...value } : {};
  const root = { ...data };
  let cur = root;
  keys.forEach((key, i) => {
    if (i === keys.length - 1) {
      if (value === null) delete cur[key];
      else put(cur, key, value);
      return;
    }
    const copy = has(cur, key) && isObj(cur[key]) ? { ...cur[key] } : {};
    put(cur, key, copy);
    cur = copy;
  });
  return root;
}

/**
 * Folds A2UI v1.0 messages into surfaces: createSurface, updateComponents (upsert by id),
 * updateDataModel, deleteSurface. A port of the probe's apply() (flightdeck-engine-probes
 * hooks/a2ui.ts); a bad message becomes a problem, never an exception.
 * Returns { surfaces: { [id]: { id, catalogId, components: { [id]: comp }, data } }, problems }.
 * Both maps have no prototype, so an id like `__proto__` or `constructor` is just an id.
 */
export function fold(messages) {
  const surfaces = Object.create(null);
  const problems = [];
  const bad = (surface, message) => problems.push(problem(surface ?? '-', '-', 'fold', message));
  (messages ?? []).forEach((m, i) => {
    const at = `message ${i + 1}`;
    if (!isObj(m)) return bad(null, `${at} is not a JSON object`);
    if (m.version !== '1.0') return bad(null, `${at} has version ${show(m.version)}, expected "1.0"`);
    const kind = ['createSurface', 'updateComponents', 'updateDataModel', 'deleteSurface'].find((k) => isObj(m[k]));
    if (!kind) return bad(null, `${at} is not createSurface, updateComponents, updateDataModel or deleteSurface`);
    const body = m[kind];
    if (typeof body.surfaceId !== 'string' || !body.surfaceId) return bad(null, `${at} (${kind}) has no surfaceId`);
    const id = body.surfaceId;
    const takeComponents = (list, into) => {
      if (list === undefined) return;
      if (!Array.isArray(list)) return bad(id, `${at} (${kind}): components is not a list`);
      for (const c of list) {
        if (!isObj(c) || typeof c.id !== 'string' || !c.id) { bad(id, `${at} (${kind}): a component has no string id`); continue; }
        into[c.id] = c;
      }
    };
    if (kind === 'createSurface') {
      if (has(surfaces, id)) return bad(id, `${at}: createSurface for a surface that already exists (delete it first)`);
      const components = Object.create(null);
      takeComponents(body.components, components);
      surfaces[id] = { id, catalogId: typeof body.catalogId === 'string' ? body.catalogId : null, components, data: isObj(body.dataModel) ? body.dataModel : {} };
      return;
    }
    const s = has(surfaces, id) ? surfaces[id] : undefined;
    if (!s) return bad(id, `${at}: ${kind} before createSurface`);
    if (kind === 'updateComponents') {
      const components = Object.assign(Object.create(null), s.components);
      takeComponents(body.components, components);
      surfaces[id] = { ...s, components };
    } else if (kind === 'updateDataModel') {
      surfaces[id] = { ...s, data: setPath(s.data, typeof body.path === 'string' ? body.path : '/', body.value) };
    } else {
      delete surfaces[id];
    }
  });
  return { surfaces, problems };
}

/** One JSON message (object or array of them), or JSONL with blank and `//` lines skipped. */
export function parseMessages(text) {
  const problems = [];
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { messages: [], problems: [problem('-', '-', 'parse', 'the input holds no messages')] };
  try {
    const whole = JSON.parse(trimmed);
    return { messages: Array.isArray(whole) ? whole : [whole], problems };
  } catch { /* not one document: read it as JSONL */ }
  const messages = [];
  String(text).split('\n').forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('//')) return;
    try { messages.push(JSON.parse(t)); } catch (e) { problems.push(problem('-', '-', 'parse', `line ${i + 1} is not JSON (${e.message})`)); }
  });
  if (!messages.length && !problems.length) problems.push(problem('-', '-', 'parse', 'the input holds no messages'));
  return { messages, problems };
}

// ---------- values ----------

const isBinding = (v) => isObj(v) && '@path' in v;
const isCall = (v) => isObj(v) && '@call' in v;

/** Checks a value against a catalog prop schema. Returns its problems, one sentence each (empty = no problem). */
function valueProblems(value, schema, cat, where) {
  if (!isObj(schema)) return [];
  if (typeof schema.$ref === 'string') {
    const r = schema.$ref;
    if (r.startsWith(COMMON)) return commonTypeProblems(value, r.slice(COMMON.length), cat, where);
    const local = r.match(/^#\/(components|functions|\$defs)\/(.+)$/);
    const target = local && has(cat[local[1]], local[2]) ? cat[local[1]][local[2]] : undefined;
    if (!target) return [`${where}: schema $ref ${r} cannot be resolved`];
    return valueProblems(value, target, cat, where);
  }
  const why = [];
  if ('const' in schema && JSON.stringify(value) !== JSON.stringify(schema.const)) why.push(`${where} is ${show(value)}, must be ${show(schema.const)}`);
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) why.push(`${where} is ${show(value)}, must be one of ${schema.enum.map(show).join(', ')}`);
  if (typeof schema.type === 'string' && !hasType(value, schema.type)) { why.push(`${where} is ${show(value)}, must be a ${schema.type}`); return why; }
  if (typeof schema.pattern === 'string' && typeof value === 'string' && !new RegExp(schema.pattern, 'u').test(value)) why.push(`${where} is ${show(value)}, must match ${schema.pattern}`);
  if (isObj(value) && (isObj(schema.properties) || Array.isArray(schema.required))) {
    const props = isObj(schema.properties) ? schema.properties : {};
    for (const k of Array.isArray(schema.required) ? schema.required : []) if (!has(value, k)) why.push(`${where} lacks required ${k}`);
    const closed = schema.additionalProperties === false || schema.unevaluatedProperties === false;
    for (const [k, v] of Object.entries(value)) {
      if (has(props, k)) why.push(...valueProblems(v, props[k], cat, `${where}.${k}`));
      else if (closed) why.push(`${where} has unknown key ${k}`);
    }
  }
  if (Array.isArray(value) && isObj(schema.items)) value.forEach((v, i) => why.push(...valueProblems(v, schema.items, cat, `${where}[${i}]`)));
  return why;
}

function hasType(v, t) {
  switch (t) {
    case 'string': return typeof v === 'string';
    case 'number': return typeof v === 'number' && Number.isFinite(v);
    case 'integer': return Number.isInteger(v);
    case 'boolean': return typeof v === 'boolean';
    case 'array': return Array.isArray(v);
    case 'object': return isObj(v);
    case 'null': return v === null;
    default: return true;
  }
}

/** A2UI common_types shapes the catalog uses (DataBinding, FunctionCall, Dynamic*, Child, ChildList, Action). */
function commonTypeProblems(v, name, cat, where) {
  const dynamic = (literalOk, literalName) => {
    if (isBinding(v)) return commonTypeProblems(v, 'DataBinding', cat, where);
    if (isCall(v)) return commonTypeProblems(v, 'FunctionCall', cat, where);
    return literalOk(v) ? [] : [`${where} is ${show(v)}, must be ${literalName}, a {"@path"} binding or a catalog {"@call"}`];
  };
  switch (name) {
    case 'ComponentId':
    case 'Child':
      return typeof v === 'string' && v ? [] : [`${where} is ${show(v)}, must be a component id`];
    case 'ChildList':
      if (Array.isArray(v)) return v.every((x) => typeof x === 'string' && x) ? [] : [`${where} must list component ids`];
      if (isObj(v) && typeof v.componentId === 'string' && typeof v.path === 'string' && Object.keys(v).length === 2) return [];
      return [`${where} is ${show(v)}, must be a list of ids or {componentId, path}`];
    case 'DataBinding':
      return isObj(v) && typeof v['@path'] === 'string' && Object.keys(v).length === 1 ? [] : [`${where} is ${show(v)}, must be exactly {"@path": "<pointer>"}`];
    case 'FunctionCall': {
      if (!isObj(v) || typeof v['@call'] !== 'string') return [`${where} is ${show(v)}, must be a {"@call"} object`];
      const fn = has(cat.functions, v['@call']) ? cat.functions[v['@call']] : undefined;
      if (!isObj(fn)) return [`${where} calls ${show(v['@call'])}, which the catalog does not define`];
      const { catalogId, ...call } = v;
      const why = catalogId !== undefined && typeof catalogId !== 'string' ? [`${where}.catalogId must be a string`] : [];
      return why.concat(valueProblems(call, { ...fn, additionalProperties: false }, cat, where));
    }
    case 'DynamicString': return dynamic((x) => typeof x === 'string', 'a string');
    case 'DynamicNumber': return dynamic((x) => typeof x === 'number' && Number.isFinite(x), 'a number');
    case 'DynamicBoolean': return dynamic((x) => typeof x === 'boolean', 'true or false');
    case 'DynamicStringList': return dynamic((x) => Array.isArray(x) && x.every((s) => typeof s === 'string'), 'a list of strings');
    case 'DynamicValue':
      return dynamic((x) => x !== null && x !== undefined && (!isObj(x) || !Object.keys(x).some((k) => /^@([^@]|$)/.test(k))), 'a literal');
    case 'Action': {
      if (isObj(v) && Object.keys(v).length === 1 && 'functionCall' in v) return commonTypeProblems(v.functionCall, 'FunctionCall', cat, `${where}.functionCall`);
      if (isObj(v) && Object.keys(v).length === 1 && isObj(v.event)) {
        const e = v.event;
        const why = typeof e.name === 'string' ? [] : [`${where}.event.name must be a string`];
        for (const k of Object.keys(e)) if (!['name', 'userMessage', 'context'].includes(k)) why.push(`${where}.event has unknown key ${k}`);
        if ('userMessage' in e) why.push(...commonTypeProblems(e.userMessage, 'DynamicString', cat, `${where}.event.userMessage`));
        if ('context' in e) {
          if (!isObj(e.context)) why.push(`${where}.event.context must be an object`);
          else for (const [k, x] of Object.entries(e.context)) why.push(...commonTypeProblems(x, 'DynamicValue', cat, `${where}.event.context.${k}`));
        }
        return why;
      }
      return [`${where} is ${show(v)}, must be {event} or {functionCall}`];
    }
    case 'AccessibilityAttributes':
      return isObj(v) ? [] : [`${where} must be an object`];
    default:
      return [];
  }
}

// ---------- surfaces ----------

const refName = (schema) => (typeof schema?.$ref === 'string' && schema.$ref.startsWith(COMMON) ? schema.$ref.slice(COMMON.length) : null);

/** The child ids a component points at, through its Child / ChildList props. */
function childIds(comp, def) {
  const ids = [];
  for (const [k, schema] of Object.entries(def?.properties ?? {})) {
    if (!has(comp, k)) continue;
    const kind = refName(schema);
    const v = comp[k];
    if (kind === 'Child' && typeof v === 'string') ids.push(v);
    if (kind === 'ChildList') {
      if (Array.isArray(v)) for (const x of v) if (typeof x === 'string') ids.push(x);
      if (isObj(v) && typeof v.componentId === 'string') ids.push(v.componentId);
    }
  }
  return ids;
}

/** Why a FileLink path is not repo-relative, or null. */
function pathProblem(p) {
  if (typeof p !== 'string' || !p) return `path ${show(p)} is not a file path`;
  if (p !== p.trim()) return `path ${show(p)} starts or ends with whitespace; asides link exact repo-relative paths only`;
  // Control characters (NUL included) and invisible format characters — the bidi overrides
  // U+202A–U+202E and U+2066–U+2069, the marks U+200E/U+200F — can make a path read as another.
  if (/\p{Cc}/u.test(p)) return `path ${show(p)} holds a control character; asides link plain repo-relative paths only`;
  if (/\p{Cf}/u.test(p)) return `path ${show(p)} holds an invisible format or text-direction character; asides link plain repo-relative paths only`;
  // Any `%` could be URL-encoding (`%2e`, `%2f`, double-encoded `%252e`) that a viewer decodes into `..` or `/`.
  if (p.includes('%')) return `path ${show(p)} holds a %, which may hide an encoded character; asides link plain repo-relative paths only`;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(p)) return `path ${show(p)} has a scheme or drive letter; asides link repo-relative paths only`;
  if (p.startsWith('/') || p.startsWith('\\') || p.startsWith('~')) return `path ${show(p)} is absolute; asides link repo-relative paths only`;
  if (p.split(/[\\/]/).some((seg) => seg.trim() === '..')) return `path ${show(p)} climbs out with ".."; asides link repo-relative paths only`;
  return null;
}

/** Why the path a FileLink or openFile names is not repo-relative, or null; a {"@path"} binding is read from the surface data first. */
function linkedPathProblem(surface, value) {
  return pathProblem(isBinding(value) ? getPath(surface.data, String(value['@path'])) : value);
}

/** Problems with one folded surface, read against the catalog's rules. */
export function checkSurface(surface, cat) {
  const out = [];
  const sid = surface?.id ?? '-';
  const add = (component, rule, message) => out.push(problem(sid, component, rule, message));
  const comps = isObj(cat?.components) ? cat.components : {};
  const all = isObj(surface?.components) ? surface.components : {};
  const prefix = asidePrefix(cat);
  const aside = prefix !== null && typeof sid === 'string' && sid.startsWith(prefix);

  if (!has(all, 'root')) add('-', 'no-root', 'no component has id "root"');

  for (const [id, comp] of Object.entries(all)) {
    const def = has(comps, comp.component) ? comps[comp.component] : undefined;
    if (!isObj(def)) { add(id, 'unknown-component', `component ${show(comp.component)} is not in the catalog`); continue; }
    const props = isObj(def.properties) ? def.properties : {};
    for (const k of Object.keys(comp)) {
      if (ENVELOPE_PROPS.has(k)) continue;
      if (!has(props, k)) { add(id, 'undeclared-prop', `${comp.component} declares no prop "${k}"`); continue; }
      for (const why of valueProblems(comp[k], props[k], cat, k)) add(id, 'bad-value', why);
    }
    for (const r of Array.isArray(def.required) ? def.required : []) if (!has(comp, r)) add(id, 'missing-required', `${comp.component} needs "${r}"`);
    for (const child of childIds(comp, def)) if (!has(all, child)) add(id, 'dangling-child', `child "${child}" is not defined in this surface`);

    if (!aside) continue;
    if (extensionsOf(def).adlc_modelAllowed !== true) add(id, 'not-model-allowed', `${comp.component} is hook-only and not allowed on an aside surface`);
    if (comp.component === ASIDE_EVIDENCE.container) {
      const kids = childIds(comp, def);
      if (!kids.some((c) => has(all, c) && all[c]?.component === ASIDE_EVIDENCE.child)) add(id, 'callout-filelink', `a ${ASIDE_EVIDENCE.container} must have a ${ASIDE_EVIDENCE.child} child naming where to look`);
    }
    if (has(comp, 'action')) {
      const fc = isObj(comp.action) && Object.keys(comp.action).length === 1 ? comp.action.functionCall : undefined;
      if (!isObj(fc) || fc['@call'] !== ASIDE_FUNCTION) add(id, 'aside-action', `an aside action may only be a functionCall of ${ASIDE_FUNCTION}; got ${show(comp.action)}`);
      else if (isObj(fc.args) && has(fc.args, 'path')) {
        const why = linkedPathProblem(surface, fc.args.path);
        if (why) add(id, 'aside-path', `${ASIDE_FUNCTION} ${why}`);
      }
    }
    if (comp.component === ASIDE_EVIDENCE.child && has(comp, 'path')) {
      const why = linkedPathProblem(surface, comp.path);
      if (why) add(id, 'aside-path', why);
    }
  }

  if (aside) {
    const max = extensionsOf(cat).adlc_budgets?.asideComponentsMax;
    const n = Object.keys(all).length;
    if (Number.isInteger(max) && n > max) add('-', 'aside-budget', `${n} components, over the limit of ${max}`);
  }
  return out;
}

// ---------- vault: resolve, attendance ----------

/** The work-item id pattern (VAULT-LAYOUT "Work-item IDs"; change it with ID_SRC/WORK_ID_SRC/idPattern). */
const WORK_ID_SRC = '(?:REQ|BUG)-(?:[a-z][a-z0-9]{0,7}-)?\\d+';
const WORK_ID = new RegExp(`^${WORK_ID_SRC}$`);
const WORK_ID_HEAD = new RegExp(`^(${WORK_ID_SRC})(?=-|$)`);
/** specs/ and bugs/ depth, sprints/ depth (VAULT-LAYOUT "The shapes"). */
const WORK_DEPTH = 4;
const SPRINT_DEPTH = 2;
const MARKER = '.awaiting-approval';

/** `REQ-sf-042-gate-turn` → `REQ-sf-042`; anything that does not start with a work id → null. */
export const idOf = (name) => WORK_ID_HEAD.exec(String(name ?? ''))?.[1] ?? null;

function findVault(start) {
  let dir = resolve(start);
  for (let i = 0; i < 8; i++) {
    if (basename(dir) === '.adlc' && existsSync(dir)) return dir;
    if (existsSync(join(dir, '.adlc'))) return join(dir, '.adlc');
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/** Every live REQ/BUG working-set folder (VAULT-LAYOUT enumerate(active)): specs/ and bugs/ to depth 4, never _archive/. */
export function workFolders(vault) {
  const out = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.toLowerCase() === '_archive') continue;
      const p = join(dir, e.name);
      if (idOf(e.name)) out.push(p);
      else if (depth < WORK_DEPTH) walk(p, depth + 1);
    }
  };
  for (const shelf of ['specs', 'bugs']) walk(join(vault, shelf), 1);
  return out.sort();
}

/**
 * VAULT-LAYOUT resolve: an id (`REQ-003`), a folder name, a vault-relative <REQ_PATH>, or an
 * absolute path → { folder (absolute), path (vault-relative), id }. Throws one plain sentence when
 * nothing matches, and names every hit on a collision — never takes the first.
 */
export function resolveReq(vault, ref) {
  const r = String(ref ?? '').trim().replace(/[\\/]+$/, '');
  if (!r) throw new Error('No REQ was named; pass --req <id|path>.');
  if (isAbsolute(r) || /[\\/]/.test(r)) {
    const given = isAbsolute(r) ? r : join(vault, r);
    let dir = false;
    try { dir = statSync(given).isDirectory(); } catch { /* missing */ }
    if (!dir || !idOf(basename(given))) throw new Error(`No work folder at ${r}.`);
    // Only a live folder inside this vault's specs/ or bugs/ resolves. Compare real paths, so `..`,
    // symlinks and macOS /var → /private/var cannot land the write somewhere else. The native
    // realpath returns the on-disk spelling, and _archive is matched in any case, so `_ARCHIVE`
    // on a case-insensitive disk (macOS, Windows) cannot reach an archived folder either.
    let realVault = resolve(vault);
    try { realVault = realpathSync.native(vault); } catch { /* compared as given */ }
    const real = realpathSync.native(given);
    const rel = relative(realVault, real).replace(/\\/g, '/');
    const parts = rel.split('/');
    if (isAbsolute(rel) || parts[0] === '..' || !['specs', 'bugs'].includes(parts[0]) || parts.length < 2 || parts.some((p) => p.toLowerCase() === '_archive')) {
      throw new Error(`${r} is not a live work folder under specs/ or bugs/ in ${vault}.`);
    }
    // The id comes from the real folder, never from the name passed: a symlink alias whose name
    // carries another id is refused rather than writing one REQ's aside under another's name.
    const id = idOf(basename(real));
    if (id !== idOf(basename(given))) throw new Error(`${r} names ${idOf(basename(given))} but is the folder of ${id ?? 'no work item'}, so it is refused.`);
    return { folder: join(vault, ...parts), path: rel, id };
  }
  const hits = workFolders(vault).filter((f) => (WORK_ID.test(r) ? idOf(basename(f)) === r : basename(f) === r));
  if (!hits.length) throw new Error(`No work folder for ${r} under specs/ or bugs/ in ${vault}.`);
  if (hits.length > 1) throw new Error(`${r} matches ${hits.length} folders, so it is ambiguous: ${hits.map((f) => relative(vault, f)).join(', ')}.`);
  return { folder: hits[0], path: relative(vault, hits[0]).replace(/\\/g, '/'), id: idOf(basename(hits[0])) };
}

/**
 * Where sprint registries can live: the vault's own sprints/, and the main checkout's — the
 * registry is gitignored and written in the main checkout while runners work in worktrees (ADV-003).
 * `git rev-parse` is a read; no git, or not a repo, leaves the vault's own folder.
 */
export function sprintDirs(vault) {
  const dirs = [join(vault, 'sprints')];
  try {
    const common = execFileSync('git', ['-C', vault, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (common) dirs.push(join(common, '..', '.adlc', 'sprints'));
  } catch { /* not a git checkout */ }
  const seen = new Set();
  return dirs.filter((d) => { let k = resolve(d); try { k = realpathSync(d); } catch { /* missing */ } if (seen.has(k)) return false; seen.add(k); return true; });
}

function sprintFiles(dir) {
  const out = [];
  const walk = (d, depth) => {
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(d, e.name);
      if (e.isFile() && /^SPRINT-.*\.json$/.test(e.name)) out.push(p);
      else if (e.isDirectory() && depth < SPRINT_DEPTH) walk(p, depth + 1);
    }
  };
  walk(dir, 1);
  return out;
}

/**
 * Why nobody may be watching this work item's gate, or null. Fails closed (ADV-005): an
 * `/autopilot` run (`mode: "ship"`, kept after a halt), a sprint registry listing the id as
 * running (stale or not), or a state file / registry that cannot be read all refuse.
 */
export function unattended(vault, folder) {
  const id = idOf(basename(folder));
  const statePath = join(folder, 'pipeline-state.json');
  if (existsSync(statePath)) {
    let st;
    try { st = JSON.parse(readFileSync(statePath, 'utf8')); } catch { return `its pipeline-state.json cannot be read, so it is not clear that a person is at the gate`; }
    if (isObj(st) && st.mode === 'ship') return 'its pipeline-state.json shows an /autopilot run (mode "ship")';
  }
  for (const dir of sprintDirs(vault)) {
    for (const file of sprintFiles(dir)) {
      let reg;
      try { reg = JSON.parse(readFileSync(file, 'utf8')); } catch { return `the sprint registry ${file} cannot be read, so it is not clear the REQ is outside a sprint`; }
      const rows = Array.isArray(reg?.reqs) ? reg.reqs : [];
      if (rows.some((x) => isObj(x) && x.status === 'running' && idOf(x.id) === id)) return `the sprint registry ${basename(file)} lists ${id} as running`;
    }
  }
  return null;
}

/** The open gate's `Phase:` line, or null when there is no marker (or it names no phase). */
function gateOf(folder) {
  let text;
  try { text = readFileSync(join(folder, MARKER), 'utf8'); } catch { return { open: false, gate: null }; }
  const m = /^\s*Phase:\s*(\S.*?)\s*$/m.exec(text);
  return { open: true, gate: m ? m[1] : null };
}

// ---------- aside ----------

/** The folded aside as one A2UI v1.0 createSurface message, stamped with its gate (ADV-004). */
export function snapshot(surface, gate, writtenAt) {
  return {
    version: '1.0',
    createSurface: {
      surfaceId: surface.id,
      catalogId: surface.catalogId,
      components: Object.values(surface.components),
      dataModel: surface.data ?? {},
      metadata: { extensions: { adlc_gate: gate, adlc_writtenAt: writtenAt } },
    },
  };
}

/**
 * Checks and writes one aside. Returns { code, message, problems, file?, entry? }: code 0 written,
 * 1 refused (nothing written). Order: REQ → messages → one surface `aside:<id>` → checkSurface →
 * size → open marker → attendance → write aside.json (temp + rename), then append asides.jsonl.
 */
export function writeAside({ vault, req, input, catalogPath = DEFAULT_CATALOG, now = () => new Date().toISOString() }) {
  const refuse = (sentence, problems = []) => ({ code: 1, message: `${sentence} Nothing was written.`, problems });
  let item;
  try { item = resolveReq(vault, req); } catch (e) { return refuse(e.message); }
  let cat;
  try { cat = loadCatalog(catalogPath); } catch (e) { return refuse(`The catalog cannot be loaded (${e.message}).`); }
  const catProblems = checkCatalog(cat);
  if (catProblems.length) return refuse(`The catalog has ${catProblems.length} problem${catProblems.length === 1 ? '' : 's'}; run ui validate.`, catProblems);

  const want = `${asidePrefix(cat)}${item.id}`;
  const parsed = parseMessages(input);
  const folded = fold(parsed.messages);
  const inputProblems = [...parsed.problems, ...folded.problems];
  if (inputProblems.length) return refuse(`The messages on stdin do not fold cleanly: ${inputProblems[0].message}.`, inputProblems);
  const ids = Object.keys(folded.surfaces);
  if (ids.length !== 1 || ids[0] !== want) return refuse(`The messages must build exactly one surface, ${want}; they built ${ids.length ? ids.join(', ') : 'none'}.`);
  const surface = folded.surfaces[want];
  if (surface.catalogId !== cat.catalogId) return refuse(`The aside must name the catalog ${cat.catalogId}; it names ${show(surface.catalogId)}.`);
  const problems = checkSurface(surface, cat);
  if (problems.length) return refuse(`The aside has ${problems.length} problem${problems.length === 1 ? '' : 's'}, first: ${problems[0].rule} — ${problems[0].message}.`, problems);

  const marker = gateOf(item.folder);
  if (!marker.open) return refuse(`${item.id} has no open gate (no ${MARKER} marker); an aside is written only at a gate.`);
  if (!marker.gate) return refuse(`The ${MARKER} marker of ${item.id} has no Phase: line, so the gate is unknown.`);

  const at = now();
  const text = `${JSON.stringify(snapshot(surface, marker.gate, at))}\n`;
  const bytes = Buffer.byteLength(text, 'utf8');
  const maxBytes = extensionsOf(cat).adlc_budgets?.asideBytesMax;
  if (Number.isInteger(maxBytes) && bytes > maxBytes) return refuse(`The aside would be ${bytes} bytes, over the limit of ${maxBytes}.`);

  const why = unattended(vault, item.folder);
  if (why) return refuse(`${item.id} may be running unattended: ${why}.`);

  const dir = join(item.folder, 'ui');
  const file = join(dir, 'aside.json');
  const tmp = join(dir, `.aside.json.${process.pid}.tmp`);
  const entry = { at, gate: marker.gate, surface: want, bytes, components: Object.keys(surface.components).length };
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(tmp, text);
    renameSync(tmp, file);
  } catch (e) {
    try { rmSync(tmp, { force: true }); } catch { /* best effort */ }
    return refuse(`Cannot write ${relative(vault, file)} (${e.code ?? e.message}).`);
  }
  try {
    appendFileSync(join(dir, 'asides.jsonl'), `${JSON.stringify(entry)}\n`);
  } catch (e) {
    return { code: 1, message: `Wrote ${item.path}/ui/aside.json, but could not log it to ui/asides.jsonl (${e.code ?? e.message}), so ui stats will not count this write.`, problems: [], file, entry };
  }
  return { code: 0, message: `Wrote ${item.path}/ui/aside.json (${bytes} bytes, ${entry.components} components) for gate ${marker.gate}.`, problems: [], file, entry };
}

// ---------- stats ----------

/** One row per live REQ and gate from each ui/asides.jsonl: { req, path, gate, writes, bytes }. Cleaned-up REQs are gone, so not counted. */
export function asideStats(vault) {
  const rows = [];
  for (const folder of workFolders(vault)) {
    let text;
    try { text = readFileSync(join(folder, 'ui', 'asides.jsonl'), 'utf8'); } catch { continue; }
    const byGate = new Map();
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let e;
      try { e = JSON.parse(line); } catch { continue; }
      if (!isObj(e)) continue;
      const gate = typeof e.gate === 'string' ? e.gate : '?';
      const r = byGate.get(gate) ?? { req: idOf(basename(folder)), path: relative(vault, folder).replace(/\\/g, '/'), gate, writes: 0, bytes: 0 };
      r.writes += 1;
      r.bytes += Number.isFinite(e.bytes) ? e.bytes : 0;
      byGate.set(gate, r);
    }
    rows.push(...byGate.values());
  }
  return { reqs: new Set(rows.map((r) => r.path)).size, writes: rows.reduce((s, r) => s + r.writes, 0), bytes: rows.reduce((s, r) => s + r.bytes, 0), rows };
}

// ---------- CLI ----------

const USAGE = `usage: node scripts/adlc.mjs ui <verb> [flags]
  ui validate [--catalog <path>] [--surface <file>]   check the catalog, or folded A2UI surfaces against it
  ui aside --req <id|path> [--vault <dir>]           write the model's note at an open gate (messages on stdin)
  ui stats [--json] [--vault <dir>]                  aside writes and bytes per REQ and gate`;

function validate(argv, flag) {
  const catPath = flag('--catalog') ?? DEFAULT_CATALOG;
  const surfacePath = argv.includes('--surface') ? flag('--surface') : undefined;
  if (surfacePath === null) { console.error('--surface needs a file path.'); console.error(USAGE); return 2; }
  if (argv.includes('--catalog') && flag('--catalog') === null) { console.error('--catalog needs a file path.'); console.error(USAGE); return 2; }
  let cat;
  try { cat = loadCatalog(resolve(catPath)); } catch (e) { console.log(`catalog · - · load — ${e.message}`); console.log('FAIL (1 problem)'); return 1; }
  const problems = checkCatalog(cat);
  if (surfacePath !== undefined) {
    let text;
    try { text = readFileSync(resolve(surfacePath), 'utf8'); } catch (e) { console.error(`Cannot read the surface file ${surfacePath} (${e.code ?? e.message}).`); return 2; }
    const parsed = parseMessages(text);
    const folded = fold(parsed.messages);
    problems.push(...parsed.problems, ...folded.problems);
    for (const s of Object.values(folded.surfaces)) problems.push(...checkSurface(s, cat));
  }
  if (!problems.length) { console.log('PASS'); return 0; }
  for (const p of problems) console.log(formatProblem(p));
  console.log(`FAIL (${problems.length} problem${problems.length === 1 ? '' : 's'})`);
  return 1;
}

function vaultFrom(argv, flag) {
  if (argv.includes('--vault') && flag('--vault') === null) return { usage: '--vault needs a directory.' };
  const given = flag('--vault');
  const vault = given ? resolve(given) : findVault(process.cwd());
  if (!vault || !existsSync(vault)) return { error: given ? `No vault at ${given}.` : 'No .adlc vault found here or above; pass --vault <dir>.' };
  return { vault };
}

function aside(argv, flag, stdin) {
  const req = flag('--req');
  if (req === null) { console.error('--req needs a REQ id or path.'); console.error(USAGE); return 2; }
  if (argv.includes('--catalog')) { console.error('ui aside takes no --catalog: an aside is always checked against the shipped catalog.'); console.error(USAGE); return 2; }
  const v = vaultFrom(argv, flag);
  if (v.usage) { console.error(v.usage); console.error(USAGE); return 2; }
  if (v.error) { console.error(`${v.error} Nothing was written.`); return 1; }
  let input;
  try { input = stdin(); } catch (e) { console.error(`Cannot read the messages on stdin (${e.code ?? e.message}). Nothing was written.`); return 1; }
  const r = writeAside({ vault: v.vault, req, input });
  if (r.code === 0) { console.log(r.message); return 0; }
  console.error(r.message);
  for (const p of r.problems) console.error(`  ${formatProblem(p)}`);
  return r.code;
}

function stats(argv, flag) {
  const v = vaultFrom(argv, flag);
  if (v.usage) { console.error(v.usage); console.error(USAGE); return 2; }
  if (v.error) { console.error(v.error); return 1; }
  const out = asideStats(v.vault);
  if (argv.includes('--json')) { console.log(JSON.stringify(out, null, 2)); return 0; }
  const lines = [`ASIDES · ${out.writes} write${out.writes === 1 ? '' : 's'} · ${out.bytes} bytes · ${out.reqs} REQ${out.reqs === 1 ? '' : 's'} with a log`];
  if (out.rows.length) {
    const w = Math.max(11, ...out.rows.map((r) => r.req.length));
    const g = Math.max(8, ...out.rows.map((r) => r.gate.length));
    lines.push('', `${'item'.padEnd(w)} ${'gate'.padEnd(g)} writes  bytes`);
    for (const r of out.rows) lines.push(`${r.req.padEnd(w)} ${r.gate.padEnd(g)} ${String(r.writes).padEnd(7)} ${r.bytes}`);
  }
  console.log(lines.join('\n'));
  return 0;
}

/** Verb switch. `stdin` is injectable for tests; the CLI reads fd 0. Returns the exit code. */
export function cli(argv, { stdin = () => readFileSync(0, 'utf8') } = {}) {
  const flag = (n) => { const i = argv.indexOf(n); return i >= 0 && argv[i + 1] !== undefined && !String(argv[i + 1]).startsWith('--') ? argv[i + 1] : null; };
  switch (argv[0]) {
    case 'validate': return validate(argv, flag);
    case 'aside': return aside(argv, flag, stdin);
    case 'stats': return stats(argv, flag);
    default:
      console.error(argv[0] ? `Unknown verb "${argv[0]}".` : 'No verb given.');
      console.error(USAGE);
      return 2;
  }
}

// Run only when executed, never on `import` (the tests import the checks). Compare real paths,
// as adlc-trail.mjs does: argv[1] may be a symlink and import.meta.url is always the real path.
const isMain = (() => { try { return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exit(cli(process.argv.slice(2)));
