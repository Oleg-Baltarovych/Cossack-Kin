// Повінь — the flood over the lower meadow (plan M5-11, SPEC §3.7 «висока вода заливає нижні ділянки (лише
// візуально)»). 64×32 overlay tiles laid over the ground tiles of the flooded rows (render: M5-14, from `waterAt`):
// transparent where the land stays dry, so one set floods any ground. Still shallow water (`waterBody`) with grass and
// sedge tips standing out of it; SHIMMER_FRAMES of twinkling wave dashes (render picks a frame by time, frame 0 under
// «менше руху»). Binary alpha; the LUT grades it with the ground.
// - `edge`  the flood's far edge: dry above a ragged waterline (rows 5–9) with a broken lit sheen (water 6), water
//           below — laid in the first flooded row;
// - `sheet` water over the whole tile, tips poking out;
// - `lip`   the near edge: water down to rows 20–24, a 1-px dark wet line (silt 0) and drowned sward (grass 1) under
//           it, dry (transparent) below — laid in the last flooded row.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { hashAt, SHIMMER_FRAMES, TILE_W, waterBody, wrapNoise } from '../../lib/recipes-luh.ts';
import { seedOf } from '../../lib/noise.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

export const FLOOD_TILE = { w: TILE_W, h: 32 } as const;
const { w: W, h: H } = FLOOD_TILE;

/**
 * Drowned tufts: a few clumps (~1 per 300 px²) of 2–4 tips standing out of the water 1–2 px apart — a lit px (grass 3,
 * a reed's reed 2 over reed 1) over a dark reflection px (water 2). Clumps, not a sprinkle (a scatter of single tips
 * read as confetti).
 */
function tips(plot: Plot, top: number, bottom: number, inside: (x: number, y: number) => boolean, key: string): void {
  const clumps = Math.max(1, Math.round((W * (bottom - top)) / 300));
  for (let k = 0; k < clumps; k++) {
    const cx = Math.floor(hashAt(k, 0, `${key}:clump`) * W);
    const y0 = top + 2 + Math.floor(hashAt(k, 1, `${key}:clump`) * Math.max(1, bottom - top - 4));
    const n = 2 + Math.floor(hashAt(k, 2, `${key}:clump`) * 3);
    for (let i = 0; i < n; i++) {
      const x = (cx + i * 2 + Math.floor(hashAt(k, i, `${key}:dx`) * 2)) % W;
      const y = y0 + Math.floor(hashAt(i, k, `${key}:dy`) * 2);
      if (!inside(x, y) || !inside(x, y + 1)) continue;
      const reed = hashAt(k, i + 7, `${key}:reed`) < 0.3;
      plot.set(x, y, reed ? 'reed' : 'grass', reed ? 2 : 3);
      if (reed && inside(x, y - 1)) plot.set(x, y - 1, 'reed', 1);
      plot.set(x, y + 1, 'water', 2);
    }
  }
}

const flood: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'flood',
  size: FLOOD_TILE,
  frames: { idle: SHIMMER_FRAMES },
  variants: ['edge', 'sheet', 'lip'],
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, frame, buffer, rampSize }) {
    const plot = new Plot();
    const key = `flood.${variant ?? ''}`;
    const s = seedOf(key);
    // Ragged edges from periodic noise: the far waterline 5–9, the near lip 20–24.
    const far = (x: number): number => (variant === 'edge' ? 5 + Math.round(wrapNoise(x, 0, 16, 1, s) * 4) : 0);
    const near = (x: number): number => (variant === 'lip' ? 20 + Math.round(wrapNoise(x, 0, 16, 1, s + 1) * 4) : H);
    const inside = (x: number, y: number): boolean => y >= far(x) && y < near(x);
    // The waterline sheen follows the ragged far edge, so draw the body first and the sheen per column.
    waterBody(plot, { x0: 0, x1: W, top: 0, bottom: H, frame, seed: 'flood', inside, perspective: false });
    if (variant === 'edge') {
      for (let x = 0; x < W; x++) if (wrapNoise(x, 1, 8, 1, s + 2) > 0.4) plot.set(x, far(x), 'water', 6);
    }
    if (variant === 'lip') {
      for (let x = 0; x < W; x++) {
        plot.set(x, near(x), 'silt', 0);
        plot.set(x, near(x) + 1, 'grass', 1);
      }
    }
    tips(plot, variant === 'edge' ? 9 : 0, variant === 'lip' ? 20 : H, inside, key);
    compose(buffer, [plot.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default flood;
