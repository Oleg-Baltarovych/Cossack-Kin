// Вінок на вітряку (plan M8-13, cosmetic `khortytsia.windmill` of «Святковий хутір»): a large wreath of leaves and
// field flowers with long ribbons, hung on the sail axle's end under the hub — the mill's focal point, the same on
// every tier (I the M-ART `windmill`, II–VI `mill.t2…t6`; art-director M8-13: by the back door it read as a bush). It
// hangs in front of the sails (the axle's end is in front of them), so it draws over the turning sails. The ribbons
// sway with the wind (4 frames, `fps: 'wind'` like the banners). Anchor = the hook (the ring's top middle);
// `windmillWreath(tier)` is where it hangs from the mill's pivot (content `WINDMILL_WREATHS`, tested).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { wreath, wreathHook, wreathSize } from '../../lib/recipes-festive.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { MILL_GROUND, MILL_TIERS, millGeometry } from '../mill/index.ts';
import { millHub, WINDMILL_GROUND, WINDMILL_TIER1 } from '../windmill/index.ts';

const SIZE = wreathSize('large');
const HOOK = wreathHook('large');

/** The hook from the mill's pivot on tier `t1`…`t6`: `[dx, lift]` — the row under the hub boss, its right column. */
export function windmillWreath(tier: string): readonly [number, number] {
  const mill = MILL_TIERS[tier];
  const g = tier === 't1' || !mill ? WINDMILL_TIER1 : millGeometry(mill);
  const ground = tier === 't1' || !mill ? WINDMILL_GROUND : MILL_GROUND;
  const hub = millHub(g);
  return [0, ground + 1 - (hub.y + 1)];
}

const festiveWreath: SpriteGenerator = {
  atlas: 'khortytsia',
  id: 'festive-wreath',
  size: SIZE,
  frames: { idle: 4 },
  anchor: { x: HOOK.x / SIZE.w, y: HOOK.y / SIZE.h },
  generate(_rng, { frame, buffer, rampSize }) {
    const p = new Plot();
    wreath(p, frame, 'large');
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default festiveWreath;
