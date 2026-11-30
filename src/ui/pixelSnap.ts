// Whole-device-px placement for DOM pixel art (plan M2-29 B1, art-director M2-14).

/**
 * Two physical models, two snaps. `deviceSnap` moves a plain box (an icon's own `translate`, its sprite scaled inside
 * it): Chromium paints that box from its 1/64-css-px layout position, so the remainder to a whole device px is all it
 * needs. A nine-slice layer is itself transformed (`scale(--px-n)`): Chromium paints such a layer from its layout
 * position rounded to a whole css px, so `frameSnap` (ui/frames.ts) corrects from there — `deviceSnap` there leaves
 * a blended column on the frame's outline (UI-06 spike).
 *
 * The box's offset (css px) to the nearest whole device px: an icon laid out after text or centred in a button lands
 * on a fraction of a device px, and at dpr 3.5 its outer outline row then blends over 1 device px (art-director M2-14).
 */
export function deviceSnap(pos: number, dpr: number): number {
  return (Math.round(pos * dpr) - pos * dpr) / dpr;
}
