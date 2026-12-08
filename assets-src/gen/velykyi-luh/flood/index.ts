// Повінь — the flood over the lower meadow (plan M5-11, SPEC §3.7 «висока вода заливає нижні ділянки (лише
// візуально)»). 64×32 overlay tiles laid over the ground tiles of the flooded rows (render: M5-14, from `waterAt`):
// transparent where the land stays dry, so one set floods any ground. Still shallow water (`floodWater`: two tones in
// long runs, light wave strokes on one row in six) in the water ramp only — M5-14 remaps these px toward the sky tint
// (art-director M5-11 review). SHIMMER_FRAMES of twinkling strokes (frame 0 under «менше руху»). Binary alpha.
// - `edge`  the flood's far edge: dry above a ragged waterline (rows 5–9) with a broken lit sheen (water 6), water
//           below — laid in the first flooded row;
// - `sheet` water over the whole tile;
// - `lip`   the near edge: water down to rows 20–24, a broken foam line (water 6, 2–4-px gaps) on its last row, then a
//           wet bank (silt 1 under the water, grass 1 under it) before the dry ground (transparent) — the last flooded
//           row (M5-14 review: the old water-2 edge over a missing ground tile read as a black band);
// - `edge-end`, `sheet-end`, `lip-end` the same three rows where the flood ends at the Sich's channel (M5-14 review):
//           water only left of a rounded shore (one curve over the three rows, END_ROW px tall), a wet silt rim on it.
// - `cap`   a one-row channel drowned in the flood ending (M5-14 re-review: the Sich's front channel): water left of a
//           half-round shore over the tile's height, the same rim (render mirrors it for a channel's left end).
// The render lays every flood tile over the row's own ground tile.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { floodWater, SHIMMER_FRAMES, TILE_W, wrapNoise } from '../../lib/recipes-luh.ts';
import { seedOf } from '../../lib/noise.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

export const FLOOD_TILE = { w: TILE_W, h: 32 } as const;
const { w: W, h: H } = FLOOD_TILE;

const flood: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'flood',
  size: FLOOD_TILE,
  frames: { idle: SHIMMER_FRAMES },
  variants: ['edge', 'sheet', 'lip', 'edge-end', 'sheet-end', 'lip-end', 'cap'],
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, frame, buffer, rampSize }) {
    const plot = new Plot();
    const cap = variant === 'cap';
    const kind = cap ? 'sheet' : (variant ?? 'sheet').replace(/-end$/, '');
    const ending = cap || variant?.endsWith('-end') === true;
    const s = seedOf(`flood.${kind}`);
    // Ragged edges from periodic noise: the far waterline 5–9, the near lip 20–24.
    const far = (x: number): number => (kind === 'edge' ? 5 + Math.round(wrapNoise(x, 0, 16, 1, s) * 4) : 0);
    const near = (x: number): number => (kind === 'lip' ? 20 + Math.round(wrapNoise(x, 0, 16, 1, s + 1) * 4) : H);
    // The rounded end: the shore's x on each row of the three-row stack (row 0 = the edge tile's top).
    const top = kind === 'edge' ? 0 : kind === 'sheet' ? H : 2 * H;
    const shore = (y: number): number => (cap ? capShore(y) : ending ? endShore(top + y) : W);
    const inside = (x: number, y: number): boolean => y >= far(x) && y < near(x) && x < shore(y);
    floodWater(plot, { x0: 0, x1: W, top: 0, bottom: H, frame, seed: 'flood', inside });
    for (let x = 0; x < W; x++) {
      if (kind === 'edge' && x < shore(far(x)) && wrapNoise(x, 1, 8, 1, s + 2) > 0.4) plot.set(x, far(x), 'water', 6);
      if (kind === 'lip' && x < shore(near(x) - 1)) {
        const y = near(x);
        // Foam in runs with 2–4-px breaks, then the wet bank: silt 1, grass 1 (the dry ground's tile shows below).
        if (wrapNoise(x, 2, 4, 1, s + 3) > 0.35) plot.set(x, y - 1, 'water', 6);
        plot.set(x, y, 'silt', 1);
        if (wrapNoise(x, 3, 8, 1, s + 4) > 0.3) plot.set(x, y + 1, 'grass', 1);
      }
    }
    // The end's rim: a wet silt px right of the water on every row it reaches.
    if (ending) {
      for (let y = 0; y < H; y++) {
        const x = shore(y);
        if (x < W && inside(x - 1, y)) plot.set(x, y, 'silt', 1);
      }
    }
    compose(buffer, [plot.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

/** The one-row cap's shore on row `y`: a half round over the tile's height, 50 px out at its middle. */
function capShore(y: number): number {
  const t = (y + 0.5 - H / 2) / (H / 2);
  return 8 + Math.round(50 * Math.sqrt(Math.max(0, 1 - t * t)));
}

/** Rows the rounded end spans (edge + sheet + lip) and the shore's x on stack row `y`: full width mid-stack. */
const END_ROW = 3 * H;
function endShore(y: number): number {
  const t = (y - END_ROW / 2) / (END_ROW / 2);
  return 10 + Math.round(48 * Math.sqrt(Math.max(0, 1 - t * t)));
}

export default flood;
