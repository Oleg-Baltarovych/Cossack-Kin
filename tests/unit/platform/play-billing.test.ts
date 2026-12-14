// The Play adapter's logic (plan M8-11, review): Play's answer is only the full list of a `setPurchases` that came AFTER
// our query (cdv-purchase 13.20.0: the native query resolves at once, a failed one sends nothing; a `purchasesUpdated`
// carries only one flow's purchases and the JS plugin then marks every other receipt consumed/cancelled — never read).
import { describe, expect, it } from 'vitest';
import { PRODUCTS } from '../../../src/content/products.ts';
import { playBilling, type BillingDeps } from '../../../src/platform/playBilling.ts';
import type { StorePurchase } from '../../../src/platform/store.ts';

const FAST = { readyMs: 30, ownedMs: 30, finishMs: 30 };

interface Raw {
  productIds: string[];
  purchaseToken: string;
  getPurchaseState: number;
  acknowledged: boolean;
}

const raw = (id: keyof typeof PRODUCTS, token: string, acknowledged: boolean, state = 1): Raw => ({
  productIds: [PRODUCTS[id].playId],
  purchaseToken: token,
  getPurchaseState: state,
  acknowledged,
});

/** A fake native plugin + cdv start: `answer` is what Play lists on the next query (`null`: the query never answers). */
function fake(opts: { answer?: Raw[] | null; started?: boolean | 'never'; finish?: 'ok' | 'fail' | 'hang' } = {}) {
  const listeners = new Map<string, ((data: unknown) => void)[]>();
  const emit = (event: string, purchases: Raw[]): void => {
    for (const l of listeners.get(event) ?? []) l({ purchases });
  };
  const calls: string[] = [];
  const state = { answer: opts.answer === undefined ? [] : opts.answer };
  const settle = (): Promise<void> =>
    opts.finish === 'hang'
      ? new Promise<void>(() => undefined)
      : opts.finish === 'fail'
        ? Promise.reject(new Error('BILLING_UNAVAILABLE'))
        : Promise.resolve();
  const deps: BillingDeps = {
    native: {
      addListener: (event, f) => {
        listeners.set(event, [...(listeners.get(event) ?? []), f]);
        return Promise.resolve();
      },
      acknowledgePurchase: ({ purchaseToken }) => {
        calls.push(`ack:${purchaseToken}`);
        return settle();
      },
      consumePurchase: ({ purchaseToken }) => {
        calls.push(`consume:${purchaseToken}`);
        return settle();
      },
    },
    started: () =>
      opts.started === 'never' ? new Promise<boolean>(() => undefined) : Promise.resolve(opts.started ?? true),
    query: () => {
      calls.push('query');
      const list = state.answer;
      // The native query resolves at once; its answer comes later as an event (or never).
      if (list !== null)
        setTimeout(() => {
          emit('setPurchases', list);
        }, 1);
      return Promise.resolve(true);
    },
    price: (playId) => (playId === PRODUCTS.noAds.playId ? 'formatted by Play' : undefined),
    order: () => Promise.resolve('sent'),
  };
  return { deps, emit, calls, state };
}

describe('playBilling.owned: only a setPurchases after the query is an answer', () => {
  it('the answer: purchases mapped to our products, PENDING and acknowledged flags kept', async () => {
    const f = fake({ answer: [raw('noAds', 't1', true), raw('basketS', 't2', false, 2)] });
    const owned = await playBilling(f.deps, FAST).owned();
    expect(owned).toEqual<StorePurchase[]>([
      { productId: 'noAds', token: 't1', pending: false, acknowledged: true },
      { productId: 'basketS', token: 't2', pending: true, acknowledged: false },
    ]);
  });

  it('a query that never answers (no event): no answer (null), never an empty list', async () => {
    const f = fake({ answer: null });
    expect(await playBilling(f.deps, FAST).owned()).toBeNull();
  });

  it('billing that never starts: no answer, and no query sent', async () => {
    const f = fake({ started: 'never' });
    expect(await playBilling(f.deps, FAST).owned()).toBeNull();
    expect(f.calls).toEqual([]);
  });

  it('billing that failed to start: no answer', async () => {
    const f = fake({ started: false });
    expect(await playBilling(f.deps, FAST).owned()).toBeNull();
  });

  it('a purchase flow in this session (a partial purchasesUpdated) never shrinks the next answer', async () => {
    const f = fake({ answer: [raw('noAds', 't1', true)] });
    const play = playBilling(f.deps, FAST);
    const seen: StorePurchase[] = [];
    play.onPurchase((p) => seen.push(p));
    // Buying a basket: Play reports only that flow's purchase.
    f.emit('purchasesUpdated', [raw('basketS', 't2', false)]);
    expect(seen).toEqual([{ productId: 'basketS', token: 't2', pending: false, acknowledged: false }]);
    f.state.answer = [raw('noAds', 't1', true), raw('basketS', 't2', false)];
    expect((await play.owned())?.map((p) => p.productId)).toEqual(['noAds', 'basketS']);
  });

  it('an unknown product or a malformed purchase is skipped', async () => {
    const odd = { productIds: ['someone_else'], purchaseToken: 'x', getPurchaseState: 1, acknowledged: false };
    const f = fake({ answer: [odd, { purchaseToken: 7 } as unknown as Raw, raw('starter', 't3', false)] });
    expect((await playBilling(f.deps, FAST).owned())?.map((p) => p.token)).toEqual(['t3']);
  });
});

describe('playBilling.finish', () => {
  const p = (id: keyof typeof PRODUCTS): StorePurchase => ({
    productId: id,
    token: `tok-${id}`,
    pending: false,
    acknowledged: false,
  });

  it('a consumable is consumed, a non-consumable acknowledged', async () => {
    const f = fake();
    const play = playBilling(f.deps, FAST);
    expect(await play.finish(p('basketM'))).toBe(true);
    expect(await play.finish(p('noAds'))).toBe(true);
    expect(f.calls).toEqual(['consume:tok-basketM', 'ack:tok-noAds']);
  });

  it('a refused or hanging call is not finished', async () => {
    expect(await playBilling(fake({ finish: 'fail' }).deps, FAST).finish(p('starter'))).toBe(false);
    expect(await playBilling(fake({ finish: 'hang' }).deps, FAST).finish(p('starter'))).toBe(false);
  });
});

describe('playBilling.products', () => {
  it('only products Play prices (its own formatted text)', async () => {
    const products = await playBilling(fake().deps, FAST).products();
    expect(products).toEqual([{ productId: 'noAds', price: 'formatted by Play' }]);
  });
});

describe('playBilling: the plugin keeps one pending call per kind (M8-11 re-review N2, N3)', () => {
  it('a late answer to a timed-out acknowledge never finishes the next one', async () => {
    const f = fake();
    const pending: (() => void)[] = [];
    const calls: string[] = [];
    f.deps.native.acknowledgePurchase = ({ purchaseToken }) => {
      calls.push(purchaseToken);
      return new Promise<void>((resolve) => {
        pending.push(resolve);
      });
    };
    const play = playBilling(f.deps, FAST);
    const a: StorePurchase = { productId: 'noAds', token: 'A', pending: false, acknowledged: false };
    const b: StorePurchase = { productId: 'starter', token: 'B', pending: false, acknowledged: false };
    expect(await play.finish(a)).toBe(false); // timed out, still pending natively
    expect(await play.finish(b)).toBe(false); // not started while A's call is open
    expect(calls).toEqual(['A']);
    pending[0]?.(); // A's late result
    await new Promise((r) => setTimeout(r, 0));
    const next = play.finish(b);
    expect(calls).toEqual(['A', 'B']);
    pending[1]?.();
    expect(await next).toBe(true);
  });

  it('a consume in flight does not hold an acknowledge back (one call per kind)', async () => {
    const f = fake();
    f.deps.native.consumePurchase = () => new Promise<void>(() => undefined);
    const play = playBilling(f.deps, FAST);
    expect(await play.finish({ productId: 'basketS', token: 'C', pending: false, acknowledged: false })).toBe(false);
    expect(await play.finish({ productId: 'noAds', token: 'D', pending: false, acknowledged: false })).toBe(true);
  });

  it('a setPurchases before owned() was asked is not its answer', async () => {
    const f = fake({ answer: null });
    const play = playBilling(f.deps, FAST);
    f.emit('setPurchases', [raw('noAds', 'old', true)]);
    expect(await play.owned()).toBeNull();
  });
});
