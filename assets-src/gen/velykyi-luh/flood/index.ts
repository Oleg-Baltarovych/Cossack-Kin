// Повінь — the flood over the lower meadow (plan M5-11, SPEC §3.7 «висока вода заливає нижні ділянки (лише
// візуально)»). 64×32 overlay tiles laid over the ground tiles of the flooded rows (render: M5-14, from `waterAt`):
// transparent where the land stays dry, so one set floods any ground. Still shallow water (`floodWater`: two tones in
// long runs, light wave strokes on one row in six) in the water ramp only — M5-14 remaps these px toward the sky tint
// (art-director M5-11 review). SHIMMER_FRAMES of twinkling strokes (frame 0 under «менше руху»). Binary alpha.
// - `edge`  the flood's far edge: dry above a ragged waterline (rows 5–9) with a broken lit sheen (water 6), water
//           below — laid in the first flooded row;
// - `sheet` water over the whole tile;
// - `lip`   the near edge: water down to rows 20–24, its last row a step deeper (water 2, the wet edge), dry
//           (transparent) below — laid in the last flooded row.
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
  variants: ['edge', 'sheet', 'lip'],
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, frame, buffer, rampSize }) {
    const plot = new Plot();
    const s = seedOf(`flood.${variant ?? ''}`);
    // Ragged edges from periodic noise: the far waterline 5–9, the near lip 20–24.
    const far = (x: number): number => (variant === 'edge' ? 5 + Math.round(wrapNoise(x, 0, 16, 1, s) * 4) : 0);
    const near = (x: number): number => (variant === 'lip' ? 20 + Math.round(wrapNoise(x, 0, 16, 1, s + 1) * 4) : H);
    const inside = (x: number, y: number): boolean => y >= far(x) && y < near(x);
    floodWater(plot, { x0: 0, x1: W, top: 0, bottom: H, frame, seed: 'flood', inside });
    for (let x = 0; x < W; x++) {
      if (variant === 'edge' && wrapNoise(x, 1, 8, 1, s + 2) > 0.4) plot.set(x, far(x), 'water', 6);
      if (variant === 'lip') plot.set(x, near(x) - 1, 'water', 2);
    }
    compose(buffer, [plot.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default flood;
