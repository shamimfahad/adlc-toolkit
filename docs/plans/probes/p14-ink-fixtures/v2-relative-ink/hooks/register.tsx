// P14 fixture (v2-relative-ink): can a mod import Ink (or an Ink-based A2UI renderer) and
// mount its components in the AbovePrompt band? Probe-only, never shipped.
// `/p14 <attempt>` picks what the band returns:
//   report   a Text describing what the import gave (typeof, keys)
//   h-ink    <InkBox><InkText/></InkBox> built by the engine's own h()
//   react    React.createElement(InkBox, null, React.createElement(InkText, null, '…'))
import { Box as InkBox, Text as InkText } from '../node_modules/ink/build/index.js'
import * as React from '../node_modules/react/index.js'
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

const attempt = atom({ plugin: 'p14-v2-relative-ink', key: 'attempt' } as const, null)

const describe = (x: unknown) =>
  x === undefined ? 'undefined' : x === null ? 'null' : `${typeof x}${typeof x === 'object' || typeof x === 'function' ? ' keys=' + Object.keys(x as object).slice(0, 6).join(',') : ''}`

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'p14', description: 'P14 attempt', argumentHint: '<report|h-ink|react|off>' })
    return next(e)
  })

  on('command.run', { command: 'p14' }, async ($, e) => {
    const id = (e.args ?? '').trim() || 'off'
    await update($, attempt, () => (id === 'off' ? null : id))
    return { text: `p14 attempt: ${id}` }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const current = await read($, attempt)
    if (current === null) return next(e)
    const { Text } = $.ui.resolve(e)

    if (current === 'report') {
      return <Text>p14 v2-relative-ink report: InkBox {describe(InkBox)} · InkText {describe(InkText)} · React.createElement {describe((React as { createElement?: unknown }).createElement)}</Text>
    }
    if (current === 'h-ink') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const B = InkBox as any
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const T = InkText as any
      return <B><T>p14 v2-relative-ink ink via h</T></B>
    }
    if (current === 'react') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const R = React as any
      return R.createElement(InkBox, null, R.createElement(InkText, null, 'p14 v2-relative-ink ink via React'))
    }
    return next(e)
  })
}
