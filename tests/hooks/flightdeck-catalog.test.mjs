// REQ-004 REFL-001 (moved here at review round 2, ARCH-004 · QUAL-006 · REFL-007): every surface the flightdeck mod
// builds is a valid surface of the catalog it claims, checked by the CLI's own checker (scripts/adlc-ui.mjs
// checkSurface with core/ui/adlc-catalog.v1.json). The goldens compare drawn trees, not contracts, so without this a
// builder could drop a required prop and no test would notice. Swept: the page and band surfaces the parity cells
// build (tests/parity.test.tsx), and Claude's note as buildAside lays it out for the accepted notes below.
// Run: node --test tests/hooks/*.test.mjs. Needs `claude` on the PATH; without it the test is skipped with a reason
// that says the catalog check was NOT run.
//
// Node cannot load the builders (their extensionless sibling imports), and the mod's test runtime has no filesystem,
// so this does what tests/golden/capture.mjs does: copy the mod to a temp folder and, in the copy only, route each
// `apply(emptyState(), message)` in hooks/register.tsx through `$.ui.log`, have parity.test.tsx print those lines on
// stderr, and add one test file that prints buildAside's message for each note. The repo's own files are never edited.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkSurface, fold, formatProblem, loadCatalog, snapshot } from '../../scripts/adlc-ui.mjs'

const MOD_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'core', 'extras', 'claude', 'mods', 'adlc-flightdeck')
const FOLD = 'apply(emptyState(), '
const SETUP = '    c.setup(on)\n'
const ASIDE_SPEC = 'catalog-aside.test.tsx'
/** Every surface family the sweep must reach; one gone means the dump stopped reaching it. */
const FAMILIES = ['aside:*', 'band', 'gate:*', 'phase:*']

// ---------- the accepted notes (each one the CLI accepts and the mod draws whole) ----------

const REQ = 'REQ-900'
const GATE = 'architect'
const MARKER = `Phase: ${GATE}\nREQ: ${REQ}-fixture\n`
const MARKER_AT = Date.parse('2026-12-10T10:00:00.000Z')
const WRITTEN = '2026-12-10T10:05:00.000Z'
const link = (id, path, extra = {}) => ({ id, component: 'FileLink', path, ...extra })
const callout = (tone, kids) => ({ id: 'root', component: 'Callout', tone, text: 'The retry loop has no backoff cap.', children: kids })
const openFile = (path, line) => ({ functionCall: { '@call': 'openFile', args: { path, line } } })
const pairs = n => Object.fromEntries(Array.from({ length: n }, (_, i) => [`key ${i}`, i % 2 ? `value ${i}` : i]))
const NOTES = [
  ['Callout and its FileLink', [callout('risk', ['f1']), link('f1', 'src/net/retry.ts', { line: 42 })]],
  ['Callout, two links, one with openFile, one labelled', [callout('info', ['f1', 'f2']), link('f1', 'src/net/retry.ts', { line: 42, action: openFile('src/net/retry.ts', 42) }), link('f2', 'docs/my file.md', { label: 'the plan' })]],
  ['Callout warn with a Note beside its link', [callout('warn', ['f1', 'n1']), link('f1', 'src/a{line}b.ts', { line: 3 }), { id: 'n1', component: 'Note', text: 'Seen once.' }]],
  ['Callout with no tone', [{ id: 'root', component: 'Callout', text: 'x', children: ['f1'] }, link('f1', 'README.md')]],
  ['a FileLink through a binding', [callout('risk', ['f1']), link('f1', { '@path': '/where' })], { where: 'src/net/retry.ts' }],
  ['Note alone', [{ id: 'root', component: 'Note', text: 'Look at the retry loop first.' }]],
  ['KeyValue under the cap', [{ id: 'root', component: 'KeyValue', pairs: pairs(3) }]],
  ['KeyValue over the cap', [{ id: 'root', component: 'KeyValue', pairs: pairs(30) }]],
  ['KeyValue through a binding', [{ id: 'root', component: 'KeyValue', pairs: { '@path': '/kv' } }], { kv: pairs(2) }],
  ['DiagramBlock with a caption', [{ id: 'root', component: 'DiagramBlock', mermaid: 'flowchart LR\n  A --> B\n  B --> C', caption: 'the loop' }]],
  ['DiagramBlock over the cap', [{ id: 'root', component: 'DiagramBlock', mermaid: ['flowchart TD', ...Array.from({ length: 40 }, (_, i) => `  N${i} --> N${i + 1}`)].join('\n') }]],
]

/** Each note as the file `ui aside` writes, after asserting the CLI accepts it. */
function noteFiles(cat) {
  return NOTES.map(([name, components, data = {}]) => {
    const { surfaces, problems } = fold([{ version: '1.0', createSurface: { surfaceId: `aside:${REQ}`, catalogId: cat.catalogId, components, dataModel: data } }])
    assert.deepEqual(problems, [], `${name}: fold`)
    const surface = surfaces[`aside:${REQ}`]
    assert.deepEqual(checkSurface(surface, cat).map(formatProblem), [], `${name}: the CLI should accept this note`)
    return [name, `${JSON.stringify(snapshot(surface, GATE, WRITTEN))}\n`]
  })
}

/** The test file added to the copy: checks each note as the mod does, lays it out at three widths and both surfaces, prints the message. */
const asideSpec = files => `import { describe, expect, test } from 'claude-code/testing'

import { checkAside } from '../hooks/aside'
import { buildAside } from '../hooks/surfaces'

const stderr = (s: string) => (globalThis as unknown as { console: { error: (s: string) => void } }).console.error(s)
const FILES: [string, string][] = ${JSON.stringify(files)}

describe('catalog sweep: Claude\\'s note', () => {
  test('every accepted note is laid out and printed', () => {
    for (const [name, text] of FILES) {
      const r = checkAside({ text, mtime: ${Date.parse(WRITTEN)} }, { reqId: ${JSON.stringify(REQ)}, marker: ${JSON.stringify(MARKER)}, markerAt: ${MARKER_AT} })
      expect(\`\${name}: \${r.reason} \${r.dropped}\`).toBe(\`\${name}: ok 0\`)
      for (const width of [40, 80, 120]) for (const terminal of [true, false]) {
        const b = buildAside(r, { reqId: ${JSON.stringify(REQ)}, width, terminal })
        expect(b?.message ? name : \`\${name}: no surface\`).toBe(name)
        stderr(\`SURFACE\\t\${JSON.stringify(b?.message)}\`)
      }
    }
  })
})
`

/** Runs the parity cells and the note sweep in a temp copy that prints every message built; returns those messages, or why it could not. */
function builtMessages(files) {
  const tmp = mkdtempSync(join(tmpdir(), 'flightdeck-catalog-'))
  try {
    const copy = join(tmp, 'mod')
    cpSync(MOD_DIR, copy, { recursive: true, filter: src => !/[\\/]\.claude([\\/]|$)/.test(src.slice(MOD_DIR.length)) })
    const tests = join(copy, 'tests')
    for (const f of readdirSync(tests)) if (/\.test\.tsx?$/.test(f) && f !== 'parity.test.tsx') rmSync(join(tests, f))
    const reg = join(copy, 'hooks', 'register.tsx')
    const src = readFileSync(reg, 'utf8')
    assert.ok(src.split(FOLD).length > 4, `register.tsx no longer folds with \`${FOLD}…)\`: update this test`)
    writeFileSync(reg, `${src.split(FOLD).join('dumpFold($, ')}
function dumpFold($: Dollar, m: unknown) { $.ui.log(\`SURFACE\\t\${JSON.stringify(m)}\`, { to: 'debug' }); return apply(emptyState(), m) }
`)
    const spec = join(tests, 'parity.test.tsx')
    const par = readFileSync(spec, 'utf8')
    assert.equal(par.split(SETUP).length, 2, `parity.test.tsx must hold exactly one \`${SETUP.trim()}\``)
    writeFileSync(spec, par.replace(SETUP, `${SETUP}    on('ui.log', async ($, e) => { const t = String((e as { text: unknown }).text); if (t.startsWith('SURFACE\\t')) stderr(t); return { value: undefined } as never })\n`))
    writeFileSync(join(tests, ASIDE_SPEC), asideSpec(files))
    const run = spawnSync('claude', ['plugin', 'test', '.'], { cwd: copy, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    if (run.error) return { skip: `catalog check NOT run: \`claude\` is not runnable here (${run.error.message}), so no built surface was checked against the catalog` }
    assert.equal(run.status, 0, `claude plugin test failed in the copy:\n${run.stdout}\n${run.stderr}`)
    const seen = new Set()
    for (const line of run.stderr.split('\n')) if (line.startsWith('SURFACE\t')) seen.add(line.slice('SURFACE\t'.length))
    return { messages: [...seen].map(s => JSON.parse(s)) }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

test('flightdeck: every surface built for the parity cells and for Claude\'s note passes the CLI checker against the catalog', (t) => {
  const cat = loadCatalog()
  const { messages, skip } = builtMessages(noteFiles(cat))
  if (skip && process.env.CI) assert.fail(`${skip} — CI is set, so a skipped catalog check fails the run`)
  if (skip) { t.diagnostic(skip); t.skip(skip); return }
  const ids = new Set()
  const problems = []
  for (const m of messages) {
    const { surfaces, problems: folded } = fold([m])
    problems.push(...folded.map(formatProblem))
    for (const s of Object.values(surfaces)) {
      ids.add(s.id.replace(/:.*/, ':*'))
      assert.equal(s.catalogId, cat.catalogId, `${s.id} names another catalog`)
      problems.push(...checkSurface(s, cat).map(formatProblem))
    }
  }
  const asides = messages.filter(m => String(m?.createSurface?.surfaceId).startsWith('aside:')).length
  t.diagnostic(`${messages.length} distinct messages (${asides} of Claude's note); surfaces ${[...ids].sort().join(', ')}`)
  assert.ok(messages.length > 50, `only ${messages.length} messages: the dump did not reach the render`)
  assert.ok(asides >= NOTES.length, `only ${asides} note messages for ${NOTES.length} notes: the note sweep did not run`)
  assert.deepEqual([...ids].sort(), FAMILIES, 'the surface families swept')
  assert.deepEqual([...new Set(problems)], [])
})
