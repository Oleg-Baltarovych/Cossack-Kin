// Великий Луг навесні (plan M6-14, brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md §3): the spring sheet of land
// 2, worn together with land 1's (`khortytsia-spring`, its header): fresh tufts with the first flowers, young shoots on
// the pollard willows, the hay meadow standing uncut round last year's stacks. The water and its tiles stay as they are.
import { HAYFIELD_TIERS, hayMeadow, type HayTier } from '../velykyi-luh/hayfield/index.ts';
import luhGround from '../velykyi-luh/luh-ground/index.ts';
import luhWillow from '../velykyi-luh/luh-willow/index.ts';
import { freshSward, remap, seasonal } from '../lib/recipes-season.ts';
import type { SpriteGenerator } from '../lib/types.ts';
import { LUH_SWARD_BASE, LUH_SWARD_TILES } from '../velykyi-luh-autumn/index.ts';

const ATLAS = 'velykyi-luh-spring';

const uncut: Record<string, HayTier> = {};
for (const [v, t] of Object.entries(HAYFIELD_TIERS)) uncut[v] = { ...t, mown: 0, cocks: [] };

const generators: SpriteGenerator[] = [
  seasonal(
    luhGround,
    ATLAS,
    ({ buffer, stem, params }) => {
      freshSward(buffer, stem, LUH_SWARD_BASE[params.variant ?? '']);
    },
    { variants: LUH_SWARD_TILES },
  ),
  seasonal(luhWillow, ATLAS, ({ buffer }) => {
    remap(buffer, {
      grass: [['grass', 5]],
      reed: [
        ['reed', 0],
        ['grass', 3],
        ['grass', 4],
      ],
    });
  }),
  seasonal(hayMeadow(uncut), ATLAS, () => undefined, { layers: true }),
];

export default generators;
