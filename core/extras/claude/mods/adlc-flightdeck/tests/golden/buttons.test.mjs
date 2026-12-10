// ADV-008: every keyed Button the parity goldens draw is pressed by some test, so a mapper that rebuilds a Button
// with the right key and a wrong onPress fails somewhere. Run: node --test tests/golden/buttons.test.mjs (from the
// mod folder). The goldens' keys come from buttons.json (capture.mjs writes it); the presses are grepped from tests/.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { pressedKeys } from './presses.mjs'

const { keys, knownUnpressed } = JSON.parse(readFileSync(new URL('./buttons.json', import.meta.url), 'utf8'))
const { literal, patterns } = pressedKeys()
/** Keys pressed through a variable (a loop over keys), which the grep cannot read: `{ re, by }`, by naming the test. */
const PATTERNS = []
const pressed = k => literal.has(k) || patterns.some(p => p.test(k)) || PATTERNS.some(p => p.re.test(k))

test('every keyed Button in the goldens is pressed by a test, or listed in buttons.json knownUnpressed', () => {
  const missing = keys.filter(k => !pressed(k) && !knownUnpressed.includes(k))
  assert.deepEqual(missing, [], `no test presses: ${missing.join(', ')}`)
})

test('knownUnpressed holds only keys nothing presses yet: strike an entry once a test presses it', () => {
  const stale = knownUnpressed.filter(pressed)
  assert.deepEqual(stale, [], `now pressed, remove from knownUnpressed: ${stale.join(', ')}`)
})

test('knownUnpressed names only keys the goldens draw', () => {
  assert.deepEqual(knownUnpressed.filter(k => !keys.includes(k)), [])
})
