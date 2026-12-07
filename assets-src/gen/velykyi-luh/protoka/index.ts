// Протока — a channel of the плавні running across a ground row (plan M5-11, SPEC §3.7 «плавні, протоки, острів»):
// between the farm's meadow and the Sich's isle the land is cut by channels; the ferry (M5-12) crosses one. 64×32 tiles
// laid along a ground row like the farm's moat, one variant per water level (render swaps them with `waterAt`, M5-14),
// SHIMMER_FRAMES each. The row above and below is the meadow (`luh-ground.luh`): the tile's top and bottom rows are
// that sward, so the seams stay clean at every level.
// - `low`   a narrow stream (rows 12–18) between wide silt slopes: the far bank faces the viewer and the sun (silt 2
//           drying to cracks at the top, silt 1, a wet line), the near bank's top in shade (silt 1, wet line silt 0);
// - `mid`   water rows 7–23, narrow silt banks, sedge at the near bank's grass edge;
// - `high`  bank-full (rows 3–28): sedge and young reed standing in the water by both banks;
// - `flood` the channel is drowned with the meadow: water over the whole tile, the channel's bed a band of deeper
//           water (water 2/3 with the current's dashes), tips of the banks' sedge standing out at top and bottom.
// `protoka-end` (same variants and frames): the channel narrowing to its end over the tile's left 40 px, choked by a
// reed clump — where a channel silts up into the плавні (render mirrors nothing: an end only ever closes a run on the
// left; the run's right end leaves the world or goes under a bridge).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { grassGround } from '../../lib/recipes.ts';
import {
  hashAt,
  reedStalk,
  sedgeTuft,
  SHIMMER_FRAMES,
  siltField,
  TILE_W,
  waterBody,
  wrapNoise,
  wrapTile,
} from '../../lib/recipes-luh.ts';
import { seedOf } from '../../lib/noise.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { WATER_LEVELS, type WaterLevelId } from '../luh-bank/index.ts';

export const PROTOKA_TILE = { w: TILE_W, h: 32 } as const;
const { w: W, h: H } = PROTOKA_TILE;

/** Rows of a column: far grass ends at `g0`, water `w0` … `w1` − 1, near grass from `g1` (g0 ≤ w0 ≤ w1 ≤ g1). */
interface Column {
  readonly g0: number;
  readonly w0: number;
  readonly w1: number;
  readonly g1: number;
}

/** Banks per level (body tile): far grass, water top, water bottom, near grass — before the ±1 px ragged noise. */
const BANKS: Readonly<Record<Exclude<WaterLevelId, 'flood'>, Column>> = {
  low: { g0: 2, w0: 12, w1: 19, g1: 28 },
  mid: { g0: 3, w0: 7, w1: 24, g1: 28 },
  high: { g0: 3, w0: 4, w1: 28, g1: 29 },
};
/** The flood's channel bed (deeper water) inside the drowned tile. */
const FLOOD_BED = { top: 8, bottom: 23 } as const;
/** `protoka-end`: the channel closes over x < END_X, to nothing at END_TIP. */
const END_X = 40;
const END_TIP = 8;

/** The column's banks, ragged ±1 px by periodic noise; `end` narrows the water toward END_TIP on the left. */
function column(level: Exclude<WaterLevelId, 'flood'>, x: number, end: boolean): Column {
  const b = BANKS[level];
  const s = seedOf(`protoka.${level}`);
  const j = (k: number): number => Math.round(wrapNoise(x, k, 8, 1, s + k) * 2) - 1;
  let { g0, w0, w1, g1 } = { g0: b.g0 + j(0), w0: b.w0 + j(1), w1: b.w1 + j(2), g1: b.g1 + j(3) };
  if (end && x < END_X) {
    // Close the water toward its middle row; banks follow at their distance (a silted tip, not a cut).
    const f = x <= END_TIP ? 0 : (x - END_TIP) / (END_X - END_TIP);
    const mid = Math.round((w0 + w1) / 2);
    const half = ((w1 - w0) / 2) * Math.sqrt(f);
    const nw0 = Math.round(mid - half);
    const nw1 = Math.max(nw0, Math.round(mid + half));
    g0 = Math.min(nw0, g0 + Math.round((nw0 - w0) / 2));
    g1 = Math.max(nw1, g1 - Math.round((w1 - nw1) / 2));
    w0 = nw0;
    w1 = nw1;
  }
  return { g0, w0, w1, g1 };
}

function paintBanks(plot: Plot, level: Exclude<WaterLevelId, 'flood'>, end: boolean, frame: number): void {
  const key = `protoka.${level}`;
  const cols = Array.from({ length: W }, (_, x) => column(level, x, end));
  const at = (x: number): Column => cols[((x % W) + W) % W] ?? { g0: 0, w0: 0, w1: 0, g1: 0 };
  // The sward of the rows above and below (the meadow's ground, so the seams are clean).
  grassGround(plot, { x: 0, y: 0, w: W, h: H }, `${key}:sward`);
  // Silt slopes: crusty and lit on the far bank, damp and shaded on the near one.
  const silt = new Plot();
  siltField(silt, { x: 0, y: 0, w: W, h: H }, key, 0.2);
  for (let x = 0; x < W; x++) {
    const c = at(x);
    for (let y = c.g0; y < c.w0; y++) {
      const crust = silt.get(x, y);
      const lit = y < c.w0 - 2;
      plot.set(x, y, 'silt', y === c.w0 - 1 ? 0 : lit ? (crust?.shade ?? 2) : 1);
    }
    for (let y = c.w1; y < c.g1; y++) {
      plot.set(x, y, 'silt', y === c.w1 ? 0 : hashAt(x, y, `${key}:near`) < 0.06 ? 2 : 1);
    }
    // The far grass edge overhangs the slope (a dark shade px under it); the near grass lip is lit.
    if (c.g0 < c.w0) plot.set(x, c.g0, 'grass', 1);
    if (c.g1 < H) plot.set(x, c.g1, 'grass', hashAt(x, 0, `${key}:lip`) < 0.45 ? 3 : 2);
  }
  waterBody(plot, {
    x0: 0,
    x1: W,
    top: Math.min(...cols.map((c) => c.w0)),
    bottom: Math.max(...cols.map((c) => c.w1)),
    frame,
    seed: key,
    sheen: true,
    inside: (x, y) => y >= at(x).w0 && y < at(x).w1,
  });
  // Sedge at the near bank's grass edge (mid), sedge and young reed in the water by both banks (high).
  if (level !== 'low') {
    for (let k = 0; k < (level === 'high' ? 7 : 4); k++) {
      const x = Math.floor(hashAt(k, 0, `${key}:sedge`) * W);
      if (end && x < END_X) continue;
      const c = at(x);
      const near = hashAt(k, 1, `${key}:sedge`) < 0.6;
      const foot = level === 'high' ? (near ? c.w1 - 1 : c.w0 + 1) : c.g1;
      // Nothing may reach the tile's top row: a stalk cut by the edge would show as a flat cut under the meadow tile.
      const room = foot - 1;
      if (level === 'high' && near && hashAt(k, 2, `${key}:sedge`) < 0.4) {
        reedStalk(plot, x, foot, Math.min(room - 3, 9 + Math.floor(hashAt(k, 3, `${key}:sedge`) * 4)), 1, {
          leafSide: -1,
        });
      } else {
        const h = Math.min(room, 5 + Math.floor(hashAt(k, 3, `${key}:sedge`) * 3));
        if (h >= 3) sedgeTuft(plot, x, foot, h, `${key}:${String(k)}`, 1);
      }
    }
  }
  if (end) reedClump(plot, at(END_TIP), key);
  wrapTile(plot);
}

/** The reed clump that chokes the channel's end: 6 stalks and sedge around END_TIP, standing on the closed tip. */
function reedClump(plot: Plot, c: Column, key: string): void {
  const foot = Math.round((c.w0 + c.w1) / 2) + 2;
  for (let k = 0; k < 6; k++) {
    const x = END_TIP - 4 + k * 2 + Math.floor(hashAt(k, 0, `${key}:clump`) * 2);
    const h = 10 + Math.floor(hashAt(k, 1, `${key}:clump`) * 6);
    // Green stalks only (no straw, no cattail heads): the tile keeps the 4-ramp prop budget (ART-BIBLE §4).
    reedStalk(plot, x, foot + (k % 2), h, k < 3 ? -1 : 1, { leafSide: k % 2 === 0 ? -1 : 1 });
  }
  sedgeTuft(plot, END_TIP + 9, foot + 1, 6, `${key}:clump-sedge`, 2);
}

function paintFlood(plot: Plot, end: boolean, frame: number): void {
  const key = 'protoka.flood';
  const s = seedOf(key);
  // The channel's bed: deeper water between ragged edges; over the closed end the meadow's flood alone.
  const bed = (x: number, y: number): boolean => {
    if (end && x < END_X) return false;
    const top = FLOOD_BED.top + Math.round(wrapNoise(x, 0, 16, 1, s) * 2);
    const bottom = FLOOD_BED.bottom - Math.round(wrapNoise(x, 1, 16, 1, s + 1) * 2);
    return y >= top && y < bottom;
  };
  waterBody(plot, { x0: 0, x1: W, top: 0, bottom: H, frame, seed: 'flood', perspective: false });
  // The bed a step deeper where the shallow flood shows water 3/4; its dashes stay (the current runs on).
  for (const [k, px] of [...plot.px.entries()].sort((a, b) => a[0] - b[0])) {
    const x = k % 4096;
    const y = Math.floor(k / 4096);
    if (bed(x, y) && px.ramp === 'water' && px.shade <= 4) plot.set(x, y, 'water', px.shade - 1);
  }
  // The banks' sedge standing out of the water above and below the bed.
  for (let k = 0; k < 8; k++) {
    const x = Math.floor(hashAt(k, 0, `${key}:tips`) * W);
    const y = k % 2 === 0 ? 2 + (k % 4) : H - 4 - (k % 3);
    plot.set(x, y, 'reed', 2);
    plot.set(x, y - 1, 'reed', 1);
    plot.set(x + 1, y, 'grass', 3);
    plot.set(x, y + 1, 'water', 2);
  }
  if (end) reedClump(plot, { g0: 6, w0: 10, w1: 20, g1: 24 }, key);
  wrapTile(plot);
}

function protokaGenerator(id: 'protoka' | 'protoka-end'): SpriteGenerator {
  const end = id === 'protoka-end';
  return {
    atlas: 'velykyi-luh',
    id,
    size: PROTOKA_TILE,
    frames: { idle: SHIMMER_FRAMES },
    variants: WATER_LEVELS,
    anchor: { x: 0, y: 0 },
    generate(_rng, { variant, frame, buffer, rampSize }) {
      const plot = new Plot();
      if (variant === 'flood') paintFlood(plot, end, frame);
      else if (variant === 'low' || variant === 'mid' || variant === 'high') paintBanks(plot, variant, end, frame);
      compose(buffer, [plot.part(1, 1)], rampSize, { light: false, occlusion: false });
    },
  };
}

export const protokaEnd = protokaGenerator('protoka-end');
export default protokaGenerator('protoka');
