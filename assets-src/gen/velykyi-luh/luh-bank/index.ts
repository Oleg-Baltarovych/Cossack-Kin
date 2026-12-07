// Берег Лугу — the near bank's edge under the river, one per water level (plan M5-11, SPEC §3.7 «рівень води»; land
// 1's `shore` in the land's material). A 64×16 decal tiled across the width at the water's lower edge (render: M5-14
// swaps the variant with `waterAt` and moves the river's last row; the strip's row WATERLINE sits on it). Rows above
// WATERLINE are drawn over the water (stems, tips), rows below over the ground tile. Binary alpha, graded with the
// ground; every pattern repeats over 64 px.
// - `low`   the water has fallen: a wet line (silt 0), then 5–8 rows of bare silt — damp silt 1 near the water with a
//           drift litter of last year's reed in tufts (thatch 1/2) and pale shell bits (plaster 3), drying to silt 2 with cracks
//           — and the meadow's ragged lip (grass 1 shade under grass 3 blades);
// - `mid`   a 1-px wet line and 2–3 rows of damp silt with sedge tufts at its edge;
// - `high`  bank-full: the grass runs to the water; sedge and young reed stand in it (stems over the waterline, a lit
//           water px at each foot), the wet line broken;
// - `flood` the water is over the meadow (the `flood` overlay covers the ground): here only grass and sedge tips
//           poke out of it, each with a 1-px reflection (water 2) under it, and a darker drowned-sward row;
// - `island` the isle's shore: a beach (earth 3–4 / silt 2) under a wet line and a warm lip, grass blobs at its edge.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { hashAt, sedgeTuft, siltField, TILE_W, wrapNoise, wrapTile } from '../../lib/recipes-luh.ts';
import { seedOf } from '../../lib/noise.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

export const LUH_BANK = { w: TILE_W, h: 16 } as const;
/** The strip's row that lies on the river's last water row's lower edge (the anchor). */
export const WATERLINE = 4;
export const WATER_LEVELS = ['low', 'mid', 'high', 'flood'] as const;
export type WaterLevelId = (typeof WATER_LEVELS)[number];

const { w: W, h: H } = LUH_BANK;

/** The meadow's lip from row `y` down: a dark shade row, blades (grass 3, lit tip grass 4) every 2–3 px. */
function grassLip(plot: Plot, edge: (x: number) => number, key: string): void {
  for (let x = 0; x < W; x++) {
    const y = edge(x);
    plot.set(x, y, 'grass', 1);
    for (let yy = y + 1; yy < H; yy++) plot.set(x, yy, 'grass', 2);
    if (hashAt(x, 0, `${key}:blade`) < 0.4) {
      plot.set(x, y, 'grass', 3);
      plot.set(x, y - 1, 'grass', hashAt(x, 1, `${key}:blade`) < 0.5 ? 4 : 3);
    }
  }
}

function paintLow(plot: Plot): void {
  const key = 'luh-bank.low';
  const s = seedOf(key);
  // Bare silt from the waterline down to a wandering edge (5–8 rows), then the meadow.
  const edge = (x: number): number => WATERLINE + 6 + Math.round(wrapNoise(x, 0, 16, 1, s) * 3);
  siltField(plot, { x: 0, y: WATERLINE, w: W, h: H - WATERLINE }, key, 0.15);
  for (let x = 0; x < W; x++) {
    plot.set(x, WATERLINE, 'silt', 0);
    // Damp near the water: the first 2 rows stay silt 1 (no crust).
    for (const y of [WATERLINE + 1, WATERLINE + 2]) plot.set(x, y, 'silt', 1);
  }
  // Drift litter on row WATERLINE + 2, shell bits now and then.
  for (let x = 0; x < W; x++) {
    const n = wrapNoise(x, 0, 8, 1, s + 5);
    // Litter in tufts (2–4 px, a px raised), not a line (art-director M5-11 review).
    if (n > 0.72) {
      plot.set(x, WATERLINE + 2, 'thatch', 1);
      if (n > 0.8) plot.set(x, WATERLINE + 1, 'thatch', 2);
    }
    if (hashAt(x, 2, `${key}:shell`) < 0.03) plot.set(x, WATERLINE + 3, 'plaster', 3);
  }
  grassLip(plot, edge, key);
}

function paintMid(plot: Plot): void {
  const key = 'luh-bank.mid';
  const s = seedOf(key);
  const edge = (x: number): number => WATERLINE + 3 + Math.round(wrapNoise(x, 0, 16, 1, s));
  for (let x = 0; x < W; x++) {
    plot.set(x, WATERLINE, 'silt', 0);
    for (let y = WATERLINE + 1; y < H; y++) plot.set(x, y, 'silt', y === WATERLINE + 1 ? 1 : 2);
  }
  grassLip(plot, edge, key);
  for (let k = 0; k < 5; k++) {
    const x = Math.floor(hashAt(k, 0, `${key}:tuft`) * W);
    sedgeTuft(plot, x, edge(x), 5 + Math.floor(hashAt(k, 1, `${key}:tuft`) * 3), `${key}:${String(k)}`, 1);
  }
  wrapTile(plot);
}

function paintHigh(plot: Plot): void {
  const key = 'luh-bank.high';
  grassLip(plot, () => WATERLINE + 1, key);
  // The wet line, broken where blades bend into the water.
  for (let x = 0; x < W; x++) if (hashAt(x, 3, `${key}:wet`) < 0.7) plot.set(x, WATERLINE, 'silt', 0);
  // Sedge and young reed standing in the water: stems up over the waterline, a lit water px at each foot.
  for (let k = 0; k < 6; k++) {
    const x = Math.floor(hashAt(k, 0, `${key}:stand`) * W);
    sedgeTuft(plot, x, WATERLINE, 4 + Math.floor(hashAt(k, 1, `${key}:stand`) * 2), `${key}:${String(k)}`, 1);
    plot.set(x - 2, WATERLINE - 1, 'water', 5);
    plot.set(x + 2, WATERLINE - 1, 'water', 4);
  }
  wrapTile(plot);
}

/**
 * The isle's shore (art-director M5-11 review): a 1-px wet dark line (silt 0) on the water side, a 1-px warm lip
 * (earth 5) on the beach's lit upper edge, a beach of earth 4 / earth 3 with dry silt 2 patches down to a ragged
 * edge wandering 3–6 px either way, and the isle's sward under it in a seam with grass blobs (like the steppe's).
 */
function paintIsland(plot: Plot): void {
  const key = 'luh-bank.island';
  const s = seedOf(key);
  const edge = (x: number): number => WATERLINE + 6 + Math.round((wrapNoise(x, 0, 16, 1, s) - 0.5) * 8);
  for (let x = 0; x < W; x++) {
    plot.set(x, WATERLINE, 'silt', 0);
    plot.set(x, WATERLINE + 1, 'earth', 5);
    for (let y = WATERLINE + 2; y < H; y++) {
      if (y >= edge(x)) {
        plot.set(x, y, 'grass', y === edge(x) ? 3 : 2);
        continue;
      }
      const n = wrapNoise(x, y, 8, 3, s + 1);
      plot.set(x, y, n < 0.3 ? 'silt' : 'earth', n < 0.3 ? 2 : n > 0.65 ? 3 : 4);
    }
  }
  // Grass blobs reaching up into the beach (2–4 px, a lit top px).
  for (let k = 0; k < 5; k++) {
    const cx = Math.floor(hashAt(k, 0, `${key}:blob`) * W);
    const w = 2 + Math.floor(hashAt(k, 1, `${key}:blob`) * 3);
    for (let i = 0; i < w; i++) {
      const x = (cx + i) % W;
      const top = edge(x) - 2;
      plot.set(x, top, 'grass', 3);
      plot.set(x, top + 1, 'grass', 2);
    }
  }
}

function paintFlood(plot: Plot): void {
  const key = 'luh-bank.flood';
  // The drowned sward under shallow water at the strip's top, the meadow's tips poking through it.
  for (let x = 0; x < W; x++) {
    for (let y = WATERLINE; y < H; y++) plot.set(x, y, 'grass', y === WATERLINE ? 1 : 2);
  }
  for (let k = 0; k < 14; k++) {
    const x = Math.floor(hashAt(k, 0, `${key}:tip`) * W);
    const y = 1 + Math.floor(hashAt(k, 1, `${key}:tip`) * (WATERLINE - 1));
    const tall = hashAt(k, 2, `${key}:tip`) < 0.4;
    plot.set(x, y, tall ? 'reed' : 'grass', tall ? 2 : 3);
    if (tall) plot.set(x, y - 1, 'reed', 2);
    // Its reflection: a dark px right under it in the water.
    if (y + 1 < WATERLINE) plot.set(x, y + 1, 'water', 2);
  }
}

const luhBank: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-bank',
  size: LUH_BANK,
  frames: { idle: 1 },
  // The water levels, plus the isle's own shore (the Sich's isle, any level).
  variants: [...WATER_LEVELS, 'island'],
  anchor: { x: 0, y: WATERLINE / H },
  generate(_rng, { variant, buffer, rampSize }) {
    const plot = new Plot();
    if (variant === 'low') paintLow(plot);
    else if (variant === 'mid') paintMid(plot);
    else if (variant === 'high') paintHigh(plot);
    else if (variant === 'island') paintIsland(plot);
    else paintFlood(plot);
    compose(buffer, [plot.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default luhBank;
