"""Gate reply lock (adlc-flightdeck, stays 0.11.0).

A gate reply sent from the cockpit unlocked as soon as the main turn ended, even when Claude had
dispatched the work to a background agent and the gate marker was unchanged, so the card offered the
same gate again and a second press sent a duplicate reply. The reply now holds until the gate moves on.

Usage: python3 -I fix-gate-reply-lock.py <mod folder> [<repo root>]   (idempotent)
"""
import sys, pathlib
p = pathlib.Path(sys.argv[1]) / 'hooks' / 'register.tsx'
s = p.read_text()
def rep(old, new):
    global s
    if new in s: return
    assert s.count(old) == 1, ('not unique/missing', old[:80], s.count(old))
    s = s.replace(old, new)

# 1. pending remembers which gate it answered (the marker's mtime) and whether its turn has started
rep("const pendingA = atom({ plugin: 'adlc-flightdeck', key: 'pending' } as const, null as { req: string; at: number } | null)",
    "// A reply holds until the gate it answered moves on (its marker rewritten or gone), not just until a turn ends —\n"
    "// a turn can end with the work still running in a background agent, and the card must not offer the gate again meanwhile.\n"
    "const pendingA = atom({ plugin: 'adlc-flightdeck', key: 'pending' } as const, null as { req: string; at: number; marker?: number | null; started?: boolean } | null)")

# 2. scan: release on a moved marker, or a reply whose turn never started
rep("""  // A reply sent whose turn never completed (dropped, the session restarted): let the bar go after the gate moved or 10 min.
  const pend = await read($, pendingA)
  if (pend && (!reqs.some(r => r.id === pend.req && r.waiting) || now - pend.at > 600_000)) await update($, pendingA, () => null)""",
"""  // A reply holds until its gate moves on: the marker rewritten (the next card) or gone. A reply whose turn never
  // started (dropped, the session restarted) lets go after 10 min.
  const pend = await read($, pendingA)
  if (pend) {
    const at = reqs.find(r => r.id === pend.req && r.waiting)
    const moved = !at || (pend.marker != null && at.waitingSince !== pend.marker)
    if (moved || (!pend.started && now - pend.at > 600_000)) await update($, pendingA, () => null)
  }""")

# 3. sendReply records the marker it answers
rep("  await update($, pendingA, () => ({ req: r.id, at }))",
    "  await update($, pendingA, () => ({ req: r.id, at, marker: r.waitingSince ?? null, started: false }))")
rep(" * Sends a gate reply as the user's own words. One click, one reply: `pending` holds until the\n * next main-loop turn completes.",
    " * Sends a gate reply as the user's own words. One click, one reply: `pending` holds until the\n * gate moves on (see `releasePending`).")

# 4. turn.start marks the reply picked up
rep("""  on('turn.start', async ($, e, next) => {
    if (!e.agentId) busy = true
    return next(e)""",
"""  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      busy = true
      const pend = await read($, pendingA)
      if (pend && !pend.started) await update($, pendingA, p => (p ? { ...p, started: true } : p)) // the reply was picked up
    }
    return next(e)""")

# 5. turn.complete: release only when nothing is still working on the reply
rep("""        busy = false // the main loop's turn is over: compact can run, and a reply the pane sent has been picked up
        if (await read($, pendingA)) await update($, pendingA, () => null)""",
"""        busy = false // the main loop's turn is over: compact can run
        await releasePending($, e.isAborted)""")

# helper, placed before compactNow's doc comment
rep("""/**
 * Compacts: with instructions built from the REQ's state""",
"""/**
 * The main loop's turn ended. The reply it carried is done unless an agent it dispatched is still flying
 * (a background fixer): then the card stays `sent` until the gate moves on (the scan's rule) or that work lands
 * and the next main turn ends. An aborted turn always lets go, so a stopped run never leaves the card locked.
 */
async function releasePending($: Dollar, aborted: boolean) {
  const pend = await read($, pendingA)
  if (!pend) return
  const working = (await read($, lanesA)).some(l => l.endedAt === null && (l.req === pend.req || l.req === null))
  if (aborted || !working) await update($, pendingA, () => null)
}

/**
 * Compacts: with instructions built from the REQ's state""")

# 6. GATE line while sent: say which round is running, and for how long
rep("""        return line('✓', C.ok, `sent${(c.n === 3 || c.n === 4) && v.m ? ` · viewed ${v.n}/${v.m}` : ''}`)""",
"""        const working = !busy && lanes.some(l => l.endedAt === null && (l.req === live.id || l.req === null))
        return line('✓', C.ok, `sent${last ? ` · ${last.decision}` : ''} — round ${Math.max(rounds.length, 1)} ${working ? 'working' : 'in progress'} · ${clock(now - pending.at)}${(c.n === 3 || c.n === 4) && v.m ? ` · viewed ${v.n}/${v.m}` : ''}`)""")

p.write_text(s)
print('ok')

t = pathlib.Path(sys.argv[1]) / 'types' / 'index.d.ts'
u = t.read_text()
old = "      pending: { req: string; at: number } | null"
new = "      /** `marker` = the answered gate's `.awaiting-approval` mtime; `started` = its turn began. */\n      pending: { req: string; at: number; marker?: number | null; started?: boolean } | null"
if new not in u:
    assert u.count(old) == 1
    t.write_text(u.replace(old, new))
print('types ok')

# regression test
tp = pathlib.Path(sys.argv[1]) / 'tests' / 'flightdeck.test.tsx'
tt = tp.read_text()
if "describe('gate reply lock'" not in tt:
    tt = tt.rstrip('\n') + '\n' + """
describe('gate reply lock', () => {
  test('a reply holds while an agent works for it: the turn ending does not offer the gate again; an aborted turn lets go', async ($, on) => {
    atGate(on, { lanes: [{ ...lane, endedAt: null }] }) // a fixer the reply's turn sent to the background, still flying
    const sent: string[] = []
    on('prompt.submit', async ($, e) => { sent.push(e.text); return { text: e.text } })
    on('turn.start', async () => ({ turnId: 't1' }))
    on('turn.complete', async () => ({ text: '' }))
    const end = (isAborted: boolean) => $.turn.complete({ turnId: 't1', usage: {}, reason: isAborted ? 'aborted' : 'answer', isAborted, answer: '' } as never)
    let ui = await mountPane($, 'terminal')
    await ui.press({ key: 'opt-approve' })
    await settle(() => sent.length > 0)
    await ui.unmount()
    await end(false) // Claude ends its turn; the marker is unchanged and the fixer still flies
    ui = await mountPane($, 'terminal')
    expect(await ui.find({ type: 'Text', text: /sent.* — round 1 working/ })).toBeDefined()
    await ui.press({ key: 'opt-approve' })
    await settle(() => false)
    expect(sent.length).toBe(1) // one click, one reply: the gate is not offered again
    await ui.unmount()
    await end(true) // a stopped run never leaves the card locked
    ui = await mountPane($, 'terminal')
    expect(await ui.find({ type: 'Text', text: /awaiting — implement/ })).toBeDefined()
    await ui.unmount()
  })
})
"""
    tp.write_text(tt)
print('test ok')

# CHANGELOG
if len(sys.argv) > 2:
    cp = pathlib.Path(sys.argv[2]) / 'CHANGELOG.md'
    c = cp.read_text()
    entry = """### Fix: a gate reply holds until the gate moves on (`adlc-flightdeck` v0.11.0) **[tooling]**

A reply pressed in the cockpit unlocked the gate as soon as Claude's turn ended. When Claude sent the work to a background agent (a review `fix all` round) and ended its turn, the marker was unchanged, so the card showed the same gate as awaiting with live options; a second press sent a duplicate reply, which was also counted as a round (`round 4` for round 3).

- The pending reply records the marker it answered. It lets go when the marker is rewritten or removed, when a turn ends with no agent still flying for that REQ, when a turn is aborted, or after 10 min if its turn never started. Typed replies are never held.
- While held, the GATE line reads `sent · <decision> — round N working · m:ss` and the options stay dimmed.
- Mod tests +1 (`gate reply lock`). Patch: `docs/plans/patches/fix-gate-reply-lock.py`.

"""
    if 'a gate reply holds until the gate moves on' not in c:
        anchor = '## [1.14.0]'
        assert c.count(anchor) == 1
        c = c.replace(anchor, entry + anchor)
        cp.write_text(c)
    print('changelog ok')
