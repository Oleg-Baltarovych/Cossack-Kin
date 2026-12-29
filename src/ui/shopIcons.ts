// The «Крамниця»'s icon sheet (plan M8-13; assets-src/gen/shop/icon → public/atlases/shop.png|json): a DOM-only atlas
// read only by the lazy shop page and the «Ще» menu's entries (the stall; the news and the achievements, M6-15), so neither its ids nor its loader sit in the start chunk
// and its JSON is fetched the first time one of them draws an icon. Draw one with `ShopIcon` (components/ShopIcon.tsx):
// the sheet, and the M8-12 start icon if the sheet never comes.
import type { ShopSinkId } from '../core/actions.ts';
import type { CosmeticSetId } from '../content/monetization.ts';
import type { ProductId } from '../content/products.ts';
import { iconSheet, type ShopIconId, type StartIconId } from './icons.ts';

/** Icons of the atlas (the generator's `SHOP_ICONS`; tests/unit/tools/gen-shop-icons.test.ts keeps the two equal). */
export const SHOP_ICON_IDS: readonly ShopIconId[] = [
  'shop',
  'raid-slot',
  'offline-hour',
  'tailwind',
  'no-ads',
  'starter',
  'basket-s',
  'basket-m',
  'basket-l',
  'set-starter',
  'set-khortytsia',
  'set-velykyi-luh',
  'news',
  'achievements',
];

export const SHOP_SHEET = iconSheet('shop.json', 'shop', SHOP_ICON_IDS, 'shop-icon');

/** A start icon for each when the shop's sheet never comes (the M8-12 placeholders; products: the pysanka). */
export const SHOP_FALLBACK: Readonly<Record<ShopIconId, StartIconId>> = {
  shop: 'ducat',
  'raid-slot': 'cossack',
  'offline-hour': 'milestone',
  tailwind: 'wind-breeze',
  'no-ads': 'pysanka',
  starter: 'pysanka',
  'basket-s': 'pysanka',
  'basket-m': 'pysanka',
  'basket-l': 'pysanka',
  'set-starter': 'pysanka',
  'set-khortytsia': 'pysanka',
  'set-velykyi-luh': 'pysanka',
  news: 'quest',
  achievements: 'milestone',
};

/** A sink's icon on its card. */
export const SINK_ICON: Readonly<Record<ShopSinkId, ShopIconId>> = {
  raidSlot: 'raid-slot',
  offlineHour: 'offline-hour',
  tailwind: 'tailwind',
};

/** A Play product's icon on its card. */
export const PRODUCT_ICON: Readonly<Record<ProductId, ShopIconId>> = {
  noAds: 'no-ads',
  starter: 'starter',
  basketS: 'basket-s',
  basketM: 'basket-m',
  basketL: 'basket-l',
};

/** A cosmetic set's thumbnail on its card (what the set puts on the world). */
export const SET_ICON: Readonly<Record<CosmeticSetId, ShopIconId>> = {
  starter: 'set-starter',
  khortytsia: 'set-khortytsia',
  'velykyi-luh': 'set-velykyi-luh',
};
