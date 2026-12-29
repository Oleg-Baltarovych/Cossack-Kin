// The `ui-frame` nine-slice (plan UI-06; since ADR 029 the рушник alone): the one table the generator
// (assets-src/gen/ui-frame) draws and the DOM reads; each piece is its own PNG `atlases/ui-frame-<id>.png`. Pure (the generator imports it in Node). Seam rules
// of the art: .claude/rules/art.md; how the DOM draws a piece: components/FrameArt.tsx, .claude/rules/ui.md.

export const FRAME_IDS = ['rushnyk'] as const;
export type FrameId = (typeof FRAME_IDS)[number];

/** `border-image-repeat` per axis. */
export type FrameRepeat = 'stretch' | 'repeat';

export interface FrameSpec {
  /** PNG size, image px. */
  readonly w: number;
  readonly h: number;
  /** `border-image-slice` in image px: top, right, bottom, left (also the drawn border, in `--px`). */
  readonly slice: readonly [top: number, right: number, bottom: number, left: number];
  /** `border-image-repeat`: horizontal, vertical. */
  readonly repeat: readonly [horizontal: FrameRepeat, vertical: FrameRepeat];
  /** Draws the middle slice (`fill`); `false` = a border only, what lies under it shows through. */
  readonly fill: boolean;
}

/**
 * `rushnyk`: the 6-px cross-stitch strip (crimson on linen) with end caps — only in ADR 029's places; a short strip's
 * width is `rushnykWidth(n)` (caps + whole 12-px tiles), or the ends cut a lozenge. Every other box is drawn by CSS
 * (components/Surface.tsx).
 */
export const FRAME_SPECS: Readonly<Record<FrameId, FrameSpec>> = {
  rushnyk: { w: 24, h: 6, slice: [0, 6, 0, 6], repeat: ['repeat', 'repeat'], fill: true },
};

/** The рушник's repeated tile, image px (two lozenges). */
export const RUSHNYK_TILE = 12;

/** A рушник strip's width in image px (logical px) for `tiles` ≥ 1 whole tiles between its two end caps. */
export function rushnykWidth(tiles: number): number {
  const { slice } = FRAME_SPECS.rushnyk;
  return slice[3] + Math.max(1, Math.floor(tiles)) * RUSHNYK_TILE + slice[1];
}

/**
 * Whether a `w` × `h` box (logical px) draws the piece's repeated tiles on whole image px. `repeat` centres its tile:
 * when the box's length and the PNG's differ in parity the tile sits half an image px off — 1.5 device px at dpr 3, a
 * nearest-sampling tie that jogs edges by a device px (UI-06 review). Every repeated PNG length is even (tested), so a
 * box with a repeated piece is an even number of logical px long on that axis.
 */
export function repeatFits(id: FrameId, w: number, h: number): boolean {
  const spec = FRAME_SPECS[id];
  const fits = (repeat: FrameRepeat, box: number, png: number): boolean =>
    repeat === 'stretch' || (box - png) % 2 === 0;
  return fits(spec.repeat[0], w, spec.w) && fits(spec.repeat[1], h, spec.h);
}

/** A layer's length on one axis (image px) and how far it starts before its host (image px, centred overshoot). */
export interface FrameFit {
  readonly length: number;
  readonly shift: number;
}

/**
 * The layer's length for a host `exact` image px long on one axis (UI-08 review). A host on whole logical px keeps its
 * length (`repeatFits` is its own contract). A fractional one — a full-width box at 412@3.5 is 360.5 px — would tie a
 * repeated tile to half an image px (a 2-device-px sliver of a tooth at the end): the layer takes the shortest length
 * ≥ the host whose difference from the PNG is even, and overhangs both ends by the same amount.
 */
export function frameFit(repeat: FrameRepeat, png: number, exact: number): FrameFit {
  const whole = Math.round(exact);
  if (repeat === 'stretch' || Math.abs(exact - whole) < 0.01) return { length: whole, shift: 0 };
  let length = Math.ceil(exact);
  if ((length - png) % 2 !== 0) length += 1;
  return { length, shift: (length - exact) / 2 };
}

/** The standalone atlas (and PNG name without `.png`) of a piece. */
export const frameAtlas = (id: FrameId): string => `ui-frame-${id}`;

const px = (n: number): string => `${String(n)}px`;

/** The piece's `border-width` on its decoration layer (1 css px = 1 image px there). */
export function frameBorderWidth(id: FrameId): string {
  return FRAME_SPECS[id].slice.map(px).join(' ');
}

/** The `border-image` shorthand of a piece whose PNGs live under `dir`. */
export function frameBorderImage(id: FrameId, dir: string): string {
  const { slice, repeat, fill } = FRAME_SPECS[id];
  const fillWord = fill ? ' fill' : '';
  return `url("${dir}${frameAtlas(id)}.png") ${slice.join(' ')}${fillWord} / ${frameBorderWidth(id)} / 0 ${repeat.join(' ')}`;
}

/** Where CSS custom properties go (an element's `style`). */
export interface StyleTarget {
  readonly style: { setProperty(name: string, value: string): void };
}

/** Writes `--frame-<id>` (the `border-image` value) and `--frame-<id>-border` (its widths) for every piece on `root`. */
export function applyFrames(root: StyleTarget, dir: string): void {
  for (const id of FRAME_IDS) {
    root.style.setProperty(`--frame-${id}`, frameBorderImage(id, dir));
    root.style.setProperty(`--frame-${id}-border`, frameBorderWidth(id));
  }
}

/**
 * The translate (css px) that paints a decoration layer laid out at `pos` css px (its host's padding-box edge) where
 * the host's own box lands, `round(pos · dpr)` device px. Chromium paints a transformed layer from its layout position
 * rounded to a whole css px (UI-06 spike: an odd css px is half a device px off at 412@3.5), so the correction starts
 * there. Measured on Chromium (emulated DSF) only: re-check on Android WebView (M9) and WKWebView (M8).
 */
export function frameSnap(pos: number, dpr: number): number {
  return Math.round(pos * dpr) / dpr - Math.round(pos);
}
