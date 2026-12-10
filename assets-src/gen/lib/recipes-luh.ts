// Pixel recipes, set 8: Великий Луг — the floodplain of land 2 (plan M5-11, ART-BIBLE §4/§5, SPEC §3.7). Shared by
// the `velykyi-luh` atlas: still water with twinkling wave dashes, silt (мул) with drying crust and cracks, sedge and
// reed blades. Land ramps (assets-src/palettes/velykyi-luh.json): reed 0 #33433d · 1 #5a6d54 · 2 #909c6d (сизий,
// glaucous green: cooler in shade, straw-warm in light), silt 0 #3a3438 (wet) · 1 #5f5a4a · 2 #8c8569 (dry crust).
// Everything periodic in x over TILE_W, so tiles meet edge to edge; only + − × ÷, floor/round and lattice hashes.
import type { IndexBuffer, RampName } from './buffer.ts';
import { rand2, seedOf } from './noise.ts';
import type { Plot } from './plot.ts';

/** Ground tile width: every x pattern repeats over it (tiles meet seamlessly). */
export const TILE_W = 64;

/** Shimmer frames of the water (a dash twinkles through short → full → dim → gone and back). */
export const SHIMMER_FRAMES = 4;

const mod = (v: number, n: number): number => ((v % n) + n) % n;
const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * Value noise periodic over `period` px in x (`period` a multiple of `cellX`), not in y: lattice columns wrap, so a
 * tile's right edge continues into its left. [0, 1).
 */
export function wrapNoise(x: number, y: number, cellX: number, cellY: number, seed: number, period = TILE_W): number {
  const cols = period / cellX;
  const fx = mod(x, period) / cellX;
  const fy = y / cellY;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = smooth(fx - ix);
  const ty = smooth(fy - iy);
  const at = (i: number, j: number): number => rand2(mod(i, cols), j, seed);
  const a = at(ix, iy);
  const b = at(ix + 1, iy);
  const c = at(ix, iy + 1);
  const d = at(ix + 1, iy + 1);
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}

/** Moves every px right of the tile (x ≥ `w`) to x − `w`, over what is there: a tuft or a stalk crossing the right
 * edge continues on the left, so the tile still meets itself. */
export function wrapTile(plot: Plot, w = TILE_W): void {
  const KEY = 4096;
  for (const [key, px] of [...plot.px.entries()].sort((a, b) => a[0] - b[0])) {
    const x = key % KEY;
    if (x < w) continue;
    plot.px.delete(key);
    plot.set(x - w, Math.floor(key / KEY), px.ramp, px.shade);
  }
}

/** Uniform [0, 1) of a lattice point keyed by a readable seed. */
export const hashAt = (x: number, y: number, key: string): number => rand2(x, y, seedOf(key));

export interface WaterSpec {
  /** Water span: rows `top` … `bottom` − 1 over columns `x0` … `x1` − 1 (`inside` may cut it further). */
  readonly x0: number;
  readonly x1: number;
  readonly top: number;
  readonly bottom: number;
  /** Shimmer frame 0 … SHIMMER_FRAMES − 1. */
  readonly frame: number;
  readonly seed: string;
  /** Per-px mask (the channel's banks, the flood's lip); default: the whole span. */
  readonly inside?: (x: number, y: number) => boolean;
  /** A 1-px lit sheen (water 6, broken) along the first row: the far bank's waterline catching the sky. */
  readonly sheen?: boolean;
  /** Dashes sparser and shorter toward `top` (one water span in depth); off for tiles that stack (default on). */
  readonly perspective?: boolean;
}

/**
 * Still water of the floodplain (ART-BIBLE §5 «Вода», the river's language at tile scale): body water 3 with soft
 * streaks of reflected sky (water 4), lighter under a far bank and a step deeper along a near one; broken horizontal
 * wave dashes 2–6 px long — light (water 5, the crest of a long one water 6) with a darker trough px (water 2) under their right end; each dash twinkles with its own phase over the
 * SHIMMER_FRAMES (short → full → dim → gone): the loop has no jump. Dashes are sparser and shorter toward the far
 * edge (`perspective`). Water px use the water ramp alone: render can tell them from the land's (M5-14 mirror
 * option).
 */
export function waterBody(plot: Plot, spec: WaterSpec): void {
  const { x0, x1, top, bottom, frame, seed } = spec;
  const inside = spec.inside ?? (() => true);
  const rows = bottom - top;
  for (let y = top; y < bottom; y++) {
    for (let x = x0; x < x1; x++) {
      if (!inside(x, y)) continue;
      // The last row before a near bank: one step deeper (the bank's shadow in the water); the 2 rows under a far bank
      // a step lighter (the sky low over it). The span's own top and bottom rows are open (tiles stack seamlessly).
      const nearBank = y + 1 < bottom && !inside(x, y + 1);
      const underFar = (y > top && !inside(x, y - 1)) || (y > top + 1 && !inside(x, y - 2));
      // Long soft streaks of reflected sky (water 4) on the body water 3, more of them toward the far edge.
      const streak = wrapNoise(x, y, 16, 1, seedOf(`${seed}:streak`)) > 0.55 + (0.3 * (y - top)) / Math.max(1, rows);
      plot.set(x, y, 'water', nearBank ? 2 : underFar || streak ? 4 : 3);
    }
  }
  if (spec.sheen) {
    for (let x = x0; x < x1; x++) {
      if (inside(x, top) && wrapNoise(x, 0, 8, 1, seedOf(`${seed}:sheen`)) > 0.42) plot.set(x, top, 'water', 6);
    }
  }
  // Dashes on every second row from the third, one per ~16 px of row, at x positions that wrap the tile.
  for (let y = top + 2; y < bottom - 1; y += 2) {
    const depth = spec.perspective === false ? 0.5 : rows > 1 ? (y - top) / (rows - 1) : 1; // 0 far … 1 near
    const per = depth < 0.35 ? 1 : depth < 0.7 ? 2 : 3;
    const count = per * Math.max(1, Math.round((x1 - x0) / TILE_W));
    for (let k = 0; k < count; k++) {
      const h = hashAt(k, y, `${seed}:dash`);
      const start = x0 + mod(Math.floor(h * TILE_W * 4) + k * 23, x1 - x0);
      const phase = Math.floor(hashAt(k, y, `${seed}:phase`) * SHIMMER_FRAMES);
      const state = mod(frame - phase, SHIMMER_FRAMES);
      if (state === 3) continue;
      const full = 2 + Math.floor(hashAt(k, y, `${seed}:len`) * (depth < 0.35 ? 2 : 5));
      const len = state === 0 ? Math.max(1, full - 2) : full;
      const lit = state === 2 ? 4 : 5;
      for (let i = 0; i < len; i++) {
        const x = x0 + mod(start - x0 + i, x1 - x0);
        if (!inside(x, y)) continue;
        // A water-6 px in every dash's lit phases (M5-14 review: the night grade sank the channel into the meadow;
        // the brightest px keep a few moonlit glints).
        plot.set(x, y, 'water', state !== 2 && i === 1 ? 6 : lit);
      }
      const tx = x0 + mod(start - x0 + len, x1 - x0);
      if (state !== 0 && inside(tx, y + 1)) plot.set(tx, y + 1, 'water', 2);
    }
  }
}

/**
 * Flood water (art-director M5-11 review: the dash water read as brick): the bulk in two neighbouring tones, water 3
 * and water 4, as long horizontal runs (8–30 px, periodic over the tile); the third tone only as short light wave
 * strokes (water 5, 2–5 px) on one row in six (rows ≡ 2 mod 6), each stroke twinkling with its own phase over the
 * SHIMMER_FRAMES like the river's dashes (ART-BIBLE §8.5). The water ramp only — M5-14 remaps these px toward the sky
 * tint. `inside` masks the span (a flood's ragged edges).
 */
export function floodWater(
  plot: Plot,
  spec: {
    x0: number;
    x1: number;
    top: number;
    bottom: number;
    frame: number;
    seed: string;
    inside?: (x: number, y: number) => boolean;
  },
): void {
  const { x0, x1, top, bottom, frame, seed } = spec;
  const inside = spec.inside ?? (() => true);
  const s = seedOf(`${seed}:runs`);
  for (let y = top; y < bottom; y++) {
    for (let x = x0; x < x1; x++) {
      if (!inside(x, y)) continue;
      // Runs: noise long in x (cells 32 px), changing every 3 rows with a row-wise jitter so no two rows share edges.
      const n = wrapNoise(x + Math.floor(hashAt(0, y, `${seed}:jit`) * 8), Math.floor(y / 3), 32, 1, s);
      plot.set(x, y, 'water', n > 0.5 ? 4 : 3);
    }
  }
  for (let y = top; y < bottom; y++) {
    if (mod(y, 6) !== 2) continue;
    for (let k = 0; k < 3; k++) {
      const phase = Math.floor(hashAt(k, y, `${seed}:phase`) * SHIMMER_FRAMES);
      const state = mod(frame - phase, SHIMMER_FRAMES);
      if (state === 3) continue;
      const start = Math.floor(hashAt(k, y, `${seed}:at`) * TILE_W) + k * 21;
      const full = 3 + Math.floor(hashAt(k, y, `${seed}:len`) * 3);
      const len = state === 1 ? full : full - 1;
      for (let i = 0; i < len; i++) {
        const x = x0 + mod(start + i, x1 - x0);
        if (inside(x, y)) plot.set(x, y, 'water', 5);
      }
    }
  }
}

/**
 * Silt (мул) over a rect: damp silt 1 with dry-crust patches (silt 2) where the noise is high, wet hollows (silt 0)
 * where it is low (`wet` 0…1 shifts the balance), and polygonal cracks (silt 0) only in the crust — a 2-px cell edge
 * plates of about 16 × 7 px, so the dry mud reads as plates, not as a grid.
 */
export function siltField(
  plot: Plot,
  area: { x: number; y: number; w: number; h: number },
  seed: string,
  wet = 0.3,
): void {
  const s = seedOf(`${seed}:silt`);
  for (let y = area.y; y < area.y + area.h; y++) {
    for (let x = area.x; x < area.x + area.w; x++) {
      const n = wrapNoise(x, y, 16, 8, s) * 0.75 + wrapNoise(x, y, 4, 4, s + 1) * 0.25;
      const dry = n > 0.5 + wet * 0.3;
      const hollow = n < 0.12 + wet * 0.3;
      let ramp: RampName = 'silt';
      let shade = dry ? 2 : hollow ? 0 : 1;
      if (dry) {
        // Cracks: the edges of a jittered 7×5 cell grid (Worley-ish by the nearest of 4 lattice seeds).
        const cell = crackCell(x, y, s);
        const right = crackCell(x + 1, y, s);
        const below = crackCell(x, y + 1, s);
        if (cell !== right || cell !== below) shade = 0;
        // A lighter crust lip on the lit (upper-left) side of a crack.
        else if (crackCell(x + 1, y + 1, s) !== cell) shade = 2;
      }
      if (!dry && !hollow && hashAt(x, y, `${seed}:speck`) < 0.015) [ramp, shade] = ['earth', 2];
      plot.set(x, y, ramp, shade);
    }
  }
}

/** Id of the crack plate px (x, y) belongs to: nearest jittered lattice seed of a 16×7 grid, periodic over TILE_W. */
function crackCell(x: number, y: number, seed: number): number {
  const cw = 16;
  const ch = 7;
  const cols = TILE_W / cw;
  const gx = Math.floor(mod(x, TILE_W) / cw);
  const gy = Math.floor(y / ch);
  let best = 0;
  let bestD = Number.POSITIVE_INFINITY;
  for (let j = gy - 1; j <= gy + 1; j++) {
    for (let i = gx - 1; i <= gx + 1; i++) {
      const sx = i * cw + rand2(mod(i, cols), j, seed + 7) * cw;
      const sy = j * ch + rand2(mod(i, cols), j, seed + 9) * ch;
      // Distance to the seed in the wrapped tile (the nearer of the two copies across the seam).
      let dx = Math.abs(mod(x, TILE_W) + 0.5 - sx);
      if (dx > TILE_W / 2) dx = TILE_W - dx;
      const dy = y + 0.5 - sy;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = mod(i, cols) * 1000 + j;
      }
    }
  }
  return best;
}

/**
 * A sedge tuft (осока): `2 × spread + 1` thin 1-px blades from one root, fanning out by whole px into a V (the outer
 * ones lean further, bowing out near the top, and stand a little shorter); root grass 1, body reed 1 on the lit left / grass 3 on the right, tips reed 2 on
 * the lit side — light grey-green blades, never a dark lump.
 */
export function sedgeTuft(plot: Plot, cx: number, ground: number, height: number, key: string, spread = 2): void {
  for (let i = -spread; i <= spread; i++) {
    const h = Math.max(2, Math.round(height * (1 - Math.abs(i) / (spread * 3 + 3)) * (0.7 + hashAt(cx, i, key) * 0.3)));
    for (let k = 0; k < h; k++) {
      // Lean: the blade's top is 2·`i` px out (the centre blade stands straight): a V that opens upward.
      const x = cx + Math.round((2 * i * k * k) / Math.max(1, (h - 1) * (h - 1)));
      const tip = k >= h - 2;
      if (k === 0) plot.set(x, ground, 'grass', 1);
      else if (tip) plot.set(x, ground - k, i <= 0 ? 'reed' : 'grass', i <= 0 ? 2 : 3);
      else plot.set(x, ground - k, i < 0 ? 'reed' : 'grass', i < 0 ? 1 : 3);
    }
  }
}

/**
 * A reed stalk (очерет) standing `height` px: a 1-px stem (reed 1 lit, reed 0 low in the clump), a blade leaf peeling
 * off a third up to one side (reed 2 on its lit top), and on some a cattail head (earth 2 lit / earth 1, 2×4) —
 * `dry` stalks are last year's straw (thatch 2 / thatch 1): straight, with 1–2 straight diagonal leaves, no head.
 * `lean` px at the top, linear; `leafAt` = the leaf's height as a share of the stalk (default a third); `rim` adds a
 * 1-px reed 2 rim on the stem's lit left side.
 */
export function reedStalk(
  plot: Plot,
  x: number,
  ground: number,
  height: number,
  lean: number,
  options: { dry?: boolean; head?: boolean; leafSide?: 1 | -1; leafAt?: number; rim?: boolean } = {},
): void {
  const ramp: RampName = options.dry === true ? 'thatch' : 'reed';
  const side = options.leafSide ?? 1;
  const k0 = Math.round(height * (options.leafAt ?? 1 / 3));
  if (options.dry === true) {
    // Last year's straw stands straight: a 1-px stem (thatch 1 low, thatch 2) and 1–2 straight diagonal leaves.
    for (let k = 0; k < height; k++) plot.set(x, ground - k, ramp, k < 3 ? 1 : 2);
    for (const [k, dir] of [
      [k0, side],
      [Math.round(height * 0.6), -side],
    ] as const) {
      for (let i = 1; i <= 4; i++) plot.set(x + dir * i, ground - k - i, ramp, 2);
    }
    return;
  }
  const at = (k: number): number => x + Math.round((lean * k) / height);
  for (let k = 0; k < height; k++) {
    plot.set(at(k), ground - k, ramp, k < 4 ? 0 : k > height - 4 ? 2 : 1);
    // A lit rim on the stem's left (sun) side above the clump's dark foot.
    if (options.rim === true && k >= 4) plot.set(at(k) - 1, ground - k, 'reed', 2);
  }
  // The leaf: up and out 3 px, then 4–5 px out and slowly down (a bow, by whole px).
  const leaf: readonly (readonly [number, number])[] = [
    [1, 1],
    [2, 2],
    [3, 2],
    [4, 3],
    [5, 3],
    [6, 3],
    [7, 2],
    [8, 1],
  ];
  for (const [dx, dy] of leaf) {
    plot.set(at(k0) + side * dx, ground - k0 - dy, ramp, dx < 4 ? 1 : 2);
  }
  if (options.head === true) {
    const hx = at(height - 3);
    for (let k = 0; k < 4; k++) {
      plot.set(hx, ground - height + 2 + k, 'earth', k === 0 ? 3 : 2);
      plot.set(hx + 1, ground - height + 2 + k, 'earth', 1);
    }
  }
}

/**
 * A prop standing in the flood (M5-21 Б3, art-director M5-14): its foot under the water — the composed frame's rows from
 * a rippled waterline down are cleared (2–3 px over the pivot row: the dark AO base and the foot's tufts must not sit
 * on the water as a flat dark slab), and a 1-px ripple (water 5) is drawn on the waterline round every stem that
 * reaches it, broken in places. Runs on the composed buffer, after the outline: the cut gets no dark rim. The render's
 * flood water shows through the cleared px; a wading frame has no cast shadow (none on water).
 */
export function wade(buf: IndexBuffer, ground: number, key: string, drown: readonly RampName[] = []): void {
  const line = (x: number): number => ground - 1 - (hashAt(x >> 2, 0, `${key}:waterline`) < 0.5 ? 1 : 0);
  const stem: boolean[] = [];
  // Foot dressing of a ramp in `drown` (a reed bed's sedge tufts) goes under whole: the water ramp takes its place in
  // the prop's 4-ramp budget.
  for (let y = 0; y < buf.height; y++) {
    for (let x = 0; x < buf.width; x++) {
      const ramp = buf.get(x, y).ramp;
      if (ramp !== null && drown.includes(ramp)) buf.clear(x, y);
    }
  }
  for (let x = 0; x < buf.width; x++) {
    const wl = line(x);
    stem.push(wl > 0 && buf.get(x, wl - 1).ramp !== null);
    for (let y = Math.max(0, wl); y < buf.height; y++) buf.clear(x, y);
  }
  for (let x = 0; x < buf.width; x++) {
    const near = stem[x - 1] === true || stem[x] === true || stem[x + 1] === true;
    if (near && hashAt(x, 1, `${key}:ripple`) > 0.25) buf.set(x, line(x), { ramp: 'water', shade: 5 });
  }
}
