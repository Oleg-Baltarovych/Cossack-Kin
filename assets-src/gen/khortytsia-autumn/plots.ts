// The farm's plots in autumn (index.ts): the field reaped, the garden after its harvest. The hosts' own generators over
// autumn tier tables (their widths and beds are the summer's, so tiers still differ).
import { FIELD_TIERS, fieldPlot, type FieldTier } from '../khortytsia/field/index.ts';
import { GARDEN_TIERS, gardenPlot, type GardenTier } from '../khortytsia/garden/index.ts';
import { seasonal } from '../lib/recipes-season.ts';

const ATLAS = 'khortytsia-autumn';

/** Stooks by tier until the layout's own `sheaves` stand there (from IV). */
const STOOKS: Readonly<Record<string, FieldTier['stooks']>> = {
  t1: [[8, 3, 10]],
  t2: [
    [-14, 4, 10],
    [16, 2, 11],
  ],
  t3: [
    [-28, 3, 10],
    [8, 6, 11],
    [26, 2, 12],
  ],
};
const field_: Record<string, FieldTier> = {};
for (const [v, t] of Object.entries(FIELD_TIERS)) {
  const stooks = STOOKS[v];
  field_[v] = {
    w: t.w,
    depth: t.depth,
    crop: 'ripe',
    height: 0,
    mown: 1,
    ...(t.boroda === undefined ? {} : { boroda: t.boroda }),
    ...(stooks ? { stooks } : {}),
  };
}
export const field = seasonal(fieldPlot(field_), ATLAS, () => undefined, { layers: true });

const garden_: Record<string, GardenTier> = {};
for (const [v, t] of Object.entries(GARDEN_TIERS)) {
  // The onions are up and the beets nearly; the cabbages stand till the frost.
  garden_[v] = { ...t, beds: t.beds.length < 3 ? ['bare', 'cabbage'] : ['bare', 'cabbage', 'beet'], dry: true };
}
export const garden = seasonal(gardenPlot(garden_), ATLAS, () => undefined);
