// Великий Луг восени (plan M6-14, brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md §2): the autumn sheet of land
// 2, worn together with land 1's (`khortytsia-autumn`, its header). The hay is in: the meadow is mown to its end; the bort
// oaks are russet, the pollard willows have a few straw leaves, the sward goes dry in flat lenses. The reed keeps its
// grey-green, the water and the tiles with water in them stay as they are.
import bortSummer, { bortGrove } from '../velykyi-luh/bort/index.ts';
import { HAYFIELD_TIERS, hayMeadow, type HayTier } from '../velykyi-luh/hayfield/index.ts';
import luhGround from '../velykyi-luh/luh-ground/index.ts';
import luhTreasury from '../velykyi-luh/luh-treasury/index.ts';
import luhWillow from '../velykyi-luh/luh-willow/index.ts';
import { CROWN_TONES } from '../lib/recipes-plants.ts';
import { drySward, dryTurf, LUH_SWARD_BASE, LUH_SWARD_TILES, remap, seasonal } from '../lib/recipes-season.ts';
import type { SpriteGenerator } from '../lib/types.ts';

const ATLAS = 'velykyi-luh-autumn';

const mown: Record<string, HayTier> = {};
for (const [v, t] of Object.entries(HAYFIELD_TIERS)) mown[v] = { ...t, mown: 1 };

const generators: SpriteGenerator[] = [
  seasonal(
    luhGround,
    ATLAS,
    ({ buffer, stem, params }) => {
      drySward(buffer, stem, LUH_SWARD_BASE[params.variant ?? '']);
    },
    { variants: LUH_SWARD_TILES },
  ),
  seasonal(luhWillow, ATLAS, ({ buffer }) => {
    remap(buffer, { grass: [['thatch', 3]] });
  }),
  seasonal({ ...bortGrove(CROWN_TONES.oakAutumn), variants: bortSummer.variants ?? [] }, ATLAS, ({ buffer }) => {
    // The tufts at the oaks' feet.
    remap(buffer, {
      grass: [
        ['thatch', 1],
        ['thatch', 1],
        ['thatch', 1],
        ['thatch', 2],
        ['thatch', 2],
      ],
    });
  }),
  seasonal(luhTreasury, ATLAS, ({ buffer, stem }) => {
    dryTurf(buffer, stem);
  }),
  // The stubble: straw with the aftergrass coming through it.
  seasonal(hayMeadow(mown), ATLAS, ({ buffer }) => {
    for (let y = 0; y < buffer.height; y++) {
      for (let x = 0; x < buffer.width; x++) {
        const px = buffer.get(x, y);
        if (px.partId !== 1 || px.ramp !== 'grass') continue;
        const green = ((x >> 2) + y) % 3 === 0;
        buffer.set(x, y, green ? { ...px, ramp: 'grass', shade: 3 } : { ...px, ramp: 'thatch', shade: 1 });
      }
    }
  }),
];

export default generators;
