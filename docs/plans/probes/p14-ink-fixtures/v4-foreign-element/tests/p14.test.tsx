// P14 (v4): what the band does with elements that are not the surface's own.
import { describe, expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const PLUGIN = 'p14-v4-foreign-element'
const band = {
  plugin: PLUGIN,
  component: 'AbovePrompt' as const,
  requestId: 'above-prompt',
  viewport: { columns: 120, rows: 40, isFullscreen: false },
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 115, scroll: { offset: 0, bodyRows: 9 }, view: {} },
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const log = (line: string) => (globalThis as any).console.log(line)
const short = (x: unknown) => String(x instanceof Error ? x.message : x).split('\n')[0]?.slice(0, 220) ?? ''

async function pick($: Engine, id: string) {
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'p14', args: id, origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 120 } } as never)
}

describe('P14 foreign elements in the AbovePrompt band', () => {
  for (const id of ['control', 'h-fn', 'react-obj', 'bad-prop'] as const) {
    test(`attempt ${id}${id === 'react-obj' ? ' (FAILS BY DESIGN: the failure text is the engine refusing the hook)' : ''}`, async ($, on) => {
      on('session.start', (_, e) => ({ cwd: e.cwd }))
      on('command.register', (_, e) => ({ value: { command: e.name } }))
      // The engine's own band beneath the plugin, so a fallback is visible.
      on('ui.render', { component: 'AbovePrompt' } as never, () => ({ type: 'Text', props: {}, children: ['ENGINE-OWN-BAND'] }) as never)
      await pick($, id)
      let outcome: string
      try {
        const ui = await $.ui.mount({ ...band, surface: 'terminal' })
        outcome = `mounted; drawn=${JSON.stringify(await ui.drawn()).slice(0, 260)}`
        await ui.unmount()
      } catch (error) {
        outcome = `mount rejected: ${short(error)}`
      }
      log(`P14 FACT (${id}): ${outcome}`)
      expect(outcome.length).toBeGreaterThan(0)
    })
  }
})
