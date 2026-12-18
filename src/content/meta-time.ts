// The numbers behind the meta's time functions (SPEC §2.6, §3.3, §6.3; plan M6 §0, Q2–Q4, Q7; ADR 026) — the stork's
// timetable, the weather's slots, weights and effects, the deal of the day, the seasons by month — read by
// `core/systems/meta-time.ts` and, from M6-07, by the start (`collectModifiers`, `advance`). Split from `meta.ts`
// (M6-07): a module the start imports enters the start chunk with every export a lazy chunk uses (content.md). Salts
// are arbitrary constants that separate the hash streams of one seed. Every number is a first pass («гіпотеза») for
// the M6-11 bot.
import type { BuildingIdOf, VillageId } from './lands.ts';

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
    khortytsia: { rain: { to: 'foodBuildings', mult: 1.15 }, clear: { to: 'building', building: 'apiary', mult: 1.2 } },
    'velykyi-luh': {
      rain: { to: 'foodBuildings', mult: 1.15 },
      clear: { to: 'building', building: 'bort', mult: 1.2 },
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

/** The stork (SPEC §3.3, Q4): one possible flight per slot, wholly inside the slot's first `spanSec`. */
export const STORK = {
  /** A slot; a flight begins in each, so the gap between two flights is slotSec ± (spanSec − flightSec). */
  slotSec: 600,
  /** The part of the slot the whole flight lies in (the first 5 min: gaps stay inside SPEC §3.3's 5–15 min). */
  spanSec: 300,
  /** How long the stork is in the air — the catch window. Hypothesis: the render (M6-15) may retune it. */
  flightSec: 20,
  /** The stream of the flight's start (the reward is `hash32(seed, slot)`, ADR 026 — a separate stream). */
  salt: 0x5707,
  /** The share of catches that pay 1 pysanka (`hash32(seed, slot)` below it, Q4); the rest pay `incomeSec`. */
  pysankaChance: 0.15,
  /** A catch that pays income: this many seconds of steady income. */
  incomeSec: 60,
  /** «▶ 10 хв» on an income catch (SPEC §4.3): the catch is topped up to this many seconds of steady income… */
  adIncomeSec: 600,
  /** …within this many seconds after the tap. */
  adWindowSec: 60,
} as const;

/** The deal of the day (SPEC §2.6, Q7): one building of the land per local day. */
export const DEAL = {
  salt: 0xd1a1,
  /**
   * The deal building's income × `mult` until the end of the local day; only while the land's fair building
   * (`LandDef.fairBuilding`) stands at level ≥ 1 (Q7) — outside `steadyModifiers` (ADR 026).
   */
  mult: 1.25,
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
