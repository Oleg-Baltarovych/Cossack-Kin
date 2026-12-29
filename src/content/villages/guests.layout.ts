// Where a caught bird sits down (plan M6-15, SPEC §2.6): the stork on the nest by the mill; with no nest standing, and
// the magpie always, on the nearest roof or crown: birds perch there, and it never stands in anybody's way. World px;
// `lift` — how far over the ground row its feet are (the sprite's top row there, in its season). And where the pennant of
// the deal of the day stands (SPEC §3.9): in the yard of every farm building, at its front corner, from its own pivot —
// one spot clear of the building at every tier.
import type { BuildingId, VillageId } from '../lands.ts';
import type { Plot } from './khortytsia.layout.ts';

export interface Perch {
  readonly x: number;
  readonly ground: number;
  readonly lift: number;
  /** There only while this stands. */
  readonly plot?: Plot;
}

/** The first of each land is always there. */
type Spots = Readonly<Record<VillageId, readonly [Perch, ...Perch[]]>>;

/** The ridge of the household's khata: the same house in both lands, at every tier. */
const KHATA: Perch = { x: 112, ground: 100, lift: 51 };
/** The ridge of the Sich gate, as high at every tier. */
const GATE: Perch = { x: 1350, ground: 39, lift: 100, plot: { building: 'walls', from: 1 } };
/** The island Sich's corner tower (land 2). */
const TOWER: Perch = { x: 1214, ground: 37, lift: 85, plot: { building: 'walls', from: 1 } };

export const PERCHES: {
  readonly nest: { readonly dx: number; readonly lift: number; readonly facing: 1 | -1 };
  readonly stork: Spots;
  readonly magpie: Spots;
} = {
  /** In the nest behind its stork, facing as it does: a pair; from the nest's own pivot. */
  nest: { dx: 9, lift: 40, facing: -1 },
  // The willow in leaf.
  stork: {
    khortytsia: [KHATA, { x: 600, ground: 108, lift: 75 }, GATE],
    'velykyi-luh': [KHATA, TOWER, GATE],
  },
  // The same willow bare: a twig that bears a magpie.
  magpie: {
    khortytsia: [KHATA, { x: 588, ground: 108, lift: 71 }, GATE],
    'velykyi-luh': [KHATA, TOWER, GATE],
  },
};

/** The deal's pennant from the building's pivot (its first `TierSprite`): px to the right, px nearer. */
export const DEAL_POLES: Readonly<Record<BuildingId, { readonly dx: number; readonly dground: number }>> = {
  field: { dx: -66, dground: 2 },
  garden: { dx: -92, dground: 2 },
  apiary: { dx: 46, dground: 2 },
  windmill: { dx: -36, dground: 2 },
  potter: { dx: 94, dground: 4 },
  smithy: { dx: -77, dground: 4 },
  tavern: { dx: 65, dground: 4 },
  fair: { dx: -92, dground: 4 },
  hayfield: { dx: -65, dground: 2 },
  cattle: { dx: -55, dground: 4 },
  bort: { dx: 65, dground: 2 },
  smokehouse: { dx: -62, dground: 4 },
  reeds: { dx: -84, dground: 2 },
  boatyard: { dx: -91, dground: 3 },
  ferry: { dx: -79, dground: 4 },
  fishmarket: { dx: -92, dground: 4 },
};
