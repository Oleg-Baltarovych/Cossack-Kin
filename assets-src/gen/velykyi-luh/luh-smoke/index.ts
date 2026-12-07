// Дим коптильні — the smokehouse's smoke (plan M5-12, add-on of `smokehouse` at `smokehouseVent`): unlike a khata's
// chimney puffs (`smoke`, render fx) the smoking fire is kept low and damp, so a slow thick column rolls out of the
// vent and leans away with the air. Four lobes climb the column 2 px a frame at staggered ages over 12 frames (a
// seamless loop): a
// lobe is born small, dense and warm (plaster 4 lit / plaster 3), swells as it rises and cools into stone 4/3,
// thinning by a fixed scatter of holes from below (binary alpha — the puffs live in the graded world: art.md). Lit
// from the top-left. 18×26, pivot at the vent (bottom centre); 12 frames @ 6 fps.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { hashAt } from '../../lib/recipes-luh.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 18;
const H = 26;
export const LUH_SMOKE_FRAMES = 12;
const BASE = 25;
const CX = 7;
const LOBES = 4;
/** Frames between two lobes; a lobe climbs 2 px a frame. */
const SPACING = LUH_SMOKE_FRAMES / LOBES;

const luhSmoke: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-smoke',
  size: { w: W, h: H },
  frames: { idle: LUH_SMOKE_FRAMES },
  anchor: { x: CX / W, y: (BASE + 1) / H },
  generate(_rng, { frame, buffer, rampSize }) {
    const p = new Plot();
    // Oldest first, so a younger lobe draws over the older one above it.
    const lobes = Array.from({ length: LOBES }, (_, i) => (frame + i * SPACING) % LUH_SMOKE_FRAMES).sort(
      (a, b) => b - a,
    );
    for (const age of lobes) {
      const t = age / (LUH_SMOKE_FRAMES - 1); // 0 young … 1 old
      const r = 3 + Math.round(t * 2.5);
      const cy = BASE - 2 - age * 2;
      const cx = CX + Math.round(t * 4);
      const old = t > 0.5;
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r - 1; x <= cx + r + 1; x++) {
          const u = (x - cx) / (r + 1);
          const v = (y - cy) / r;
          if (u * u + v * v > 1) continue;
          // Holes: none in a young lobe, more toward an old lobe's lower half.
          const holes = t * (v > 0 ? 0.55 : 0.25);
          if (hashAt(x - cx, y - cy, 'luh-smoke') < holes) continue;
          const lit = u + v < -0.5;
          const under = v > 0.45;
          if (old) p.set(x, y, 'stone', lit ? 4 : under ? 2 : 3);
          else p.set(x, y, 'plaster', lit ? 4 : under ? 2 : 3);
        }
      }
    }
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default luhSmoke;
