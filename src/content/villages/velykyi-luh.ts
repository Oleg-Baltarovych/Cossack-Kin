// Land 2 — Великий Луг (SPEC §2.4, §2.5, §3.7; plan M5-04, owner's answers Q1, Q2, Q11–Q14 = defaults): the second
// entry of the land registry (`content/lands.ts`). The 8 farm/suburb buildings of the floodplain (Q1: the same roles as
// land 1's — 4 food buildings, `army`, +glory, the market), the land's passive «тиха вода», the nets and the water of its
// mechanic (Q2), its Bloom goal and its start. Strings live in the lazy table `land.velykyi-luh.{uk,en}.json` (ADR 019).
// Every number is a first pass («гіпотеза»): `pnpm balance` simulates land 2 from M5-10, which tunes them. Data only —
// the nets logic is `core/systems/village-mechanics/nets.ts` (M5-07), the save that can hold this land is v6 (M5-06).
import type { LandDef } from '../lands.ts';

export const LUH_BUILDING_IDS = [
  'hayfield',
  'cattle',
  'bort',
  'smokehouse',
  'reeds',
  'boatyard',
  'ferry',
  'fishmarket',
] as const;
export type LuhBuildingId = (typeof LUH_BUILDING_IDS)[number];

/** Water of the floodplain (SPEC §3.7): low / middle / high, and the rare flood once the mechanic's step 3 is open. */
export type WaterLevel = 'low' | 'mid' | 'high' | 'flood';

export interface WaterLook {
  readonly id: WaterLevel;
  /**
   * Relative chance of a slot getting this water. A level not open at the mechanic's step gives its slots to the open
   * level before it (the flood's to the high water), so opening the flood reshuffles nothing else (`waterAt`, M5-07).
   */
  readonly weight: number;
  /** The first mechanic step (1…3) at which this water can come (the flood: 3). */
  readonly fromStep: number;
  /** Catch a set net gathers per hour of this water (integrated over the net's time at its start, M5-07). */
  readonly catchPerHour: number;
  /** The net's ducats × this (`waterMult`, plan §0 «Сіті й повінь»). */
  readonly ducatMult: number;
  readonly nameKey: string;
}

/**
 * Water (plan Q2): time is cut into `slotSec` slots, each slot's water a pure function of (seed, slot) like the wind of
 * land 1 (`waterAt`); equal neighbours merge. No real seasons in the economy (M6): «весняна» is an image.
 */
export const WATER = {
  slotSec: 1800,
  // Weights: гіпотеза (high water about a quarter of the time; a flood, once open, a few hours a day).
  levels: [
    { id: 'low', weight: 0.3, fromStep: 1, catchPerHour: 1, ducatMult: 0.75, nameKey: 'water.low' },
    { id: 'mid', weight: 0.45, fromStep: 1, catchPerHour: 2, ducatMult: 1, nameKey: 'water.mid' },
    { id: 'high', weight: 0.25, fromStep: 1, catchPerHour: 3, ducatMult: 1.25, nameKey: 'water.high' },
    { id: 'flood', weight: 0.12, fromStep: 3, catchPerHour: 5, ducatMult: 1.5, nameKey: 'water.flood' },
  ],
} as const satisfies { readonly slotSec: number; readonly levels: readonly WaterLook[] };

/** A тоня: how long a net stands. Ids are saved in a set net (v6): never rename one. */
export const TONE_IDS = ['h1', 'h2', 'h4'] as const;
export type ToneId = (typeof TONE_IDS)[number];

export interface Tone {
  readonly id: ToneId;
  readonly durationSec: number;
  /** Ducats of the haul as seconds of the steady farm income (like a raid's `lootSec`), before the water's mult. */
  readonly lootSec: number;
  /** The first mechanic step at which this тоня can be set. */
  readonly fromStep: number;
  readonly nameKey: string;
}

/** A step of the mechanic (SPEC §2.4 «на вході — посередині — перед Розквітом»), derived from the catch (no flag). */
export interface NetsStep {
  readonly step: number;
  /** `catchTotal` at which the step opens (step 1: at once). */
  readonly fromCatch: number;
  /** Nets that can stand at once from this step. */
  readonly nets: number;
}

/**
 * The nets (plan Q2): 1 net and тоні of 1–2 h on entry → 2 nets and the 4-h тоня at a catch of 30 → the flood at 85
 * (M5-13: was 60; step 3 then fell on the day the land-2 relics came, leaving the next day without a novelty);
 * the Bloom goal is a catch of 100 (`bloomGoal`). Catch per haul at middle water: 2 (1 h) … 8 (4 h). Loot seconds are
 * below the raids' (a net costs no army). `maxNets` is the save's slot count (v6 shape, M5-06).
 */
export const NETS = {
  maxNets: 2,
  tones: [
    { id: 'h1', durationSec: 3600, lootSec: 300, fromStep: 1, nameKey: 'nets.tone.h1' },
    { id: 'h2', durationSec: 2 * 3600, lootSec: 540, fromStep: 1, nameKey: 'nets.tone.h2' },
    { id: 'h4', durationSec: 4 * 3600, lootSec: 960, fromStep: 2, nameKey: 'nets.tone.h4' },
  ],
  steps: [
    { step: 1, fromCatch: 0, nets: 1 },
    { step: 2, fromCatch: 30, nets: 2 },
    { step: 3, fromCatch: 85, nets: 2 },
  ],
} as const satisfies { readonly maxNets: number; readonly tones: readonly Tone[]; readonly steps: readonly NetsStep[] };

/** The nets and the water of the floodplain (SPEC §3.7 «Повінь і рибні тоні»). */
export interface NetsMechanic {
  readonly kind: 'nets';
  readonly nets: typeof NETS;
  readonly water: typeof WATER;
}

/** «Тиха вода» (SPEC §3.7): offline income × `offlineMult` and its cap + `offlineCapSec` (sources from M5-08). */
export interface OfflinePassive {
  readonly kind: 'offline';
  readonly offlineMult: number;
  readonly offlineCapSec: number;
}

/** «Зібрати 100 улову» (SPEC §3.7): `catchTotal` ≥ n. */
export interface CatchGoal {
  readonly kind: 'catch';
  readonly n: number;
}

/** A building's name and description keys (written once — each literal pair costs start bytes). */
const keys = (id: LuhBuildingId) => ({ nameKey: `building.${id}.name`, descKey: `building.${id}.desc` });

/*
 * Buildings: land 1's ladder (base, baseProd) under `scale` 1000, each growth +0.01 (the land is ×1.3–1.5 longer,
 * SPEC §2.3; the offline ×1.5 of «тиха вода» pulls the other way) — гіпотеза for M5-10. Food: hay, cattle, honey of the
 * wild bees (бортництво), smoked fish; reed is a craft (thatch), the boatyard the land's `army` building.
 */
export const VELYKYI_LUH: LandDef<'velykyi-luh'> = {
  id: 'velykyi-luh',
  number: 2,
  nameKey: 'village.velykyi-luh.name',
  scale: 1000,
  // Q12: the glory carried from land 1 must not buy the new Sich at once. M5-10: the Sich's glory is what binds this
  // land's days (the farm is done sooner; economy-only days at gloryScale 5 / 10 / 14 / 20 ≈ 4.0 / 5.4 / 6.4 / 8.5), so
  // this is the lever that makes land 2 ≈ 1.3–1.5 × land 1 (SPEC §2.3), on top of the nets' own pace (≈ 6 days).
  gloryScale: 17,
  buildingIds: LUH_BUILDING_IDS,
  buildings: [
    {
      id: 'hayfield',
      zone: 'farm',
      base: 10,
      growth: 1.16,
      baseProd: 0.3,
      kharchPerLevel: 2,
      ...keys('hayfield'),
    },
    {
      id: 'cattle',
      zone: 'farm',
      base: 110,
      growth: 1.21,
      baseProd: 2.4,
      kharchPerLevel: 4,
      ...keys('cattle'),
    },
    {
      id: 'bort',
      zone: 'farm',
      base: 1.2e3,
      growth: 1.21,
      baseProd: 18,
      kharchPerLevel: 6,
      ...keys('bort'),
    },
    {
      id: 'smokehouse',
      zone: 'farm',
      base: 13e3,
      growth: 1.21,
      baseProd: 120,
      kharchPerLevel: 10,
      ...keys('smokehouse'),
    },
    {
      id: 'reeds',
      zone: 'farm',
      base: 400e3,
      growth: 1.21,
      baseProd: 840,
      ...keys('reeds'),
    },
    {
      id: 'boatyard',
      zone: 'suburb',
      base: 60e6,
      growth: 1.13,
      baseProd: 5.4e3,
      effect: { kind: 'armyPower', perLevel: 0.03 },
      ...keys('boatyard'),
    },
    {
      id: 'ferry',
      zone: 'suburb',
      base: 720e6,
      growth: 1.13,
      baseProd: 36e3,
      effect: { kind: 'glory', perLevel: 0.01 },
      ...keys('ferry'),
    },
    {
      id: 'fishmarket',
      zone: 'suburb',
      base: 5e9,
      growth: 1.11,
      baseProd: 240e3,
      effect: { kind: 'fairDay' },
      ...keys('fishmarket'),
    },
  ],
  passive: { kind: 'offline', offlineMult: 1.5, offlineCapSec: 4 * 3600 },
  mechanic: { kind: 'nets', nets: NETS, water: WATER },
  bloomGoal: { kind: 'catch', n: 100 },
  // Enough for the first hay meadow at once (land 1: 10 ducats for the first field), before «Скриня предків» (M5-05).
  start: { ducats: 10e3 },
  sichSpecial: { nameKey: 'sich.special.velykyi-luh.name', descKey: 'sich.special.velykyi-luh.desc' },
  fairBuilding: 'fishmarket',
};
