// The numbers behind the meta's time functions (SPEC §2.6, §3.3, §6.3; plan M6 §0, Q2–Q4, Q7; ADR 026) — the weather's slots, weights and effects, the deal of the day, the seasons by month — read by
// `core/systems/meta-time.ts` and, from M6-07, by the start (`collectModifiers`, `advance`). Split from `meta.ts`
// (M6-07): a module the start imports enters the start chunk with every export a lazy chunk uses (content.md). Salts
// are arbitrary constants that separate the hash streams of one seed. Every number is a first pass («гіпотеза») for
// the M6-11 bot.
import type { BuildingIdOf, VillageId } from './lands.ts';
import type { Reward } from './rewards.ts';
import type { VisitorId } from './visitors.ts';

/** The weather of a slot (SPEC §2.6, Q3): a thunderstorm is a render variant of rain, winter rain is drawn as snow. */
export type WeatherId = 'clear' | 'rain' | 'fog';

/** The order of the weather bands (the cumulative weights are read in this order — frozen once shipped). */
export const WEATHER_IDS: readonly WeatherId[] = ['clear', 'rain', 'fog'];

export const WEATHER = {
  /** One slot of weather; equal neighbours merge, so a weather lasts a whole number of slots (≥ one). */
  slotSec: 1800,
  /** Relative weights, the same in every season (the corridor must not depend on the start month). Hypothesis: M6-11. */
  weights: { clear: 60, rain: 25, fog: 15 } satisfies Readonly<Record<WeatherId, number>>,
  salt: 0x3ea7,
  /**
   * What a weather gives in each land (Q3): only bonuses, never a penalty; fog is the look alone. Rain (and snow, its
   * winter look) — every food building (`kharchPerLevel`) × `mult`; clear — the land's honey building × `mult`. A
   * temporary multiplier outside `steadyModifiers` (ADR 026, as the fair).
   */
  effects: {
    khortytsia: { rain: { to: 'foodBuildings', mult: 1.08 }, clear: { to: 'building', building: 'apiary', mult: 1.1 } },
    'velykyi-luh': {
      rain: { to: 'foodBuildings', mult: 1.08 },
      clear: { to: 'building', building: 'bort', mult: 1.1 },
    },
  } satisfies { readonly [L in VillageId]: WeatherEffects<L> },
} as const;

/** A weather's bonus: every food building of the land, or one building, × `mult` (> 1). */
export type WeatherEffect<L extends VillageId = VillageId> =
  | { readonly to: 'foodBuildings'; readonly mult: number }
  | { readonly to: 'building'; readonly building: BuildingIdOf<L>; readonly mult: number };

/** The bonuses of one land by weather; a weather not named (fog) changes nothing. */
export type WeatherEffects<L extends VillageId = VillageId> = Readonly<Partial<Record<WeatherId, WeatherEffect<L>>>>;

/**
 * The largest stack of temporary multipliers over the steady rate (review M6-04 b; ADR 026): one building's weather ×
 * deal (`building`), the income field's fair day (`income`), a holiday's glory (`glory`) and pysanky (`pysanky`). Not
 * read by the game: the content test and the core sample test hold every stack the content allows within these.
 */
export const TEMPORARY_MAX = { building: 1.5, income: 2, glory: 2, pysanky: 2 } as const;

/** The deal of the day (SPEC §2.6, Q7): one building of the land per local day. */
export const DEAL = {
  salt: 0xd1a1,
  /**
   * The deal building's income × `mult` until the end of the local day; only while the land's fair building
   * (`LandDef.fairBuilding`) stands at level ≥ 1 (Q7) — outside `steadyModifiers` (ADR 026).
   */
  mult: 1.1,
} as const;

/** The season (SPEC §6.3, Q2): only the look — no economy reads it (Колядки read the winter months, M6-10). */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** The season of each local month, January first. */
export const SEASON_OF_MONTH = [
  'winter',
  'winter',
  'spring',
  'spring',
  'spring',
  'summer',
  'summer',
  'summer',
  'autumn',
  'autumn',
  'autumn',
  'winter',
] as const satisfies readonly Season[];

// ── Visitor buffs (SPEC §2.6, Q6; M6-08: the start folds the running buff, `collectModifiers`) ───────────────────────────────────────────────────────────────────────────────────

/**
 * What a visitor's tap gives: a buff of `VISITOR_BUFFS.durationSec` (one a visit; «▶ ×2 тривалість» once a visit,
 * SPEC §4.3), or at once some minutes of steady income (the chumak). All small, all temporary — never a lasting ×N.
 */
export type VisitorBuff =
  /** Glory gain × `mult`. */
  | { readonly kind: 'glory'; readonly mult: number }
  /** Steady income × `mult`. */
  | { readonly kind: 'income'; readonly mult: number }
  /** Culture rank prices × (1 − `cut`). */
  | { readonly kind: 'cultureCost'; readonly cut: number }
  /** The price of the land's cheapest next level × (1 − `cut`). */
  | { readonly kind: 'cheapestCost'; readonly cut: number }
  /** At once: a reward (minutes of steady income), no buff. */
  | { readonly kind: 'now'; readonly reward: Extract<Reward, { readonly kind: 'incomeMinutes' }> };

export const VISITOR_BUFFS = {
  /** How long a buff lasts (30 min). */
  durationSec: 1800,
  buffs: {
    kobzar: { kind: 'glory', mult: 1.25 },
    lirnyk: { kind: 'cultureCost', cut: 0.1 },
    chumak: { kind: 'now', reward: { kind: 'incomeMinutes', minutes: 10 } },
    korobeinyk: { kind: 'cheapestCost', cut: 0.2 },
    hanchar: { kind: 'income', mult: 1.1 },
  },
} as const satisfies {
  readonly durationSec: number;
  readonly buffs: { readonly [V in VisitorId]: VisitorBuff };
};
