// The 7 Sich buildings (SPEC §3.2.1; plan M1-03, Q3–Q5). Bought with glory: gloryCost(l) = base × gloryScale ×
// growth^l. Effects are data the core's `collectModifiers` reads; numbers not in SPEC are «гіпотеза» for M1-15.

import type { VillageId } from './lands.ts';

export const SICH_BUILDING_IDS = ['kurins', 'maidan', 'walls', 'treasury', 'church', 'cannonry', 'special'] as const;
export type SichBuildingId = (typeof SICH_BUILDING_IDS)[number];

/** When a Sich building can be bought (a discriminated union; the core evaluates it). */
export type SichUnlock =
  /** From the start. */
  | { readonly kind: 'start' }
  /** When every farm/suburb building is at `level` or above (the church, plan Q4). */
  | { readonly kind: 'farmAll'; readonly level: number }
  /** Only in land number `land` and later (the cannon foundry, land 5; hidden in land 1, plan Q5). */
  | { readonly kind: 'land'; readonly land: number };

/** What one level of the building gives. */
export interface SichEffects {
  /** «Оборона» points per level (economy DEFENCE). Every Sich building counts; the walls and the tower most. */
  readonly defencePerLevel: number;
  /** Extra cossack places per level, over the food limit (the kurins). */
  readonly cossacksPerLevel?: number;
  /** +army power per level (share, e.g. 0.02 = +2 %). */
  readonly powerPerLevel?: number;
  /** +glory income per level (share). */
  readonly gloryPerLevel?: number;
  /** +seconds of glory the store holds (offline glory cap) per level (the treasury). */
  readonly gloryCapSecPerLevel?: number;
  /** +raid loot per level (share, into Modifiers.lootMult; the treasury, SPEC §3.2.1). */
  readonly lootPerLevel?: number;
}

export interface SichBuilding {
  readonly id: SichBuildingId;
  readonly base: number;
  readonly growth: number;
  readonly unlock: SichUnlock;
  readonly effects: SichEffects;
  /** i18n keys (`uk`, `en`). The special building's name comes from its land (villages/<id>.ts). */
  readonly nameKey: string;
  readonly descKey: string;
}

/**
 * The special building's effects in each land (SPEC §3.2.1 row 7; its name is the land's `sichSpecial`). Khortytsia's
 * watchtower: + defence with its own weight (plan M1 Q3). Великий Луг's «Рибальські коші» (M5-04): fishing camps that
 * feed the Host and hold its evenings (the «Вечорниці» beat at level 10) — a little defence and +glory; гіпотеза for
 * M5-10. The core reads the special's effects of the current land from M5-08 (a v5 village is in land 1).
 */
export const SICH_SPECIAL_EFFECTS: { readonly [L in VillageId]: SichEffects } = {
  khortytsia: { defencePerLevel: 2 },
  'velykyi-luh': { defencePerLevel: 1, gloryPerLevel: 0.01 },
};

// Bases, growths and effect sizes: гіпотеза (SPEC gives only the effect types). M6-11: growths +0.02 — many small Sich
// presses kept S3–S8 over 15 actions at a Koliada start (12 seeds: 15.5 → 13.25).
export const SICH_BUILDINGS: readonly SichBuilding[] = [
  {
    id: 'kurins',
    base: 50,
    growth: 1.18,
    unlock: { kind: 'start' },
    effects: { defencePerLevel: 1, cossacksPerLevel: 1 },
    nameKey: 'sich.kurins.name',
    descKey: 'sich.kurins.desc',
  },
  {
    id: 'maidan',
    base: 80,
    growth: 1.19,
    unlock: { kind: 'start' },
    effects: { defencePerLevel: 1, powerPerLevel: 0.02 },
    nameKey: 'sich.maidan.name',
    descKey: 'sich.maidan.desc',
  },
  {
    id: 'walls',
    base: 100,
    growth: 1.19,
    unlock: { kind: 'start' },
    effects: { defencePerLevel: 3 },
    nameKey: 'sich.walls.name',
    descKey: 'sich.walls.desc',
  },
  {
    id: 'treasury',
    base: 150,
    growth: 1.2,
    unlock: { kind: 'start' },
    // lootPerLevel: гіпотеза (M3-08) — ≈ +25 % loot by the Розквіт (treasury ≈ 25), more than one relic's +10 %.
    effects: { defencePerLevel: 1, gloryCapSecPerLevel: 600, lootPerLevel: 0.01 },
    nameKey: 'sich.treasury.name',
    descKey: 'sich.treasury.desc',
  },
  {
    id: 'church',
    base: 500,
    growth: 1.2,
    unlock: { kind: 'farmAll', level: 25 },
    effects: { defencePerLevel: 1, gloryPerLevel: 0.02 },
    nameKey: 'sich.church.name',
    descKey: 'sich.church.desc',
  },
  {
    id: 'cannonry',
    base: 1000,
    growth: 1.22,
    unlock: { kind: 'land', land: 5 },
    effects: { defencePerLevel: 1, powerPerLevel: 0.03 },
    nameKey: 'sich.cannonry.name',
    descKey: 'sich.cannonry.desc',
  },
  {
    id: 'special',
    base: 300,
    growth: 1.2,
    unlock: { kind: 'start' },
    // Land 1's (the watchtower); the special of each land: SICH_SPECIAL_EFFECTS.
    effects: SICH_SPECIAL_EFFECTS.khortytsia,
    nameKey: 'sich.special.name',
    descKey: 'sich.special.desc',
  },
];
