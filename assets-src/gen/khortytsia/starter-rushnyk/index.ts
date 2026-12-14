// «Святковий рушник» (plan M8-13, cosmetic `starter.rushnyk` of the starter pack, slot `house`): a long festive рушник
// over the window of the household's khata — `khata.t1`, the same frame in both lands' farms — its ornamented ends
// hanging most of the way down to the pryzba, its middle sagging a row over the window frame's head (the land sets'
// рушники hang straight), the lit window's warm spill on the ends' inner columns at night (`@emissive`). Anchor = the
// band's top-left px; `khataRushnyk()` is where that px sits from the khata's pivot (content `KHATA_RUSHNYK`, tested
// equal).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { festiveRushnyk, RUSHNYK_BAND, RUSHNYK_END, rushnykSize } from '../../lib/recipes-festive.ts';
import { WINDOW } from '../../lib/recipes.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { KHATA_GROUND, KHATA_PIVOT_X, khataWindow } from '../khata/index.ts';

/** The ends reach 3 rows above the pryzba. */
const DROP = 12;
const SIZE = rushnykSize(WINDOW.w, DROP);

/** The band's top-left from the khata's pivot: `dx` right, `lift` rows up from its ground (a `TierPart`'s numbers). */
export function khataRushnyk(): { readonly dx: number; readonly lift: number } {
  const win = khataWindow(0);
  return { dx: win.x - RUSHNYK_END - KHATA_PIVOT_X, lift: KHATA_GROUND + 1 - (win.y - RUSHNYK_BAND) };
}

const starterRushnyk: SpriteGenerator = {
  atlas: 'khortytsia',
  id: 'starter-rushnyk',
  size: SIZE,
  frames: { idle: 1 },
  layers: ['emissive'],
  anchor: { x: 0, y: 0 },
  generate(_rng, { buffer, layers, rampSize }) {
    const p = new Plot();
    const glow = new Plot();
    festiveRushnyk(p, WINDOW.w, DROP, { swag: true, glow });
    compose(buffer, [p.part(1, 1, glow)], rampSize, {
      light: false,
      occlusion: false,
      ...(layers.emissive ? { emissive: layers.emissive } : {}),
    });
  },
};

export default starterRushnyk;
