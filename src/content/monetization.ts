// Monetization content (SPEC §4.1–§4.3, §3.9; plan M8 §0, M8-03; ADR 010, 021, 022; owner Q1–Q18 = defaults): the
// rewarded ad placements of M8 and their caps, the 7-day calendar, the pysanky sinks, the Play products and the
// cosmetics (the Play products and the cosmetic sets: `products.ts`). Every limit is enforced by core (`adOffer`/`adReward`, `buySink`, `grantPurchase` — M8-05 … M8-10); the
// numbers live only here. Numbers are a first pass («гіпотеза») for the M8-09/M8-15 bot.
// NO PRICES IN MONEY: a product's price comes only from Play (`formattedPrice`); `tests/unit/lint/no-price-literals`
// scans `src/`. Pysanky prices are game numbers.
// Nothing sold touches the SPEC §4.2 «never sold» list (regalia, glory, levels, the legacy tree, relics, raid chance,
// land access, the Bloom, a permanent income ×N, over-limits) — content test `monetization.test.ts`.
// FROZEN ONCE SHIPPED: placement, sink, product, set and cosmetic ids (saves store them) — append only.
import { FAIR_INCOME_MULT, OFFLINE } from './economy.ts';
import type { BuildingId } from './lands.ts';
import { STORK } from './meta.ts';
import { RAIDS } from './raids.ts';
import type { Reward } from './rewards.ts';

const MIN = 60;
const H = 3600;

// The pysanky bounds the start's `earnPysanky` clamps to live in numbers.ts (this module is gate/lazy-only content).
export { PYSANKY_LEDGER_MAX, PYSANKY_MAX } from './numbers.ts';

/** The most purchase token hashes `purchases.granted` keeps (ADR 021/022: the latest 200; a consumable's is spent). */
export const PURCHASES_GRANTED_MAX = 200;

// ── Rewarded ads (SPEC §4.3) ────────────────────────────────────────────────────────────────────────────────────────

/**
 * The placements of M8, then M6's (stork, news of the day, visitor — M6-04): `ads.counts` is sparse (`Partial<Record<AdPlacement, n>>`, ADR 022), so they need no save
 * bump.
 */
export const AD_PLACEMENTS = [
  'return',
  'fair',
  'raidHurry',
  'raidDouble',
  'dailyReroll',
  'calendarDouble',
  'weeklyDouble',
  'gift',
  'stork',
  'news',
  'visitor',
] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

/**
 * How often a placement pays: per local day (SPEC §3.9), per week, per raid, per return window, per stork caught (its
 * slot), per visit (its slot).
 */
export interface AdCap {
  readonly per: 'day' | 'week' | 'raid' | 'return' | 'catch' | 'visit';
  readonly n: number;
}

/** What a placement pays (SPEC §4.3); core checks the cap, then grants it (`adReward`, M8-06). */
export type AdReward =
  | {
      readonly kind: 'returnDouble';
      readonly mult: number;
      readonly returnMinAwaySec: number;
      readonly returnDoubleCapSec: number;
    }
  | { readonly kind: 'fair'; readonly incomeMult: number; readonly fairSec: number; readonly fairMaxSec: number }
  | { readonly kind: 'raidHurry'; readonly cut: number }
  | { readonly kind: 'raidLootDouble'; readonly mult: number }
  | { readonly kind: 'dailyReroll' }
  | { readonly kind: 'calendarDouble'; readonly mult: number }
  | { readonly kind: 'weeklyChestDouble'; readonly mult: number }
  | { readonly kind: 'gift'; readonly pysanky: number; readonly cooldownSec: number }
  | { readonly kind: 'storkIncome'; readonly incomeSec: number; readonly windowSec: number }
  | { readonly kind: 'newsDouble'; readonly mult: number }
  | { readonly kind: 'visitorDouble'; readonly mult: number };

/** The reward kind each placement pays: a placement row can carry only its own (`AdPlacementDef`). */
interface AdRewardKindOf {
  readonly return: 'returnDouble';
  readonly fair: 'fair';
  readonly raidHurry: 'raidHurry';
  readonly raidDouble: 'raidLootDouble';
  readonly dailyReroll: 'dailyReroll';
  readonly calendarDouble: 'calendarDouble';
  readonly weeklyDouble: 'weeklyChestDouble';
  readonly gift: 'gift';
  readonly stork: 'storkIncome';
  readonly news: 'newsDouble';
  readonly visitor: 'visitorDouble';
}

export interface AdPlacementDef<P extends AdPlacement = AdPlacement> {
  readonly cap: AdCap;
  readonly reward: Extract<AdReward, { readonly kind: AdRewardKindOf[P] }>;
}

export const ADS = {
  /** All rewarded views of a day together (SPEC §4.3); «Без реклами» counts its instant rewards here too. */
  dailyTotal: 25,
  /** Between two watched ads; «Без реклами» has none (Q10) — every daily cap and the gift's 2 h still hold. */
  cooldownSec: { watched: 30, noAds: 0 },
  /**
   * The longest a show may take (s): a show that never settles frees the placements after it (`ui/adPlace.ts`), and
   * core judges an offer's window at the show's start (`shownAt`) only within it — a long ad plus the adapter's close
   * wait.
   */
  showLimitSec: 300,
  /**
   * A watched ad is not offered on what ends within this (s): a raid about to return, the day's quests and calendar
   * step, the week's chest. A usual show with its end card fits; longer ones are rare. «Без реклами» shows nothing, so
   * it has no margin.
   */
  closingSec: 120,
  placements: {
    /** The return window: ×2 the offline report, only after ≥ 15 min away, at most `returnDoubleCapSec` of it (Q16). */
    return: {
      cap: { per: 'return', n: 1 },
      reward: { kind: 'returnDouble', mult: 2, returnMinAwaySec: 15 * MIN, returnDoubleCapSec: 4 * H },
    },
    /**
     * The fair day at the land's `fairBuilding`: income × `incomeMult` for `fairSec`, stacking up to `fairMaxSec`
     * (`boosts.fairUntil`, a breakpoint of `advance`; source `fair` outside `steadyModifiers`, ADR 022).
     */
    fair: {
      cap: { per: 'day', n: 8 },
      reward: { kind: 'fair', incomeMult: FAIR_INCOME_MULT, fairSec: 30 * MIN, fairMaxSec: 4 * H },
    },
    /** A raid on the road: −`cut` of what is left of its way (`RaidRoll.hurries`). */
    raidHurry: { cap: { per: 'raid', n: 2 }, reward: { kind: 'raidHurry', cut: 0.5 } },
    /** A raid's loot × `mult` on the claim, once a raid. */
    raidDouble: { cap: { per: 'raid', n: 1 }, reward: { kind: 'raidLootDouble', mult: 2 } },
    /** One daily quest swapped for another from the pool (the pysanky rerolls are a sink). */
    dailyReroll: { cap: { per: 'day', n: 1 }, reward: { kind: 'dailyReroll' } },
    /** The calendar's reward of the day × `mult`. */
    calendarDouble: { cap: { per: 'day', n: 1 }, reward: { kind: 'calendarDouble', mult: 2 } },
    /** The weekly chest × `mult`. */
    weeklyDouble: { cap: { per: 'week', n: 1 }, reward: { kind: 'weeklyChestDouble', mult: 2 } },
    /** «Дарунок» in the shop: `pysanky` a view, `cooldownSec` between two (for «Без реклами» as well). */
    gift: { cap: { per: 'day', n: 3 }, reward: { kind: 'gift', pysanky: 5, cooldownSec: 2 * H } },
    /** «▶ 10 хв» on an income catch only (Q4): topped up to `incomeSec` of steady income, offered until `windowSec` after the flight ends. */
    stork: {
      cap: { per: 'catch', n: 1 },
      reward: { kind: 'storkIncome', incomeSec: STORK.adIncomeSec, windowSec: STORK.adWindowSec },
    },
    /** The waiting news answered with the chosen reward × `mult` (a buff: its duration), once a local day. */
    news: { cap: { per: 'day', n: 1 }, reward: { kind: 'newsDouble', mult: 2 } },
    /** A visitor's buff lasts × `mult`, once a visit. */
    visitor: { cap: { per: 'visit', n: 1 }, reward: { kind: 'visitorDouble', mult: 2 } },
  },
} as const satisfies {
  dailyTotal: number;
  cooldownSec: { watched: number; noAds: number };
  showLimitSec: number;
  closingSec: number;
  placements: { readonly [P in AdPlacement]: AdPlacementDef<P> };
};

// ── Daily calendar (SPEC §3.9, Q11) ─────────────────────────────────────────────────────────────────────────────────
// `CALENDAR` lives with the quests (quests.ts): the start reads it for the «Ще» dot, and a module the start imports
// goes into the start chunk whole (this one is gate/lazy-only content).
export { CALENDAR } from './quests.ts';

// ── Pysanky sinks (SPEC §4.2 «Що продається за писанки»; plan M8 §0.1 — not: auto-collect, finish now, paid fair) ───

export const SINK_IDS = ['raidSlot', 'offlineHour', 'tailwind', 'reroll'] as const;
export type SinkId = (typeof SINK_IDS)[number];

/** How a sink is bought: once for good, rank by rank, or a few times a local day (`shop.sinks.counts`). */
export type SinkLimit =
  | { readonly kind: 'once'; readonly price: number }
  | { readonly kind: 'ranked'; readonly prices: readonly number[] }
  | { readonly kind: 'daily'; readonly price: number; readonly perDay: number };

/** What a sink gives (SPEC §4.2): convenience and time, never power past the bounds. */
export type SinkGrant =
  /** Raid slots open from now on (the save stores `maxSlots`; Q6: the raid action gate becomes 2 × slots). */
  | { readonly kind: 'raidSlots'; readonly slots: number }
  /** + offline cap a rank (source `shop`); the fold clamps the cap to `OFFLINE.ceilingSec` (Q9, ADR 022). */
  | { readonly kind: 'offlineCapSec'; readonly perRank: number }
  /** «Попутний вітер»: a reward in minutes of steady income, at once — granted like any reward (with its floor). */
  | { readonly kind: 'steadyIncome'; readonly reward: Extract<Reward, { readonly kind: 'incomeMinutes' }> }
  /** One daily quest swapped (the ad reroll is a placement). */
  | { readonly kind: 'reroll' };

export interface SinkDef {
  readonly limit: SinkLimit;
  readonly grant: SinkGrant;
  readonly nameKey: string;
}

export const SINKS = {
  raidSlot: {
    limit: { kind: 'once', price: 240 },
    grant: { kind: 'raidSlots', slots: RAIDS.slotsBought },
    nameKey: 'shop.sink.raidSlot.name',
  },
  offlineHour: {
    limit: { kind: 'ranked', prices: [200, 400, 800] },
    grant: { kind: 'offlineCapSec', perRank: OFFLINE.shopRankSec },
    nameKey: 'shop.sink.offlineHour.name',
  },
  tailwind: {
    limit: { kind: 'daily', price: 40, perDay: 4 },
    grant: { kind: 'steadyIncome', reward: { kind: 'incomeMinutes', minutes: 60 } },
    nameKey: 'shop.sink.tailwind.name',
  },
  reroll: {
    limit: { kind: 'daily', price: 20, perDay: 2 },
    grant: { kind: 'reroll' },
    nameKey: 'shop.sink.reroll.name',
  },
} as const satisfies { readonly [S in SinkId]: SinkDef };

// ── Cosmetics (SPEC §4.2, Q8: for pysanky only in the MVP; a set = a banner + 2 building overlays) ──────────────────

export const COSMETIC_SET_IDS = ['starter', 'khortytsia', 'velykyi-luh'] as const;
export type CosmeticSetId = (typeof COSMETIC_SET_IDS)[number];

export const COSMETIC_IDS = [
  'starter.rushnyk',
  'starter.banner',
  'khortytsia.banner',
  'khortytsia.windmill',
  'khortytsia.tavern',
  'velykyi-luh.banner',
  'velykyi-luh.boatyard',
  'velykyi-luh.ferry',
] as const;
export type CosmeticId = (typeof COSMETIC_IDS)[number];

/**
 * Where a cosmetic is worn (`shop.equipped`, one per slot): the Sich banner (crimson and gold, no state symbols —
 * SPEC §16), the farmstead's house («Святковий рушник»), or an overlay on one of a land's buildings (its id).
 */
export type CosmeticSlot = 'banner' | 'house' | BuildingId;

/** Looks only: no effect, no modifier (content test). Art: M8-13; shown from `equipped`: M8-14. */
export interface CosmeticDef {
  readonly set: CosmeticSetId;
  readonly slot: CosmeticSlot;
  readonly nameKey: string;
}

export const COSMETICS = {
  'starter.rushnyk': { set: 'starter', slot: 'house', nameKey: 'shop.cosmetic.starter.rushnyk.name' },
  'starter.banner': { set: 'starter', slot: 'banner', nameKey: 'shop.cosmetic.starter.banner.name' },
  'khortytsia.banner': { set: 'khortytsia', slot: 'banner', nameKey: 'shop.cosmetic.khortytsia.banner.name' },
  'khortytsia.windmill': { set: 'khortytsia', slot: 'windmill', nameKey: 'shop.cosmetic.khortytsia.windmill.name' },
  'khortytsia.tavern': { set: 'khortytsia', slot: 'tavern', nameKey: 'shop.cosmetic.khortytsia.tavern.name' },
  'velykyi-luh.banner': { set: 'velykyi-luh', slot: 'banner', nameKey: 'shop.cosmetic.velykyi-luh.banner.name' },
  'velykyi-luh.boatyard': { set: 'velykyi-luh', slot: 'boatyard', nameKey: 'shop.cosmetic.velykyi-luh.boatyard.name' },
  'velykyi-luh.ferry': { set: 'velykyi-luh', slot: 'ferry', nameKey: 'shop.cosmetic.velykyi-luh.ferry.name' },
} as const satisfies { readonly [C in CosmeticId]: CosmeticDef };

// ── What the shop keeps for good (`shop.owned`, save v7 — M8-04) ──────────────────────────────────────────────────

/**
 * Items owned for good: every cosmetic (bought in a set or carried by a product), a `once` sink by its id, a `ranked`
 * sink rank by rank (`<sink>.<rank>`, from 1; rank k needs rank k − 1 — the gate). Daily sinks are counted per day in
 * `shop.sinks`, never owned. FROZEN ONCE SHIPPED — append only (a content test matches the sink rows to `SINKS`).
 */
export const SHOP_ITEM_IDS = [...COSMETIC_IDS, 'raidSlot', 'offlineHour.1', 'offlineHour.2', 'offlineHour.3'] as const;
export type ShopItemId = (typeof SHOP_ITEM_IDS)[number];
