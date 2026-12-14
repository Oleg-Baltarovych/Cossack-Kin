// Festive cosmetics (plan M8-13, SPEC §4.2 «Набори косметики краю», §16): small overlays hung on the buildings the
// player already has — never a redraw — so one piece fits every tier of its building. Each piece is drawn at its own
// canvas origin; the generator that uses it exports where it hangs on each tier (`dx`/`lift` from the building's
// pivot, the layout files keep the same numbers and a test holds them equal). Cloth and leaves only, no `@shadow` (it
// hangs on a wall or a post, inside the building's own shadow); the one glow is a рушник's inner column beside a lit
// window (its `@emissive`: the window's warm spill on the linen, art-director M8-13), never over the glass itself.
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

/** The glass rows of a `WINDOW` (recipes `windowRecipe`: rows 1–6 inside the frame, the mullion row 3 excluded). */
const GLASS_ROWS = [1, 2, 4, 5, 6] as const;

/** Options of a рушник: a swag over the window's head; `glow` takes the lit window's spill on the ends. */
export interface RushnykStyle {
  readonly swag?: boolean;
  readonly glow?: Plot;
}

/**
 * Святковий рушник over an opening `w` px wide: a 3-row band across its top (white, a red-and-black woven row, white
 * with red stitches) reaching `RUSHNYK_END` px past both jambs, the two ends hanging `drop` rows down beside the
 * opening, a crimson fringe under each. With `swag` its middle sags one red row over the window frame's head row — never
 * down to the glass (the window's `@emissive` draws over anything there at night). With `glow`, each end's inner
 * column (the one touching the window frame) beside the glass rows is a crimson-4 night spill. Drawn at the plot's
 * origin (the band's top-left). The lit (left) end is a step lighter than the right one.
 */
export function festiveRushnyk(plot: Plot, w: number, drop: number, style: RushnykStyle = {}): void {
  const { w: width } = rushnykSize(w, drop);
  for (let x = 0; x < width; x++) {
    plot.set(x, 0, ...(x === 0 ? W5 : W6));
    // The woven row: a red run broken by a black stitch every 4 px, white between the runs' ends.
    const m = x % 4;
    plot.set(x, 1, ...(m === 0 ? I1 : m === 2 ? W5 : C3));
    plot.set(x, 2, ...(x % 2 === 1 ? C2 : W4));
  }
  if (style.swag === true) {
    // The cloth's middle sags one row over the frame's head (its top row, wood): the middle 3 px, red.
    const mid = (width - 1) / 2;
    for (let x = RUSHNYK_END + 1; x < width - RUSHNYK_END - 1; x++)
      if (Math.abs(x - mid) <= 1.5) plot.set(x, RUSHNYK_BAND, ...(Math.abs(x - mid) < 1 ? C2 : C3));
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
    // The window's warm spill on the inner column, row for row with the glass beside it.
    const inner = lit ? x0 + 1 : x0;
    for (const r of GLASS_ROWS) if (r < drop) style.glow?.set(inner, RUSHNYK_BAND + r, 'crimson', 4);
  }
}

// ── вінок ───────────────────────────────────────────────────────────────────────────────────────────────────

/** A wreath's form: its ring (`x` = leaves), field flowers on it and the ribbons under it (column, length, colour). */
interface WreathForm {
  readonly ring: readonly string[];
  readonly flowers: readonly (readonly [number, number, Px])[];
  readonly ribbons: readonly (readonly [number, number, Px])[];
}

/** The small wreath (the ferry's posts): a 7×7 ring with a 1-px hole, ribbons of 5–6 px. */
const SMALL: WreathForm = {
  ring: ['..xxx..', '.xxxxx.', 'xxx.xxx', 'xx...xx', 'xxx.xxx', '.xxxxx.', '..xxx..'],
  // Poppies, a steppe palette — crimson, gold, white.
  flowers: [
    [1, 1, ['crimson', 4]],
    [4, 0, ['gold', 4]],
    [6, 3, ['crimson', 4]],
    [0, 4, ['plaster', 6]],
    [4, 6, ['crimson', 3]],
    [5, 1, ['plaster', 6]],
  ],
  ribbons: [
    [2, 6, ['crimson', 3]],
    [3, 5, ['gold', 4]],
    [4, 6, ['plaster', 5]],
  ],
};

/** The large wreath (the windmill's hub, art-director M8-13): a 9×9 ring round a 3×3 hole, ribbons of 7–8 px. */
const LARGE: WreathForm = {
  ring: [
    '...xxx...',
    '.xxxxxxx.',
    '.xxxxxxx.',
    'xxx...xxx',
    'xxx...xxx',
    'xxx...xxx',
    '.xxxxxxx.',
    '.xxxxxxx.',
    '...xxx...',
  ],
  flowers: [
    [2, 1, ['crimson', 4]],
    [5, 0, ['gold', 4]],
    [7, 2, ['plaster', 6]],
    [1, 4, ['crimson', 4]],
    [8, 4, ['crimson', 3]],
    [2, 6, ['plaster', 6]],
    [6, 7, ['crimson', 4]],
    [4, 8, ['gold', 3]],
  ],
  ribbons: [
    [3, 8, ['crimson', 3]],
    [4, 7, ['gold', 4]],
    [5, 8, ['plaster', 5]],
  ],
};

export type WreathSize = 'small' | 'large';
const FORMS: Readonly<Record<WreathSize, WreathForm>> = { small: SMALL, large: LARGE };

/** The canvas a wreath needs (the ring, the longest ribbon, room for the drift and the sway to the right). */
export function wreathSize(size: WreathSize): { readonly w: number; readonly h: number } {
  const f = FORMS[size];
  const ring = f.ring.length;
  return { w: ring + 2, h: ring + Math.max(...f.ribbons.map(([, len]) => len)) };
}
/** The px a wreath hangs from (its ring's top middle): the canvas anchor of every wreath generator. */
export function wreathHook(size: WreathSize): { readonly x: number; readonly y: number } {
  return { x: (FORMS[size].ring.length - 1) / 2, y: 0 };
}

/**
 * Вінок at the plot's origin: the leafy ring lit from the top-left (grass 5 → 3 → 2), a grass-1 rim where its lower
 * right meets the wall behind, field flowers in it, ribbons falling from its bottom that drift right and sway with
 * `frame`.
 */
export function wreath(plot: Plot, frame: number, size: WreathSize = 'small'): void {
  const { ring, flowers, ribbons: tails } = FORMS[size];
  const n = ring.length;
  const leaf = (x: number, y: number): boolean => ring[y]?.charAt(x) === 'x';
  // The hole: a gap with leaves on all four sides along its row and column; anything else off the ring is outside.
  const any = (from: number, to: number, at: (k: number) => boolean): boolean => {
    for (let k = from; k < to; k++) if (at(k)) return true;
    return false;
  };
  const hole = (x: number, y: number): boolean =>
    any(0, x, (k) => leaf(k, y)) &&
    any(x + 1, n, (k) => leaf(k, y)) &&
    any(0, y, (k) => leaf(x, k)) &&
    any(y + 1, n, (k) => leaf(x, k));
  const outside = (x: number, y: number): boolean => !leaf(x, y) && !hole(x, y);
  ring.forEach((row, y) => {
    for (let x = 0; x < n; x++) {
      if (row.charAt(x) !== 'x') continue;
      const t = x + y;
      const rim = t >= n && (outside(x + 1, y) || outside(x, y + 1));
      const shade = rim ? 1 : t <= n - 3 ? 5 : t <= n ? (t % 2 === 0 ? 4 : 3) : 2;
      plot.set(x, y, 'grass', shade);
    }
  });
  for (const [x, y, px] of flowers) plot.set(x, y, ...px);
  const s = sway(frame);
  for (const [col, len, [ramp, shade]] of tails) {
    for (let k = 0; k < len; k++) {
      // Hang straight for two rows, then lean right a px; the tip sways with the wind.
      const dx = (k >= 2 ? 1 : 0) + (k >= 4 ? s : 0);
      plot.set(col + dx, n + k, ramp, k === len - 1 ? shade - 1 : shade);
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

// ── стрічки на корогві ──────────────────────────────────────────────────────────────────────────────────────────

/**
 * A twisted pair of streamers — gold and white, two px each in turn — tied at a banner's finial (the hoist's top,
 * canvas column 0) and streaming over the cloth with the wind along the banner's top free row, a row clear of the
 * cloth at the hoist; its free half dips a row with `frame`. The festive banners' «bought» cue on the walls
 * (art-director M8-13): the Sich banner has none.
 */
export function finialStreamers(plot: Plot, frame: number): void {
  const s = sway(frame);
  for (let k = 0; k < 7; k++) {
    const px: Px = Math.floor(k / 2) % 2 === 0 ? ['gold', k === 6 ? 3 : 4] : W6;
    plot.set(k, k >= 4 ? s : 0, ...px);
  }
}
