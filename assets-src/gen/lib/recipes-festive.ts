// Festive cosmetics (plan M8-13, SPEC §4.2 «Набори косметики краю», §16): small overlays hung on the buildings the
// player already has — never a redraw — so one piece fits every tier of its building. Each piece is drawn at its own
// canvas origin; the generator that uses it exports where it hangs on each tier (`dx`/`lift` from the building's
// pivot, the layout files keep the same numbers and a test holds them equal). Cloth and leaves only: no `@emissive`
// (nothing here glows), no `@shadow` (it hangs on a wall or a post, inside the building's own shadow).
//   рушник   white linen with a red-and-black woven band and ornamented ends (ART-BIBLE §5: «вишивка» crimson + ink),
//            a crimson fringe; the khata's own tier-III рушник is plainer and narrower, so this one covers it.
//   вінок    a ring of green leaves with field flowers and ribbons falling from it, swaying with the wind (4 frames).
//   стрічки  a knot of ribbons streaming off a post top in the wind (4 frames).
// Integer and + − × ÷ math only (types.ts determinism).
import type { RampName } from './buffer.ts';
import type { Plot } from './plot.ts';

/** One px of a hand-drawn piece. */
type Px = readonly [RampName, number];
const W6: Px = ['plaster', 6];
const W5: Px = ['plaster', 5];
const W4: Px = ['plaster', 4];
const C3: Px = ['crimson', 3];
const C2: Px = ['crimson', 2];
const I1: Px = ['ink', 1];

/** Wind sway of a loose end by frame (whole px, a table — no trig): the 4 frames of the banners' wind cycle. */
export const FESTIVE_SWAY = [0, 1, 1, 0] as const;
const sway = (frame: number): number => FESTIVE_SWAY[frame % FESTIVE_SWAY.length] ?? 0;

// ── рушник ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Rows of the band over the opening, and the side margin of each hanging end past the opening. */
export const RUSHNYK_BAND = 3;
export const RUSHNYK_END = 2;

/** The size of a рушник piece over an opening `w` wide whose ends hang `drop` rows (plus the fringe row). */
export const rushnykSize = (w: number, drop: number): { readonly w: number; readonly h: number } => ({
  w: w + 2 * RUSHNYK_END,
  h: RUSHNYK_BAND + drop + 1,
});

/**
 * An end's woven pattern, top to bottom, one pair (outer column, inner column) per row: white, then a red band with a
 * black diamond in it (five rows) — repeated — then white and the closing red band. `drop` rows in all: most of an end
 * is red, so it reads as embroidery on the whitewash, not as more wall.
 */
function endRows(drop: number): readonly (readonly [Px, Px])[] {
  const motif: readonly (readonly [Px, Px])[] = [
    [W6, W5],
    [C3, C2],
    [C3, I1],
    [I1, C3],
    [C3, I1],
    [C3, C2],
  ];
  const rows: (readonly [Px, Px])[] = [];
  for (let k = 0; k < drop - 2; k++) rows.push(motif[k % motif.length] ?? [W6, W5]);
  rows.push([W6, W5], [C3, C2]);
  return rows;
}

/**
 * Святковий рушник over an opening `w` px wide: a 3-row band across its top (white, a red-and-black woven row, white
 * with red stitches) reaching `RUSHNYK_END` px past both jambs, the two ends hanging `drop` rows down beside the
 * opening, a crimson fringe under each; with `swag` its middle sags in a red V over the window's head. Drawn at the
 * plot's origin (the band's top-left). The lit (left) end is a step lighter than the right one.
 */
export function festiveRushnyk(plot: Plot, w: number, drop: number, swag = false): void {
  const { w: width } = rushnykSize(w, drop);
  for (let x = 0; x < width; x++) {
    plot.set(x, 0, ...(x === 0 ? W5 : W6));
    // The woven row: a red run broken by a black stitch every 4 px, white between the runs' ends.
    const m = x % 4;
    plot.set(x, 1, ...(m === 0 ? I1 : m === 2 ? W5 : C3));
    plot.set(x, 2, ...(x % 2 === 1 ? C2 : W4));
  }
  if (swag) {
    // The cloth's middle sags over the window's head in a shallow red V (2 rows at the middle, none at the jambs).
    const mid = (width - 1) / 2;
    for (let x = RUSHNYK_END + 1; x < width - RUSHNYK_END - 1; x++) {
      const depth = Math.max(0, 2 - Math.floor(Math.abs(x - mid) / 1.5));
      for (let k = 1; k <= depth; k++) plot.set(x, 2 + k, ...(k === depth ? C2 : C3));
    }
  }
  const rows = endRows(drop);
  for (const [x0, lit] of [
    [0, true],
    [width - RUSHNYK_END, false],
  ] as const) {
    rows.forEach(([outer, inner], k) => {
      const y = RUSHNYK_BAND + k;
      // The left end: outer = its left column; the right end mirrors (outer = its right column), a step darker.
      const a = lit ? outer : inner;
      const b = lit ? inner : outer;
      plot.set(x0, y, ...(lit || a[0] !== 'plaster' ? a : W4));
      plot.set(x0 + 1, y, ...(lit || b[0] !== 'plaster' ? b : W4));
    });
    // The fringe: every other px of the row under the end.
    plot.set(x0 + (lit ? 0 : 1), RUSHNYK_BAND + drop, ...C2);
  }
}

// ── вінок ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The wreath's ring (7×7, a 1-px hole in the middle) and the ribbons under it. */
const RING = ['..xxx..', '.xxxxx.', 'xxx.xxx', 'xx...xx', 'xxx.xxx', '.xxxxx.', '..xxx..'] as const;
export const WREATH_RING = 7;
/** Ribbons: column under the ring, length, colour. */
const WREATH_RIBBONS: readonly (readonly [number, number, Px])[] = [
  [2, 6, ['crimson', 3]],
  [3, 5, ['gold', 4]],
  [4, 6, ['plaster', 5]],
];
/** The canvas a wreath needs: the ring, the longest ribbon, room for the sway to the right. */
export const WREATH_SIZE = { w: WREATH_RING + 2, h: WREATH_RING + 6 } as const;
/** The px the wreath hangs from (its ring's top middle): the canvas anchor of every wreath generator. */
export const WREATH_HOOK = { x: 3, y: 0 } as const;

/** Field flowers on the ring (ring-local px): poppies, a cornflower-less steppe palette — crimson, gold, white. */
const FLOWERS: readonly (readonly [number, number, Px])[] = [
  [1, 1, ['crimson', 4]],
  [4, 0, ['gold', 4]],
  [6, 3, ['crimson', 4]],
  [0, 4, ['plaster', 6]],
  [4, 6, ['crimson', 3]],
  [5, 1, ['plaster', 6]],
];

/**
 * Вінок at the plot's origin: the leafy ring lit from the top-left (grass 5 → 3 → 2, a grass-1 rim on its lower
 * right), field flowers in it, three ribbons falling from its bottom that drift right and sway with `frame`.
 */
export function wreath(plot: Plot, frame: number): void {
  RING.forEach((row, y) => {
    for (let x = 0; x < WREATH_RING; x++) {
      if (row.charAt(x) !== 'x') continue;
      const t = x + y;
      const rim = (x >= 4 && y >= 4 && (x === 6 || y === 6 || row.charAt(x + 1) !== 'x')) || (x === 6 && y >= 3);
      const shade = rim ? 1 : t <= 4 ? 5 : t <= 7 ? (t % 2 === 0 ? 4 : 3) : 2;
      plot.set(x, y, 'grass', shade);
    }
  });
  for (const [x, y, px] of FLOWERS) plot.set(x, y, ...px);
  const s = sway(frame);
  for (const [col, len, [ramp, shade]] of WREATH_RIBBONS) {
    for (let k = 0; k < len; k++) {
      // Hang straight for two rows, then lean right a px; the tip sways with the wind.
      const dx = (k >= 2 ? 1 : 0) + (k >= 4 ? s : 0);
      plot.set(col + dx, WREATH_RING + k, ramp, k === len - 1 ? shade - 1 : shade);
    }
  }
}

// ── стрічки ─────────────────────────────────────────────────────────────────────────────────────────────────

/** Ribbons tied at the canvas's top-left px: colour and the row each streams along. */
const STREAMERS: readonly (readonly [number, number, Px])[] = [
  // row offset, length, colour
  [0, 7, ['crimson', 3]],
  [1, 6, ['gold', 4]],
  [2, 5, ['plaster', 5]],
];
export const RIBBONS_SIZE = { w: 9, h: 7 } as const;
/** The knot (the tie px): one row down, so a ribbon lifted by a gust stays on the canvas. */
export const RIBBONS_KNOT = { x: 0, y: 1 } as const;

/**
 * Стрічки: a gold knot at `RIBBONS_KNOT` and three ribbons streaming right from it with the wind, each sagging a
 * row toward its end and lifting with the gusts of `frame` (the free half waves, the tied half holds).
 */
export function ribbons(plot: Plot, frame: number): void {
  const s = sway(frame);
  for (const [row, len, [ramp, shade]] of STREAMERS) {
    for (let k = 0; k < len; k++) {
      const sag = k >= 3 ? 1 : 0;
      const wave = k >= 4 ? ((k + frame) % 2 === 0 ? -s : 0) : 0;
      plot.set(1 + k, RIBBONS_KNOT.y + row + sag + wave + (k >= 5 ? 1 : 0), ramp, k === len - 1 ? shade - 1 : shade);
    }
  }
  plot.set(RIBBONS_KNOT.x, RIBBONS_KNOT.y, 'gold', 3);
  plot.set(RIBBONS_KNOT.x, RIBBONS_KNOT.y + 1, 'gold', 2);
}
