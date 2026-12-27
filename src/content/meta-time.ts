// The numbers behind the meta's time functions (SPEC §2.6, §3.3, §6.3; plan M6 §0, Q2–Q4, Q7; ADR 026) — the weather's slots, weights and effects, the deal of the day — read by
// `core/systems/meta-time.ts` and, from M6-07, by the start (`collectModifiers`, `advance`). Split from `meta.ts`
// (M6-07): a module the start imports enters the start chunk with every export a lazy chunk uses (content.md). Salts
// are arbitrary constants that separate the hash streams of one seed. Every number is a first pass («гіпотеза») for
// the M6-11 bot.
import type { BuildingIdOf, VillageId } from './lands.ts';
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
 * deal (`building`), the income field's fair day (`income`), a holiday's glory (`glory`) and pysanky (`pysanky`). The
 * game reads it only to bound a visitor's buff (`visitorMultAt`); the content test and the core sample test hold every
 * stack the content allows within these. What culture adds on top is learned, not temporary: «Троїсті музики» raises
 * the fair past `income`, «Колядки» the pysanky past `pysanky` (M6-10).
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

// ── News of the day (SPEC §2.6, Q5; M6-09) ─────────────────────────────────────────────────────────────────────────

/**
 * The draw of the day's news (the pool and its texts: `content/news.ts`, lazy; the rewards: `NEWS_REWARDS`, meta.ts).
 * Here, not in meta.ts: `newsWaiting` (core/systems/daily.ts) lives in the start, for the «Ще» dot of M6-15.
 */
export const NEWS_DRAW = {
  /** The first game day a news item is offered (Q5, SPEC §2.4 S7); the next one comes the local day after an answer. */
  opensOnGameDay: 4,
  /** The stream of the item draw (`pickNews`). FROZEN ONCE SHIPPED: a new salt reshuffles every pick. */
  salt: 0x4e57,
} as const;

// ── Visitor buffs (SPEC §2.6, Q6; M6-08: the start folds the running buff, `collectModifiers`) ───────────────────────────────────────────────────────────────────────────────────

/**
 * A buff a visitor's tap leaves for `VISITOR_BUFFS.durationSec` (meta.ts; one a visit, «▶ ×2 тривалість» once a
 * visit, SPEC §4.3). All small, all temporary — never a lasting ×N.
 */
export type LastingBuff =
  /** Glory gain × `mult`. */
  | { readonly kind: 'glory'; readonly mult: number }
  /** Steady income × `mult`. */
  | { readonly kind: 'income'; readonly mult: number }
  /** Culture rank prices × (1 − `cut`). */
  | { readonly kind: 'cultureCost'; readonly cut: number }
  /** The whole purchase of the land's cheapest building (×1/×10/×25/MAX) × (1 − `cut`) (owner, 2026-12-24). */
  | { readonly kind: 'cheapestCost'; readonly cut: number };

/**
 * The buffs that last, the part of `VISITOR_BUFFS` the start folds (`collectModifiers`); the chumak's instant reward
 * and the length live in meta.ts (review M6-08: the start carries only what it reads).
 */
export const VISITOR_LASTING = {
  kobzar: { kind: 'glory', mult: 1.25 },
  lirnyk: { kind: 'cultureCost', cut: 0.1 },
  korobeinyk: { kind: 'cheapestCost', cut: 0.2 },
  hanchar: { kind: 'income', mult: 1.1 },
} as const satisfies { readonly [V in VisitorId]?: LastingBuff };

// ── Notifications (SPEC §3.9, Q9; ADR 027) ──────────────────────────────────────────────────────────────────────────

/** The local alert sources (`ui/alerts.ts` ids). */
export const NOTIFY_SOURCES = ['raid', 'net', 'calendar', 'storage'] as const;
export type NotifySource = (typeof NOTIFY_SOURCES)[number];

export const NOTIFY = {
  /**
   * Quiet hours, local, across midnight (quietStart > quietEnd): an alert due in [quietStart, 24) ∪ [0, quietEnd) moves
   * to `quietEnd`:00.
   */
  quietStart: 22,
  quietEnd: 8,
  /** At most this many alerts a local day, all sources together. */
  perDay: 2,
  /** Which alerts keep their place when a day has more than `perDay` (походи > сіті > календар > комора). */
  priority: ['raid', 'net', 'calendar', 'storage'],
  /** «Комора майже повна» comes at this share of the offline limit since the player left. Hypothesis: M6 playtests. */
  storeShare: 0.9,
} as const satisfies {
  readonly quietStart: number;
  readonly quietEnd: number;
  readonly perDay: number;
  readonly priority: readonly NotifySource[];
  readonly storeShare: number;
};
