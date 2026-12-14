// The festive stake (plan M8-13, cosmetic `velykyi-luh.ferry` at tiers I–II): a 1-px willow stake the ferryman plants
// beside the mooring post to hang the festive wreath on (`luh-festive-wreath`, `ferryWreaths`). Lit top, darker foot
// in the grass. Anchor = under its foot (the ground row's pivot convention).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { STAKE_H } from '../luh-festive-wreath/index.ts';

const luhFestiveStake: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-festive-stake',
  size: { w: 1, h: STAKE_H },
  frames: { idle: 1 },
  anchor: { x: 0, y: 1 },
  generate(_rng, { buffer, rampSize }) {
    const p = new Plot();
    for (let y = 0; y < STAKE_H; y++) p.set(0, y, 'wood', y === 0 ? 5 : y >= STAKE_H - 2 ? 2 : 3);
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default luhFestiveStake;
