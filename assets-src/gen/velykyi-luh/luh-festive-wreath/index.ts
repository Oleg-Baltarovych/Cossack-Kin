// Вінки на поромі (plan M8-13, cosmetic `velykyi-luh.ferry` of «Рибальське свято»): the small wreath of the festive
// recipes (`wreath`, the mill's painter) in the `velykyi-luh` atlas, hung on the ferry's gear — the mooring post
// (III–IV), the crossbar of the cable posts (V–VI) and the stem of the ferry boat on the bank (III–VI). At I–II the post
// is shorter than the wreath (it hid the post and hung over bare grass, art-director M8-13): there the wreath hangs on
// its own festive stake (`luh-festive-stake`) planted beside the post. Anchor = the hook; `ferryWreaths(tier)` lists
// the hooks from the ferry inn's pivot (content `FERRY_WREATHS`, tested).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { wreath, wreathHook, wreathSize } from '../../lib/recipes-festive.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { FERRY_GROUND, FERRY_TIERS } from '../ferry/index.ts';

const SIZE = wreathSize('small');
const HOOK = wreathHook('small');
/** The stake: 1 px wide, its top a row over the hook, so 8 px of it stand under the ribbons. */
export const STAKE_H = 22;
/** The stake stands this far right of the mooring post's left column (the post is 3 wide, a gap of 2). */
const STAKE_DX = 5;

/** A wreath on the ferry: its hook from the ferry's pivot, and whether it hangs on its own stake (planted at `dx`). */
export interface FerryWreath {
  readonly dx: number;
  readonly lift: number;
  readonly stake: boolean;
}

/**
 * The wreaths on tier `t1`…`t6`: on the stake beside the mooring post (I–II), on the post a row under its top
 * (III–IV) or the cable posts' crossbar (V–VI); then the boat's stem tip (`boatHull` with h 7 on the ground, III–VI).
 */
export function ferryWreaths(variant: string): readonly FerryWreath[] {
  const t = FERRY_TIERS[variant] ?? FERRY_TIERS.t1;
  if (!t) return [];
  const g = FERRY_GROUND;
  const lift = (y: number): number => g + 1 - y;
  if (variant === 't1' || variant === 't2') return [{ dx: t.post + STAKE_DX, lift: STAKE_H - 1, stake: true }];
  return [
    t.cable === undefined
      ? { dx: t.post + 1, lift: lift(g - 11), stake: false }
      : { dx: t.cable + 4, lift: lift(g - 28), stake: false },
    ...(t.boat ? [{ dx: t.boat[0] + 1, lift: lift(g - 13), stake: false }] : []),
  ];
}

const luhFestiveWreath: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-festive-wreath',
  size: SIZE,
  frames: { idle: 4 },
  anchor: { x: HOOK.x / SIZE.w, y: HOOK.y / SIZE.h },
  generate(_rng, { frame, buffer, rampSize }) {
    const p = new Plot();
    wreath(p, frame, 'small');
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default luhFestiveWreath;
