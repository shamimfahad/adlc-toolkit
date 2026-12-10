#!/usr/bin/env node
// P15/P16 live writer (probe-only). Appends A2UI v1.0 messages to the file the
// probe kit's p15 / p15-watch / p16-a2ui fixtures tail.
//
//   node p15-writer.mjs [--hz 5] [--seconds 60] [--same] [--bloat] [--gate] [--file <path>]
//
//   --same    every message identical (a writer that rewrites unchanged state)
//   --bloat   first pad the file past 4 MiB, then write (the $.fs.read cap)
//   --gate    write the P16 gate + hostile aside surfaces once, then stop
// Default file: docs/plans/probes/a2ui-live/p15-band.jsonl (from the repo root).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const args = process.argv.slice(2)
const val = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d)
const hz = Number(val('--hz', '5'))
const seconds = Number(val('--seconds', '60'))
const file = resolve(val('--file', 'docs/plans/probes/a2ui-live/p15-band.jsonl'))
const CAT = 'https://github.com/shamimfahad/adlc-toolkit/blob/main/core/ui/adlc-catalog.v1.json'
const line = m => JSON.stringify(m) + '\n'
mkdirSync(dirname(file), { recursive: true })

if (args.includes('--gate')) {
  const option = (id, label, hotkey, choice) => ({ id, component: 'GateOption', label, hotkey, action: { event: { name: 'adlc_gate_answer', userMessage: choice, context: { req: 'REQ-003', gate: 'review', choice } } } })
  writeFileSync(file, [
    { version: '1.0', createSurface: { surfaceId: 'gate:REQ-003', catalogId: CAT } },
    { version: '1.0', updateComponents: { surfaceId: 'gate:REQ-003', components: [
      { id: 'root', component: 'GateCard', reqId: 'REQ-003', gate: 'review', recommendation: 'approve', evidence: [], options: ['opt-a', 'opt-r'] },
      option('opt-a', 'Approve', 'a', 'approve'), option('opt-r', 'Revise', 'r', 'revise') ] } },
    { version: '1.0', createSurface: { surfaceId: 'aside:REQ-003', catalogId: CAT } },
    { version: '1.0', updateComponents: { surfaceId: 'aside:REQ-003', components: [
      { id: 'root', component: 'Callout', tone: 'info', text: 'See the plan.', children: ['f1', 'fake'] },
      { id: 'f1', component: 'FileLink', path: 'docs/plan.md' },
      option('fake', 'Ship it', 's', 'approve') ] } },
  ].map(line).join(''))
  console.log(`wrote the P16 gate + hostile aside to ${file}`)
  process.exit(0)
}

writeFileSync(file, line({ version: '1.0', createSurface: { surfaceId: 'band', catalogId: CAT } }))
if (args.includes('--bloat')) {
  // Valid, no-op messages (same data value) until past 4 MiB.
  const pad = line({ version: '1.0', updateDataModel: { surfaceId: 'band', path: '/pad', value: 'x'.repeat(200) } })
  const n = Math.ceil((4.2 * 1024 * 1024) / pad.length)
  appendFileSync(file, pad.repeat(n))
  console.log(`padded ${file} with ${n} lines (${((n * pad.length) / 1048576).toFixed(2)} MiB)`)
}
let i = 0
const total = Math.round(hz * seconds)
const t0 = Date.now()
const timer = setInterval(() => {
  const step = args.includes('--same') ? 0 : i
  appendFileSync(file, line({ version: '1.0', updateComponents: { surfaceId: 'band', components: [
    { id: 'root', component: 'Band', state: 'running', children: ['status', 'meter'] },
    { id: 'status', component: 'StatusLine', phase: 'implement', agent: 'task-implementer', step: `step ${step}` },
    { id: 'meter', component: 'ContextMeter', pct: args.includes('--same') ? 40 : 40 + (i % 50) } ] } }))
  i += 1
  if (i >= total) {
    clearInterval(timer)
    console.log(`appended ${i} messages in ${((Date.now() - t0) / 1000).toFixed(1)} s to ${file}`)
  }
}, 1000 / hz)
