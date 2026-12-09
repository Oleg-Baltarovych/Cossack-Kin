// Дим коптильні — the smokehouse's smoke (plan M5-12, add-on of `smokehouse` at `smokehouseVent`): unlike a khata's
// chimney puffs (`smoke`, render fx) the smoking fire is kept low and damp, so a slow thick column rolls out of the
// vent. Art-director M5-12: one soft column, no outline and no dark px inside (land 1's `smoke` has none) — 2–3 px
// wide at the vent, widening upward; it rolls in lobes of 6 rows that bulge alternately left and right and drift
// right with the air, the lobes climbing 2 px a frame (12 frames, a seamless loop). Tones: plaster 3 at the vent, the
// brightest (plaster 5 in the column's middle, plaster 4 around it) mid-column, cooling into stone 4/3 at the top; the top
// 7 rows thin out irregularly (a px hash, no checker — M5-14 review; binary alpha: the puffs live in the graded world,
// art.md). 20×28, pivot at the vent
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
/** A stable 0..1 hash of a px (no RNG: frames must loop). */
const hash = (x: number, y: number): number => {
  let n = Math.imul(x + 101, 374761393) ^ Math.imul(y + 977, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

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
      const mid = (x0 + x1) / 2;
      const halfW = Math.max(1, (x1 - x0) / 2);
      for (let x = x0; x <= x1; x++) {
        if (top) {
          // Top (M5-14 review: a checker read as regular hatching): px thin out irregularly toward the tip, by a hash
          // of the px in the smoke's own rows (it climbs with the lobes, so the pattern rolls with them).
          const keepShare = (TALL - k) / 9;
          if (hash(x - drift, s % (LUH_SMOKE_FRAMES * 2)) > keepShare) continue;
        }
        // The lightest tone in the middle of the column (M5-14 review), cooler toward both edges.
        const core = Math.abs(x - mid) / halfW < 0.45;
        const edgeShade = x === x1 && x1 - x0 >= 3;
        const tt = t + (hash(x - drift, (s % (LUH_SMOKE_FRAMES * 2)) + 7) - 0.5) * 0.12;
        let ramp: 'plaster' | 'stone' = 'plaster';
        let shade = edgeShade ? 2 : 3;
        if (tt > 0.2 && tt < 0.6) shade = core ? 5 : edgeShade ? 3 : 4;
        else if (tt >= 0.6) [ramp, shade] = ['stone', core ? 5 : edgeShade ? 3 : 4];
        p.set(x, y, ramp, shade);
      }
    }
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default luhSmoke;
