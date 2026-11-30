// The `ui-frame` nine-slices (ADR 014, plan UI-06): one table that the generator (assets-src/gen/ui-frame) draws and the
// DOM reads. CSS `border-image` cannot crop a region of an atlas, so each piece is its own PNG
// (`public/atlases/ui-frame-<id>.png`, a standalone image of `pnpm sprites`). Pure data and string helpers only: the
// generator imports this module in Node (no DOM, no `import.meta.env`).
//
// Seam rules the art keeps (tested in gen-ui-frame.test.ts):
// - an axis that stretches has edges (and a middle) uniform along it, so a stretch of any length is exact;
// - an axis that repeats has equal first and last lines in its tile, and the line next to the tile on each side is
//   the same too: a tile cut by `repeat`'s centring (half an image px at an odd length) shows nothing at the join;
// - at most one axis repeats, except where the box keeps the tile's length (the рушник's height): repeating both axes
//   at a half-px phase jogs a tile's edges by one device px inside an image px at dpr 3 (UI-06 spike).
//
// The DOM draws a piece on a decoration layer at 1 css px per image px, scaled by `--px-n` and moved onto whole device
// px (components/FrameArt.tsx): at 412@3.5 a plain `border-image` in `--px` lands its slices on whole css px, not on the
// 4-device-px grid (UI-06 seam spike, plan «Результат»).

export const FRAME_IDS = ['frame', 'panel', 'card', 'control', 'plaque', 'rushnyk', 'parchment'] as const;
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
}

/**
 * - `frame`: dark oak (wood 0) with a 2-px bevel lit from the top-left and a «зубці» lip along the bottom edge (HUD,
 *   the sheet's top, a window's border);
 * - `panel`: wood 1 planks with sparse vertical grain, one step of contrast (boards, a window's body, the tab bar);
 * - `card`: sunken wood 0; `control`: raised wood 2 (pressed = a CSS shift); `plaque`: a heading board with pegs;
 * - `rushnyk`: the 6-px cross-stitch strip (crimson on linen) — only in ADR 014's three places;
 * - `parchment`: document windows (direction B, from the raid map's recipe).
 */
export const FRAME_SPECS: Readonly<Record<FrameId, FrameSpec>> = {
  frame: { w: 18, h: 12, slice: [3, 4, 5, 4], repeat: ['repeat', 'stretch'] },
  panel: { w: 31, h: 8, slice: [1, 2, 1, 2], repeat: ['repeat', 'stretch'] },
  card: { w: 8, h: 8, slice: [2, 2, 2, 2], repeat: ['stretch', 'stretch'] },
  control: { w: 10, h: 10, slice: [3, 3, 3, 3], repeat: ['stretch', 'stretch'] },
  plaque: { w: 12, h: 12, slice: [4, 4, 4, 4], repeat: ['stretch', 'stretch'] },
  rushnyk: { w: 16, h: 6, slice: [0, 2, 0, 2], repeat: ['repeat', 'repeat'] },
  parchment: { w: 24, h: 24, slice: [4, 4, 4, 4], repeat: ['stretch', 'stretch'] },
};

/** The standalone atlas (and PNG name without `.png`) of a piece. */
export const frameAtlas = (id: FrameId): string => `ui-frame-${id}`;

const px = (n: number): string => `${String(n)}px`;

/** The piece's `border-width` on its decoration layer (1 css px = 1 image px there). */
export function frameBorderWidth(id: FrameId): string {
  return FRAME_SPECS[id].slice.map(px).join(' ');
}

/** The `border-image` shorthand of a piece whose PNGs live under `dir` (the middle is filled). */
export function frameBorderImage(id: FrameId, dir: string): string {
  const { slice, repeat } = FRAME_SPECS[id];
  return `url("${dir}${frameAtlas(id)}.png") ${slice.join(' ')} fill / ${frameBorderWidth(id)} / 0 ${repeat.join(' ')}`;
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
 * The translate (css px) that puts a decoration layer laid out at `pos` css px onto a whole device px. Chromium paints
 * a transformed layer from its layout position rounded to a whole css px (measured at 412@3.5 in the UI-06 spike: an
 * odd css px is half a device px off), so the correction is taken from that painted position, not from `pos`; at an
 * integer dpr it is 0. (Unlike `deviceSnap` for icons, which left the layer's anti-aliased edge on the frame's outline.)
 */
export function frameSnap(pos: number, dpr: number): number {
  const painted = Math.round(pos) * dpr;
  return (Math.round(painted) - painted) / dpr;
}
