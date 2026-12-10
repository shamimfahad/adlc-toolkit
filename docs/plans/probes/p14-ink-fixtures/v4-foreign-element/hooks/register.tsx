// P14 fixture v4: no import at all. Even if Ink were bundled into the plugin,
// its components would reach the band as a function component or a React
// element. What does the band do with each? `/p14 <attempt>`:
//   control   <Text> from the surface's table (expected to draw)
//   h-fn      <InkLike/> where InkLike is a plain function component, through h()
//   react-obj an object shaped like a React element ({ $$typeof, type, props })
//   bad-prop  <Box borderColorX="red"> — a prop outside the allowlist
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

const attempt = atom({ plugin: 'p14-v4-foreign-element', key: 'attempt' } as const, null)
let fnCalls = 0

const InkLike = (props: { label: string }) => {
  fnCalls += 1
  return { type: 'ink-box', props: { children: props.label } }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'p14', description: 'P14 attempt', argumentHint: '<control|h-fn|react-obj|bad-prop|off>' })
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
    const { Box, Text } = $.ui.resolve(e)

    if (current === 'control') return <Text>p14 control drew (fnCalls {fnCalls})</Text>
    if (current === 'h-fn') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const F = InkLike as any
      return <F label="p14 ink-like via h" />
    }
    if (current === 'react-obj') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { $$typeof: Symbol.for('react.element'), type: InkLike, key: null, ref: null, props: { label: 'p14 react-shaped' } } as any
    }
    if (current === 'bad-prop') {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const props = { borderColorX: 'red' } as any
      return <Box {...props}><Text>p14 bad prop</Text></Box>
    }
    return next(e)
  })
}
