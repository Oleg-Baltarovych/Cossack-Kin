// Play Billing (plan M8-11; ADR 021): the cdv-purchase plugin (13.20.0, PBL 9) behind `StoreService`. A lazy chunk —
// `store.ts` imports it only on native; nothing of it is start code (`check:dist` `nativeInStart`).
// The plugin reports Google purchases as transactions: `purchaseId` is Play's purchase token, `isAcknowledged` true
// once acknowledged or consumed, `isPending` for PENDING; a refunded purchase drops out of Play's list (CANCELLED).
// `finish` acknowledges a non-consumable and consumes a consumable (the product's registered type).
import { CdvPurchase, ErrorCode, Platform, ProductType, store, type Transaction } from 'capacitor-plugin-cdv-purchase';
import { PRODUCT_IDS, PRODUCTS, type ProductId } from '../content/monetization.ts';
import type { StorePurchase, StoreService } from './store.ts';

/**
 * 13.20.0 may never settle `finish()` without a Play connection (fixed after it): a finish that has not answered by then
 * counts as not finished — the purchase stays unacknowledged and the next start finishes it.
 */
export const FINISH_TIMEOUT_MS = 20_000;

const GOOGLE = Platform.GOOGLE_PLAY;

const productOf = (playId: string | undefined): ProductId | undefined =>
  PRODUCT_IDS.find((id) => PRODUCTS[id].playId === playId);

function purchaseOf(t: Transaction): StorePurchase | null {
  if (t.platform !== GOOGLE || t.purchaseId === undefined || t.isConsumed === true) return null;
  if (t.state === CdvPurchase.TransactionState.CANCELLED) return null;
  const productId = productOf(t.products[0]?.id);
  if (productId === undefined) return null;
  return { productId, token: t.purchaseId, pending: t.isPending === true, acknowledged: t.isAcknowledged === true };
}

const timeout = (ms: number): Promise<false> =>
  new Promise((resolve) => {
    setTimeout(() => {
      resolve(false);
    }, ms);
  });

export function playStore(): StoreService {
  const listeners = new Set<(p: StorePurchase) => void>();
  const report = (t: Transaction): void => {
    const p = purchaseOf(t);
    if (p) for (const l of listeners) l(p);
  };
  store.register(
    PRODUCT_IDS.map((id) => ({
      id: PRODUCTS[id].playId,
      type: PRODUCTS[id].type === 'consumable' ? ProductType.CONSUMABLE : ProductType.NON_CONSUMABLE,
      platform: GOOGLE,
    })),
  );
  store.when().approved(report).pending(report);
  const started = store.initialize([GOOGLE]).then(
    (errors) => {
      for (const e of errors) console.warn('billing: %s %s', String(e.code), e.message);
    },
    (error: unknown) => {
      console.error('billing failed to start', error);
    },
  );
  /** Play is there: initialised and its products loaded (the plugin retries a failed start on its own). */
  const ready = async (): Promise<boolean> => {
    await started;
    return store.isReady;
  };
  const product = (id: ProductId) => store.get(PRODUCTS[id].playId, GOOGLE);
  return {
    available: true,
    products: async () =>
      (await ready())
        ? PRODUCT_IDS.flatMap((productId) => {
            const price = product(productId)?.pricing?.price;
            return price ? [{ productId, price }] : [];
          })
        : [],
    owned: async () => {
      if (!(await ready())) return null;
      // Play's list now (a query, not the cache): a failed query is no answer.
      if ((await store.restorePurchases()) !== undefined) return null;
      return store.localTransactions.flatMap((t) => purchaseOf(t) ?? []);
    },
    order: async (id) => {
      const offer = (await ready()) ? product(id)?.getOffer() : undefined;
      if (offer === undefined) return 'failed';
      const error = await offer.order();
      if (error === undefined) return 'sent';
      return error.code === ErrorCode.PAYMENT_CANCELLED ? 'cancelled' : 'failed';
    },
    finish: async (p) => {
      const t = store.localTransactions.find((x) => x.platform === GOOGLE && x.purchaseId === p.token);
      if (t === undefined) return false;
      const done = await Promise.race([
        t.finish().then(
          () => true,
          () => false,
        ),
        timeout(FINISH_TIMEOUT_MS),
      ]);
      return done && (t.isAcknowledged === true || t.isConsumed === true);
    },
    onPurchase: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}
