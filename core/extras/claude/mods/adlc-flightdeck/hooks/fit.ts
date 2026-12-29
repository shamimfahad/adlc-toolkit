// The one "fit as many as you can round the chosen one" window (REQ-005, QUAL-005/REFL-005): the band's chips by
// width (surfaces.ts, buildBandHead) and the navigator's REQs by height (navigator.tsx, navLines). Pure, no imports,
// so the navigator's drawing thread can load it without the builder.

/**
 * The run `[from, to)` of items that fits `room`, starting at the first `from` that keeps `sel` in view. Items are
 * taken in order until the next one would pass `room`; the first is always taken, however big.
 */
export function fitAround(sizes: readonly number[], room: number, sel: number): { from: number; to: number } {
  const fits = (from: number) => { let s = 0, n = 0; for (let i = from; i < sizes.length; i++) { s += sizes[i]!; if (s > room && n > 0) break; n++ } return n }
  let from = 0
  while (from < sel && sel >= from + fits(from)) from++
  return { from, to: from + fits(from) }
}
