// Play purchases (plan M8-11; SPEC §4.4, §9.4; ADR 010/021). A lazy chunk: `ui/game.ts` fetches it after the first
// frame (it reads the shop reducer, itself lazy, ADR 020); nothing here is start code.
//   protocol   a NEW purchase is one Play has not acknowledged: `grantPurchase { acknowledged: false }` → `await
//              saver.writeNow()` → only when that write landed, `finish` (acknowledge / consume). A kill anywhere leaves
//              Play's purchase unfinished, and the next start runs it again: the core grants a token once.
//   start      one `reconcile()`: Play's purchases → each unfinished one through the protocol → then `setEntitlements`
//              from the same answer (the other order would make a held starter «already paid»: no pysanky). No answer
//              (offline, billing unavailable, the web) changes nothing: the save's cache stays the right.
//   saving off nothing is granted, bought or finished (a grant that cannot be saved must not be finished).
// `PlayStore` (`playStore.ts` + `playBilling.ts`, the cdv-purchase plugin) is its own lazy chunk, loaded only on native.
import { PRODUCT_IDS, PRODUCTS, type Entitlement, type ProductId } from '../content/products.ts';
import type { GameStore } from '../core/store.ts';
import { applyShop } from '../core/systems/shop.ts';
import type { Saver } from './saves.ts';

/** A purchase as Play reports it. */
export interface StorePurchase {
  readonly productId: ProductId;
  /** Play's purchase token: only its SHA-256 ever reaches the game (ADR 021). */
  readonly token: string;
  /** PENDING: paid for later (cash, a slow card) — grants nothing until it turns PURCHASED. */
  readonly pending: boolean;
  /** Acknowledged or consumed: `finish` ran (here or on another device) — already paid out. */
  readonly acknowledged: boolean;
}

/** A product Play sells now, with Play's own formatted price (never one of ours, SPEC §4.4). */
export interface StoreProduct {
  readonly productId: ProductId;
  readonly price: string;
}

/** `sent`: the purchase flow ran; its purchase (or PENDING) arrives through `onPurchase`. */
export type OrderResult = 'sent' | 'cancelled' | 'failed';

/** The billing adapter (SPEC §9.4): the web mock or Play. */
export interface StoreService {
  /** false: no Play at all (the web build's `off`) — nothing to check or buy. */
  readonly available: boolean;
  products(): Promise<readonly StoreProduct[]>;
  /** This account's purchases; `null` when Play could not answer (offline, billing unavailable, no Play). */
  owned(): Promise<readonly StorePurchase[] | null>;
  order(id: ProductId): Promise<OrderResult>;
  /** Acknowledge / consume; true once Play has it. */
  finish(p: StorePurchase): Promise<boolean>;
  /** Purchases Play reports outside `owned` (an order's result, PENDING turning PURCHASED). Returns the unsubscribe. */
  onPurchase(listener: (p: StorePurchase) => void): () => void;
}

/**
 * `checked`: Play answered; `offline`: it did not (the cache stays); `unsaved`: saving is off, nothing changed;
 * `none`: no Play here (the web build).
 */
export type CheckResult = 'checked' | 'offline' | 'unsaved' | 'none';

export interface Purchases {
  /** The start check, and «Відновити покупки» (rights and the starter cosmetics come back, pysanky never). */
  reconcile(): Promise<CheckResult>;
  /** Saving off → buying off (`unsaved`, nothing ordered). */
  buy(id: ProductId): Promise<OrderResult | 'unsaved'>;
  canBuy(): boolean;
  products(): Promise<readonly StoreProduct[]>;
  /** Resolves once every purchase reported so far has run its protocol. */
  idle(): Promise<void>;
  /** What Play reports for a product (the shop's PENDING line, M8-12): never a grant. Returns the unsubscribe. */
  onReport(listener: (id: ProductId, pending: boolean) => void): () => void;
}

export interface PurchaseDeps {
  readonly store: Pick<GameStore, 'getState' | 'run'>;
  readonly saver: Pick<Saver, 'enabled' | 'writeNow'>;
  readonly service: StoreService;
  readonly now: () => number;
  /** Play's `noAds` answer for the ads (`PlayRights.heard`, platform/ads.ts). */
  readonly heard: (noAds: boolean) => void;
  /** The token's hash (tests); `sha256Hex` by default. */
  readonly hash?: (token: string) => Promise<string | null>;
  /** Waits before trying a failed `finish` again in the session (ms); `FINISH_RETRY_MS` by default. */
  readonly retryMs?: readonly number[];
}

/**
 * A failed acknowledge is tried again in the session: until it lands Play refuses a repurchase of the product
 * (ITEM_ALREADY_OWNED). A failed consume is not: cdv-purchase 13.20.0 keeps its token «in progress» until the app
 * restarts (`mTokensToBeConsumed`), so a retry only reads ITEM_ALREADY_CONSUMED. The next start tries both anyway (the
 * purchase is still unfinished in `owned()`).
 */
export const FINISH_RETRY_MS: readonly number[] = [2_000, 10_000];

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const grants = (id: ProductId, e: Entitlement): boolean =>
  PRODUCTS[id].grants.some((g) => g.kind === 'entitlement' && g.id === e);

/** SHA-256 in lowercase hex; `null` outside a secure context (no `crypto.subtle` there): such a purchase waits. */
export async function sha256Hex(text: string): Promise<string | null> {
  // Node (tests, tools) has no `isSecureContext`: undefined is no secure context either.
  if (!globalThis.isSecureContext || !('crypto' in globalThis)) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The purchases of a running game: every Play job runs one at a time, in order. */
export function startPurchases(d: PurchaseDeps): Purchases {
  const hash = d.hash ?? sha256Hex;
  let tail: Promise<unknown> = Promise.resolve();
  const queue = <T>(job: () => Promise<T>): Promise<T> => {
    const run = tail.then(job);
    tail = run.catch((error: unknown) => {
      console.error('purchase job failed', error);
    });
    return run;
  };

  const retries = d.retryMs ?? FINISH_RETRY_MS;
  /** Tokens finished this session (Play may report one again: nothing more to do). */
  const finished = new Set<string>();
  /** Tokens queued from Play's reports and not yet through (its `approved` fires repeatedly). */
  const queued = new Set<string>();

  const finish = async (p: StorePurchase): Promise<void> => {
    const waits = PRODUCTS[p.productId].type === 'consumable' ? [0] : [0, ...retries];
    for (const wait of waits) {
      if (wait > 0) await pause(wait);
      if (await d.service.finish(p)) {
        finished.add(p.token);
        return;
      }
    }
  };

  /**
   * The protocol for one purchase: grant → awaited save → finish. An acknowledged purchase never reaches
   * `grantPurchase` from here: it was paid out when it was finished, and its rights come with `setEntitlements`.
   */
  const deliver = async (p: StorePurchase): Promise<void> => {
    if (p.pending || p.acknowledged || !d.saver.enabled || finished.has(p.token)) return;
    const tokenHash = await hash(p.token);
    if (tokenHash === null) return;
    d.store.run(
      (s, n) => applyShop(s, { type: 'grantPurchase', productId: p.productId, tokenHash, acknowledged: false }, n),
      d.now(),
    );
    if (grants(p.productId, 'noAds')) d.heard(true);
    if (await d.saver.writeNow(d.store.getState())) await finish(p);
  };

  d.service.onPurchase((p) => {
    if (queued.has(p.token)) return;
    queued.add(p.token);
    void queue(() => deliver(p))
      .catch(() => undefined) // the queue logged it
      .finally(() => {
        queued.delete(p.token);
      });
  });

  const reconcile = (): Promise<CheckResult> =>
    queue(async () => {
      if (!d.service.available) return 'none';
      const first = await d.service.owned();
      if (first === null) return 'offline';
      const has = (list: readonly StorePurchase[], e: Entitlement): boolean =>
        list.some((p) => !p.pending && grants(p.productId, e));
      // A revoke needs two agreeing answers: Play's list may come back partial (13.20.0 sends the subscriptions'
      // answer when the in-app query failed — an empty list). Grants and unchanged rights apply at once.
      const cache = d.store.getState().purchases.cache;
      const revokes = (['noAds', 'starter'] as const).some((e) => cache[e] && !has(first, e));
      const second = revokes ? await d.service.owned() : first;
      const held = (e: Entitlement): boolean => has(first, e) || (second === null ? cache[e] : has(second, e));
      const owned =
        second === null || second === first
          ? first
          : [...first, ...second.filter((p) => !first.some((q) => q.token === p.token))];
      d.heard(held('noAds'));
      if (!d.saver.enabled) return 'unsaved';
      for (const p of owned)
        try {
          await deliver(p);
        } catch (error) {
          // One purchase that cannot be delivered now waits for the next check; the others and the rights go on.
          console.error('purchase %s not delivered', p.productId, error);
        }
      d.store.run(
        (s, n) => applyShop(s, { type: 'setEntitlements', noAds: held('noAds'), starter: held('starter') }, n),
        d.now(),
      );
      return 'checked';
    });

  return {
    reconcile,
    buy: (id) => (d.saver.enabled ? d.service.order(id) : Promise.resolve('unsaved')),
    canBuy: () => d.saver.enabled,
    products: () => d.service.products(),
    idle: () => queue(() => Promise.resolve()),
    onReport: (listener) =>
      d.service.onPurchase((p) => {
        listener(p.productId, p.pending);
      }),
  };
}

// --- the web mock (Q4: `off` in production; scripted in dev/test, `?store=`) ------------------------------------------

/**
 * `off`: no Play (the web build). Scripted (dev/test): `ok`; `pending` (PURCHASED after `MockPlay.settle`); `fail` —
 * the first order, Play check and finish each fail once; `refund` — Play takes a purchase back once it is finished;
 * `kill-before-finish` — the first finish never answers (the page died there); `kill-before-save` — Play as `ok`,
 * the page dies in the save write (the harness's storage: a unit test hangs it; e2e makes the page's slot writes throw,
 * then reloads — `keptPlay` delivers it again, M8-18).
 */
export type StoreMode = 'off' | 'ok' | 'pending' | 'fail' | 'refund' | 'kill-before-save' | 'kill-before-finish';

interface MockPurchase {
  productId: ProductId;
  token: string;
  pending: boolean;
  acknowledged: boolean;
}

/**
 * Play's side of the mock: its purchases outlive a «killed» page — one record across sessions (`mockPlay`), or across
 * reloads of a dev/test tab (`keptPlay`).
 */
export interface MockPlay {
  readonly purchases: MockPurchase[];
  /** PENDING → PURCHASED, reported to the listening stores. */
  readonly settle: () => void;
}

interface PlaySide extends MockPlay {
  readonly listeners: Set<(p: StorePurchase) => void>;
  /** The calls that have failed once (`fail`, `kill-before-finish`). */
  readonly tried: Set<string>;
  n: number;
  /** Writes the record where it outlives the page (`keptPlay`); nothing for `mockPlay`. */
  readonly keep: () => void;
}

const report = (play: PlaySide, p: MockPurchase): void => {
  for (const l of play.listeners) l({ ...p });
};

export function mockPlay(keep: (play: MockRecord) => void = () => undefined): MockPlay {
  const play: PlaySide = {
    purchases: [],
    listeners: new Set(),
    tried: new Set(),
    n: 0,
    keep: () => {
      keep(play);
    },
    settle: () => {
      for (const p of play.purchases)
        if (p.pending) {
          p.pending = false;
          play.keep();
          report(play, p);
        }
    },
  };
  return play;
}

/** Play's purchases and the mock's script state (failed-once calls, the token counter); `keptPlay` adds its mode. */
interface MockRecord {
  readonly purchases: readonly MockPurchase[];
  readonly tried: ReadonlySet<string>;
  readonly n: number;
}

/** The tab's key of `keptPlay` (dev/test only: `check:dist` fails on it in `dist/`). */
export const MOCK_PLAY_KEY = 'ck.debug.mockPlay';

/** The number of a mock token (`mock-token-N`), 0 for any other. */
const tokenNumber = (token: string): number => Number(/^mock-token-(\d+)$/u.exec(token)?.[1] ?? 0);

const isPurchase = (x: unknown): x is MockPurchase => {
  if (typeof x !== 'object' || x === null) return false;
  const p = x as Partial<Record<keyof MockPurchase, unknown>>;
  return (
    PRODUCT_IDS.some((id) => id === p.productId) &&
    typeof p.token === 'string' &&
    typeof p.pending === 'boolean' &&
    typeof p.acknowledged === 'boolean'
  );
};

/**
 * Dev/test (M8-18): the mock Play kept in the tab's `sessionStorage`, so a reload meets Play as a restart would — an
 * unfinished purchase is delivered again, a PENDING one still waits, a failed-once call stays answered. The record
 * belongs to one `?store=` mode: one kept for another mode (a manual `ok` run before a `refund` one) is an empty Play,
 * as is a record that cannot be read; a storage that throws leaves the record in memory. Only `storeService` under
 * `__CK_DEBUG__` builds one (never in production).
 */
export function keptPlay(tab: Pick<Storage, 'getItem' | 'setItem'>, mode: StoreMode): MockPlay {
  const play = mockPlay((r) => {
    try {
      tab.setItem(MOCK_PLAY_KEY, JSON.stringify({ mode, purchases: r.purchases, tried: [...r.tried], n: r.n }));
    } catch {
      // A blocked storage: this page's Play is memory only.
    }
  }) as PlaySide;
  try {
    const raw: unknown = JSON.parse(tab.getItem(MOCK_PLAY_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return play;
    const r = raw as Partial<Record<keyof MockRecord | 'mode', unknown>>;
    if (r.mode !== mode || !Array.isArray(r.purchases) || !r.purchases.every(isPurchase)) return play;
    play.purchases.push(...r.purchases);
    if (Array.isArray(r.tried)) for (const t of r.tried) if (typeof t === 'string') play.tried.add(t);
    // Never below a token already held: a stale counter must not mint a duplicate.
    const kept = typeof r.n === 'number' && Number.isInteger(r.n) ? r.n : 0;
    play.n = Math.max(kept, ...play.purchases.map((p) => tokenNumber(p.token)));
  } catch {
    // Broken text or a blocked storage: an empty Play.
  }
  return play;
}

/** The mock's first `what` call in a failing mode: true once (then it behaves). */
const once = (play: PlaySide, what: string): boolean => {
  if (play.tried.has(what)) return false;
  play.tried.add(what);
  play.keep();
  return true;
};

/** The web store: `off` whatever it is given in production (Q4). `later` settles a PENDING one (dev/test pages). */
export function mockStore(given: StoreMode, record: MockPlay, later?: (settle: () => void) => void): StoreService {
  const mode: StoreMode = __CK_DEBUG__ ? given : 'off';
  // The cast: `mockPlay` builds every record with its side.
  const play = record as PlaySide;
  const fails = (what: string): boolean => mode === 'fail' && once(play, what);
  // A PENDING purchase met at the start (a reload, `keptPlay`) settles later in this page.
  if (mode === 'pending' && play.purchases.some((p) => p.pending)) later?.(play.settle);
  return {
    available: mode !== 'off',
    // The mock's «price» is a word: no price of ours anywhere in src (SPEC §4.4).
    products: () =>
      Promise.resolve(mode === 'off' ? [] : PRODUCT_IDS.map((productId) => ({ productId, price: 'test' }))),
    owned: () => Promise.resolve(mode === 'off' || fails('owned') ? null : play.purchases.map((p) => ({ ...p }))),
    order: (productId) => {
      if (mode === 'off' || fails('order')) return Promise.resolve('failed');
      play.n += 1;
      const p: MockPurchase = {
        productId,
        token: `mock-token-${String(play.n)}`,
        pending: mode === 'pending',
        acknowledged: false,
      };
      play.purchases.push(p);
      play.keep();
      report(play, p);
      if (p.pending) later?.(play.settle);
      return Promise.resolve('sent');
    },
    finish: (p) => {
      if (mode === 'kill-before-finish' && once(play, 'finish')) return new Promise<boolean>(() => undefined);
      const held = play.purchases.find((x) => x.token === p.token);
      if (mode === 'off' || held === undefined || fails('finish')) return Promise.resolve(false);
      held.acknowledged = true;
      const gone = PRODUCTS[held.productId].type === 'consumable' || mode === 'refund';
      if (gone) play.purchases.splice(play.purchases.indexOf(held), 1);
      play.keep();
      return Promise.resolve(true);
    },
    onPurchase: (l) => {
      play.listeners.add(l);
      return () => play.listeners.delete(l);
    },
  };
}

/** Waits before a dev page's PENDING purchase turns PURCHASED (ms). */
const PENDING_MS = 3_000;

/**
 * The running game's store: Play on native (its lazy chunk; a failed load → no Play), else the web mock — in dev/test
 * kept in the tab across reloads (`keptPlay`), so e2e meets Play's redelivery at the next start.
 */
export async function storeService(mode: StoreMode, native: boolean): Promise<StoreService> {
  if (native)
    try {
      return (await import('./playStore.ts')).playStore();
    } catch (error) {
      console.error('billing failed to load', error);
    }
  return mockStore(native ? 'off' : mode, __CK_DEBUG__ && !native ? tabPlay(mode) : mockPlay(), (settle) =>
    setTimeout(settle, PENDING_MS),
  );
}

/** Dev/test: `keptPlay` over the tab's `sessionStorage`; a tab whose storage cannot even be touched → memory only. */
function tabPlay(mode: StoreMode): MockPlay {
  let tab: Storage;
  try {
    // Reading the global itself throws a SecurityError in a sandboxed iframe or with storage blocked.
    tab = sessionStorage;
  } catch {
    return mockPlay();
  }
  return keptPlay(tab, mode);
}
