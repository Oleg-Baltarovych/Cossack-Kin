// Play products and cosmetic sets (SPEC §4.2, §4.4; ADR 010, 021; plan M8-03, split out in M8-11): what a purchase
// grants and which sets come with a product or for pysanky. Only the shop reducer and the purchases chunks read this
// (`core/systems/shop.ts`, `platform/{store,playStore}.ts`): kept out of `monetization.ts`, which the save gate takes,
// so the gate chunk does not carry it (ADR 023). NO PRICES IN MONEY (`formattedPrice` from Play only).
// FROZEN ONCE SHIPPED: product and set ids — append only.
import type { VillageId } from './lands.ts';
import type { CosmeticId, CosmeticSetId } from './monetization.ts';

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

// ── The shop page's timings (M8-12; lazy-only, so here and not in `juice.ts`, a start module) ──────────────────────

export const SHOP_UI = {
  /** Play's products not here by then: the page says they are unavailable, with «Спробувати ще раз». */
  productsWaitMs: 15_000,
  /**
   * An order still «Зачекай…» this long (Play never answered): the failure line, the button on again (M8-19). Longer
   * than `productsWaitMs`: the order's promise spans Play's own purchase sheet, where the player may take a while.
   */
  orderWaitMs: 120_000,
  /** A sink's button ignores a second tap this soon (a double tap buys once). */
  tapGuardMs: 400,
} as const;
