// A «Крамниця» icon (plan M8-13): from the shop's own lazy sheet (`shopIcons.ts`), and if that sheet (or the frame)
// never comes, the start icon that stood there in M8-12 — never an empty socket. `big`: ×2 (products and sets). The fallback lives here, in the lazy
// chunk, not in the start's `Icon`.
import { useIconAtlas, type ShopIconId } from '../icons.ts';
import { SHOP_FALLBACK, SHOP_SHEET } from '../shopIcons.ts';
import { Icon } from './Icon.tsx';

export function ShopIcon({ id, big = false }: { readonly id: ShopIconId; readonly big?: boolean }) {
  const atlas = useIconAtlas({ id, sheet: SHOP_SHEET });
  const missing = atlas === 'failed' || (atlas !== 'loading' && !atlas.frames.has(id));
  // Keyed: an `Icon` never changes sheets (its sheet's load runs once, at mount), so the fallback is a new one.
  return missing ? (
    <Icon key="start" id={SHOP_FALLBACK[id]} big={big} />
  ) : (
    <Icon key="shop" id={id} sheet={SHOP_SHEET} big={big} />
  );
}
