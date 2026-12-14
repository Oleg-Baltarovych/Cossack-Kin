// The «Крамниця»'s icon sheet (plan M8-13; assets-src/gen/shop/icon → public/atlases/shop.png|json): a DOM-only atlas
// read only by the lazy shop page and the «Ще» menu's entry, so neither its ids nor its loader sit in the start chunk
// and its JSON is fetched the first time one of them draws an icon. Pass `SHOP_SHEET` to `Icon` as `sheet`.
import type { ShopSinkId } from '../core/actions.ts';
import type { ProductId } from '../content/products.ts';
import { iconSheet, type ShopIconId } from './icons.ts';

/** Icons of the atlas (the generator's `SHOP_ICONS`; tests/unit/ui/icons.test.ts keeps the two lists equal). */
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
];

export const SHOP_SHEET = iconSheet('shop.json', 'shop', SHOP_ICON_IDS, 'shop-icon');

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
