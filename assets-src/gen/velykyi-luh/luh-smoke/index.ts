// Дим коптильні — the smokehouse's smoke (plan M5-12, add-on of `smokehouse` at `smokehouseVent`): unlike a khata's
// chimney puffs (`smoke`, render fx) the smoking fire is kept low and damp, so a slow thick column rolls out of the
// vent. Art-director M5-12: one soft column, no outline and no dark px inside (land 1's `smoke` has none) — 2–3 px
// wide at the vent, widening upward; it rolls in lobes of 6 rows that bulge alternately left and right and drift
// right with the air, the lobes climbing 2 px a frame (12 frames, a seamless loop). Tones: plaster 3 at the vent, the
// brightest (plaster 4, a plaster 5 lit left edge) mid-column, cooling into stone 4/3 at the top; the top 7 rows thin
// out in a growing checker dither (binary alpha: the puffs live in the graded world, art.md). 20×28, pivot at the vent
// (bottom centre); 12 frames @ 6 fps.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 20;
const H = 28;
export const LUH_SMOKE_FRAMES = 12;
const BASE = 27;
const CX = 7;
/** Column height (rows above the vent). */
const TALL = 26;
const LOBE = 6;
/** A lobe's bulge by row within it (whole px). */
const BULGE = [0, 1, 2, 2, 1, 0] as const;

const luhSmoke: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-smoke',
  size: { w: W, h: H },
  frames: { idle: LUH_SMOKE_FRAMES },
  anchor: { x: CX / W, y: (BASE + 1) / H },
  generate(_rng, { frame, buffer, rampSize }) {
    const p = new Plot();
    for (let k = 0; k < TALL; k++) {
      const y = BASE - k;
      // Lobe phase climbs 2 px a frame; lobes alternate their bulge side.
      const s = k - frame * 2 + LUH_SMOKE_FRAMES * 2;
      const lobe = Math.floor(s / LOBE);
      const bulge = BULGE[s % LOBE] ?? 0;
      const side = lobe % 2 === 0 ? -1 : 1;
      const half = 1 + Math.floor((k * 3) / 10) / 2;
      const drift = Math.floor((k * k) / 120);
      const x0 = Math.round(CX + drift - half - (side < 0 ? bulge : 0));
      const x1 = Math.round(CX + drift + half + (side > 0 ? bulge : 0));
      const t = k / TALL;
      const top = TALL - k <= 7;
      for (let x = x0; x <= x1; x++) {
        if (top) {
          // Top: a checker that grows sparser toward the tip.
          const keep = TALL - k > 4 ? (x + y) % 2 === 0 : (x + y) % 4 === 0;
          if (!keep) continue;
        }
        const edgeLit = x === x0;
        const edgeShade = x === x1 && x1 - x0 >= 3;
        // Band edges dithered over 3 rows (checker), so the tones blend instead of stepping.
        const tt = t + ((x + y) % 2 === 0 ? 0.06 : -0.06);
        let ramp: 'plaster' | 'stone' = 'plaster';
        let shade = edgeShade ? 2 : 3;
        if (tt > 0.2 && tt < 0.6) shade = edgeLit ? 5 : edgeShade ? 3 : 4;
        else if (tt >= 0.6) [ramp, shade] = ['stone', edgeLit ? 5 : edgeShade ? 3 : 4];
        p.set(x, y, ramp, shade);
      }
    }
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default luhSmoke;
