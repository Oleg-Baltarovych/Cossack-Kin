// Рушники на шинку (plan M8-13, cosmetic `khortytsia.tavern` of «Святковий хутір»): one festive рушник over every
// window of the tavern, and over the door while it has no porch (I–II: from III the porch's gable hangs there). The
// piece covers the tier-III+ tavern's own plain рушник over its first window and hangs 2 rows past its red tips.
// Variants: `window` (the lit window's spill on the ends' inner columns at night, `@emissive`) and `door` (unlit).
// Anchor = the band's top-left px; `tavernRushnyky(tier)` lists where each piece hangs from the tavern's pivot
// (content `TAVERN_RUSHNYKY`, tested).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { festiveRushnyk, RUSHNYK_BAND, RUSHNYK_END, rushnykSize } from '../../lib/recipes-festive.ts';
import { WINDOW } from '../../lib/recipes.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { TAVERN_GROUND, TAVERN_PIVOT_X, TAVERN_TIERS, tavernOpenings } from '../tavern/index.ts';

/** The ends hang 2 rows past the plain рушник's crimson tips (art-director M8-13: the cloth reads past the frame). */
const DROP = 10;

/** One рушник on the tavern: its variant and its band's top-left from the tavern's pivot. */
export interface TavernRushnyk {
  readonly variant: 'window' | 'door';
  readonly dx: number;
  readonly lift: number;
}

/** Each piece on tier `variant` (`t1`…`t6`), windows first, then the door while it has no porch. */
export function tavernRushnyky(variant: string): readonly TavernRushnyk[] {
  const { windows, door } = tavernOpenings(variant);
  const porch = TAVERN_TIERS[variant]?.porch === true;
  const at = (r: { readonly x: number; readonly y: number }) => ({
    dx: r.x - RUSHNYK_END - TAVERN_PIVOT_X,
    lift: TAVERN_GROUND + 1 - (r.y - RUSHNYK_BAND),
  });
  return [
    ...windows.map((r) => ({ variant: 'window' as const, ...at(r) })),
    ...(porch ? [] : [{ variant: 'door' as const, ...at(door) }]),
  ];
}

const festiveRushnykGen: SpriteGenerator = {
  atlas: 'khortytsia',
  id: 'festive-rushnyk',
  size: rushnykSize(WINDOW.w, DROP),
  frames: { idle: 1 },
  variants: ['window', 'door'],
  layers: ['emissive'],
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const p = new Plot();
    const glow = new Plot();
    festiveRushnyk(p, WINDOW.w, DROP, variant === 'window' ? { glow } : {});
    compose(buffer, [p.part(1, 1, glow)], rampSize, {
      light: false,
      occlusion: false,
      ...(layers.emissive ? { emissive: layers.emissive } : {}),
    });
  },
};

export default festiveRushnykGen;
