// The look both the builder (surfaces.ts) and the mapper (mapper.tsx) share: the palette and the story's gutter.
// A leaf: no imports, so the mapper draws without depending on the builder (ADR-005 layering, REQ-004 ARCH-002).

/** The mockup's palette, as theme keys so light and dark themes both hold. */
export const C = { v: 'autoAccept', amber: 'warning', ok: 'success', link: 'suggestion', red: 'error', faint: 'inactive', dim: 'subtle' } as const

/** The heads' column from 110 columns (the Debrief board). */
export const DEBRIEF_GUTTER = 18
