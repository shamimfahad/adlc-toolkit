// Engine behaviour probes P1..P10. Each test records what happened and prints
// one `P<n> VERDICT:` line; assertions are kept to what the probe needs to
// run at all, so an unexpected answer is printed rather than hidden.
import type { On } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const PLUGIN = 'flightdeck-engine-probes'
const BAND_ID = 'above-prompt'

/**
 * Reads one of the mod's atoms through its `readout` Pane: the test's engine
 * `$` has no state noun, so the mod draws them and the test reads the Text.
 */
async function stateOf($: Engine, key: string): Promise<unknown> {
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'Pane',
    requestId: 'readout',
    props: {
      title: 'readout',
      isFocused: false,
      bodyColumns: 200,
      placement: 'inline',
      scroll: { offset: 0, bodyRows: 40 },
      view: {},
    },
  })
  const row = await ui.find({ type: 'Text', text: `${key}=` })
  await ui.unmount()
  const text = row?.text ?? ''
  const json = text.slice(text.indexOf('=') + 1)

  return json === '' ? undefined : JSON.parse(json)
}

function verdict(line: string) {
  console.log(line)
}

function describeError(error: unknown): string {
  return String(error instanceof Error ? error.message : error).split('\n')[0].slice(0, 200)
}

/** Session start + the /probe command registered, answered as the engine would. */
function world(on: On) {
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))

  return mock.clock(on)
}

async function selectProbe($: Engine, id: string, presentation = { isFullscreen: false, columns: 120 }) {
  await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
  await $.command.run({ command: 'probe', args: id, origin: { kind: 'composer' }, presentation } as never)
}

function band(maxRows = 10, offset = 0) {
  return {
    plugin: PLUGIN,
    component: 'AbovePrompt' as const,
    requestId: BAND_ID,
    viewport: { columns: 120, rows: 40, isFullscreen: false },
    props: {
      hasSurvey: false,
      isWorking: false,
      maxRows,
      bodyColumns: 115,
      scroll: { offset, bodyRows: maxRows - 1 },
      view: {},
    },
  }
}

async function texts(ui: { findAll: (q: { type?: string }) => Promise<{ text: string }[]> }) {
  return (await ui.findAll({ type: 'Text' })).map(t => t.text)
}

describe('P1 digit vs letter hotkey in an empty composer', () => {
  test('band buttons with hotkey "1" and "a"', async ($, on) => {
    world(on)
    await selectProbe($, 'p1')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })

    const buttons = await ui.findAll({ type: 'Button' })
    const hotkeys = buttons.map(b => `${b.key}=${String(b.props.hotkey)}`).join(',')
    expect(buttons).toHaveLength(2)

    // The kit's only key act reaches a Client's onKey; try it to record the fact.
    let keyAct = 'n/a'
    try {
      await (ui as unknown as { key: (e: { key: string }) => Promise<void> }).key({ key: '1' })
      keyAct = 'accepted'
    } catch (error) {
      keyAct = `rejected (${describeError(error)})`
    }

    await ui.press({ key: 'digit' })
    const pressed = (await stateOf($, 'presses')) as string[]

    verdict(`P1 FACT: band validates hotkeys [${hotkeys}]; ui.press({key:'digit'}) -> presses=${JSON.stringify(pressed)}; ui.key('1') ${keyAct}`)
    verdict(
      'P1 VERDICT: not testable in plugin test — the kit has no composer/prompt key routing (press is by element key, key() reaches only a Client) — check live with /probe p1; docs (Button.hotkey) say a bare digit in an EMPTY composer answers a band Button, a letter never reaches it from the composer',
    )
    await ui.unmount()
  })
})

describe('P2 a mod owning ui.scroll for the AbovePrompt band', () => {
  test('tall band, person wheel answered by the mod', async ($, on) => {
    world(on)
    await selectProbe($, 'p2')

    let mounted = 'ok'
    const ui = await $.ui.mount({ ...band(10), surface: 'terminal' }).catch(error => {
      mounted = `rejected: ${describeError(error)}`

      return undefined
    })

    if (ui === undefined) {
      verdict(`P2 VERDICT: tall band tree refused at mount (${mounted})`)

      return
    }

    const before = await texts(ui)
    const result = await $.ui.scroll({
      component: 'AbovePrompt',
      requestId: BAND_ID,
      offset: 5,
      by: 5,
      bodyRows: 9,
      contentRows: 31,
      origin: { kind: 'person' },
    })
    const offset = await stateOf($, 'bandOffset')
    const after = await texts(ui)

    // Engine's own window: a hook that passes. Leave p2 to see `next` answered.
    const decisionDrawn = (await ui.findAll({ type: 'Button' })).map(b => b.key).join(',')

    verdict(
      `P2 FACT: mount of a 31-row tree at maxRows=10 ${mounted}; before[0..1]=${JSON.stringify(before.slice(0, 2))}; $.ui.scroll(person, by 5) -> ${JSON.stringify(result)}; mod offset=${String(offset)}; after[0..1]=${JSON.stringify(after.slice(0, 2))}; after has ${after.length} Text, buttons=[${decisionDrawn}]`,
    )
    expect(offset).toBe(5)

    // Scroll to the end: the decision row enters the mod's own window.
    await $.ui.scroll({
      component: 'AbovePrompt',
      requestId: BAND_ID,
      offset: 31,
      by: 100,
      bodyRows: 9,
      contentRows: 31,
      origin: { kind: 'person' },
    })
    const endButtons = (await ui.findAll({ type: 'Button' })).map(b => b.key).join(',')
    const endOffset = await stateOf($, 'bandOffset')

    verdict(
      `P2 VERDICT: a mod CAN own ui.scroll for the band — answering without next returns ${JSON.stringify(result)}, its atom moves (offset ${String(offset)}, then ${String(endOffset)} at end) and its redraw draws its own slice (${JSON.stringify(after[1] ?? '')} first after scroll; buttons at end=[${endButtons}]); the kit does not paint, so whether the engine ALSO windows that tree with scroll.bodyRows (double-scroll) is check-live`,
    )
    await ui.unmount()
  })
})

describe('P3 letter hotkeys on buttons scrolled out of the band window', () => {
  test('decision row last, engine window at top', async ($, on) => {
    world(on)
    await selectProbe($, 'p3')
    const ui = await $.ui.mount({ ...band(10, 0), surface: 'terminal' })

    const count = (await texts(ui)).length
    const result = await ui.press({ key: 'decide-y' })
    const pressed = (await stateOf($, 'presses')) as string[]

    verdict(
      `P3 FACT: tree of ${count + 1} rows at maxRows=10 offset 0; ui.press({key:'decide-y'}) on an out-of-window Button -> ${JSON.stringify(result)} presses=${JSON.stringify(pressed)} (kit press is by key: it ignores the window)`,
    )
    verdict(
      'P3 VERDICT: not testable in plugin test — the kit presses by element key and models no band window or hotkey arming — check live with /probe p3 (focus band with ctrl+x tab, press y while row 29 is out of view); docs only state the window rule for a BARE DIGIT (AbovePrompt.maxRows remark), letters unspecified',
    )
    await ui.unmount()
  })
})

describe('P4 update() started inside ui.render', () => {
  test('unawaited update that settles after the render', async ($, on) => {
    const clock = world(on)
    await selectProbe($, 'p4')
    const before = await stateOf($, 'viewedMarks')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    await clock.settle()
    await clock.advance(1000)
    const after = await stateOf($, 'viewedMarks')
    // A second render draws how the first render's unawaited write settled.
    await ui.redraw()
    const drawn = await texts(ui)
    const outcome = drawn[0] ?? ''

    verdict(`P4 FACT: viewedMarks before=${String(before)} after render+settle+advance(1000)=${String(after)}; next render drew ${JSON.stringify(outcome)}`)
    verdict(
      `P4 VERDICT: unawaited update() started in ui.render -> ${after === undefined || after === 0 ? (outcome.includes('rejected') ? 'REFUSED (promise rejects with the render-purity denial; atom unchanged; silently lost unless the mod catches it)' : 'LOST (atom unchanged, no rejection seen)') : `LANDED (atom=${String(after)})`}`,
    )
    await ui.unmount()
  })

  test('write deferred to a $.clock.after timer scheduled by the render', async ($, on) => {
    const clock = world(on)
    await selectProbe($, 'p4-timer')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    await clock.advance(10)
    const after = await stateOf($, 'viewedMarks')
    const drawn = await texts(ui)

    verdict(`P4 FACT (timer): viewedMarks=${String(after)}; drawn=${JSON.stringify(drawn)}`)
    verdict(
      `P4 VERDICT (timer): a write deferred with $.clock.after from the render -> ${typeof after === 'number' && after > 0 ? `LANDS (atom=${after}); a render that also READS that atom would redraw and reschedule on every write, so it needs a guard` : 'refused/lost too'}`,
    )
    await ui.unmount()
  })

  test('awaited update inside the render', async ($, on) => {
    const clock = world(on)
    await selectProbe($, 'p4-await')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    await clock.settle()
    const after = await stateOf($, 'viewedMarks')
    const drawn = await texts(ui)

    verdict(`P4 FACT (awaited): viewedMarks=${String(after)}; drawn=${JSON.stringify(drawn)}`)
    verdict(
      `P4 VERDICT (awaited): update() awaited in ui.render -> ${after === undefined || after === 0 ? 'refused' : 'landed'}; refusal text drawn: ${JSON.stringify(drawn[0] ?? '')}`,
    )
    await ui.unmount()
  })
})

describe('P5 Pane placement and a dock guard', () => {
  test('placement reported, close-when-dock guard', async ($, on) => {
    world(on)
    const opens: unknown[] = []
    const closes: unknown[] = []
    on('ui.open', (_, e) => {
      opens.push(e)

      return { value: { isPlaced: true } }
    })
    on('ui.close', (_, e) => {
      closes.push(e)

      return { value: undefined } as never
    })
    await selectProbe($, 'p5', { isFullscreen: true, columns: 120 })
    const openResult = await stateOf($, 'p5Open')

    const pane = (placement: 'dock' | 'inline', isFullscreen: boolean) => ({
      plugin: PLUGIN,
      component: 'Pane' as const,
      requestId: 'p5',
      viewport: { columns: 120, rows: 40, isFullscreen },
      props: {
        title: 'P5',
        isFocused: false,
        bodyColumns: placement === 'dock' ? 50 : 116,
        placement,
        scroll: { offset: 0, bodyRows: 20 },
        view: {},
      },
    })

    const dock = await $.ui.mount({ ...pane('dock', true), surface: 'terminal' })
    const dockText = (await texts(dock))[0]
    const closesAfterDock = closes.length
    await dock.unmount()

    const inline = await $.ui.mount({ ...pane('inline', false), surface: 'terminal' })
    const inlineText = (await texts(inline))[0]
    const closesAfterInline = closes.length
    await inline.unmount()

    verdict(
      `P5 FACT: $.ui.open result recorded=${String(openResult)} (the test stub's answer; isPlaced only, no placement field); dock render=${JSON.stringify(dockText)} closes=${closesAfterDock} ${JSON.stringify(closes[0] ?? null)}; inline render=${JSON.stringify(inlineText)} closes=${closesAfterInline}`,
    )
    verdict(
      `P5 VERDICT: placement is only on Pane render props (UiOpenResult has isPlaced/reason, no placement); which value fullscreen@120 vs main screen gives is the surface's — not testable (kit takes props from the test), check live with /probe p5; guard calling $.ui.close from the render when placement==='dock' ${closesAfterDock === 1 && closesAfterInline === 1 ? 'WORKS (ui.close raised once, origin plugin, not on inline)' : `observed closes dock=${closesAfterDock} inline=${closesAfterInline}`}`,
    )
  })
})

describe('P6 two band contributors composing via await next(e)', () => {
  test('two hooks in the same module', async ($, on) => {
    world(on)
    await selectProbe($, 'p6')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    const drawn = await texts(ui)

    verdict(`P6 FACT (same module): drawn=${JSON.stringify(drawn)}`)
    verdict(
      `P6 VERDICT (same module): ${drawn.includes('probes-outer') && drawn.includes('probes-inner') ? 'COMPOSES — outer hook embedding await next(e) as a child draws both' : 'does not compose'}`,
    )
    await ui.unmount()
  })

  test(
    'a second plugin (inline fixture) drawing the band',
    {
      plugins: [
        {
          name: 'other-band',
          register(on) {
            on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
              const { Box, Text } = $.ui.resolve(e)
              const beneath = await next(e)

              return (
                <Box flexDirection="column">
                  <Text>other-band</Text>
                  {beneath}
                </Box>
              )
            })
          },
        },
      ],
    },
    async ($, on) => {
      world(on)
      // The test's own ui.render hook stands for the engine's band drawing.
      on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
        const { Text } = $.ui.resolve(e)

        return <Text>engine-band</Text>
      })
      await selectProbe($, 'p6-pass')
      const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
      const drawn = await texts(ui)

      verdict(`P6 FACT (two plugins, both wrap next): drawn=${JSON.stringify(drawn)}`)
      const both = drawn.includes('other-band') && drawn.includes('probes-outer')
      verdict(
        `P6 VERDICT (two plugins): inline second plugin is POSSIBLE in the kit; ${both ? `COMPOSES — order top-down ${JSON.stringify(drawn)}` : `does not compose: ${JSON.stringify(drawn)}`}`,
      )
      await ui.unmount()
    },
  )

  test(
    'a second plugin that draws without next',
    {
      plugins: [
        {
          name: 'greedy-band',
          register(on) {
            on('ui.render', { component: 'AbovePrompt' }, async ($, e) => {
              const { Text } = $.ui.resolve(e)

              return <Text>greedy-band</Text>
            })
          },
        },
      ],
    },
    async ($, on) => {
      world(on)
      await selectProbe($, 'p6-pass')
      const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
      const drawn = await texts(ui)

      verdict(`P6 FACT (greedy second plugin): drawn=${JSON.stringify(drawn)}`)
      verdict(
        `P6 VERDICT (greedy): a contributor that does not call next ${drawn.includes('probes-outer') && drawn.includes('greedy-band') ? 'is wrapped by ours (ours sits above it in the chain)' : drawn.includes('greedy-band') ? 'hides ours (it sits above)' : 'is never reached'}; drawn=${JSON.stringify(drawn)}`,
      )
      await ui.unmount()
    },
  )
})

describe('P7 $.prompt.submit from a band press during an open question dialog', () => {
  test('submit while AskUserQuestion is pending', async ($, on) => {
    const clock = world(on)
    const events: string[] = []
    on('prompt.submit', (_, e) => {
      events.push(`prompt.submit bottom: ${JSON.stringify({ text: e.text, origin: e.origin })}`)

      return { text: e.text }
    })
    on('tool.call', { tool: 'AskUserQuestion' } as never, async () => {
      events.push('ask: open')
      await clock.sleep(5000)
      events.push('ask: answered')

      return { result: { answers: {} } } as never
    })

    await selectProbe($, 'p7')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })

    let askState = 'pending'
    const ask = $.tool
      .call({
        tool: 'AskUserQuestion',
        questions: [
          {
            question: 'Gate?',
            header: 'Gate',
            multiSelect: false,
            options: [
              { label: 'Approve', description: 'go' },
              { label: 'Reject', description: 'stop' },
            ],
          },
        ],
      } as never)
      .then(
        r => {
          askState = `resolved ${JSON.stringify(r).slice(0, 80)}`
        },
        error => {
          askState = `rejected ${describeError(error)}`
        },
      )
    await clock.settle()

    // Press while the dialog is held open on the mocked clock.
    const pressing = ui.press({ key: 'submit' })
    let pressSettled = false
    void pressing.then(() => {
      pressSettled = true
    })
    await clock.settle()
    events.push(`press settled before ask answered: ${pressSettled}`)
    await clock.advance(6000)
    await pressing
    await ask

    const presses = (await stateOf($, 'presses')) as string[]
    verdict(`P7 FACT: events=${JSON.stringify(events)} presses=${JSON.stringify(presses)} ask=${askState}`)
    verdict(
      'P7 VERDICT: not testable in plugin test — nothing sits beneath the test\'s prompt.submit hook, so the engine\'s idle queue, the dialog and the composer draft are not modelled (the kit delivers the submit to the bottom at once, as recorded) — check live with /probe p7; docs: $.prompt.submit queues "a turn of its own, once the session is idle" and resolves as that turn starts',
    )
    await ui.unmount()
  })
})

describe('P8 Input rows=3: Enter vs Shift+Enter and what reaches onSubmit', () => {
  for (const surface of ['terminal', 'desktop'] as const) {
    test(`multi-line submit on ${surface}`, async ($, on) => {
      world(on)
      await selectProbe($, 'p8')
      const ui = await $.ui.mount({ ...band(), surface })
      const field = await ui.find({ type: 'Input' })
      const text = 'line one\nline two  '

      await ui.input({ key: 'explain', text: 'line one\n', kind: 'change' })
      await ui.input({ key: 'explain', text })
      const submits = (await stateOf($, 'p8Submits')) as string[]
      const inputs = (await stateOf($, 'p8Inputs')) as string[]

      verdict(
        `P8 FACT (${surface}): Input drawn rows=${String(field?.props.rows)}; onInput saw ${JSON.stringify(inputs)}; onSubmit saw ${JSON.stringify(submits)}`,
      )
      verdict(
        `P8 VERDICT (${surface}): onSubmit receives the text whole (newlines kept, not trimmed: ${submits.at(-1)?.endsWith(JSON.stringify(text)) ? 'confirmed' : 'NOT confirmed'}); which physical key (Enter vs Shift+Enter) submits vs types a newline is not testable in plugin test — kit input() is a semantic submit/change — check live; docs: "Enter submits; a newline is typed as in the prompt box"`,
      )
      await ui.unmount()
    })
  }
})

describe('P9 context percent on session.measure, and after /compact', () => {
  test('measure before and after a compaction', async ($, on) => {
    world(on)
    mock.session(on)
    await selectProbe($, 'p9')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    const initial = await texts(ui)

    await $.session.measure({
      context: { tokens: 50_000, window: 200_000, percent: 25 },
      rateLimits: [],
      changed: ['context'],
    } as never)
    const live = await texts(ui)
    const liveSnap = await stateOf($, 'measure')

    // A compacted session: the live window has no response yet, so the engine
    // leaves tokens and percent out (SessionContextUsage doc).
    await $.session.measure({
      context: { window: 200_000 },
      rateLimits: [],
      changed: ['context'],
    } as never)
    const compacted = await texts(ui)
    const compactedSnap = await stateOf($, 'measure')

    verdict(
      `P9 FACT: initial=${JSON.stringify(initial)} live=${JSON.stringify(live)} snapshot=${JSON.stringify(liveSnap)}; after-compact=${JSON.stringify(compacted)} snapshot=${JSON.stringify(compactedSnap)}`,
    )
    verdict(
      `P9 VERDICT: session.measure carries context.percent (0-100 integer) beside tokens/window; with percent absent (post-/compact shape per type docs) the hook sees keys ${JSON.stringify((compactedSnap as { keys?: string[] } | null)?.keys)} and the band draws ${JSON.stringify(compacted[0] ?? '')}; the kit replays the shape the test gives — that the engine raises measure with percent absent right after /compact is from the type docs (inferred), check live`,
    )
    await ui.unmount()
  })
})

describe('P10 options pinned under a body that scrolls on its own', () => {
  for (const maxRows of [12, 24]) {
    test(`body of 6 rows, three options after it, at maxRows ${maxRows}`, async ($, on) => {
      world(on)
      await selectProbe($, 'p10')
      const ui = await $.ui.mount({ ...band(maxRows), surface: 'terminal' })

      const order = async () => {
        const drawn = (await ui.findAll({})) as { type: string; key?: string; text?: string }[]
        return drawn
          .filter(n => n.type === 'Button' || (n.type === 'Text' && /^line \d+$/.test(n.text ?? '')))
          .map(n => (n.type === 'Button' ? `[${String(n.key)}]` : String(n.text)))
      }

      const before = await order()
      const result = await $.ui.scroll({
        component: 'AbovePrompt',
        requestId: BAND_ID,
        offset: 5,
        by: 5,
        bodyRows: maxRows - 1,
        contentRows: 10,
        origin: { kind: 'person' },
      })
      const offset = await stateOf($, 'p10Offset')
      const after = await order()
      const body = (await ui.find({ key: 'p10-body' } as never)) as { props?: Record<string, unknown> } | undefined

      const lastLine = (list: string[]) => list.map((t, i) => (t.startsWith('line') ? i : -1)).reduce((a, b) => Math.max(a, b), -1)
      const firstOption = (list: string[]) => list.findIndex(t => t.startsWith('['))
      const optionsAfter = (list: string[]) => firstOption(list) > lastLine(list) && list.filter(t => t.startsWith('[')).length === 3

      verdict(
        `P10 FACT (maxRows ${maxRows}): body props height=${String(body?.props?.height)} overflow=${String(body?.props?.overflow)}; before=${JSON.stringify(before)}; $.ui.scroll(person, by 5) -> ${JSON.stringify(result)}; p10Offset=${String(offset)}; after=${JSON.stringify(after)}`,
      )
      expect(optionsAfter(before)).toBe(true)
      expect(optionsAfter(after)).toBe(true)
      expect(before.filter(t => t.startsWith('line'))).toHaveLength(6)
      expect(after[0]).toBe('line 06')
      verdict(
        `P10 VERDICT (maxRows ${maxRows}): structure holds — 6 body lines, then the three options, before and after a scroll the mod answers itself (body moves to "${after[0]}", options still after it); the kit does not paint and raises ui.scroll on request, so whether the engine ever sends ui.scroll to a band whose tree fits maxRows (results-live.md P2: it did not) is check-live with /probe p10`,
      )
      await ui.unmount()
    })
  }
})

describe('P11 a self-ticking surface module in the AbovePrompt band', () => {
  test('Client in the band on every surface the kit offers; its counter against the band render count', async ($, on) => {
    const clock = world(on)
    const facts: string[] = []
    const ticked: Record<string, boolean> = {}

    for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
      await selectProbe($, 'p11')
      let mounted = 'ok'
      const ui = await $.ui.mount({ ...band(), surface }).catch(error => {
        mounted = `rejected: ${describeError(error)}`

        return undefined
      })

      if (ui === undefined) {
        facts.push(`${surface}: mount ${mounted}`)
        continue
      }

      const tick = await ui.find({ key: 'p11-tick' })
      // Text elements carry no key in the kit's description: found by their text.
      const rendersText = async () => (await ui.find({ type: 'Text', text: /^band renders / }))?.text ?? '?'
      const rendersBefore = await rendersText()

      const table = (await ui.find({ type: 'Text', text: /Client in table/ }))?.text ?? '?'

      if (tick?.type !== 'Client') {
        const fallback = (await ui.find({ type: 'Text', text: /^no Client/ }))?.text
        const first = JSON.stringify(((await ui.drawn()) as { children?: unknown[] }).children?.[0] ?? null)
        facts.push(
          `${surface}: mount ok, no Client element in the drawing (${JSON.stringify(table)}; ${fallback === undefined ? `Client slot drawn as ${first}` : JSON.stringify(fallback)}), ${JSON.stringify(rendersBefore)}`,
        )
        await ui.unmount()
        continue
      }

      const tickText = async () =>
        ((await ui.findAll({ type: 'Text', in: 'p11-tick' })).map(t => t.text).join(' ') || '?')
      const tickBefore = await tickText()
      // The surface's frame clock (each surface.every timer), then the hooks' clock.
      await (ui as unknown as { advance: (ms: number) => Promise<void> }).advance(3000)
      await clock.advance(10)
      const tickAfter = await tickText()
      const rendersAfter = await rendersText()
      const mirrored = await stateOf($, 'p11Renders')
      ticked[surface] = tickBefore !== tickAfter && rendersBefore !== '?' && rendersBefore === rendersAfter

      facts.push(
        `${surface}: Client mounted (${JSON.stringify(table)}); module drew ${JSON.stringify(tickBefore)} -> after ui.advance(3000) ${JSON.stringify(tickAfter)}; band ${JSON.stringify(rendersBefore)} -> ${JSON.stringify(rendersAfter)}; p11Renders atom=${String(mirrored)}`,
      )
      await ui.unmount()
    }

    const faults = await stateOf($, 'p11Faults')
    verdict(`P11 FACT: ${facts.join(' | ')}; p11Faults=${JSON.stringify(faults)}`)
    expect(facts).toHaveLength(4)
    verdict(
      `P11 VERDICT: in the kit a Client mounts in AbovePrompt on ${Object.keys(ticked).join('+') || 'no surface'} and its surface.every counter advances without the band's ui.render running again (${Object.entries(ticked)
        .map(([s, ok]) => `${s} ${ok ? 'yes' : 'NO'}`)
        .join(', ')}); on vscode/mobile (no Client in their Elements tables) the kit still mounts the band, see FACT for whether $.ui.resolve(e) still lists Client and what the slot became — so a \`'Client' in els\` guard is not a surface test there; the kit does not paint, so whether the real terminal and desktop band repaint a ticking Client while the band itself is idle is check-live with /probe p11; docs: AbovePrompt is raised on terminal and desktop only (index.d.ts 11060), ClientSurface.every "calls fn every ms on the surface's frame clock" (1616-1619)`,
    )
  })

  test('a module that throws once its counter reaches 2: what reaches ui.fault', async ($, on) => {
    const clock = world(on)
    await selectProbe($, 'p11-fault')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    const advance = (ui as unknown as { advance: (ms: number) => Promise<void> }).advance

    let advanced = 'ok'
    try {
      await advance(3000)
    } catch (error) {
      advanced = `rejected: ${describeError(error)}`
    }
    await clock.advance(10)
    let drawn = 'ok'
    try {
      await ui.drawn({ in: 'p11-tick' })
    } catch (error) {
      drawn = `rejected: ${describeError(error)}`
    }
    const kitFaults = (await stateOf($, 'p11Faults')) as unknown[]
    const afterFault = await texts(ui)

    // The test's $ has no ui.fault call: the only way in is a real fault.
    verdict(
      `P11 FACT (fault): ui.advance(3000) ${advanced}; drawn(in p11-tick) afterwards ${drawn}; p11Faults=${JSON.stringify(kitFaults)}; band after=${JSON.stringify(afterFault)}`,
    )
    expect(afterFault.length).toBeGreaterThan(0)
    verdict(
      `P11 VERDICT (fault): ${kitFaults.length > 0 ? `the kit raises ui.fault for a module that throws while running (${JSON.stringify(kitFaults[0])}) and the band falls back` : 'the kit did not raise ui.fault for the throwing module'}; the hook records {surface, phase, reason} and passes on; a real surface's fault (desktop especially) is check-live with /probe p11-fault`,
    )
    await ui.unmount()
  })
})

describe('P12 live per-agent usage from turn.step', () => {
  test('steps of main and of subagents, usage before turn.complete, order against agent.spawn', async ($, on) => {
    const clock = world(on)
    let spawnN = 0
    const usageOf = (n: number) => ({
      input_tokens: 100 + n,
      output_tokens: 10 + n,
      cache_read_input_tokens: 1000,
      cache_creation_input_tokens: 50,
      model: 'claude-haiku-4-5',
    })
    // The model beneath: one text chunk, then the stop with usage. (An
    // `engine` chunk made up by a test has no item behind it: the kit fails it.)
    on('turn.step', async function* (_, e) {
      const usage = usageOf(e.index)
      yield { kind: 'text' as const, index: 0, text: `step ${e.index}` }
      yield { kind: 'stop' as const, stopReason: 'end_turn' as const, usage }
      return { turnId: e.turnId, index: e.index, answer: `step ${e.index}`, toolUses: [], stopReason: 'end_turn' as const, usage }
    })
    // The engine beneath agent.spawn: `sub-early` takes its first step before
    // the spawn answers (the order the kit can model), the rest after.
    on('agent.spawn', async (_, e) => {
      spawnN += 1
      const agentId = e.description === 'early' ? 'sub-early' : `sub-${spawnN}`
      if (agentId === 'sub-early') {
        const s = $.turn.step({ turnId: 'TE', index: 0, model: 'claude-haiku-4-5', messageCount: 1, agentId })
        for (let r = await s.next(); !r.done; r = await s.next()) void r
      }

      return { model: 'claude-haiku-4-5', agentId }
    })
    on('turn.complete', (_, e) => ({ text: e.answer }))

    await selectProbe($, 'p12')
    const ui = await $.ui.mount({ ...band(12), surface: 'terminal' })

    const run = async (turnId: string, index: number, agentId?: string) => {
      const s = $.turn.step({ turnId, index, model: 'claude-haiku-4-5', messageCount: 1 + index, ...(agentId ? { agentId } : {}) })
      // Read by hand: the generator's return value is the step's result.
      const chunks: unknown[] = []
      let r = await s.next()
      while (!r.done) {
        chunks.push(r.value)
        r = await s.next()
      }

      return { chunks, result: r.value }
    }

    const main0 = await run('M1', 0)
    const spawnInput = (description: string) =>
      ({
        tool_use_id: `tu-${description}`,
        prompt: 'do a thing',
        description,
        subagentType: 'general-purpose',
        provider: { plugin: 'engine', tier: 'core' },
      }) as never
    const spawned = await $.agent.spawn(spawnInput('normal'))
    const sub0 = await run('T1', 0, spawned.agentId)
    await run('T1', 1, spawned.agentId)
    const beforeComplete = ((await stateOf($, 'p12Loops')) as Record<string, { usage: unknown; completes: number }>)[String(spawned.agentId)]
    await $.turn.complete({ answer: 'done', durationMs: 5, isAborted: false, turnId: 'T1', agentId: spawned.agentId, reason: 'answer' } as never)
    const early = await $.agent.spawn(spawnInput('early'))
    await run('TX', 0, 'sub-unspawned')
    await clock.settle()

    const loops = (await stateOf($, 'p12Loops')) as Record<string, Record<string, unknown>>
    const rows = await texts(ui)
    const passedUnchanged =
      JSON.stringify(sub0.chunks) ===
        JSON.stringify([
          { kind: 'text', index: 0, text: 'step 0' },
          { kind: 'stop', stopReason: 'end_turn', usage: usageOf(0) },
        ]) && JSON.stringify(main0.result?.usage) === JSON.stringify(usageOf(0))
    const sub = loops[String(spawned.agentId)] ?? {}

    verdict(
      `P12 FACT: chunks passed unchanged=${passedUnchanged}; spawn -> ${JSON.stringify(spawned)}, early spawn -> ${JSON.stringify(early)}; ${String(spawned.agentId)} before its turn.complete: usage=${JSON.stringify(beforeComplete?.usage ?? null)} completes=${String(beforeComplete?.completes)}; loops=${JSON.stringify(
        Object.fromEntries(Object.entries(loops).map(([id, r]) => [id, { steps: r.steps, usageFrom: r.usageFrom, firstStep: r.firstStep, completes: r.completes, lastComplete: r.lastComplete }])),
      )}; band=${JSON.stringify(rows)}`,
    )
    expect(Object.keys(loops).length).toBeGreaterThan(0)
    verdict(
      `P12 VERDICT: in the kit a plugin's turn.step hook sees agentId-tagged steps (${Object.keys(loops).join(', ')}), the stop chunk carries usage, so a per-agent row has tokens after each step and before that agent's turn.complete (${sub.usageFrom === 'stop-chunk' && beforeComplete?.usage ? 'confirmed' : 'NOT confirmed'}); first-step order is recorded both ways (${String(loops['sub-early']?.firstStep)} / ${String(sub.firstStep)}), but the kit runs whatever order the test scripts — not testable in plugin test — whether a real subagent's steps reach the hook, and whether its first step can precede agent.spawn resolving, is the engine's — check live with /probe p12; docs: TurnStepInput.agentId "every other hook sees its steps", only the hook that called $.agent.spawn is stepped past (14706-14713); $.agent.spawn "runs every hook but the calling one" (3313); spawn "resolves once the subagent started" (248-249)`,
    )
    await ui.unmount()
  })
})

describe('P13 messaging a running agent, and dispatching one, from the band', () => {
  test('m sends to the latest agent, d dispatches one while working and while idle', async ($, on) => {
    const clock = world(on)
    let spawnN = 0
    const bottom: string[] = []
    on('agent.spawn', (_, e) => {
      spawnN += 1
      bottom.push(`agent.spawn bottom: ${JSON.stringify(e).slice(0, 200)}`)

      return { model: 'claude-haiku-4-5', agentId: `sub-${spawnN}` }
    })
    on('session.send', (_, e) => {
      bottom.push(`session.send bottom: to=${String(e.to)} origin=${JSON.stringify(e.origin)}`)

      return { isDelivered: true }
    })
    on('turn.complete', (_, e) => ({ text: e.answer }))

    await selectProbe($, 'p13')
    // An agent the model started (the Agent tool), which the band will message.
    await $.agent.spawn({
      tool_use_id: 'tu-model',
      prompt: 'count slowly',
      description: 'model agent',
      subagentType: 'general-purpose',
      provider: { plugin: 'engine', tier: 'core' },
    } as never)

    const working = await $.ui.mount({ ...band(14), surface: 'terminal', props: { ...band(14).props, isWorking: true } })
    const buttons = (await working.findAll({ type: 'Button' })).map(b => `${b.key}=${String(b.props.hotkey)}`).join(',')
    const sendResult = await working.press({ key: 'p13-send' })
    const dispatchWorking = await working.press({ key: 'p13-dispatch' })
    await working.unmount()

    const idle = await $.ui.mount({ ...band(14), surface: 'terminal' })
    await idle.press({ key: 'p13-dispatch' })
    // A dispatched agent's answer arrives as its own turn.complete (sub-2 is
    // the id the test's spawn answered for the first press).
    await $.turn.complete({ answer: 'papaya', durationMs: 9, isAborted: false, turnId: 'TD', agentId: 'sub-2', reason: 'answer' } as never)
    await clock.settle()
    const drawn = await texts(idle)
    await idle.unmount()

    // Control: a send the engine raises (the model's SendMessage) does reach the observer.
    const control = await $.session.send({ to: 'sub-1', text: 'control from the model', origin: { kind: 'model' } } as never)

    const lines = (await stateOf($, 'p13Log')) as string[]
    const agent = await stateOf($, 'p13Agent')
    verdict(
      `P13 FACT: control engine-raised send -> ${JSON.stringify(control)}; buttons [${buttons}]; press m -> ${JSON.stringify(sendResult)}, press d (working) -> ${JSON.stringify(dispatchWorking)}; bottom saw ${JSON.stringify(bottom)}; p13Agent=${JSON.stringify(agent)}; p13Log=${JSON.stringify(lines)}; band=${JSON.stringify(drawn.slice(0, 2))}`,
    )
    expect(lines.length).toBeGreaterThan(0)
    const sent = lines.find(l => l.startsWith('m: resolved') || l.startsWith('m: rejected')) ?? 'no m result'
    const observed = lines.some(l => l.startsWith('session.send to=') && l.includes('plugin:'))
    const controlSeen = lines.some(l => l.startsWith('session.send to=') && l.includes('origin=model'))
    const dispatched = lines.filter(l => l.startsWith('d: ') && !l.startsWith('d: spawn')).join(' / ')
    const ownHookSawDispatch = lines.some(l => l.startsWith('spawn resolved') && l.includes('probe p13'))
    const bottomSawDispatch = bottom.filter(l => l.includes('probe p13')).length
    verdict(
      `P13 VERDICT: in the kit m's $.session.send ${observed ? 'passes this plugin\'s own session.send observer (origin plugin)' : 'is NOT seen by this plugin\'s session.send observer'} (an engine-raised send ${controlSeen ? 'is' : 'is NOT'} seen by it) and settles (${sent}); d's $.agent.spawn reached the spawn chain's bottom ${bottomSawDispatch}x (working and idle) but this plugin's own agent.spawn hook ${ownHookSawDispatch ? 'saw it' : 'did NOT see it'}, and the press got (${dispatched}) — not the bottom's answer, so the kit gives no agentId to follow; not testable in plugin test — whether a running subagent reads the text mid-run or only when it next idles, and whether a real spawn from a press works mid-turn and idle and returns an agentId, are check-live with /probe p13; docs: send "Delivered means queued … never read" (12552-12553), session.receive fires for the receiver "inside its turn" (12301-12303), a finished subagent "is resumed from its transcript with the message" (12465), $.agent.spawn "runs every hook but the calling one" (3313) and a plugin's own send is one "its other hooks still see" (12537-12538) — the kit skipped this plugin's hooks for both, so the live check must show whether the observers log the band's own m and d`,
    )
  })
})

// ---------- P15–P16: A2UI in the band (plan v1.17) ----------

const A2_PATH = 'docs/plans/probes/a2ui-live/p15-band.jsonl'
const CAT = 'https://github.com/shamimfahad/adlc-toolkit/blob/main/core/ui/adlc-catalog.v1.json'

/** A file the test grows, served to the plugin's $.fs.stat / $.fs.read. */
function fileWorld(on: On, clock: ReturnType<typeof world>) {
  const file = { text: '', mtimeMs: 0, reads: 0, stats: 0, seenPath: '' }
  on('fs.stat', (_, e) => {
    file.stats += 1
    file.seenPath = e.path
    if (!e.path.endsWith(A2_PATH)) throw new Error(`ENOENT: ${e.path}`)
    return { value: { kind: 'file', size: file.text.length, mtimeMs: file.mtimeMs, isLink: false } } as never
  })
  on('fs.read', (_, e) => {
    file.reads += 1
    if (!e.path.endsWith(A2_PATH)) throw new Error(`ENOENT: ${e.path}`)
    return { value: file.text } as never
  })
  const append = async (line: unknown) => {
    file.text += `${JSON.stringify(line)}\n`
    file.mtimeMs = (await clock.now?.()) ?? file.mtimeMs + 1
    file.mtimeMs += 1
  }
  return { file, append }
}

const bandLine = (step: number, pct: number) => ({
  version: '1.0',
  updateComponents: {
    surfaceId: 'band',
    components: [
      { id: 'root', component: 'Band', state: 'running', children: ['status', 'meter'] },
      { id: 'status', component: 'StatusLine', phase: 'implement', agent: 'task-implementer', step: `step ${step}` },
      { id: 'meter', component: 'ContextMeter', pct },
    ],
  },
})

describe('P15 a 5 Hz tail of an A2UI JSONL file into the band', () => {
  for (const kind of ['changing', 'identical'] as const) {
    test(`50 ${kind} messages at 5 Hz for 10 s`, async ($, on) => {
      const clock = world(on)
      const { file, append } = fileWorld(on, clock)
      await append({ version: '1.0', createSurface: { surfaceId: 'band', catalogId: CAT } })
      await selectProbe($, `p15 ${A2_PATH}`)
      const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
      await clock.advance(400)
      const statsText = async () => (await ui.find({ type: 'Text', text: /^p15 renders / }))?.text ?? '?'
      const before = await statsText()

      const t0 = performance.now()
      for (let i = 0; i < 50; i++) {
        await append(kind === 'changing' ? bandLine(i, 40 + (i % 50)) : bandLine(0, 40))
        await clock.advance(200)
      }
      await clock.advance(400)
      const wall = performance.now() - t0
      const after = await statsText()
      const drawn = (await texts(ui)).filter(t => !t.startsWith('p15 renders')).join(' | ')
      const tail = (await stateOf($, 'p15Tail')) as Record<string, number> | null
      verdict(
        `P15 FACT (${kind}): before=${JSON.stringify(before)} after=${JSON.stringify(after)}; drawn=${JSON.stringify(drawn.slice(0, 160))}; file ${file.text.length} B, test saw stat x${file.stats} read x${file.reads} (path ${JSON.stringify(file.seenPath)}); tail atom=${JSON.stringify(tail)}; kit wall ${wall.toFixed(0)}ms for 10 s simulated`,
      )
      expect(after).not.toBe('?')
      await ui.unmount()
    })
  }

  test('growth: bytes read per change, and a compaction that shortens the file', async ($, on) => {
    const clock = world(on)
    const { file, append } = fileWorld(on, clock)
    await append({ version: '1.0', createSurface: { surfaceId: 'band', catalogId: CAT } })
    await selectProbe($, `p15 ${A2_PATH}`)
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    const N = 300
    for (let i = 0; i < N; i++) {
      await append(bandLine(i, i % 100))
      await clock.advance(200)
    }
    const grown = (await stateOf($, 'p15Tail')) as { bytesRead: number; reads: number; pollMsMax: number; pollMsTotal: number; polls: number }
    const size = file.text.length
    // A compaction (wrapup) rewrites the file shorter: one createSurface + the last state.
    file.text = `${JSON.stringify({ version: '1.0', createSurface: { surfaceId: 'band', catalogId: CAT } })}\n${JSON.stringify(bandLine(999, 12))}\n`
    file.mtimeMs += 1
    await clock.advance(400)
    const compacted = (await stateOf($, 'p15Tail')) as { restarts: number; errors: number; lastError: string | null }
    const drawn = (await texts(ui)).join(' | ')
    const perLine = Math.round(size / (N + 1))
    const linesAt4MiB = Math.floor((4 * 1024 * 1024) / perLine)
    verdict(
      `P15 FACT (growth): ${N} changes → file ${size} B (${perLine} B/line); tail read ${grown.reads}x totalling ${grown.bytesRead} B (${(grown.bytesRead / size).toFixed(0)}x the file: every change re-reads the whole file); poll max ${grown.pollMsMax.toFixed(2)}ms avg ${(grown.pollMsTotal / Math.max(1, grown.polls)).toFixed(3)}ms in the kit; after a shorter rewrite restarts=${compacted.restarts} errors=${compacted.errors} lastError=${JSON.stringify(compacted.lastError)} drawn=${JSON.stringify(drawn.slice(0, 120))}; $.fs.read rejects over 4 MiB (index.d.ts fs.read) → about ${linesAt4MiB} lines of this size before the band goes dark`,
    )
    expect(grown.reads).toBeGreaterThan(0)
    await ui.unmount()
  })

  test('watch: SessionStart answers watchPaths, FileChanged drives the read (no timer)', async ($, on) => {
    const clock = world(on)
    const { file, append } = fileWorld(on, clock)
    // The settings hooks' place: nothing beneath, so the test answers.
    on('classic.SessionStart', () => ({}) as never)
    on('classic.FileChanged', () => ({}) as never)
    await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true })
    let answer = 'n/a'
    try {
      const r = await $.classic.SessionStart({ source: 'startup', cwd: '/work' } as never)
      answer = JSON.stringify(r)
    } catch (error) {
      answer = `rejected: ${describeError(error)}`
    }
    await append({ version: '1.0', createSurface: { surfaceId: 'band', catalogId: CAT } })
    await selectProbe($, 'p15-watch')
    const ui = await $.ui.mount({ ...band(), surface: 'terminal' })
    await clock.advance(2000)
    const readsIdle = file.reads
    let raised = 'ok'
    for (let i = 0; i < 10; i++) {
      await append(bandLine(i, 50 + i))
      try {
        await $.classic.FileChanged({ file_path: `/work/${A2_PATH}`, event: 'change' } as never)
      } catch (error) {
        raised = `rejected: ${describeError(error)}`
      }
    }
    await clock.settle()
    const after = (await ui.find({ type: 'Text', text: /^watch events / }))?.text ?? '?'
    const drawn = (await texts(ui)).filter(t => !/^watch events /.test(t)).join(' | ')
    verdict(
      `P15 FACT (watch): classic.SessionStart answered ${answer}; reads in 2 s idle with no timer: ${readsIdle}; 10 FileChanged raised (${raised}) → ${JSON.stringify(after)}; drawn=${JSON.stringify(drawn.slice(0, 120))}`,
    )
    verdict(
      `P15 VERDICT (watch): ${/watchPaths/.test(answer) ? 'a mod hook CAN add watchPaths to the SessionStart answer' : 'watchPaths did NOT reach the SessionStart answer'} and a raised classic.FileChanged ${/watch events 10/.test(after) ? 'reaches it (10 of 10 drove a read)' : 'did NOT drive the reads'}, so the band can be pushed per write instead of polled at 5 Hz (zero work while nothing is written); whether the real engine watches a path a module added, how fast FileChanged arrives and whether it coalesces bursts are check-live with /probe p15-watch (RUNBOOK-a2ui.md)`,
    )
    expect(after).not.toBe('?')
    await ui.unmount()
  })

  test('verdict', async () => {
    verdict(
      'P15 VERDICT: in the kit a 5 Hz stat-then-read tail applies every change and redraws the band once per changed poll (identical messages cost no render: see FACT renders), but there is no offset read and no file watch, so each change re-reads the WHOLE file (cost grows with the file; quadratic over a REQ) and $.fs.read rejects over 4 MiB; the kit does not paint and has no CPU meter, so flicker, CPU and input lag are check-live with /probe p15 and p15-writer.mjs (RUNBOOK-a2ui.md)',
    )
  })
})

describe('P16 an A2UI GateOption against today\'s gate button', () => {
  test('same element, same submit; a GateOption written to aside:* is dropped', async ($, on) => {
    const clock = world(on)
    const { append } = fileWorld(on, clock)
    const submits: string[] = []
    on('prompt.submit', (_, e) => {
      submits.push(JSON.stringify({ text: e.text, origin: e.origin, asUser: (e as { asUser?: boolean }).asUser }))
      return { text: e.text }
    })

    const gate = 'gate:REQ-003'
    const aside = 'aside:REQ-003'
    const option = (id: string, label: string, hotkey: string, choice: string) => ({
      id,
      component: 'GateOption',
      label,
      hotkey,
      action: { event: { name: 'adlc_gate_answer', userMessage: choice, context: { req: 'REQ-003', gate: 'review', choice } } },
    })
    await append({ version: '1.0', createSurface: { surfaceId: gate, catalogId: CAT } })
    await append({
      version: '1.0',
      updateComponents: {
        surfaceId: gate,
        components: [
          { id: 'root', component: 'GateCard', reqId: 'REQ-003', gate: 'review', recommendation: 'approve', evidence: [], options: ['opt-a', 'opt-r'] },
          option('opt-a', 'Approve', 'a', 'approve'),
          option('opt-r', 'Revise', 'r', 'revise'),
        ],
      },
    })
    // The model's aside smuggles a Band and a GateOption (schema-valid A2UI: see a2ui-catalog-check/samples-hostile.jsonl).
    await append({ version: '1.0', createSurface: { surfaceId: aside, catalogId: CAT } })
    await append({
      version: '1.0',
      updateComponents: {
        surfaceId: aside,
        components: [
          { id: 'root', component: 'Callout', tone: 'info', text: 'See the plan.', children: ['f1', 'fake'] },
          { id: 'f1', component: 'FileLink', path: 'docs/plan.md' },
          option('fake', 'Ship it', 's', 'approve'),
        ],
      },
    })

    const shapeOf = async (ui: { findAll: (q: { type?: string }) => Promise<{ key?: string; props: Record<string, unknown> }[]> }) =>
      (await ui.findAll({ type: 'Button' })).map(b => `${b.key}:${String(b.props.hotkey)}:${String(b.props.label)}`)

    await selectProbe($, 'p16-today')
    const today = await $.ui.mount({ ...band(), surface: 'terminal' })
    const todayButtons = await shapeOf(today)
    await today.press({ key: 'opt-a' })
    await clock.settle()
    const todaySubmit = submits.splice(0)
    await today.unmount()

    await selectProbe($, `p16-a2ui ${A2_PATH}`)
    await clock.advance(400)
    const a2 = await $.ui.mount({ ...band(), surface: 'terminal' })
    const a2Buttons = await shapeOf(a2)
    await a2.press({ key: 'opt-a' })
    await clock.settle()
    const a2Submit = submits.splice(0)
    const droppedLine = (await a2.find({ type: 'Text', text: /^p16 dropped by ownership/ }))?.text ?? '?'
    await a2.unmount()

    const log16 = (await stateOf($, 'p16Log')) as string[]
    const sameButtons = JSON.stringify(todayButtons) === JSON.stringify(a2Buttons)
    const sameSubmit = JSON.stringify(todaySubmit) === JSON.stringify(a2Submit)
    verdict(
      `P16 FACT: today buttons=${JSON.stringify(todayButtons)} submit=${JSON.stringify(todaySubmit)} | a2ui buttons=${JSON.stringify(a2Buttons)} submit=${JSON.stringify(a2Submit)} | ${droppedLine} | p16Log=${JSON.stringify(log16)}`,
    )
    expect(todayButtons.length).toBeGreaterThan(0)
    verdict(
      `P16 VERDICT: in the kit a mapped GateOption is ${sameButtons ? 'the SAME Button (key, letter hotkey, label)' : 'a DIFFERENT Button'} as today's and its press sends ${sameSubmit ? 'the SAME $.prompt.submit (text, origin, asUser)' : 'a DIFFERENT submit'}; a GateOption the model put on aside:* never becomes a Button because the mapper drops it (A2UI itself accepts it); the closure is made by the mapper — an A2UI action is data, the engine refuses a function in a drawing (P14 v4) — so parity holds by construction only if the mapper keeps building the same element; whether focus-then-letter, the classic UserPromptSubmit hooks and the trail's gate stamp behave the same live is check-live with /probe p16-today vs p16-a2ui (RUNBOOK-a2ui.md)`,
    )
  })
})
