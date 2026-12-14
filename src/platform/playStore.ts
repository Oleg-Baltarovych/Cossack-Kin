// Play Billing (plan M8-11; ADR 021): cdv-purchase 13.20.0 (PBL 9) bound to `playBilling` (the logic, testable). A lazy
// chunk — `store.ts` imports it only on native; nothing of it is start code (`check:dist` `nativeInStart`). The JS
// store only starts billing, loads products and prices and runs the purchase flow; purchases are read from the
// native events (`playBilling.ts` says why).
import { ErrorCode, Platform, ProductType, PurchasePlugin, store } from 'capacitor-plugin-cdv-purchase';
import { PRODUCT_IDS, PRODUCTS } from '../content/products.ts';
import { playBilling, type NativeBilling } from './playBilling.ts';
import type { StoreService } from './store.ts';

const GOOGLE = Platform.GOOGLE_PLAY;

// The installed typings are the check that our subset matches the native plugin.
const native: NativeBilling = PurchasePlugin;

export function playStore(): StoreService {
  store.register(
    PRODUCT_IDS.map((id) => ({
      id: PRODUCTS[id].playId,
      type: PRODUCTS[id].type === 'consumable' ? ProductType.CONSUMABLE : ProductType.NON_CONSUMABLE,
      platform: GOOGLE,
    })),
  );
  const initialized = store.initialize([GOOGLE]).then(
    (errors) => {
      for (const e of errors) console.warn('billing: %s %s', String(e.code), e.message);
    },
    (error: unknown) => {
      console.error('billing failed to start', error);
    },
  );
  const product = (playId: string) => store.get(playId, GOOGLE);
  return playBilling({
    native,
    started: () => initialized.then(() => store.isReady),
    query: () =>
      PurchasePlugin.getPurchases().then(
        () => true,
        () => false,
      ),
    price: (playId) => product(playId)?.pricing?.price,
    order: async (playId) => {
      const offer = product(playId)?.getOffer();
      if (offer === undefined) return 'failed';
      const error = await offer.order();
      if (error === undefined) return 'sent';
      return error.code === ErrorCode.PAYMENT_CANCELLED ? 'cancelled' : 'failed';
    },
  });
}
