// Хортиця навесні (plan M6-14, brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md §3): the spring sheet of land 1,
// a lazy atlas like `khortytsia-winter` (its header): `spring-<summer frame>`, same size and anchor; what has no spring
// frame keeps its summer look (the oak, the stork on its nest). The cherries are in blossom, the willow is in its first
// light leaf, the tufts are fresh with the first flowers between them, the wheat is green and low, the garden is all
// seedlings. Reused by land 2.
import { APIARY_FLOWERS_FROM, APIARY_NO_MALLOWS, apiaryMeadow } from '../khortytsia/apiary/index.ts';
import ditchEnd from '../khortytsia/ditch-end/index.ts';
import { FIELD_TIERS, fieldPlot, type FieldTier } from '../khortytsia/field/index.ts';
import { GARDEN_TIERS, gardenPlot, type GardenTier } from '../khortytsia/garden/index.ts';
import groundHost from '../khortytsia/ground/index.ts';
import maidanEdge from '../khortytsia/maidan-edge/index.ts';
import roadMouth from '../khortytsia/road-mouth/index.ts';
import shore from '../khortytsia/shore/index.ts';
import valEnd from '../khortytsia/val-end/index.ts';
import { willowTree } from '../khortytsia/willow/index.ts';
import { CROWN_TONES } from '../lib/recipes-plants.ts';
import { freshSteppe, freshSward, seasonal, STEPPE_TILES, SWARD_BASE, swardTiles } from '../lib/recipes-season.ts';
import type { SpriteGenerator } from '../lib/types.ts';
import { CHERRY_LOOKS, cherryTree } from '../orchard/cherry/index.ts';

const ATLAS = 'khortytsia-spring';

/** Sprouts on the small plots, then low green wheat, no flowers in it, nothing reaped. */
const field: Record<string, FieldTier> = {};
for (const [i, [v, t]] of Object.entries(FIELD_TIERS).entries()) {
  const own = i < 2 ? ({ crop: 'sprout', height: 0 } as const) : ({ crop: 'green', height: i < 4 ? 4 : 5 } as const);
  field[v] = { w: t.w, depth: t.depth, ...own };
}
/** Every bed sown; the cellar and the gate stand, nothing tall grows yet. */
const garden: Record<string, GardenTier> = {};
for (const [v, t] of Object.entries(GARDEN_TIERS)) {
  garden[v] = {
    w: t.w,
    beds: t.beds.map(() => 'seedling' as const),
    ...(t.cellar ? { cellar: true } : {}),
    ...(t.gate ? { gate: true } : {}),
  };
}

const fresh = (host: SpriteGenerator, base = 2): SpriteGenerator =>
  seasonal(host, ATLAS, ({ buffer, stem }) => {
    freshSward(buffer, stem, base);
  });

/** The bees' meadow: apple-white and gold where summer has crimson clover; no mallows yet. */
const apiary = seasonal(apiaryMeadow(APIARY_NO_MALLOWS), ATLAS, ({ buffer }) => {
  for (let y = APIARY_FLOWERS_FROM; y < buffer.height; y++) {
    for (let x = 0; x < buffer.width; x++) {
      const px = buffer.get(x, y);
      if (px.ramp !== 'crimson') continue;
      buffer.set(x, y, { ...px, ...(x % 3 === 0 ? { ramp: 'gold', shade: px.shade } : { ramp: 'plaster', shade: 5 }) });
    }
  }
});

/** The steppe's tiles and the seam above it: the grass turns by its own rule, the straw by the steppe's. */
const steppeSeam = (stem: string): boolean => stem.startsWith('ground.steppe');

const generators: SpriteGenerator[] = [
  seasonal(
    groundHost,
    ATLAS,
    ({ buffer, stem, params }) => {
      if (!(STEPPE_TILES as readonly string[]).includes(params.variant ?? '')) {
        freshSward(buffer, stem, SWARD_BASE[params.variant ?? '']);
      }
      if (steppeSeam(stem)) freshSteppe(buffer, stem);
    },
    { variants: [...swardTiles(groundHost.variants ?? []), ...STEPPE_TILES] },
  ),
  fresh(valEnd, 3),
  fresh(ditchEnd, 3),
  fresh(maidanEdge),
  fresh(roadMouth),
  fresh(shore),
  apiary,
  seasonal(
    willowTree({
      crown: CROWN_TONES.willowSpring,
      strands: { lit: ['grass', 5], shaded: ['grass', 4], gap: ['grass', 2] },
    }),
    ATLAS,
    () => undefined,
  ),
  seasonal(cherryTree(CHERRY_LOOKS.spring), ATLAS, () => undefined),
  seasonal(fieldPlot(field), ATLAS, () => undefined, { layers: true }),
  seasonal(gardenPlot(garden), ATLAS, () => undefined, { layers: true }),
];

export default generators;
