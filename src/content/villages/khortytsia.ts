// Land 1 — Хортиця (SPEC §3.2, §3.7; plan M1-03): the first entry of the land registry (`content/lands.ts`). The 8
// farm/suburb buildings (tuned in M1-15; retuned in M2-27 with the quest rewards and the payback bot: `baseProd` ×0.6,
// smithy and tavern bases up — `pnpm balance --check` holds land 1 in the pacing corridor), the land's passive bonus,
// its wind mechanic and its Bloom goal. Data only.
import type { LandDef } from '../lands.ts';

export const KHORTYTSIA_BUILDING_IDS = [
  'field',
  'garden',
  'apiary',
  'windmill',
  'potter',
  'smithy',
  'tavern',
  'fair',
] as const;
export type KhortytsiaBuildingId = (typeof KHORTYTSIA_BUILDING_IDS)[number];

/** Wind strength (SPEC §3.7): calm / breeze / storm. */
export type WindLevel = 'calm' | 'breeze' | 'storm';

export interface WindLook {
  readonly id: WindLevel;
  /** Relative chance of a slot getting this wind. */
  readonly weight: number;
  /** Windmill income multiplier under this wind. */
  readonly windmillMult: number;
  readonly nameKey: string;
}

/**
 * Wind (SPEC §3.7, plan Q2): time is cut into `slotSec` slots, each slot's wind is a pure function of (seed, slot);
 * equal neighbours merge, so a wind lasts 10, 20, 30 … minutes.
 */
export interface WindMechanic {
  readonly kind: 'wind';
  /** The building the wind of the moment multiplies (`collectModifiers`; the breakdown names it, M4-07). */
  readonly building: KhortytsiaBuildingId;
  readonly slotSec: number;
  /** No storm this long from the start of a new game (`quietSeed`). */
  readonly quietStartSec: number;
  readonly levels: readonly WindLook[];
}

export const KHORTYTSIA: LandDef<'khortytsia'> = {
  id: 'khortytsia',
  number: 1,
  nameKey: 'village.khortytsia.name',
  scale: 1,
  gloryScale: 1,
  buildingIds: KHORTYTSIA_BUILDING_IDS,
  buildings: [
    {
      id: 'field',
      zone: 'farm',
      base: 10,
      growth: 1.15,
      baseProd: 0.3,
      kharchPerLevel: 1,
      nameKey: 'building.field.name',
      descKey: 'building.field.desc',
    },
    {
      id: 'garden',
      zone: 'farm',
      base: 110,
      growth: 1.2,
      baseProd: 2.4,
      kharchPerLevel: 2,
      nameKey: 'building.garden.name',
      descKey: 'building.garden.desc',
    },
    {
      id: 'apiary',
      zone: 'farm',
      base: 1.2e3,
      growth: 1.2,
      baseProd: 18,
      kharchPerLevel: 3,
      nameKey: 'building.apiary.name',
      descKey: 'building.apiary.desc',
    },
    {
      id: 'windmill',
      zone: 'farm',
      base: 13e3,
      growth: 1.2,
      baseProd: 120,
      kharchPerLevel: 5,
      nameKey: 'building.windmill.name',
      descKey: 'building.windmill.desc',
    },
    {
      id: 'potter',
      zone: 'farm',
      base: 400e3,
      growth: 1.2,
      baseProd: 840,
      nameKey: 'building.potter.name',
      descKey: 'building.potter.desc',
    },
    {
      id: 'smithy',
      zone: 'suburb',
      base: 60e6,
      growth: 1.12,
      baseProd: 5.4e3,
      effect: { kind: 'armyPower', perLevel: 0.03 },
      nameKey: 'building.smithy.name',
      descKey: 'building.smithy.desc',
    },
    {
      id: 'tavern',
      zone: 'suburb',
      base: 720e6,
      growth: 1.12,
      baseProd: 36e3,
      effect: { kind: 'glory', perLevel: 0.01 },
      nameKey: 'building.tavern.name',
      descKey: 'building.tavern.desc',
    },
    {
      id: 'fair',
      zone: 'suburb',
      base: 5e9,
      growth: 1.1,
      baseProd: 240e3,
      effect: { kind: 'fairDay' },
      nameKey: 'building.fair.name',
      descKey: 'building.fair.desc',
    },
  ],
  passive: { kind: 'buildingMult', building: 'windmill', mult: 2 },
  mechanic: {
    kind: 'wind',
    building: 'windmill',
    slotSec: 600,
    // A new game has no storm for its first session and a while after (M9-11): ×3 in the first minutes bought levels faster
    // than one could read them, and the first storm is news of sessions 2–6 (`PACING`).
    quietStartSec: 1200,
    // Weights: гіпотеза (a storm roughly every hour and a half on average).
    levels: [
      { id: 'calm', weight: 0.3, windmillMult: 0.5, nameKey: 'wind.calm' },
      { id: 'breeze', weight: 0.55, windmillMult: 1, nameKey: 'wind.breeze' },
      { id: 'storm', weight: 0.15, windmillMult: 3, nameKey: 'wind.storm' },
    ],
  },
  bloomGoal: { kind: 'storms', storms: 3, windmillLevel: 25 },
  // A new game (plan M1-04): enough ducats for the first field at once — the first purchase well inside 15 s. Гіпотеза.
  start: { ducats: 10 },
  sichSpecial: { nameKey: 'sich.special.khortytsia.name', descKey: 'sich.special.khortytsia.desc' },
  fairBuilding: 'fair',
};
