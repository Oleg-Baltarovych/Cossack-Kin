// Meta of the day (SPEC §2.6, §3.3, §6.3; plan M6 §0, Q2–Q4, Q7; ADR 026): the numbers behind the pure time
// functions of `core/systems/meta-time.ts` — the stork's timetable, the weather's slots and weights, the deal of the
// day, the seasons by month. M6-03 holds only what those functions read; M6-04 extends these records (stork rewards
// and ad window, weather effects per land, deal multiplier, visitor buffs, news rewards, notifications) — append
// fields here, never a second record. Salts are arbitrary constants that separate the hash streams of one seed.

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
} as const;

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
} as const;

/** The deal of the day (SPEC §2.6, Q7): one building of the land per local day. */
export const DEAL = {
  salt: 0xd1a1,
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
