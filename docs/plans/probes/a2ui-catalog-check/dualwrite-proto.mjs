// Probe-only: what one hook event costs if it also writes the A2UI band surface
// (plan v1.17 §5 "dual-write"). Run as a hook would be: one process per event,
// the event JSON on stdin. Reads the REQ's pipeline-state.json and marker,
// derives Band.state the way plan §3 says (trail stamps + marker only), builds
// one updateComponents line and appends it to <vault>/ui/band.jsonl.
//
//   node dualwrite-proto.mjs <folder> [--validate <a2ui spec root> <catalog>]
//
// --validate compiles the catalog with ajv in this process and validates the
// line before appending, the way `adlc.mjs ui` would if it validated on write.
import { readFileSync, appendFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'

const t0 = performance.now()
const [folder, flag, specRoot, catalogPath] = process.argv.slice(2)
const st = JSON.parse(readFileSync(join(folder, 'pipeline-state.json'), 'utf8'))
const marker = existsSync(join(folder, '.awaiting-approval'))
const phase = st.phases?.[String(Number(st.currentPhase) || 1)] ?? {}
const open = (phase.agents ?? []).filter(a => !a.endedAt)
// plan §3, from stamps + marker only. `running` (main loop) and `blocked` have no stamp: see RUNBOOK-a2ui.md.
const state = marker ? 'gate' : open.length >= 2 ? 'fanout' : open.length === 1 ? 'running' : st.gateState === 'cleared' ? 'boundary' : 'idle'
const vault = dirname(dirname(folder))
const line = JSON.stringify({
  version: '1.0',
  updateComponents: {
    surfaceId: 'band',
    components: [
      { id: 'root', component: 'Band', state, children: ['status'] },
      { id: 'status', component: 'StatusLine', phase: String(st.currentPhase), agent: open[0]?.type ?? '', step: `${open.length} open` },
    ],
  },
})
const t1 = performance.now()
let tCompile = 0, tValidate = 0, valid = null
if (flag === '--validate') {
  const { default: Ajv2020 } = await import('ajv/dist/2020.js')
  const c0 = performance.now()
  const ajv = new Ajv2020({ strict: false })
  const sj = p => JSON.parse(readFileSync(join(specRoot, 'specification/v1_0/json', p), 'utf8'))
  const cat = JSON.parse(readFileSync(catalogPath, 'utf8'))
  cat.$id = 'https://a2ui.org/specification/v1_0/catalog.json'
  ajv.addSchema(sj('common_types.json'))
  ajv.addSchema(cat)
  const v = ajv.compile(sj('agent_to_renderer.json'))
  tCompile = performance.now() - c0
  const v0 = performance.now()
  valid = v(JSON.parse(line))
  tValidate = performance.now() - v0
}
const ui = join(vault, 'ui')
mkdirSync(ui, { recursive: true })
appendFileSync(join(ui, 'band.jsonl'), line + '\n')
const size = statSync(join(ui, 'band.jsonl')).size
process.stdout.write(JSON.stringify({ state, bytes: line.length + 1, fileBytes: size, buildMs: +(t1 - t0).toFixed(2), compileMs: +tCompile.toFixed(1), validateMs: +tValidate.toFixed(2), valid }) + '\n')
