// Meta of the day (SPEC §2.6, §3.3, §6.3; plan M6 §0, Q2–Q4, Q7; ADR 026): the numbers behind the pure time
// functions of `core/systems/meta-time.ts` — the stork's timetable, the weather's slots and weights, the deal of the
// day, the seasons by month. M6-03 holds only what those functions read; M6-04 extends these records (stork rewards
// and ad window, weather effects per land, deal multiplier, visitor buffs, news rewards, notifications) — append
// fields here, never a second record. Salts are arbitrary constants that separate the hash streams of one seed.
// M6-04 added the rewards and effects (nothing reads them before M6-07/08/09) and the achievements. Every number is a
// first pass («гіпотеза») for the M6-11 bot. Plain object literals only: the start will import this module for the
// time functions (M6-07), and an unread literal tree-shakes out of the start chunk (content.md).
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

// ── Visitor buffs (SPEC §2.6, Q6) ───────────────────────────────────────────────────────────────────────────────────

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

// ── News rewards (SPEC §2.6, Q5) ────────────────────────────────────────────────────────────────────────────────────

/**
 * The rewards a news answer may carry (M6-05 names one per answer; known before the choice, granted as shown):
 * 10–20 min of income, 5–10 min of glory, a 30-min visitor buff (`VISITOR_BUFFS`, its `durationSec`), or 1 pysanka.
 * «▶ ×2» doubles the chosen one (a buff: its duration), once a local day.
 */
export type NewsReward = Reward | { readonly kind: 'buff'; readonly visitor: Exclude<VisitorId, 'chumak'> };

export const NEWS_REWARDS = {
  income10: { kind: 'incomeMinutes', minutes: 10 },
  income15: { kind: 'incomeMinutes', minutes: 15 },
  income20: { kind: 'incomeMinutes', minutes: 20 },
  glory5: { kind: 'gloryMinutes', minutes: 5 },
  glory10: { kind: 'gloryMinutes', minutes: 10 },
  buffIncome: { kind: 'buff', visitor: 'hanchar' },
  buffGlory: { kind: 'buff', visitor: 'kobzar' },
  pysanka: { kind: 'pysanky', n: 1 },
} as const satisfies Readonly<Record<string, NewsReward>>;
export type NewsRewardId = keyof typeof NEWS_REWARDS;

// ── Notifications (SPEC §3.9, Q9; ADR 027) ──────────────────────────────────────────────────────────────────────────

/** The local alert sources (`ui/alerts.ts` ids + the calendar and the storehouse of M6-12), highest priority first. */
export type NotifySource = 'raid' | 'net' | 'calendar' | 'storage';

export const NOTIFY = {
  /** Quiet hours, local: an alert due in [quietStart, 24) ∪ [0, quietEnd) moves to `quietEnd`:00. */
  quietStart: 22,
  quietEnd: 8,
  /** At most this many alerts a local day, all sources together. */
  perDay: 2,
  /** Which alerts keep their place when a day has more than `perDay` (походи > сіті > календар > комора). */
  priority: ['raid', 'net', 'calendar', 'storage'],
} as const satisfies {
  readonly quietStart: number;
  readonly quietEnd: number;
  readonly perDay: number;
  readonly priority: readonly NotifySource[];
};

// ── Achievements (SPEC §3.9, Q8, Q10) ───────────────────────────────────────────────────────────────────────────────

/**
 * What an achievement counts (M6-09 reads it): a monotone `stats` counter (the v9 ones — `storks`, `newsAnswered`,
 * `visitorBuffs` — come with M6-06), or a fact of the state that never shrinks (`relics` found, `heroes` who came).
 */
export type AchievementCounter =
  | 'taps'
  | 'purchases'
  | 'levelsBought'
  | 'tiersReached'
  | 'hires'
  | 'raidsDone'
  | 'cultureRanks'
  | 'heroLevels'
  | 'storms'
  | 'netsHauled'
  | 'resettles'
  | 'regaliaEarned'
  | 'legacyRanks'
  | 'calendarClaims'
  | 'dailyClaims'
  | 'storks'
  | 'newsAnswered'
  | 'visitorBuffs'
  | 'relics'
  | 'heroes';

export interface AchievementDef {
  readonly id: string;
  readonly counter: AchievementCounter;
  /** Done once the counter is ≥ n. */
  readonly n: number;
  /** The reward, taken by a gesture (`claimAchievement`, M6-09). */
  readonly pysanky: number;
  /** The first land (1-based) in which a steady player reaches it — the MVP cap counts lands 1–2. */
  readonly land: number;
  readonly nameKey: string;
}

/**
 * The achievements (Q8: 52 in the MVP, 5–25 pysanky each, none hidden; Q10: Σ of lands 1–2 ≤ `mvpCap` — the first
 * lever when free pysanky/day pass 25). Names: the lazy `meta` area (`achievement.<id>.name`), the line under a name:
 * `achievement.counter.<counter>` with `{count}` = `n`.
 * FROZEN ONCE SHIPPED: the ids (a save stores the claimed ones, M6-06) — append only.
 */
export const ACHIEVEMENTS = {
  mvpCap: 300,
  pysanky: { min: 5, max: 25 },
  list: [
    { id: 'taps100', counter: 'taps', n: 100, pysanky: 5, land: 1, nameKey: 'achievement.taps100.name' },
    { id: 'taps1000', counter: 'taps', n: 1000, pysanky: 5, land: 1, nameKey: 'achievement.taps1000.name' },
    { id: 'taps10000', counter: 'taps', n: 10000, pysanky: 10, land: 1, nameKey: 'achievement.taps10000.name' },
    { id: 'purchases10', counter: 'purchases', n: 10, pysanky: 5, land: 1, nameKey: 'achievement.purchases10.name' },
    { id: 'purchases100', counter: 'purchases', n: 100, pysanky: 5, land: 1, nameKey: 'achievement.purchases100.name' },
    { id: 'purchases500', counter: 'purchases', n: 500, pysanky: 5, land: 1, nameKey: 'achievement.purchases500.name' },
    { id: 'levels50', counter: 'levelsBought', n: 50, pysanky: 5, land: 1, nameKey: 'achievement.levels50.name' },
    { id: 'levels250', counter: 'levelsBought', n: 250, pysanky: 5, land: 1, nameKey: 'achievement.levels250.name' },
    {
      id: 'levels1000',
      counter: 'levelsBought',
      n: 1000,
      pysanky: 10,
      land: 2,
      nameKey: 'achievement.levels1000.name',
    },
    { id: 'tiers5', counter: 'tiersReached', n: 5, pysanky: 5, land: 1, nameKey: 'achievement.tiers5.name' },
    { id: 'tiers20', counter: 'tiersReached', n: 20, pysanky: 5, land: 1, nameKey: 'achievement.tiers20.name' },
    { id: 'tiers50', counter: 'tiersReached', n: 50, pysanky: 5, land: 2, nameKey: 'achievement.tiers50.name' },
    { id: 'hires10', counter: 'hires', n: 10, pysanky: 5, land: 1, nameKey: 'achievement.hires10.name' },
    { id: 'hires50', counter: 'hires', n: 50, pysanky: 5, land: 1, nameKey: 'achievement.hires50.name' },
    { id: 'hires200', counter: 'hires', n: 200, pysanky: 5, land: 2, nameKey: 'achievement.hires200.name' },
    { id: 'raids1', counter: 'raidsDone', n: 1, pysanky: 5, land: 1, nameKey: 'achievement.raids1.name' },
    { id: 'raids10', counter: 'raidsDone', n: 10, pysanky: 5, land: 1, nameKey: 'achievement.raids10.name' },
    { id: 'raids50', counter: 'raidsDone', n: 50, pysanky: 5, land: 1, nameKey: 'achievement.raids50.name' },
    { id: 'raids150', counter: 'raidsDone', n: 150, pysanky: 10, land: 2, nameKey: 'achievement.raids150.name' },
    { id: 'relics1', counter: 'relics', n: 1, pysanky: 5, land: 1, nameKey: 'achievement.relics1.name' },
    { id: 'relics3', counter: 'relics', n: 3, pysanky: 5, land: 1, nameKey: 'achievement.relics3.name' },
    { id: 'relics5', counter: 'relics', n: 5, pysanky: 10, land: 2, nameKey: 'achievement.relics5.name' },
    { id: 'culture1', counter: 'cultureRanks', n: 1, pysanky: 5, land: 1, nameKey: 'achievement.culture1.name' },
    { id: 'culture10', counter: 'cultureRanks', n: 10, pysanky: 5, land: 1, nameKey: 'achievement.culture10.name' },
    { id: 'culture30', counter: 'cultureRanks', n: 30, pysanky: 5, land: 2, nameKey: 'achievement.culture30.name' },
    { id: 'heroes1', counter: 'heroes', n: 1, pysanky: 5, land: 1, nameKey: 'achievement.heroes1.name' },
    { id: 'heroes3', counter: 'heroes', n: 3, pysanky: 5, land: 1, nameKey: 'achievement.heroes3.name' },
    { id: 'heroLevels5', counter: 'heroLevels', n: 5, pysanky: 5, land: 1, nameKey: 'achievement.heroLevels5.name' },
    { id: 'heroLevels20', counter: 'heroLevels', n: 20, pysanky: 5, land: 2, nameKey: 'achievement.heroLevels20.name' },
    { id: 'storms1', counter: 'storms', n: 1, pysanky: 5, land: 1, nameKey: 'achievement.storms1.name' },
    { id: 'storms10', counter: 'storms', n: 10, pysanky: 5, land: 1, nameKey: 'achievement.storms10.name' },
    { id: 'storms30', counter: 'storms', n: 30, pysanky: 5, land: 1, nameKey: 'achievement.storms30.name' },
    { id: 'hauls1', counter: 'netsHauled', n: 1, pysanky: 5, land: 2, nameKey: 'achievement.hauls1.name' },
    { id: 'hauls20', counter: 'netsHauled', n: 20, pysanky: 5, land: 2, nameKey: 'achievement.hauls20.name' },
    { id: 'hauls100', counter: 'netsHauled', n: 100, pysanky: 10, land: 2, nameKey: 'achievement.hauls100.name' },
    { id: 'resettle1', counter: 'resettles', n: 1, pysanky: 10, land: 2, nameKey: 'achievement.resettle1.name' },
    { id: 'resettle2', counter: 'resettles', n: 2, pysanky: 20, land: 3, nameKey: 'achievement.resettle2.name' },
    { id: 'regalia50', counter: 'regaliaEarned', n: 50, pysanky: 5, land: 2, nameKey: 'achievement.regalia50.name' },
    {
      id: 'regalia200',
      counter: 'regaliaEarned',
      n: 200,
      pysanky: 15,
      land: 3,
      nameKey: 'achievement.regalia200.name',
    },
    { id: 'legacy1', counter: 'legacyRanks', n: 1, pysanky: 5, land: 2, nameKey: 'achievement.legacy1.name' },
    { id: 'legacy10', counter: 'legacyRanks', n: 10, pysanky: 10, land: 3, nameKey: 'achievement.legacy10.name' },
    { id: 'calendar7', counter: 'calendarClaims', n: 7, pysanky: 5, land: 1, nameKey: 'achievement.calendar7.name' },
    {
      id: 'calendar30',
      counter: 'calendarClaims',
      n: 30,
      pysanky: 10,
      land: 2,
      nameKey: 'achievement.calendar30.name',
    },
    { id: 'daily10', counter: 'dailyClaims', n: 10, pysanky: 5, land: 1, nameKey: 'achievement.daily10.name' },
    { id: 'daily100', counter: 'dailyClaims', n: 100, pysanky: 10, land: 2, nameKey: 'achievement.daily100.name' },
    { id: 'storks1', counter: 'storks', n: 1, pysanky: 5, land: 1, nameKey: 'achievement.storks1.name' },
    { id: 'storks25', counter: 'storks', n: 25, pysanky: 5, land: 1, nameKey: 'achievement.storks25.name' },
    { id: 'storks100', counter: 'storks', n: 100, pysanky: 10, land: 2, nameKey: 'achievement.storks100.name' },
    { id: 'news1', counter: 'newsAnswered', n: 1, pysanky: 5, land: 1, nameKey: 'achievement.news1.name' },
    { id: 'news30', counter: 'newsAnswered', n: 30, pysanky: 10, land: 2, nameKey: 'achievement.news30.name' },
    { id: 'visitors1', counter: 'visitorBuffs', n: 1, pysanky: 5, land: 1, nameKey: 'achievement.visitors1.name' },
    { id: 'visitors25', counter: 'visitorBuffs', n: 25, pysanky: 5, land: 1, nameKey: 'achievement.visitors25.name' },
  ],
} as const satisfies {
  readonly mvpCap: number;
  readonly pysanky: { readonly min: number; readonly max: number };
  readonly list: readonly AchievementDef[];
};
export type AchievementId = (typeof ACHIEVEMENTS.list)[number]['id'];
