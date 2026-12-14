// The Play adapter's logic (plan M8-11; ADR 021), coded against the native plugin's events so it is testable without
// it: `playStore.ts` binds cdv-purchase 13.20.0. A lazy chunk, native only.
// Why the raw native events and not the plugin's JS receipts (review M8-11, checked in its 13.20.0 sources):
//   - `getPurchases` resolves at once (PurchasePlugin.java); Play's list arrives later as a `setPurchases` event, and a
//     failed query sends nothing. So an answer is only a `setPurchases` that came after our query; none in time → null.
//   - `purchasesUpdated` carries only one purchase flow's purchases; the JS plugin then marks every other receipt
//     removed (`isConsumed`, CANCELLED) for good. Owned = the latest full list, never the JS receipts.
//   - `finish` = `acknowledgePurchase` / `consumePurchase` by type, whose promises settle on Play's result (the JS
//     `transaction.finish()` resolves whatever happened), each raced against a timeout (13.20.0 may hang offline).
import { PRODUCT_IDS, PRODUCTS, type ProductId } from '../content/products.ts';
import type { OrderResult, StorePurchase, StoreService } from './store.ts';

/** The native plugin's surface we use (`PurchasePlugin` of cdv-purchase; Android). */
export interface NativeBilling {
  addListener(event: 'setPurchases' | 'purchasesUpdated', listener: (data: unknown) => void): unknown;
  acknowledgePurchase(options: { purchaseToken: string }): Promise<void>;
  consumePurchase(options: { purchaseToken: string }): Promise<void>;
}

export interface BillingDeps {
  readonly native: NativeBilling;
  /** Billing started and its products loaded (asked again each time: the plugin retries a failed start itself). */
  readonly started: () => Promise<boolean>;
  /** Sends Play's purchase query (its answer is a `setPurchases` event); false: not sent. */
  readonly query: () => Promise<boolean>;
  /** Play's formatted price of a product, if Play sells it now. */
  readonly price: (playId: string) => string | undefined;
  readonly order: (playId: string) => Promise<OrderResult>;
}

export interface BillingTiming {
  /** How long a start may take before a check counts as «no Play». */
  readonly readyMs: number;
  /** How long Play's list may take after the query. */
  readonly ownedMs: number;
  /** How long an acknowledge / consume may take (13.20.0 may never settle without Play). */
  readonly finishMs: number;
}

export const BILLING_TIMING: BillingTiming = { readyMs: 15_000, ownedMs: 10_000, finishMs: 20_000 };

/** Play's purchase states (BillingClient `Purchase.PurchaseState`). */
const PURCHASED = 1;
const PENDING = 2;

const productOf = (playId: unknown): ProductId | undefined => PRODUCT_IDS.find((id) => PRODUCTS[id].playId === playId);

/** One native purchase (untrusted shape) as ours; null for another product, another state or a malformed one. */
function purchaseOf(raw: unknown): StorePurchase | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as {
    productIds?: unknown;
    purchaseToken?: unknown;
    getPurchaseState?: unknown;
    acknowledged?: unknown;
  };
  const productId = Array.isArray(r.productIds) ? productOf(r.productIds[0]) : undefined;
  if (productId === undefined || typeof r.purchaseToken !== 'string' || r.purchaseToken === '') return null;
  if (r.getPurchaseState !== PURCHASED && r.getPurchaseState !== PENDING) return null;
  return {
    productId,
    token: r.purchaseToken,
    pending: r.getPurchaseState === PENDING,
    acknowledged: r.acknowledged === true,
  };
}

/** An event's purchase list; null when it has none. */
function listOf(data: unknown): readonly unknown[] | null {
  const list = typeof data === 'object' && data !== null ? (data as { purchases?: unknown }).purchases : undefined;
  return Array.isArray(list) ? list : null;
}

const mapped = (list: readonly unknown[]): StorePurchase[] => list.flatMap((p) => purchaseOf(p) ?? []);

/** `p`, or `fallback` once `ms` passed. */
function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(fallback);
    }, ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      () => {
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

export function playBilling(d: BillingDeps, t: BillingTiming = BILLING_TIMING): StoreService {
  const listeners = new Set<(p: StorePurchase) => void>();
  /** Checks waiting for Play's next full list. */
  const waiting = new Set<(list: readonly unknown[]) => void>();
  d.native.addListener('setPurchases', (data) => {
    const list = listOf(data);
    if (list === null) return;
    for (const w of [...waiting]) w(list);
  });
  // A purchase flow's own purchases (PURCHASED or PENDING): delivered, never read as the owned list.
  d.native.addListener('purchasesUpdated', (data) => {
    for (const p of mapped(listOf(data) ?? [])) for (const l of listeners) l(p);
  });
  const ready = (): Promise<boolean> => within(d.started(), t.readyMs, false);
  return {
    available: true,
    products: async () =>
      (await ready())
        ? PRODUCT_IDS.flatMap((productId) => {
            const price = d.price(PRODUCTS[productId].playId);
            return price ? [{ productId, price }] : [];
          })
        : [],
    owned: async () => {
      if (!(await ready())) return null;
      let take: (list: readonly unknown[]) => void = () => undefined;
      const answer = new Promise<readonly unknown[]>((resolve) => {
        take = resolve;
      });
      waiting.add(take);
      try {
        if (!(await d.query())) return null;
        const list = await within<readonly unknown[] | null>(answer, t.ownedMs, null);
        return list === null ? null : mapped(list);
      } finally {
        waiting.delete(take);
      }
    },
    order: async (id) => ((await ready()) ? d.order(PRODUCTS[id].playId) : 'failed'),
    finish: (p) => {
      const purchaseToken = p.token;
      const call =
        PRODUCTS[p.productId].type === 'consumable'
          ? d.native.consumePurchase({ purchaseToken })
          : d.native.acknowledgePurchase({ purchaseToken });
      return within(
        call.then(() => true),
        t.finishMs,
        false,
      );
    },
    onPurchase: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}
