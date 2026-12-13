// Monetization content (SPEC §4.1–§4.3, §3.9; plan M8 §0, M8-03; ADR 010, 021, 022; owner Q1–Q18 = defaults): the
// rewarded ad placements of M8 and their caps, the 7-day calendar, the pysanky sinks, the Play products and the
// cosmetics. Every limit is enforced by core (`adOffer`/`adReward`, `buySink`, `grantPurchase` — M8-05 … M8-10); the
// numbers live only here. Numbers are a first pass («гіпотеза») for the M8-09/M8-15 bot.
// NO PRICES IN MONEY: a product's price comes only from Play (`formattedPrice`); `tests/unit/lint/no-price-literals`
// scans `src/`. Pysanky prices are game numbers.
// Nothing sold touches the SPEC §4.2 «never sold» list (regalia, glory, levels, the legacy tree, relics, raid chance,
// land access, the Bloom, a permanent income ×N, over-limits) — content test `monetization.test.ts`.
// FROZEN ONCE SHIPPED: placement, sink, product, set and cosmetic ids (saves store them) — append only.
import { FAIR_INCOME_MULT, OFFLINE } from './economy.ts';
import type { BuildingId, VillageId } from './lands.ts';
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
 * The placements of M8. M6 appends its own (stork, news of the day, visitor) with its systems: `ads.counts` is sparse
 * (`Partial<Record<AdPlacement, n>>`, ADR 022), so they need no save bump.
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
] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

/** How often a placement pays: per local day (SPEC §3.9), per week, per raid, per return window. */
export interface AdCap {
  readonly per: 'day' | 'week' | 'raid' | 'return';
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
  | { readonly kind: 'gift'; readonly pysanky: number; readonly cooldownSec: number };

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
  },
} as const satisfies {
  dailyTotal: number;
  cooldownSec: { watched: number; noAds: number };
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

/** How a set is had: with a Play product (the starter set), or bought with pysanky (a land's set;
 * SPEC §4.2 says 300–600 — shipped 300 / 450, a hypothesis for M8-15). */
export type CosmeticSource =
  | { readonly kind: 'product'; readonly product: ProductId }
  | { readonly kind: 'pysanky'; readonly pysanky: number; readonly land: VillageId };

export interface CosmeticSetDef {
  readonly source: CosmeticSource;
  readonly items: readonly CosmeticId[];
  readonly nameKey: string;
}

export const COSMETIC_SETS = {
  starter: {
    source: { kind: 'product', product: 'starter' },
    items: ['starter.rushnyk', 'starter.banner'],
    nameKey: 'shop.set.starter.name',
  },
  /** «Святковий хутір». */
  khortytsia: {
    source: { kind: 'pysanky', pysanky: 300, land: 'khortytsia' },
    items: ['khortytsia.banner', 'khortytsia.windmill', 'khortytsia.tavern'],
    nameKey: 'shop.set.khortytsia.name',
  },
  /** «Рибальське свято». */
  'velykyi-luh': {
    source: { kind: 'pysanky', pysanky: 450, land: 'velykyi-luh' },
    items: ['velykyi-luh.banner', 'velykyi-luh.boatyard', 'velykyi-luh.ferry'],
    nameKey: 'shop.set.velykyi-luh.name',
  },
} as const satisfies { readonly [S in CosmeticSetId]: CosmeticSetDef };

// ── What the shop keeps for good (`shop.owned`, save v7 — M8-04) ──────────────────────────────────────────────────

/**
 * Items owned for good: every cosmetic (bought in a set or carried by a product), a `once` sink by its id, a `ranked`
 * sink rank by rank (`<sink>.<rank>`, from 1; rank k needs rank k − 1 — the gate). Daily sinks are counted per day in
 * `shop.sinks`, never owned. FROZEN ONCE SHIPPED — append only (a content test matches the sink rows to `SINKS`).
 */
export const SHOP_ITEM_IDS = [...COSMETIC_IDS, 'raidSlot', 'offlineHour.1', 'offlineHour.2', 'offlineHour.3'] as const;
export type ShopItemId = (typeof SHOP_ITEM_IDS)[number];

// ── Play products (SPEC §4.2, §4.4; ADR 021; plan §0.1: no XL basket, no «Козацька казна» in the MVP) ───────────────

export const PRODUCT_IDS = ['noAds', 'starter', 'basketS', 'basketM', 'basketL'] as const;
export type ProductId = (typeof PRODUCT_IDS)[number];

/** An entitlement Play reports at every start (`setEntitlements`); the save holds only its cache (ADR 021). */
export type Entitlement = 'noAds' | 'starter';

/**
 * What a purchase grants. Pysanky only through `grantPurchase`, once per token; an entitlement (and the cosmetics it
 * carries) comes back with «Відновити покупки», pysanky never do (SPEC §4.2).
 */
export type ProductGrant =
  | { readonly kind: 'pysanky'; readonly n: number }
  | { readonly kind: 'entitlement'; readonly id: Entitlement }
  | { readonly kind: 'cosmetics'; readonly set: CosmeticSetId };

interface ProductBase {
  /** The product id in Play Console (lowercase, digits, `_` and `.`). */
  readonly playId: string;
  /** Offered while the player has not begun this land (the starter set: «доки не почато край 3», no timer). */
  readonly untilLand?: number;
  readonly nameKey: string;
}

/** A consumable (a basket) grants only pysanky; a non-consumable may grant entitlements and cosmetics too. */
export type ProductDef =
  | (ProductBase & {
      readonly type: 'consumable';
      readonly grants: readonly Extract<ProductGrant, { readonly kind: 'pysanky' }>[];
    })
  | (ProductBase & { readonly type: 'nonConsumable'; readonly grants: readonly ProductGrant[] });

export const PRODUCTS = {
  /** Every placement pays at once, under the same caps; the ad SDK and the ads UMP request never start. */
  noAds: {
    playId: 'no_ads',
    type: 'nonConsumable',
    grants: [{ kind: 'entitlement', id: 'noAds' }],
    nameKey: 'shop.product.noAds.name',
  },
  starter: {
    playId: 'starter_pack',
    type: 'nonConsumable',
    grants: [
      { kind: 'pysanky', n: 300 },
      { kind: 'entitlement', id: 'starter' },
      { kind: 'cosmetics', set: 'starter' },
    ],
    untilLand: 3,
    nameKey: 'shop.product.starter.name',
  },
  basketS: {
    playId: 'pysanky_basket_s',
    type: 'consumable',
    grants: [{ kind: 'pysanky', n: 100 }],
    nameKey: 'shop.product.basketS.name',
  },
  basketM: {
    playId: 'pysanky_basket_m',
    type: 'consumable',
    grants: [{ kind: 'pysanky', n: 550 }],
    nameKey: 'shop.product.basketM.name',
  },
  basketL: {
    playId: 'pysanky_basket_l',
    type: 'consumable',
    grants: [{ kind: 'pysanky', n: 1200 }],
    nameKey: 'shop.product.basketL.name',
  },
} as const satisfies { readonly [P in ProductId]: ProductDef };
