// Вінок на вітряку (plan M8-13, cosmetic `khortytsia.windmill` of «Святковий хутір»): a wreath of leaves and field
// flowers with ribbons, hung on the mill's back door at the cabin's foot — the one place on the cabin the sails never
// cross for long and the same on every tier (I the M-ART `windmill`, II–VI `mill.t2…t6`). The ribbons sway with the
// wind (4 frames, `fps: 'wind'` like the banners). Anchor = the hook (the ring's top middle); `windmillWreath(tier)`
// is where it hangs from the mill's pivot (content `WINDMILL_WREATHS`, tested).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { wreath, WREATH_HOOK, WREATH_SIZE } from '../../lib/recipes-festive.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { MILL_GROUND, MILL_TIERS, millGeometry } from '../mill/index.ts';
import { WINDMILL_GROUND, WINDMILL_TIER1, type MillGeometry } from '../windmill/index.ts';

/** The hook over the back door (`paintMill`: cabin left + 3 … + 6, its top 12 rows over the cabin's bottom). */
const hook = (g: MillGeometry): { readonly x: number; readonly y: number } => ({
  x: g.cx - g.cabin.w / 2 + 4,
  y: g.cabin.bottom - 15,
});

/** The hook from the mill's pivot on tier `t1`…`t6`: `[dx, lift]`. */
export function windmillWreath(tier: string): readonly [number, number] {
  const mill = MILL_TIERS[tier];
  const g = tier === 't1' || !mill ? WINDMILL_TIER1 : millGeometry(mill);
  const ground = tier === 't1' || !mill ? WINDMILL_GROUND : MILL_GROUND;
  const h = hook(g);
  return [h.x - g.cx, ground + 1 - h.y];
}

const festiveWreath: SpriteGenerator = {
  atlas: 'khortytsia',
  id: 'festive-wreath',
  size: WREATH_SIZE,
  frames: { idle: 4 },
  anchor: { x: WREATH_HOOK.x / WREATH_SIZE.w, y: WREATH_HOOK.y / WREATH_SIZE.h },
  generate(_rng, { frame, buffer, rampSize }) {
    const p = new Plot();
    wreath(p, frame);
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default festiveWreath;
