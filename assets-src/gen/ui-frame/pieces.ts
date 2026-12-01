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

/**
 * A 2×2 iron nail in each corner post of the frame (art-director UI-08, like the plaque's): the same in all four (lit
 * top-left stone 4, stone 2, shaded bottom-right ink 1), one px in from the outer ink edge.
 */
function frameNail(x: number, y: number, w: number, lipTop: number): Px {
  const nx = x === 1 || x === w - 3 ? 0 : x === 2 || x === w - 2 ? 1 : -1;
  const ny = y === 1 || y === lipTop - 3 ? 0 : y === 2 || y === lipTop - 2 ? 1 : -1;
  if (nx < 0 || ny < 0) return null;
  if (nx === 0 && ny === 0) return ['stone', 4];
  if (nx === 1 && ny === 1) return ['ink', 1];
  return ['stone', 2];
}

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
    // A tooth's left px catches the light — not the left corner's: under the lit post it would run the post into
    // the lip (art-director UI-08); it ends at the board's ink edge like the right post.
    if (a.y === lipTop) return a.x === start && a.x >= left ? ['wood', 1] : ['wood', 0];
    return ['ink', 0];
  }
  // The board above the lip: its own bottom edge is the row over the teeth.
  const b: At = { ...a, bottom: lipTop - 1 - a.y };
  const nail = frameNail(a.x, a.y, w, lipTop);
  if (nail) return nail;
  const d = depth(b);
  if (d === 0) return ['ink', 0];
  // Border only (no `fill`): the panel's planks show through the middle.
  if (d >= 3) return null;
  // A 2-px bevel: wood 3 → wood 2 on the lit side, ink 1 → ink 2 in the shade.
  if (litSide(b)) return d === 1 ? ['wood', 3] : ['wood', 2];
  return d === 1 ? ['ink', 1] : ['ink', 2];
}

/** Plank seam and grain columns inside the 28-px repeated tile (spacing 9, 8, 11 across the join). */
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

/**
 * Vertical grain in a 30-px repeated tile of a wood 0 body (card, plaque): 1-px wood 1 streaks at varied spacing
 * (10, 9, 11 across the join), clear of the tile's first and last column; uniform down the stretched axis.
 */
const BODY_GRAIN = [4, 14, 23];

/** The body px of a grained board: `seam` (if any) is a 1-px ink 1 plank seam in place of that grain streak. */
function grainedBody(a: At, seam?: number): Px {
  const { slice, w } = a.spec;
  if (a.x < slice[3] || a.x >= w - slice[1]) return ['wood', 0];
  const i = a.x - slice[3];
  if (i === seam) return ['ink', 1];
  return BODY_GRAIN.includes(i) ? ['wood', 1] : ['wood', 0];
}

function card(a: At): Px {
  const d = depth(a);
  if (d >= 2) return grainedBody(a);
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

/** Chamfer of the plaque's corners (px cut along the diagonal). */
const CHAMFER = 2;
/** A 2×2 nail head in each corner, its top-left px this far from the two edges: lit top-left, shaded bottom-right. */
const PEG = 2;
/** One ink 1 plank seam per 30-px tile, in place of the middle grain streak. */
const PLAQUE_SEAM = 14;

function plaque(a: At): Px {
  const corner = Math.min(a.top, a.bottom) + Math.min(a.left, a.right);
  if (corner < CHAMFER) return null;
  if (corner === CHAMFER || depth(a) === 0) return ['ink', 0];
  const d = depth(a);
  if (d === 1) return litSide(a) ? ['wood', 2] : ['ink', 1];
  // Nail heads: the same 2×2 in every corner (not mirrored), so the light always comes from the top-left.
  const { w, h } = a.spec;
  const nx = a.x === PEG || a.x === w - 2 - PEG ? 0 : a.x === PEG + 1 || a.x === w - 1 - PEG ? 1 : -1;
  const ny = a.y === PEG || a.y === h - 2 - PEG ? 0 : a.y === PEG + 1 || a.y === h - 1 - PEG ? 1 : -1;
  if (nx >= 0 && ny >= 0) {
    if (nx === 0 && ny === 0) return ['wood', 4];
    if (nx === 1 && ny === 1) return ['ink', 1];
    return ['wood', 2];
  }
  return grainedBody(a, PLAQUE_SEAM);
}

/** Two lozenges per 12-px tile: filled at 1–4, hollow at 7–10 (2-px linen between, across the join too). */
const LOZENGES = [
  { start: 1, filled: true },
  { start: 7, filled: false },
];

/** One lozenge 4 px wide (`c` = 0…3 across it) on rows 1–4: tips at the middle columns, sides at the outer ones. */
function lozenge(c: number, row: number, filled: boolean): Px {
  const tip = row === 1 || row === 4;
  if (tip) return c === 1 || c === 2 ? ['crimson', 3] : ['plaster', 4];
  if (c === 0 || c === 3) return ['crimson', 3];
  return filled ? ['crimson', 1] : ['plaster', 4];
}

/** End caps (the 6-px left/right slices): the hem, 2 px of linen, half a hollow lozenge facing the middle, 1 px of linen. */
const CAP_LINEN = 2;

function rushnyk(a: At): Px {
  const { slice } = a.spec;
  if (a.top === 0 || a.bottom === 0 || a.left === 0 || a.right === 0) return ['crimson', 1];
  const row = a.y; // 1..4
  if (a.left < slice[3]) {
    const c = a.left - 1 - CAP_LINEN; // 0, 1: the lozenge's left half
    return c === 0 || c === 1 ? lozenge(c, row, false) : ['plaster', 4];
  }
  if (a.right < slice[1]) {
    const c = 3 - (a.right - 1 - CAP_LINEN); // 3, 2: its right half
    return c === 2 || c === 3 ? lozenge(c, row, false) : ['plaster', 4];
  }
  const i = a.x - slice[3];
  for (const z of LOZENGES) {
    const c = i - z.start;
    if (c >= 0 && c <= 3) return lozenge(c, row, z.filled);
  }
  return ['plaster', 4];
}

/** The worn corners: transparent where the two edge distances add up to less than CORNER_CUT, burnt (wood 1) just inside
 * that diagonal, then one px of thatch 4. */
const CORNER_CUT = 2;
type Corner = 'tl' | 'tr' | 'bl' | 'br';
type Spots = readonly (readonly [number, number])[];
/**
 * Each corner's own wear (never mirrored), in corner coords [distance from the horizontal edge, from the vertical edge]:
 * a burn notch (`burnt` = the rim gone, `scorch` = thatch 2) biting 1–2 px into the rim, and one thatch 3 foxing
 * fleck. All inside the 8-px corner slices: the edges stay straight and stretch exactly.
 */
const WEAR: Readonly<
  Record<Corner, { readonly burnt: Spots; readonly scorch: Spots; readonly fleck: readonly [number, number] }>
> = {
  tl: {
    burnt: [[0, 5]],
    scorch: [
      [1, 4],
      [1, 5],
      [2, 5],
    ],
    fleck: [5, 6],
  },
  tr: {
    burnt: [
      [4, 0],
      [5, 0],
    ],
    scorch: [
      [4, 1],
      [5, 1],
    ],
    fleck: [3, 5],
  },
  bl: {
    burnt: [[6, 0]],
    scorch: [
      [6, 1],
      [7, 1],
    ],
    fleck: [4, 5],
  },
  br: {
    burnt: [[0, 3]],
    scorch: [
      [1, 3],
      [2, 3],
    ],
    fleck: [6, 4],
  },
};

function parchment(a: At): Px {
  // A document's surface is calm under text: straight burnt edges (exact at any stretch); the wear lives in the corners.
  const v = Math.min(a.top, a.bottom);
  const hz = Math.min(a.left, a.right);
  const { slice } = a.spec;
  if (v < slice[0] && hz < slice[3]) {
    const corner: Corner = a.top <= a.bottom ? (a.left <= a.right ? 'tl' : 'tr') : a.left <= a.right ? 'bl' : 'br';
    const wear = WEAR[corner];
    const on = (list: Spots): boolean => list.some(([pv, ph]) => pv === v && ph === hz);
    if (on(wear.burnt)) return null;
    if (on(wear.scorch)) return ['thatch', 2];
    if (wear.fleck[0] === v && wear.fleck[1] === hz) return ['thatch', 3];
  }
  const corner = v + hz;
  if (corner < CORNER_CUT) return null;
  const d = Math.min(v, hz);
  // Age toward the edge: a burnt wood rim, then thatch 4 and 5 (raid map recipe), thatch 6 inside.
  if (d === 0 || corner <= CORNER_CUT + 1) return ['wood', 1];
  if (d === 1 || corner === CORNER_CUT + 2) return ['thatch', 4];
  if (d === 2) return ['thatch', 5];
  return ['thatch', 6];
}

/**
 * The two streaks of a board (row 3 from the top, row 3 from the bottom): dashes of wood 1 over 13 of the tile's
 * 32 px (≈ 40 %), each streak its own rhythm so they never line up into a column.
 */
const BOARD_STREAK_ROW = 3;
const BOARD_DASHES: readonly (readonly [number, number])[][] = [
  [
    [2, 8],
    [15, 18],
    [24, 27],
  ],
  [
    [6, 10],
    [13, 19],
    [27, 30],
  ],
];

const dashed = (x: number, dashes: readonly (readonly [number, number])[]): boolean =>
  dashes.some(([a, b]) => x >= a && x < b);

function board(a: At): Px {
  if (a.top === 0) return ['wood', 1];
  if (a.bottom === 0) return ['ink', 1];
  const upper = BOARD_DASHES[0] ?? [];
  const lower = BOARD_DASHES[1] ?? [];
  if (a.top === BOARD_STREAK_ROW && dashed(a.x, upper)) return ['wood', 1];
  if (a.bottom === BOARD_STREAK_ROW && dashed(a.x, lower)) return ['wood', 1];
  return ['wood', 0];
}

const PAINT: Readonly<Record<FrameId, (a: At) => Px>> = {
  frame,
  panel,
  card,
  control,
  plaque,
  rushnyk,
  parchment,
  board,
};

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
