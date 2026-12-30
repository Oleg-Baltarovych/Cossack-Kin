// Whole-device-px placement for DOM pixel art (plan M2-29 B1, art-director M2-14).

/**
 * Chromium paints a box with a transform (a scaled sprite, a nine-slice layer) from its layout position rounded to a
 * whole *layout* px (UI-06 spike; the icons on Linux CI, ADR 029). `unit` is that px in css px, and there are two
 * worlds. A phone lays the page out in device px (`unit` = 1/dpr): such a box already lands on the grid, and any
 * correction of ours would blur it at a fractional dpr. A browser that emulates the dpr (dev tools, Playwright) lays out
 * in css px (`unit` = 1): there the snaps below take the box the rest of the way.
 */
export function layoutUnit(dpr: number): number {
  const probe = document.createElement('i');
  // Under 1/64 css px, layout's step: nothing in css px, one step or more in device px.
  probe.style.cssText = 'position:absolute;width:.014px';
  document.body.append(probe);
  const { width } = probe.getBoundingClientRect();
  probe.remove();
  return width > 0 ? 1 / dpr : 1;
}

/** The translate (css px) that paints a transformed layer laid out at `pos` css px on `round(pos · dpr)` device px. */
export function layerSnap(pos: number, dpr: number, unit: number): number {
  return Math.round(pos * dpr) / dpr - Math.round(pos / unit) * unit;
}

/**
 * The same for a box that only its own translate moves (the raid map around its flags): Chromium keeps the fraction of
 * its layout position, so the remainder to a whole device px is all it needs — and nothing at all in device px.
 */
export function deviceSnap(pos: number, dpr: number, unit = 1): number {
  return unit === 1 ? (Math.round(pos * dpr) - pos * dpr) / dpr : 0;
}
