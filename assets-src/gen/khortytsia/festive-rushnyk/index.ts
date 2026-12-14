// Рушники на шинку (plan M8-13, cosmetic `khortytsia.tavern` of «Святковий хутір»): one festive рушник over every
// window of the tavern, and over the door while it has no porch (I–II: from III the porch's gable hangs there). The
// piece covers the tier-III+ tavern's own plain рушник over its first window. Anchor = the band's top-left px;
// `tavernRushnyky(tier)` lists where each piece hangs from the tavern's pivot (content `TAVERN_RUSHNYKY`, tested).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { festiveRushnyk, RUSHNYK_BAND, RUSHNYK_END, rushnykSize } from '../../lib/recipes-festive.ts';
import { WINDOW } from '../../lib/recipes.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { TAVERN_GROUND, TAVERN_PIVOT_X, TAVERN_TIERS, tavernOpenings } from '../tavern/index.ts';

/** The ends hang past the window's sill (so they cover the plain рушник's ends and its crimson tips). */
const DROP = 8;

/** Each piece's band top-left from the tavern's pivot on tier `variant` (`t1`…`t6`): `[dx, lift]`, windows first. */
export function tavernRushnyky(variant: string): readonly (readonly [number, number])[] {
  const { windows, door } = tavernOpenings(variant);
  const porch = TAVERN_TIERS[variant]?.porch === true;
  return [...windows, ...(porch ? [] : [door])].map(
    (r) => [r.x - RUSHNYK_END - TAVERN_PIVOT_X, TAVERN_GROUND + 1 - (r.y - RUSHNYK_BAND)] as const,
  );
}

const festiveRushnykGen: SpriteGenerator = {
  atlas: 'khortytsia',
  id: 'festive-rushnyk',
  size: rushnykSize(WINDOW.w, DROP),
  frames: { idle: 1 },
  anchor: { x: 0, y: 0 },
  generate(_rng, { buffer, rampSize }) {
    const p = new Plot();
    festiveRushnyk(p, WINDOW.w, DROP);
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default festiveRushnykGen;
