// Ground tiles of Великий Луг (plan M5-11, SPEC §3.7 «плавні, очерет, протоки, острів-гора»; ART-BIBLE §5 «Трава»).
// One 64×32 opaque tile per variant, laid in a land-2 zone's depth rows like the Khortytsia `ground` tiles (render
// wiring: M5-14). Every variant repeats over 64 px in x (tiles meet edge to edge); no outline, no light pass (the
// recipes place every shade; the day/night LUT grades them like land 1's ground).
// - `meadow`        the far wet meadow near the horizon: the farm's grass one step lighter (aerial perspective) with
//                   sparse sedge strokes, dithered back into the near shades over its 2 bottom rows;
// - `luh`, `-b, -c` the near floodplain meadow: lush grass with sedge tufts (reed ramp — the land's сизий green) and
//                   a wet hollow or two (grass 1 with a silt-dark centre) instead of land 1's ochre flecks;
// - `sedge`         the floor of the плавні: dense sedge over a dark wet sward, for the rows at the reed beds' feet;
// - `silt`, `silt-b` bare silt (мул) the falling water leaves: drying plates with cracks, wet hollows, a heron's
//                   tracks (a 3-toed «Ψ», ≤ 2 per tile) — what the bank shows at low water;
// - `sedge-edge`, `-b` the sedge floor giving way to the near meadow (M5-14 review, like land 1's `steppe-edge`): sedge
//                   above, the `luh` sward below, the lip wandering 2–6 px over the tile (never straight);
// - `island-shore`, `-b`, `-c` the isle's loam (each its own loam and beach mid-tile) running down to the water (M5-14 review): loam, a sandy beach (earth 4/5), a damp
//                   band (silt 1) and a wet line (silt 0) on the tile's last rows, over the channel row below;
// - `sedge-end`, `sedge-edge-end` the sedge rows' right end on the near meadow (M5-14 re-review: they stopped on a
//                   line at the Sich's seam): the row on the left, the `luh` sward from a ragged seam leaning left;
// - `island-shore-head` its left end on the meadow (M5-14 re-review): the `luh` sward on the left, the shore from a
//                   seam that leans 8–12 px over the tile's height and wanders, sand blobs out on the grass;
// - `island`, `island-b` the island's drier ground (the Sich's isle, «острів-гора»): sandy loam (earth 4/5) with
//                   sparse tufts, pebbles and bald patches — lighter and warmer than the meadow;
// - `island-edge`   the meadow (left) giving way to the isle's loam (right) over a wandering seam with grass blobs;
// - `path`, `-b, -c` the floodplain track: the farm path's packed earth, its ruts holding water (water 2/3, a lit
//                   px at a puddle's far edge) and silt smeared along the rut lips.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { grassField, pathField, pebbles } from '../../lib/recipes.ts';
import { hashAt, sedgeTuft, siltField, TILE_W, wrapNoise, wrapTile } from '../../lib/recipes-luh.ts';
import { seedOf, valueNoise } from '../../lib/noise.ts';
import { seededRng } from '../../lib/rng.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

export const LUH_TILE = { w: TILE_W, h: 32 } as const;
const { w: W, h: H } = LUH_TILE;
const HALF = W / 2;
const KEY = 4096; // Plot's row stride

export const LUH_GROUND_VARIANTS = [
  'meadow',
  'luh',
  'luh-b',
  'luh-c',
  'sedge',
  'silt',
  'silt-b',
  'island',
  'island-b',
  'island-edge',
  'path',
  'path-b',
  'path-c',
  'sedge-edge',
  'sedge-edge-b',
  'island-shore',
  'island-shore-head',
  'sedge-end',
  'sedge-edge-end',
  'island-shore-b',
  'island-shore-c',
] as const;
type Variant = (typeof LUH_GROUND_VARIANTS)[number];

/** Rows kept free of blades under a tile's top edge. */
const TOP_CLEAR = 4;

/** Bayer 2×2 rank 0..3 of (x, y). */
const bayer2 = (x: number, y: number): number => [0, 2, 3, 1][(y % 2) * 2 + (x % 2)] ?? 0;

/** Shifts every px `steps` ramp steps; the `fade` bottom rows only on a thinning Bayer share (a dithered seam). */
function shift(plot: Plot, steps: number, fade: number): void {
  for (const [key, px] of [...plot.px.entries()].sort((a, b) => a[0] - b[0])) {
    const x = key % KEY;
    const y = Math.floor(key / KEY);
    const fromBottom = H - 1 - y;
    if (fromBottom < fade && bayer2(x, y) >= (fromBottom + 1) * (4 / (fade + 1)) - 1) continue;
    plot.px.set(key, { ...px, shade: Math.max(0, px.shade + steps) });
  }
}

/** Sedge tufts on a jittered grid of `cols` × `rows` cells (one tuft per cell, some skipped by `keep`). */
function sedgeGrid(plot: Plot, seed: string, cols: number, rows: number, height: number, keep: number): void {
  const cw = W / cols;
  const ch = H / rows;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (hashAt(i, j, `${seed}:keep`) >= keep) continue;
      const cx = Math.round(i * cw + hashAt(i, j, `${seed}:x`) * cw);
      const gy = Math.round(j * ch + ch - 1 - hashAt(i, j, `${seed}:y`) * (ch / 2));
      const h = height - 1 + Math.floor(hashAt(i, j, `${seed}:h`) * 3);
      // Every blade stays ≥ TOP_CLEAR px under the tile's top edge (a blade cut by the edge reads as a flat cut under
      // the tile above, art-director M5-11 review); across the left/right edge tufts wrap (`wrapTile`).
      const foot = Math.min(H - 1, Math.max(gy, h + TOP_CLEAR));
      sedgeTuft(plot, cx, foot, h, `${seed}:${String(i)}:${String(j)}`, 2);
    }
  }
  wrapTile(plot);
}

/** A wet hollow: a 6–9 × 2–3 lens of dark sward (grass 1) with a silt-dark core and a lit lower lip (grass 3). */
function hollow(plot: Plot, cx: number, cy: number, rx: number): void {
  for (let dy = -1; dy <= 1; dy++) {
    const half = dy === 0 ? rx : rx - 2;
    for (let dx = -half; dx <= half; dx++) {
      const core = dy === 0 && Math.abs(dx) < rx - 2;
      plot.set(cx + dx, cy + dy, core ? 'silt' : 'grass', core ? 0 : 1);
    }
  }
  for (let dx = -rx + 2; dx <= rx - 2; dx++) plot.set(cx + dx, cy + 2, 'grass', 3);
}

function paintLuh(plot: Plot, seed: string): void {
  grassField(plot, { x: 0, y: 0, w: HALF, h: H }, `${seed}:a`, { tufts: 5, flecks: 0 });
  grassField(plot, { x: HALF, y: 0, w: HALF, h: H }, `${seed}:b`, { tufts: 4, flecks: 0 });
  const rng = seededRng(`${seed}:hollows`);
  const count = 1 + Math.floor(rng() * 2);
  for (let k = 0; k < count; k++) {
    hollow(plot, 8 + k * 30 + Math.floor(rng() * 16), 5 + Math.floor(rng() * 20), 3 + Math.floor(rng() * 2));
  }
  sedgeGrid(plot, seed, 4, 2, 5, 0.6);
}

function paintMeadow(plot: Plot): void {
  const seed = 'luh-ground.meadow';
  grassField(plot, { x: 0, y: 0, w: HALF, h: H }, `${seed}:a`, { tufts: 3, flecks: 0 });
  grassField(plot, { x: HALF, y: 0, w: HALF, h: H }, `${seed}:b`, { tufts: 2, flecks: 0 });
  // Sparse sedge strokes: 1-px pairs (reed 1 / reed 2), a hint of the reed beds' colour in the distance.
  for (let k = 0; k < 10; k++) {
    const x = Math.floor(hashAt(k, 0, `${seed}:sx`) * W);
    const y = 2 + Math.floor(hashAt(k, 1, `${seed}:sy`) * (H - 6));
    plot.set(x, y, 'reed', 2);
    plot.set(x, y + 1, 'reed', 1);
  }
  shift(plot, 1, 2);
}

function paintSedge(plot: Plot): void {
  const seed = 'luh-ground.sedge';
  const s = seedOf(seed);
  // A dark wet sward (grass 1) with lighter patches (grass 2, cells 16 × 4).
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) plot.set(x, y, 'grass', wrapNoise(x, y, 16, 4, s) > 0.6 ? 2 : 1);
  }
  // Wet silt showing through in short runs, 6–14 px, each drifting 1–2 rows once along its length (art-director
  // M5-11 review: full-width dark rows read as stripes when the tile repeats); x wraps the tile.
  for (let k = 0; k < 12; k++) {
    const x0 = Math.floor(hashAt(k, 0, `${seed}:run`) * W);
    const y0 = 2 + Math.floor(hashAt(k, 1, `${seed}:run`) * (H - 5));
    const len = 6 + Math.floor(hashAt(k, 2, `${seed}:run`) * 9);
    const bend = Math.floor(hashAt(k, 3, `${seed}:run`) * len);
    const drift = (hashAt(k, 4, `${seed}:run`) < 0.5 ? -1 : 1) * (1 + Math.floor(hashAt(k, 5, `${seed}:run`) * 2));
    for (let i = 0; i < len; i++) plot.set((x0 + i) % W, y0 + (i >= bend ? drift : 0), 'silt', 0);
  }
  sedgeGrid(plot, seed, 10, 4, 7, 0.6);
  // A lighter glade in the dark sward's foot (M5-21 Б3), over `sedge-edge`'s bay at the same x: together they cut the
  // dark band across both rows. Grass 2 over a round notch 13 px wide, up to 10 rows deep, a tuft in it.
  for (let x = SEDGE_GLADE - 6; x <= SEDGE_GLADE + 6; x++) {
    const d = x - SEDGE_GLADE;
    const depth = 10 - Math.floor((d * d) / 5);
    for (let y = H - depth; y < H; y++) plot.set(x, y, 'grass', (x + y) % 5 === 0 ? 3 : 2);
  }
  sedgeTuft(plot, SEDGE_GLADE, H - 2, 6, `${seed}:glade`, 2);
}
/** The sedge tile's glade column (`paintSedge`). */
const SEDGE_GLADE = 26;

function paintSilt(plot: Plot, variant: 'silt' | 'silt-b'): void {
  const seed = `luh-ground.${variant}`;
  siltField(plot, { x: 0, y: 0, w: W, h: H }, seed, variant === 'silt' ? 0.25 : 0.45);
  // A heron's tracks: a short walk of 3-toed prints (silt 0) up-right across the tile.
  const rng = seededRng(`${seed}:tracks`);
  let x = 6 + Math.floor(rng() * 20);
  let y = 22 + Math.floor(rng() * 6);
  for (let k = 0; k < 4 && x < W - 3 && y > 2; k++) {
    for (const [dx, dy] of [
      [0, 0],
      [-1, -1],
      [0, -1],
      [1, -1],
    ] as const) {
      plot.set(x + dx, y + dy, 'silt', 0);
    }
    x += 5 + Math.floor(rng() * 2);
    y -= 3 + (k % 2);
  }
}

function paintIsland(plot: Plot, variant: 'island' | 'island-b', seedKey?: string): void {
  if (variant === 'island-b') {
    // The same loam half a tile over (M5-14 review: two seeds gave two average values — a hard seam where the
    // variants met); the shift keeps every value, only the placement of patches, tufts and pebbles moves.
    const base = new Plot();
    paintIsland(base, 'island');
    for (const [key, px] of base.px) plot.set(((key % KEY) + HALF) % W, Math.floor(key / KEY), px.ramp, px.shade);
    return;
  }
  const seed = seedKey ?? `luh-ground.${variant}`;
  const s = seedOf(seed);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const n = wrapNoise(x, y, 16, 8, s) * 0.7 + wrapNoise(x, y, 4, 2, s + 3) * 0.3;
      // Sandy loam with grass patches where the noise is low (the sward holds in the hollows).
      if (n < 0.36) plot.set(x, y, 'grass', n < 0.2 ? 1 : 2);
      else plot.set(x, y, 'earth', n > 0.72 ? 5 : n > 0.5 ? 4 : 3);
    }
  }
  // Sparse tufts only on the sward patches, lit tips (grass 4/5).
  const rng = seededRng(`${seed}:tufts`);
  for (let k = 0; k < 6; k++) {
    const cx = 3 + Math.floor(rng() * (W - 6));
    const by = 4 + Math.floor(rng() * (H - 5));
    if (plot.get(cx, by)?.ramp !== 'grass') continue;
    for (let o = -1; o <= 1; o++) {
      const tall = 3 - Math.abs(o);
      for (let k2 = 0; k2 < tall; k2++) plot.set(cx + o, by - k2, 'grass', k2 === tall - 1 ? (o <= 0 ? 5 : 3) : 3);
    }
  }
  // Pebbles (the farm's recipe) on the bare loam only: the isle is granite under its soil.
  pebbles(plot, { x: 2, y: 2, w: W - 4, h: H - 4 }, seed, 4, (px, py) => plot.get(px, py)?.ramp === 'earth');
}

/**
 * Where the isle's loam meets the meadow (art-director M5-11 review, like the steppe seam ART-BIBLE §5): the `luh`
 * meadow on the left, the `island` loam on the right, the seam wandering ±6 px around x 32 down the tile, grass blobs
 * (3–6 px, a lit top px) out on the loam and bays of loam into the grass. Its edges are the two tiles' own px, so it
 * sits between a `luh` run and an `island` run.
 */
function paintIslandEdge(plot: Plot): void {
  const seed = 'luh-ground.island-edge';
  const meadow = new Plot();
  paintLuh(meadow, 'luh-ground.luh');
  const isle = new Plot();
  paintIsland(isle, 'island');
  const s = seedOf(seed);
  const seam = (y: number): number => 32 + Math.round((valueNoise(0, y, 1, 8, s) - 0.5) * 12);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const src = x < seam(y) ? meadow : isle;
      const px = src.get(x, y);
      // The isle's pebbles drop to loam here: the seam tile keeps the 4-ramp tile budget (ART-BIBLE §4).
      if (px) plot.set(x, y, px.ramp === 'plaster' ? 'earth' : px.ramp, px.ramp === 'plaster' ? 3 : px.shade);
    }
  }
  // Grass blobs on the loam side, loam bays on the grass side.
  for (let k = 0; k < 7; k++) {
    const onLoam = k % 2 === 0;
    const cy = 2 + Math.floor(hashAt(k, 0, `${seed}:blob`) * (H - 4));
    const cx = seam(cy) + (onLoam ? 3 : -4) + Math.floor(hashAt(k, 1, `${seed}:blob`) * 8) * (onLoam ? 1 : -1);
    const rx = 2 + Math.floor(hashAt(k, 2, `${seed}:blob`) * 2);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -rx + Math.abs(dy); dx <= rx - Math.abs(dy); dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 1 || x > W - 2 || y < 0 || y >= H) continue;
        if (onLoam) plot.set(x, y, 'grass', dy === -1 ? 3 : 2);
        else plot.set(x, y, 'earth', dy === -1 ? 3 : 4);
      }
    }
  }
}

/** Puddles per path variant: some tiles none, none more than two. */
const PUDDLES = { path: 1, 'path-b': 2, 'path-c': 0 } as const;

function paintPath(plot: Plot, variant: 'path' | 'path-b' | 'path-c'): void {
  // The track's bed is one (its seams meet); only the puddles differ by variant.
  pathField(plot, { seed: 'luh-ground.path', x: 0, y: 0, w: W, h: H, ruts: [11, 21], grass: { top: 3, bottom: 3 } });
  const seed = `luh-ground.${variant}`;
  // Puddles in the ruts (M5-14 review: runs on both ruts read as lane markings): 0–2 per tile, 3–7 px long at a random
  // x, one rut each and never over the other's x; water 3 on the far px, water 2 under it, silt on the rut lip.
  const rng = seededRng(`${seed}:puddles`);
  const count = PUDDLES[variant];
  const taken: [number, number][] = [];
  for (let k = 0; k < count; k++) {
    const len = 3 + Math.floor(rng() * 5);
    const x0 = Math.floor(rng() * W);
    if (taken.some(([a, b]) => x0 < b + 4 && x0 + len > a - 4)) continue;
    taken.push([x0, x0 + len]);
    const rut = k % 2 === 0 ? 11 : 21;
    for (let i = 0; i < len; i++) {
      const x = (x0 + i) % W;
      for (let y = rut - 2; y <= rut + 2; y++) {
        const px = plot.get(x, y);
        if (px?.ramp !== 'earth' || px.shade !== 2) continue;
        const above = plot.get(x, y - 1);
        plot.set(x, y, 'water', above?.ramp === 'water' ? 2 : 3);
        if (above?.ramp === 'earth') plot.set(x, y - 1, 'silt', 1);
      }
    }
  }
}

/**
 * The sedge floor over the near meadow (M5-14 review): `sedge` above a lip wandering between rows 8 and 22 (2–6 px
 * swings, two noise scales, wrapping over the tile), the `luh` sward below; the lip row itself is the meadow's dark
 * shade under its first blades.
 */
function paintSedgeEdge(plot: Plot, variant: 'sedge-edge' | 'sedge-edge-b'): void {
  const sedge = new Plot();
  paintSedge(sedge);
  const meadow = new Plot();
  paintLuh(meadow, variant === 'sedge-edge' ? 'luh-ground.luh' : 'luh-ground.luh-b');
  const s = seedOf(`luh-ground.${variant}`);
  // Bays of the meadow up through the dark sedge (M5-21 Б3, art-director M5-14 re-review: the unbroken dark band read
  // as a ruler): every variant one under the sedge tile's glade (x 26, the band cut through both rows), `b` a second
  // 32 px on — breaks 32–64 px apart. A bay is 9–11 px wide, its lip rising to the tile's top in a round notch.
  const bays = variant === 'sedge-edge' ? [SEDGE_GLADE] : [SEDGE_GLADE, SEDGE_GLADE + 32];
  const bay = (x: number): number => {
    let lift = 0;
    for (const [k, c] of bays.entries()) {
      const half = 4 + Math.floor(hashAt(k, 0, `luh-ground.${variant}:bay`) * 2);
      const d = Math.abs(x - c);
      if (d <= half) lift = Math.max(lift, 24 - Math.floor(hashAt(k, 1, `luh-ground.${variant}:bay`) * 3) - d * d);
    }
    return Math.max(0, lift);
  };
  const lip = (x: number): number =>
    Math.max(
      0,
      15 + Math.round((wrapNoise(x, 0, 16, 1, s) - 0.5) * 8 + (wrapNoise(x, 1, 4, 1, s + 1) - 0.5) * 4) - bay(x),
    );
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const src = y < lip(x) ? sedge : meadow;
      const px = src.get(x, y);
      if (px) plot.set(x, y, px.ramp, y === lip(x) ? 1 : px.shade);
    }
  }
}

/**
 * A sedge row's right end (M5-14 re-review): the row (`sedge` or `sedge-edge`) left of a seam that leans from x≈44 at
 * the top to x≈28 at the foot and wanders ±4 px, the meadow (`luh-c`) right of it, sedge tufts straying past the seam.
 */
function paintSedgeEnd(plot: Plot, variant: 'sedge-end' | 'sedge-edge-end'): void {
  const row = new Plot();
  if (variant === 'sedge-end') paintSedge(row);
  else paintSedgeEdge(row, 'sedge-edge');
  const meadow = new Plot();
  paintLuh(meadow, 'luh-ground.luh-c');
  const s = seedOf(`luh-ground.${variant}`);
  const seam = (y: number): number => 44 - Math.round((y * 16) / H) + Math.round((valueNoise(0, y, 1, 4, s) - 0.5) * 8);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = (x < seam(y) ? row : meadow).get(x, y);
      if (px) plot.set(x, y, px.ramp, px.shade);
    }
  }
  for (let k = 0; k < 3; k++) {
    const foot = 10 + k * 9;
    sedgeTuft(plot, Math.min(W - 4, seam(foot) + 3 + k * 2), foot, 5, `luh-ground.${variant}:${String(k)}`, 1);
  }
}

/**
 * The shore's left end (M5-14 re-review: the isle's shore started on a vertical line): the meadow on the left, the
 * shore from a seam that leans from x≈20 at the top to x≈10 at the water and wanders ±3 px, a few sand blobs (earth 4,
 * a lit top px) out on the grass — the beach tapering into the meadow.
 */
function paintIslandShoreHead(plot: Plot): void {
  const meadow = new Plot();
  paintLuh(meadow, 'luh-ground.luh-b');
  const shore = new Plot();
  paintIslandShore(shore, 'island-shore');
  const s = seedOf('luh-ground.island-shore-head');
  const seam = (y: number): number => 20 - Math.round((y * 10) / H) + Math.round((valueNoise(0, y, 1, 6, s) - 0.5) * 6);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const px = (x < seam(y) ? meadow : shore).get(x, y);
      if (px) plot.set(x, y, px.ramp, px.shade);
    }
  }
  for (let k = 0; k < 4; k++) {
    const cy = 6 + k * 6 + Math.floor(hashAt(k, 0, 'luh-ground.island-shore-head:blob') * 3);
    const cx = seam(cy) - 3 - Math.floor(hashAt(k, 1, 'luh-ground.island-shore-head:blob') * 4);
    for (let dx = -1; dx <= 1; dx++) plot.set(cx + dx, cy, 'earth', 4);
    plot.set(cx, cy - 1, 'earth', 5);
  }
}

/**
 * The isle's loam down to the water (M5-14 review): `island` above, a beach, a damp band and a wet line at the foot.
 * Three variants (M5-21 Б3, re-review: one tile repeated every 64 px): `-b` and `-c` carry their own loam and a bulge
 * of the beach line (±4 px) mid-tile, both fading out toward the tile's edges so any two meet, and their own damp-band
 * flecks.
 */
function paintIslandShore(plot: Plot, variant: 'island-shore' | 'island-shore-b' | 'island-shore-c'): void {
  const base = new Plot();
  paintIsland(base, 'island');
  // The variants' own loam mid-tile (its own seed), dithered into the base loam toward the tile's edges, so any two
  // variants meet on the base's columns.
  const mine = new Plot();
  if (variant !== 'island-shore') paintIsland(mine, 'island', `luh-ground.${variant}`);
  const s = seedOf('luh-ground.island-shore');
  const own = seedOf(`luh-ground.${variant}`);
  // 0 at the tile's edges, 1 mid-tile (integer: x(W − x) / (W/2)²).
  const tent = (x: number): number => (x * (W - x)) / (HALF * HALF);
  const isle = {
    get: (x: number, y: number) =>
      variant !== 'island-shore' && hashAt(x, y, `luh-ground.${variant}:loam`) < tent(x) * 1.3
        ? mine.get(x, y)
        : base.get(x, y),
  };
  const bulge = (x: number): number =>
    variant === 'island-shore' ? 0 : (wrapNoise(x, 3, 32, 1, own) - 0.5) * 8 * tent(x);
  const beach = (x: number): number => 14 + Math.round(wrapNoise(x, 0, 16, 1, s) * 5 + bulge(x));
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const b = beach(x);
      const px = isle.get(x, y);
      if (y < b) {
        if (px) plot.set(x, y, px.ramp, px.shade);
      } else if (y < H - 4) plot.set(x, y, 'earth', wrapNoise(x, y, 4, 2, s + 1) > 0.55 ? 5 : 4);
      else if (y < H - 1) plot.set(x, y, 'silt', y === H - 4 && wrapNoise(x, 2, 8, 1, own + 2) > 0.5 ? 2 : 1);
      else plot.set(x, y, 'silt', 0);
    }
  }
}

const luhGround: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-ground',
  size: LUH_TILE,
  frames: { idle: 1 },
  variants: LUH_GROUND_VARIANTS,
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, buffer, rampSize }) {
    const plot = new Plot();
    const v = variant as Variant;
    if (v === 'meadow') paintMeadow(plot);
    else if (v === 'luh' || v === 'luh-b' || v === 'luh-c') paintLuh(plot, `luh-ground.${v}`);
    else if (v === 'sedge') paintSedge(plot);
    else if (v === 'silt' || v === 'silt-b') paintSilt(plot, v);
    else if (v === 'island' || v === 'island-b') paintIsland(plot, v);
    else if (v === 'island-edge') paintIslandEdge(plot);
    else if (v === 'sedge-edge' || v === 'sedge-edge-b') paintSedgeEdge(plot, v);
    else if (v === 'island-shore' || v === 'island-shore-b' || v === 'island-shore-c') paintIslandShore(plot, v);
    else if (v === 'island-shore-head') paintIslandShoreHead(plot);
    else if (v === 'sedge-end' || v === 'sedge-edge-end') paintSedgeEnd(plot, v);
    else paintPath(plot, v);
    compose(buffer, [plot.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default luhGround;
