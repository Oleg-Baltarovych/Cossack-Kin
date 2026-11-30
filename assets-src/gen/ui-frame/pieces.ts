// The `ui-frame` nine-slices (ADR 014 direction A, plan UI-06; the table is src/ui/frames.ts `FRAME_SPECS`). Each piece
// is a standalone PNG `public/atlases/ui-frame-<id>.png` drawn px by px from its distances to the four sides, so
// every edge is uniform along its length (an exact `stretch`) and a repeated tile's joins match (frames.ts rules).
// Light from the top-left: lit bevels on the top and left, shade on the bottom and right; outlines `ink 0` (the
// palette's coloured dark, never #000); grain one step of contrast; crimson (the рушник) only in `rushnyk`.
// Integer math only (types.ts determinism).
import type { RampName } from '../lib/buffer.ts';
import type { SpriteGenerator } from '../lib/types.ts';
import { FRAME_SPECS, frameAtlas, type FrameId, type FrameSpec } from '../../../src/ui/frames.ts';

/** A drawn px (ramp, shade) or transparent. */
type Px = readonly [RampName, number] | null;

interface At {
  readonly x: number;
  readonly y: number;
  /** Distances to the top, left, bottom and right edge, px. */
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly spec: FrameSpec;
}

/** Nearest edge on the lit (top/left) side wins a tie: the light reaches round the top-right and bottom-left corner. */
const litSide = (a: At): boolean => Math.min(a.top, a.left) <= Math.min(a.bottom, a.right);
const depth = (a: At): number => Math.min(a.top, a.left, a.bottom, a.right);

/** The «зубці» lip under the frame: 2-px teeth, lit left px; positions along the bottom edge (frames.ts repeat rule). */
const TEETH_ROWS = 2;
const TOOTH_STARTS_CORNER = 1;
/** Tooth starts inside the 10-px repeated tile (2-px teeth, 3-px gaps; the tile's first and last column are gaps). */
const TOOTH_STARTS_TILE = [2, 7];

function frame(a: At): Px {
  const { w, h, slice } = a.spec;
  const lipTop = h - TEETH_ROWS;
  if (a.y >= lipTop) {
    const [, , , left] = slice;
    const right = w - slice[1];
    const starts =
      a.x < left
        ? [TOOTH_STARTS_CORNER]
        : a.x >= right
          ? [w - 1 - TOOTH_STARTS_CORNER - 1]
          : TOOTH_STARTS_TILE.map((s) => s + left);
    const start = starts.find((s) => a.x === s || a.x === s + 1);
    if (start === undefined) return null;
    if (a.y === lipTop) return a.x === start ? ['wood', 1] : ['wood', 0];
    return ['ink', 0];
  }
  // The board above the lip: its own bottom edge is the row over the teeth.
  const b: At = { ...a, bottom: lipTop - 1 - a.y };
  if (b.top === 0 && (b.left === 0 || b.right === 0)) return null; // rounded top corners
  const d = depth(b);
  if (d === 0) return ['ink', 0];
  if (d >= 3) return ['wood', 0];
  // A 2-px bevel: wood 3 → wood 2 on the lit side, ink 1 → ink 2 in the shade.
  if (litSide(b)) return d === 1 ? ['wood', 3] : ['wood', 2];
  return d === 1 ? ['ink', 1] : ['ink', 2];
}

/** Plank seam and grain columns inside the 27-px repeated tile (spacing 9, 8, 10 across the join). */
const PANEL_GRAIN = [4, 21];
const PANEL_SEAM = 13;

function panel(a: At): Px {
  const { slice } = a.spec;
  if (a.top === 0) return a.right === 0 ? ['wood', 1] : ['wood', 2];
  if (a.bottom === 0) return a.left === 0 ? ['wood', 1] : ['wood', 0];
  if (a.left === 0) return ['wood', 2];
  if (a.right === 0) return ['wood', 0];
  const i = a.x - slice[3];
  if (i < 0 || a.x >= a.spec.w - slice[1]) return ['wood', 1];
  if (i === PANEL_SEAM || PANEL_GRAIN.includes(i)) return ['wood', 0];
  // The plank right of the seam catches the light on its left edge.
  if (i === PANEL_SEAM + 1) return ['wood', 2];
  return ['wood', 1];
}

function card(a: At): Px {
  const d = depth(a);
  if (d >= 2) return ['wood', 0];
  // Sunken: shadow on the top and left, the lip's light on the bottom and right.
  if (litSide(a)) return d === 0 ? ['ink', 1] : ['ink', 2];
  return d === 0 ? ['wood', 2] : ['wood', 1];
}

function control(a: At): Px {
  if ((a.top === 0 || a.bottom === 0) && (a.left === 0 || a.right === 0)) return null; // rounded corners
  const d = depth(a);
  if (d === 0) return ['ink', 0];
  if (d >= 3) return ['wood', 2];
  if (litSide(a)) return d === 1 ? ['wood', 4] : ['wood', 3];
  return d === 1 ? ['wood', 0] : ['wood', 1];
}

/** Chamfer of the plaque's corners (px cut along the diagonal) and its pegs' distance from the two edges. */
const CHAMFER = 2;
const PEG = 2;

function plaque(a: At): Px {
  const corner = Math.min(a.top, a.bottom) + Math.min(a.left, a.right);
  if (corner < CHAMFER) return null;
  if (corner === CHAMFER || depth(a) === 0) return ['ink', 0];
  const d = depth(a);
  if (d === 1) return litSide(a) ? ['wood', 2] : ['ink', 1];
  const { w, h } = a.spec;
  const peg = (x: number, y: number): boolean => Math.min(y, h - 1 - y) === PEG && Math.min(x, w - 1 - x) === PEG;
  if (peg(a.x, a.y)) return ['wood', 4];
  // The peg's shadow falls to the bottom-right (on the board only; at the right and bottom pegs that is the bevel).
  if (peg(a.x - 1, a.y - 1)) return ['ink', 1];
  return ['wood', 0];
}

/** Two lozenges per 12-px tile: filled at 1–4, hollow at 7–10 (2-px linen between, across the join too). */
const LOZENGES = [
  { start: 1, filled: true },
  { start: 7, filled: false },
];

function rushnyk(a: At): Px {
  const { slice } = a.spec;
  if (a.top === 0 || a.bottom === 0 || a.left === 0 || a.right === 0) return ['crimson', 1];
  const i = a.x - slice[3];
  const row = a.y; // 1..4
  for (const z of LOZENGES) {
    const c = i - z.start; // 0..3 across the lozenge
    if (c < 0 || c > 3) continue;
    const tip = row === 1 || row === 4;
    if (tip) return c === 1 || c === 2 ? ['crimson', 3] : ['plaster', 4];
    if (c === 0 || c === 3) return ['crimson', 3];
    return z.filled ? ['crimson', 1] : ['plaster', 4];
  }
  return ['plaster', 4];
}

/** Deckle notches: positions along each edge where the rim steps one px inward (inside the repeated tile). */
const DECKLE = { top: [7, 8, 15], left: [9, 10], bottom: [6, 12, 13], right: [6, 7, 16] } as const;
/** Mottling flecks (thatch 5, 2 px wide) in the 16-px middle tile, clear of its first and last line. */
const FLECKS: readonly (readonly [number, number])[] = [
  [3, 2],
  [10, 5],
  [6, 9],
  [12, 12],
  [2, 13],
];

function parchment(a: At): Px {
  const { slice } = a.spec;
  if ((a.top === 0 || a.bottom === 0) && (a.left === 0 || a.right === 0)) return null; // worn corners
  const notched = (dist: number, along: number, list: readonly number[]): number =>
    list.includes(along) && dist <= 1 ? dist - 1 : dist;
  const top = notched(a.top, a.x, DECKLE.top);
  const bottom = notched(a.bottom, a.x, DECKLE.bottom);
  const left = notched(a.left, a.y, DECKLE.left);
  const right = notched(a.right, a.y, DECKLE.right);
  const d = Math.min(top, bottom, left, right);
  if (d < 0) return null;
  // Age toward the edge: a burnt wood rim, then thatch 4 and 5 (raid map recipe), thatch 6 inside.
  if (d === 0) return ['wood', 1];
  if (d === 1) return ['thatch', 4];
  if (d === 2) return ['thatch', 5];
  const i = a.x - slice[3];
  const j = a.y - slice[0];
  if (FLECKS.some(([fx, fy]) => j === fy && (i === fx || i === fx + 1))) return ['thatch', 5];
  return ['thatch', 6];
}

const PAINT: Readonly<Record<FrameId, (a: At) => Px>> = { frame, panel, card, control, plaque, rushnyk, parchment };

/** The standalone generator of one piece (`ui-frame-<id>`). */
export function nineSlice(id: FrameId): SpriteGenerator {
  const spec = FRAME_SPECS[id];
  const atlas = frameAtlas(id);
  return {
    atlas,
    id: atlas,
    size: { w: spec.w, h: spec.h },
    frames: { idle: 1 },
    standalone: true,
    anchor: { x: 0, y: 0 },
    generate(_rng, { buffer }) {
      for (let y = 0; y < spec.h; y++) {
        for (let x = 0; x < spec.w; x++) {
          const px = PAINT[id]({ x, y, top: y, left: x, bottom: spec.h - 1 - y, right: spec.w - 1 - x, spec });
          if (px) buffer.set(x, y, { ramp: px[0], shade: px[1] });
        }
      }
    },
  };
}
