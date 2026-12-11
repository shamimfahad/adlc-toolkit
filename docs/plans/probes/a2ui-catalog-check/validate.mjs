// Probe-only validator for an A2UI v1.0 catalog. Not shipped anywhere.
//
// It mirrors the checks of the A2UI repo's own runner
// (specification/v1_0/test/run_tests.py at a2ui-project/a2ui):
//   1. structure: the catalog against catalog_definition.json (ajv, draft 2020-12)
//   2. identifiers: component, function, property and extension names are UAX #31
//   3. $ref targets: local targets exist; external ones are on the allowed list
// and adds one the runner does for its own catalogs only:
//   4. messages: the catalog aliased as catalog.json, then each line of a JSONL
//      file of A2UI messages validated against agent_to_renderer.json
//
// Usage:
//   node validate.mjs --spec <a2ui repo root> --catalog <catalog.json> [--messages <file.jsonl>] [--expect-fail]
// Exit 0 when the outcome matches the expectation (pass, or fail with --expect-fail).

import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'

const args = process.argv.slice(2)
const opt = name => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const specRoot = resolve(opt('--spec') ?? 'spec')
const catalogPath = resolve(opt('--catalog') ?? '../../../../core/ui/adlc-catalog.v1.json')
const messagesPath = opt('--messages')
const expectFail = args.includes('--expect-fail')

const json = p => JSON.parse(readFileSync(p, 'utf8'))
const schemaDir = join(specRoot, 'specification/v1_0/json')
const catalogDef = json(join(schemaDir, 'catalog_definition.json'))
const commonTypes = json(join(schemaDir, 'common_types.json'))
const agentToRenderer = json(join(schemaDir, 'agent_to_renderer.json'))
const catalog = json(catalogPath)

const ALLOWED_EXTERNAL = new Set([
  'ComponentId', 'Child', 'ChildList', 'DynamicString', 'DynamicNumber', 'DynamicBoolean',
  'DynamicStringList', 'DynamicValue', 'AccessibilityAttributes', 'CheckRule', 'Checkable',
  'Action', 'DataBinding', 'FunctionCall',
])
const NON_SCHEMA_KEYS = new Set(['metadata', 'examples', 'const', 'default', 'enum', 'description'])
// Python's str.isidentifier() is UAX #31 with XID_Start/XID_Continue, as the runner uses.
const isIdentifier = s => /^[\p{XID_Start}_][\p{XID_Continue}]*$/u.test(s)

const failures = []
const report = (check, errors) => {
  if (errors.length === 0) {
    console.log(`  [PASS] ${check}`)
    return
  }
  console.log(`  [FAIL] ${check}`)
  for (const e of errors) console.log(`         ${e}`)
  failures.push(check)
}

const newAjv = () => {
  const ajv = new Ajv2020({ strict: false, allErrors: true })
  addFormats(ajv)
  return ajv
}
const fmt = errs =>
  (errs ?? []).map(e => `${e.instancePath || '/'} ${e.message}${e.params && Object.keys(e.params).length ? ' ' + JSON.stringify(e.params) : ''} (schema ${e.schemaPath})`)

console.log(`catalog: ${catalogPath}`)
console.log(`spec:    ${specRoot}`)

// 1. structure
{
  const ajv = newAjv()
  ajv.addSchema(commonTypes)
  ajv.addSchema(catalogDef)
  const validate = ajv.compile({ $ref: catalogDef.$id })
  const ok = validate(catalog)
  report('structure vs catalog_definition.json', ok ? [] : fmt(validate.errors))
}

// 2. identifiers
{
  const errors = []
  const reserved = new Set(['@path', '@call'])
  const walk = obj => {
    if (Array.isArray(obj)) return obj.forEach(i => typeof i === 'object' && i && walk(i))
    if (!obj || typeof obj !== 'object') return
    if (obj.properties && typeof obj.properties === 'object') {
      for (const [name, def] of Object.entries(obj.properties)) {
        if (!reserved.has(name) && !isIdentifier(name)) errors.push(`Invalid property name: '${name}'`)
        walk(def)
      }
    }
    const ext = obj.metadata && typeof obj.metadata === 'object' ? obj.metadata.extensions : undefined
    if (ext && typeof ext === 'object') {
      for (const k of Object.keys(ext)) if (!isIdentifier(k)) errors.push(`Invalid extension identifier: '${k}'`)
    }
    for (const [k, v] of Object.entries(obj)) {
      if (!['properties', 'metadata', 'examples', 'description', 'const', 'default'].includes(k) && v && typeof v === 'object') walk(v)
    }
  }
  for (const [n, d] of Object.entries(catalog.components ?? {})) {
    if (!isIdentifier(n)) errors.push(`Invalid component name: '${n}'`)
    walk(d)
  }
  for (const [n, d] of Object.entries(catalog.functions ?? {})) {
    if (!isIdentifier(n.replace(/^@/, ''))) errors.push(`Invalid function name: '${n}'`)
    walk(d)
  }
  for (const [n, d] of Object.entries(catalog.$defs ?? {})) {
    if (n === 'anyComponent' || n === 'anyFunction') continue
    if (!isIdentifier(n)) errors.push(`Invalid $defs name: '${n}'`)
    walk(d)
  }
  report('identifiers (UAX #31)', errors)
}

// 3. $ref targets
{
  const refs = []
  const collect = obj => {
    if (Array.isArray(obj)) return obj.forEach(i => typeof i === 'object' && i && collect(i))
    if (!obj || typeof obj !== 'object') return
    if (typeof obj.$ref === 'string') refs.push(obj.$ref)
    if (obj.properties && typeof obj.properties === 'object') Object.values(obj.properties).forEach(collect)
    for (const [k, v] of Object.entries(obj)) {
      if (k !== 'properties' && !NON_SCHEMA_KEYS.has(k) && v && typeof v === 'object') collect(v)
    }
  }
  const comps = catalog.components ?? {}
  const funcs = catalog.functions ?? {}
  const defs = catalog.$defs ?? {}
  for (const section of [comps, funcs, defs]) Object.values(section).forEach(collect)
  const errors = []
  for (const ref of refs) {
    if (ref.startsWith('#/components/')) {
      if (!(ref.slice(13) in comps)) errors.push(`Unknown local $ref target: '${ref}'`)
    } else if (ref.startsWith('#/functions/')) {
      if (!(ref.slice(12) in funcs)) errors.push(`Unknown local $ref target: '${ref}'`)
    } else if (ref.startsWith('#/$defs/')) {
      const t = ref.slice(8)
      if (t === 'anyComponent' || t === 'anyFunction') errors.push(`Disallowed $ref target: '${ref}'`)
      else if (!(t in defs)) errors.push(`Unknown local $ref target: '${ref}'`)
    } else if (ref.startsWith('common_types.json#/$defs/')) {
      const t = ref.slice(25)
      if (!ALLOWED_EXTERNAL.has(t)) errors.push(`Disallowed external $ref target: '${ref}'`)
      else if (!(t in (commonTypes.$defs ?? {}))) errors.push(`External $ref target missing from common_types.json: '${ref}'`)
    } else {
      errors.push(`Disallowed $ref target: '${ref}'`)
    }
  }
  report(`$ref targets (${refs.length} refs)`, errors)
}

// 3b. anyComponent / anyFunction list every component and function (the
// envelope schema reaches components only through anyComponent).
{
  const errors = []
  const listed = s => new Set((s?.oneOf ?? []).map(x => x.$ref))
  const anyC = listed(catalog.$defs?.anyComponent)
  const anyF = listed(catalog.$defs?.anyFunction)
  for (const n of Object.keys(catalog.components ?? {})) if (!anyC.has(`#/components/${n}`)) errors.push(`anyComponent misses ${n}`)
  for (const n of Object.keys(catalog.functions ?? {})) if (!anyF.has(`#/functions/${n}`)) errors.push(`anyFunction misses ${n}`)
  report('anyComponent / anyFunction coverage', errors)
}

// 4. messages: the catalog aliased the way run_tests.py aliases the basic one.
if (messagesPath) {
  const errors = []
  try {
    const ajv = newAjv()
    const alias = structuredClone(catalog)
    alias.$id = 'https://a2ui.org/specification/v1_0/catalog.json'
    ajv.addSchema(commonTypes)
    ajv.addSchema(alias)
    const validate = ajv.compile(agentToRenderer)
    const lines = readFileSync(resolve(messagesPath), 'utf8').split('\n').filter(l => l.trim() && !l.trim().startsWith('//'))
    lines.forEach((line, i) => {
      let msg
      try {
        msg = JSON.parse(line)
      } catch (e) {
        errors.push(`line ${i + 1}: not JSON (${e.message})`)
        return
      }
      if (!validate(msg)) errors.push(`line ${i + 1}: ${fmt(validate.errors).slice(0, 4).join(' | ')}`)
    })
    report(`messages (${lines.length}) vs agent_to_renderer.json`, errors)
  } catch (e) {
    report('messages: compile catalog as catalog.json', [String(e.message ?? e)])
  }
}

const failed = failures.length > 0
console.log(failed ? `RESULT: FAIL (${failures.join('; ')})` : 'RESULT: PASS')
process.exit(failed === expectFail ? 0 : 1)
