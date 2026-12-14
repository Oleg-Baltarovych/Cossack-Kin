// Вінки на поромі (plan M8-13, cosmetic `velykyi-luh.ferry` of «Рибальське свято»): the wreath of land 1's mill
// (`festive-wreath`, the same painter) in the `velykyi-luh` atlas, hung on the ferry's gear: the mooring post (I–IV)
// or the crossbar of the cable posts (V–VI), and the stem of the ferry boat on the bank (II–VI). Anchor = the hook;
// `ferryWreaths(tier)` lists the hooks from the ferry inn's pivot (content `FERRY_WREATHS`, tested).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { wreath, WREATH_HOOK, WREATH_SIZE } from '../../lib/recipes-festive.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { FERRY_GROUND, FERRY_TIERS } from '../ferry/index.ts';

/**
 * Each hook from the ferry's pivot on tier `t1`…`t6`: `[dx, lift]` — the mooring post's middle column a row under its
 * top, or the cable posts' crossbar between them; then the boat's stem tip (`boatHull` with h 7 on the ground).
 */
export function ferryWreaths(variant: string): readonly (readonly [number, number])[] {
  const t = FERRY_TIERS[variant] ?? FERRY_TIERS.t1;
  if (!t) return [];
  const g = FERRY_GROUND;
  const hooks: (readonly [number, number])[] = [
    t.cable === undefined ? [t.post + 1, g - 11] : [t.cable + 4, g - 28],
    ...(t.boat ? [[t.boat[0] + 1, g - 13] as const] : []),
  ];
  return hooks.map(([dx, y]) => [dx, g + 1 - y] as const);
}

const luhFestiveWreath: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-festive-wreath',
  size: WREATH_SIZE,
  frames: { idle: 4 },
  anchor: { x: WREATH_HOOK.x / WREATH_SIZE.w, y: WREATH_HOOK.y / WREATH_SIZE.h },
  generate(_rng, { frame, buffer, rampSize }) {
    const p = new Plot();
    wreath(p, frame);
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default luhFestiveWreath;
