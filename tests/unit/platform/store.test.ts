// Play purchases (plan M8-11; ADR 021; SPEC §4.4): the protocol grant → awaited save → finish, the start check
// (`reconcile`: unfinished purchases first, then the entitlements from Play's answer), the scripted mock's scenarios
// across «killed» sessions (a deferred storage, platform.md M9 rule), and the live `noAds` right for the ads.
import { describe, expect, it } from 'vitest';
import type { GameEvent } from '../../../src/core/events.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { playRights, type PlayRights } from '../../../src/platform/ads.ts';
import { startAutosave } from '../../../src/platform/autosave.ts';
import { bootGame, type Saver } from '../../../src/platform/saves.ts';
import { memoryStorage, type StorageService } from '../../../src/platform/storage.ts';
import {
  keptPlay,
  MOCK_PLAY_KEY,
  mockPlay,
  mockStore,
  sha256Hex,
  startPurchases,
  storeService,
  type Purchases,
  type StoreMode,
  type StorePurchase,
  type StoreService,
} from '../../../src/platform/store.ts';

const NOW = Date.UTC(2026, 11, 14, 12);
const now = (): number => NOW;
const fresh = (): GameState => createInitialState({ seed: 7, now: NOW });

/** A test hash: SHA-256-shaped lowercase hex, distinct per token. */
const hash = (token: string): Promise<string> =>
  Promise.resolve(
    Array.from({ length: 64 }, (_, i) => ((token.charCodeAt(i % token.length) + i) % 16).toString(16)).join(''),
  );

/** A storage whose writes can hang forever (a page killed mid-write): nothing of a hung write lands. */
function killable(inner: StorageService): StorageService & { hang: boolean; log: string[] } {
  const s = {
    ...inner,
    hang: false,
    log: [] as string[],
    save: (slot: 'a' | 'b', data: string): Promise<void> =>
      s.hang
        ? new Promise<void>(() => undefined)
        : inner.save(slot, data).then(() => {
            s.log.push('saved');
          }),
  };
  return s;
}

interface Session {
  readonly store: GameStore;
  readonly saver: Saver;
  readonly purchases: Purchases;
  readonly granted: GameEvent[];
  /** The ads' right, hearing this session's Play answers (as game.ts wires it). */
  readonly live: PlayRights;
}

/** One run of the game over `storage` and the shared Play side `play`. */
async function session(
  storage: StorageService,
  service: StoreService,
  opts: {
    enabled?: boolean;
    retryMs?: readonly number[];
    autosave?: boolean;
    /** Runs between the grant and the protocol's own write (through the `heard` hook of a «Без реклами» grant). */
    between?: (store: GameStore) => void;
  } = {},
): Promise<Session> {
  const boot = await bootGame(storage, fresh);
  if (boot === null || 'kind' in boot) throw new Error('boot failed');
  const store = createStore(boot.state);
  const saver: Saver = opts.enabled === false ? { ...boot.saver, enabled: false } : boot.saver;
  const granted: GameEvent[] = [];
  store.onEvents((events) => {
    granted.push(...events.filter((e) => e.type === 'PurchaseGranted'));
  });
  const live = playRights(store);
  if (opts.autosave === true) startAutosave(store, saver);
  // No retry of a failed finish unless a test asks: a session's finish fails or works once.
  const purchases = startPurchases({
    store,
    saver,
    service,
    now,
    hash,
    heard: (noAds) => {
      live.heard(noAds);
      opts.between?.(store);
    },
    retryMs: opts.retryMs ?? [],
  });
  return { store, saver, purchases, granted, live };
}

const pysanky = (s: Session): number => s.store.getState().currencies.pysanky;

/** Logs `finish` calls into `log` (and lets a test see the purchase). */
function logged(service: StoreService, log: string[]): StoreService {
  return {
    ...service,
    finish: (p) => {
      log.push(`finish:${p.productId}`);
      return service.finish(p);
    },
  };
}

describe('startPurchases: grant → save → finish (ADR 021)', () => {
  it('ok: one grant, the save lands before finish, Play hears it finished', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, logged(mockStore('ok', play), storage.log));
    expect(await s.purchases.buy('basketS')).toBe('sent');
    await s.purchases.idle();
    expect(s.granted).toHaveLength(1);
    expect(pysanky(s)).toBe(100);
    expect(storage.log).toEqual(['saved', 'finish:basketS']);
    // A consumed basket is gone from Play.
    expect(play.purchases).toEqual([]);
    // Another start: nothing more.
    const again = await session(storage, mockStore('ok', play));
    expect(await again.purchases.reconcile()).toBe('checked');
    expect(again.granted).toEqual([]);
    expect(pysanky(again)).toBe(100);
  });

  // A real saver (bootGame → createSaver) over a storage that logs every `save`: autosave's write on `PurchaseGranted`
  // and the protocol's awaited `writeNow` of the same state object are one storage write.
  it('with autosave running (PurchaseGranted is IMPORTANT, M8-16): exactly one storage write, before finish', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, logged(mockStore('ok', play), storage.log), { autosave: true });
    expect(await s.purchases.buy('basketS')).toBe('sent');
    await s.purchases.idle();
    expect(pysanky(s)).toBe(100);
    expect(storage.log).toEqual(['saved', 'finish:basketS']);
  });

  it('with autosave running, a tick between the grant and the protocol write: two writes, then finish', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, logged(mockStore('ok', play), storage.log), {
      autosave: true,
      between: (store) => store.tick(NOW + 60_000),
    });
    expect(await s.purchases.buy('noAds')).toBe('sent');
    await s.purchases.idle();
    expect(storage.log).toEqual(['saved', 'saved', 'finish:noAds']);
    expect(play.purchases[0]?.acknowledged).toBe(true);
  });

  it('with autosave running, a write that never lands still never finishes (kill before the save)', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, logged(mockStore('ok', play), storage.log), { autosave: true });
    storage.hang = true;
    await s.purchases.buy('basketS');
    await settle();
    expect(s.granted).toHaveLength(1);
    expect(storage.log).toEqual([]);
    expect(play.purchases[0]?.acknowledged).toBe(false);
  });

  it('pending → purchased: nothing while pending, one grant when it settles', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, logged(mockStore('pending', play), storage.log));
    expect(await s.purchases.buy('starter')).toBe('sent');
    await s.purchases.idle();
    expect(s.granted).toEqual([]);
    expect(storage.log).toEqual([]);
    // A start while it is pending: no grant, no right.
    expect(await s.purchases.reconcile()).toBe('checked');
    expect(s.store.getState().purchases.cache.starter).toBe(false);
    play.settle();
    await s.purchases.idle();
    expect(s.granted).toHaveLength(1);
    expect(pysanky(s)).toBe(300);
    expect(s.store.getState().purchases.cache.starter).toBe(true);
    expect(storage.log).toEqual(['saved', 'finish:starter']);
  });

  it('the shop hears what Play reports for an order (M8-12): PENDING first, then PURCHASED, by product', async () => {
    const play = mockPlay();
    const s = await session(killable(memoryStorage()), mockStore('pending', play));
    const heard: string[] = [];
    const stop = s.purchases.onReport((id, pending) => heard.push(`${id}:${pending ? 'pending' : 'purchased'}`));
    await s.purchases.buy('noAds');
    play.settle();
    await s.purchases.idle();
    stop();
    await s.purchases.buy('basketS');
    expect(heard).toEqual(['noAds:pending', 'noAds:purchased']);
  });

  it('fail: a failed order, an offline start, a failed finish — still exactly one grant', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, mockStore('fail', play));
    expect(await s.purchases.buy('basketM')).toBe('failed');
    await s.purchases.idle();
    expect(s.granted).toEqual([]);
    expect(await s.purchases.buy('basketM')).toBe('sent');
    await s.purchases.idle();
    expect(s.granted).toHaveLength(1);
    // The first finish failed: Play still holds the basket.
    expect(play.purchases).toHaveLength(1);
    const offline = await session(storage, mockStore('fail', play));
    expect(await offline.purchases.reconcile()).toBe('offline');
    const back = await session(storage, mockStore('fail', play));
    expect(await back.purchases.reconcile()).toBe('checked');
    expect([...offline.granted, ...back.granted]).toEqual([]);
    expect(pysanky(back)).toBe(550);
    expect(play.purchases).toEqual([]);
  });

  it('refund: noAds granted once; Play takes it back — the next start removes the right', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, mockStore('refund', play));
    await s.purchases.buy('noAds');
    await s.purchases.idle();
    expect(s.granted).toHaveLength(1);
    expect(s.store.getState().purchases.cache.noAds).toBe(true);
    expect(s.live.rights()).toEqual({ noAds: true });
    const next = await session(storage, mockStore('refund', play));
    // Before Play answers: the cache.
    expect(next.live.rights()).toEqual({ noAds: true });
    expect(await next.purchases.reconcile()).toBe('checked');
    expect(next.granted).toEqual([]);
    expect(next.store.getState().purchases.cache.noAds).toBe(false);
    expect(next.live.rights()).toEqual({ noAds: false });
  });

  it('kill before the save: the grant is lost with the page, the next start grants it once and finishes', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, logged(mockStore('kill-before-save', play), storage.log));
    storage.hang = true;
    await s.purchases.buy('basketL');
    await settle();
    expect(s.granted).toHaveLength(1);
    // The page dies with its write in flight: Play never heard finish.
    expect(storage.log).toEqual([]);
    expect(play.purchases[0]?.acknowledged).toBe(false);
    storage.hang = false;
    const next = await session(storage, logged(mockStore('kill-before-save', play), storage.log));
    expect(pysanky(next)).toBe(0);
    expect(await next.purchases.reconcile()).toBe('checked');
    expect(next.granted).toHaveLength(1);
    expect(pysanky(next)).toBe(1200);
    expect(storage.log).toEqual(['saved', 'finish:basketL']);
    expect(play.purchases).toEqual([]);
  });

  it('kill before finish: saved, never finished — the next start finishes it and grants nothing more', async () => {
    const storage = killable(memoryStorage());
    const play = mockPlay();
    const s = await session(storage, mockStore('kill-before-finish', play));
    await s.purchases.buy('basketS');
    await settle();
    expect(s.granted).toHaveLength(1);
    expect(play.purchases[0]?.acknowledged).toBe(false);
    const next = await session(storage, mockStore('kill-before-finish', play));
    expect(pysanky(next)).toBe(100);
    expect(await next.purchases.reconcile()).toBe('checked');
    expect(next.granted).toEqual([]);
    expect(pysanky(next)).toBe(100);
    expect(play.purchases).toEqual([]);
  });

  it('a failed write: never finished (Play keeps it unacknowledged), the next start grants nothing twice', async () => {
    const inner = memoryStorage();
    const failing: StorageService = { ...inner, save: () => Promise.reject(new Error('quota')) };
    const play = mockPlay();
    const s = await session(failing, mockStore('ok', play));
    await s.purchases.buy('basketS');
    await s.purchases.idle();
    expect(s.granted).toHaveLength(1);
    expect(play.purchases[0]?.acknowledged).toBe(false);
  });

  it('saving off: buying off, and the start check changes nothing in the game', async () => {
    const storage = memoryStorage();
    const play = mockPlay();
    const seller = await session(storage, mockStore('ok', play));
    await seller.purchases.buy('starter');
    await seller.purchases.idle();
    play.purchases.push({ productId: 'basketS', token: 'mock-late', pending: false, acknowledged: false });
    const off = await session(storage, mockStore('ok', play), { enabled: false });
    const before = off.store.getState();
    expect(off.purchases.canBuy()).toBe(false);
    expect(await off.purchases.buy('basketS')).toBe('unsaved');
    expect(await off.purchases.reconcile()).toBe('unsaved');
    expect(off.store.getState()).toBe(before);
    // The ads still hear Play (no starter → no noAds).
    expect(off.live.rights()).toEqual({ noAds: false });
    expect(play.purchases.find((p) => p.token === 'mock-late')?.acknowledged).toBe(false);
  });
});

describe('startPurchases: retries, repeats, one bad purchase (M8-11 review)', () => {
  it('a failed acknowledge is tried again in the session (Play would block a repurchase: ITEM_ALREADY_OWNED)', async () => {
    const play = mockPlay();
    const s = await session(memoryStorage(), mockStore('fail', play), { retryMs: [0] });
    await s.purchases.buy('noAds'); // the first order fails in `fail`
    await s.purchases.buy('noAds');
    await s.purchases.idle();
    expect(s.granted).toHaveLength(1);
    expect(play.purchases.map((p) => p.acknowledged)).toEqual([true]);
  });

  it('Play reporting the same purchase again (its approved fires repeatedly): one grant, one finish', async () => {
    const play = mockPlay();
    const log: string[] = [];
    const base = mockStore('ok', play);
    const repeat: StoreService = {
      ...base,
      onPurchase: (l) =>
        base.onPurchase((p) => {
          l(p);
          l(p);
        }),
    };
    const s = await session(memoryStorage(), logged(repeat, log));
    await s.purchases.buy('starter');
    await s.purchases.idle();
    expect(s.granted).toHaveLength(1);
    expect(log).toEqual(['finish:starter']);
  });

  it('one purchase that fails to deliver does not stop the others nor the entitlements', async () => {
    const play = mockPlay();
    play.purchases.push(
      { productId: 'basketS', token: 'mock-bad', pending: false, acknowledged: false },
      { productId: 'starter', token: 'mock-good', pending: false, acknowledged: false },
    );
    const s = await session(memoryStorage(), mockStore('ok', play));
    const bad = startPurchases({
      store: s.store,
      saver: s.saver,
      service: mockStore('ok', play),
      now,
      heard: s.live.heard,
      hash: (token) => (token === 'mock-bad' ? Promise.reject(new Error('digest')) : hash(token)),
      retryMs: [],
    });
    expect(await bad.reconcile()).toBe('checked');
    expect(pysanky(s)).toBe(300);
    expect(s.store.getState().purchases.cache.starter).toBe(true);
    expect(play.purchases.map((p) => p.token)).toEqual(['mock-bad', 'mock-good']);
    expect(play.purchases.find((p) => p.token === 'mock-good')?.acknowledged).toBe(true);
  });
});

describe('reconcile: a revoke needs two agreeing answers (M8-11 re-review N1)', () => {
  /** Play answers `answers` in turn (then the last again); `null` = no answer. */
  const scripted = (answers: (StorePurchase[] | null)[]): StoreService & { asked: number } => {
    const base = mockStore('ok', mockPlay());
    const svc = {
      ...base,
      asked: 0,
      owned: () => {
        const a = answers[Math.min(svc.asked, answers.length - 1)] ?? null;
        svc.asked += 1;
        return Promise.resolve(a);
      },
    };
    return svc;
  };
  const noAds: StorePurchase = { productId: 'noAds', token: 'mock-n', pending: false, acknowledged: true };
  const starter: StorePurchase = { productId: 'starter', token: 'mock-s', pending: false, acknowledged: true };

  /** A session whose cache (and Play's last word) holds noAds and the starter set. */
  async function holding(service: StoreService & { asked: number }): Promise<Session> {
    const s = await session(memoryStorage(), service);
    const st = s.store.getState();
    s.store.replace({
      ...st,
      purchases: { ...st.purchases, cache: { ...st.purchases.cache, noAds: true, starter: true } },
    });
    return s;
  }

  it('one empty answer (the in-app query failed, subs answered) revokes nothing', async () => {
    const svc = scripted([[], [noAds, starter]]);
    const s = await holding(svc);
    expect(await s.purchases.reconcile()).toBe('checked');
    expect(svc.asked).toBe(2);
    expect(s.store.getState().purchases.cache).toMatchObject({ noAds: true, starter: true });
    expect(s.live.rights()).toEqual({ noAds: true });
  });

  it('an empty answer, then none: nothing revoked', async () => {
    const s = await holding(scripted([[], null]));
    await s.purchases.reconcile();
    expect(s.store.getState().purchases.cache).toMatchObject({ noAds: true, starter: true });
    expect(s.live.rights()).toEqual({ noAds: true });
  });

  it('two agreeing answers revoke (a refund of noAds; the starter still held)', async () => {
    const svc = scripted([[starter], [starter]]);
    const s = await holding(svc);
    expect(await s.purchases.reconcile()).toBe('checked');
    expect(s.store.getState().purchases.cache).toMatchObject({ noAds: false, starter: true });
    expect(s.live.rights()).toEqual({ noAds: false });
  });

  it('nothing to revoke: one answer is enough, grants apply at once', async () => {
    const svc = scripted([[noAds]]);
    const s = await session(memoryStorage(), svc);
    await s.purchases.reconcile();
    expect(svc.asked).toBe(1);
    expect(s.store.getState().purchases.cache.noAds).toBe(true);
  });
});

describe('finish retries (M8-11 re-review N4)', () => {
  it('a failed consume is not retried in the session (the plugin keeps its token «in progress»); acknowledge is', async () => {
    const play = mockPlay();
    const log: string[] = [];
    const base = mockStore('ok', play);
    const refusing: StoreService = {
      ...base,
      finish: (p) => {
        log.push(`finish:${p.productId}`);
        return Promise.resolve(false);
      },
    };
    const s = await session(memoryStorage(), refusing, { retryMs: [0, 0] });
    await s.purchases.buy('basketS');
    await s.purchases.buy('noAds');
    await s.purchases.idle();
    expect(log).toEqual(['finish:basketS', 'finish:noAds', 'finish:noAds', 'finish:noAds']);
  });
});

describe('reconcile: one start check (ADR 021, M8-10 review)', () => {
  it('grants every unfinished purchase BEFORE the entitlements: the starter set pays its pysanky', async () => {
    const storage = memoryStorage();
    const play = mockPlay();
    // Bought on a page that died before its grant; the cache (another device's check) already says starter.
    play.purchases.push({ productId: 'starter', token: 'mock-starter', pending: false, acknowledged: false });
    const s = await session(storage, mockStore('ok', play));
    const st = s.store.getState();
    s.store.replace({ ...st, purchases: { ...st.purchases, cache: { ...st.purchases.cache, starter: false } } });
    const order: string[] = [];
    s.store.onEvents((events) => {
      for (const e of events) if (e.type === 'PurchaseGranted' || e.type === 'EntitlementsChanged') order.push(e.type);
    });
    expect(await s.purchases.reconcile()).toBe('checked');
    expect(order).toEqual(['PurchaseGranted', 'EntitlementsChanged']);
    expect(pysanky(s)).toBe(300);
    expect(s.store.getState().purchases.cache.starter).toBe(true);
  });

  it('an acknowledged purchase (restore, another device): rights and cosmetics back, never pysanky', async () => {
    const play = mockPlay();
    play.purchases.push(
      { productId: 'starter', token: 'mock-a', pending: false, acknowledged: true },
      { productId: 'noAds', token: 'mock-b', pending: false, acknowledged: true },
    );
    const s = await session(memoryStorage(), mockStore('ok', play));
    expect(s.live.rights()).toEqual({ noAds: false });
    expect(await s.purchases.reconcile()).toBe('checked');
    expect(s.granted).toEqual([]);
    expect(pysanky(s)).toBe(0);
    expect(s.store.getState().purchases.cache).toMatchObject({ noAds: true, starter: true });
    expect(s.store.getState().shop.owned.length).toBeGreaterThan(0);
    expect(s.live.rights()).toEqual({ noAds: true });
  });

  it('offline start: the cache stays, the right is the cache', async () => {
    const play = mockPlay();
    const s = await session(memoryStorage(), { ...mockStore('ok', play), owned: () => Promise.resolve(null) });
    const st = s.store.getState();
    s.store.replace({ ...st, purchases: { ...st.purchases, cache: { ...st.purchases.cache, noAds: true } } });
    expect(await s.purchases.reconcile()).toBe('offline');
    expect(s.store.getState().purchases.cache.noAds).toBe(true);
    expect(s.live.rights()).toEqual({ noAds: true });
  });

  it('the live right outlives an import that clears the cache', async () => {
    const play = mockPlay();
    play.purchases.push({ productId: 'noAds', token: 'mock-n', pending: false, acknowledged: true });
    const s = await session(memoryStorage(), mockStore('ok', play));
    await s.purchases.reconcile();
    s.store.replace(fresh());
    expect(s.store.getState().purchases.cache.noAds).toBe(false);
    expect(s.live.rights()).toEqual({ noAds: true });
  });
});

describe('mockStore modes', () => {
  it.each<StoreMode>(['off', 'ok', 'pending', 'fail', 'refund', 'kill-before-save', 'kill-before-finish'])(
    '%s: products carry no price literal of ours',
    async (mode) => {
      const products = await mockStore(mode, mockPlay()).products();
      for (const p of products) expect(p.price).not.toMatch(/\d/);
    },
  );

  it('off (the web build): no products, no Play, no order', async () => {
    const off = mockStore('off', mockPlay());
    expect(await off.products()).toEqual([]);
    expect(await off.owned()).toBeNull();
    expect(await off.order('noAds')).toBe('failed');
    const s = await session(memoryStorage(), off);
    expect(await s.purchases.reconcile()).toBe('none');
  });
});

describe('keptPlay: the dev/test mock Play outlives a reload (M8-18)', () => {
  /** `sessionStorage` as a page sees it: one tab's record, across reloads. */
  function tabSession(): Pick<Storage, 'getItem' | 'setItem'> & { readonly keys: Map<string, string> } {
    const keys = new Map<string, string>();
    return {
      keys,
      getItem: (k) => keys.get(k) ?? null,
      setItem: (k, v) => {
        keys.set(k, v);
      },
    };
  }

  it('kill before finish: the reloaded page finds the purchase unfinished, finishes it, grants nothing more', async () => {
    const storage = killable(memoryStorage());
    const tab = tabSession();
    const s = await session(storage, mockStore('kill-before-finish', keptPlay(tab, 'kill-before-finish')));
    await s.purchases.buy('basketS');
    await settle();
    expect(s.granted).toHaveLength(1);
    // A reload: a new page, a new record read from the tab.
    const play = keptPlay(tab, 'kill-before-finish');
    expect(play.purchases).toMatchObject([{ productId: 'basketS', acknowledged: false }]);
    const next = await session(storage, mockStore('kill-before-finish', play));
    expect(await next.purchases.reconcile()).toBe('checked');
    expect(next.granted).toEqual([]);
    expect(pysanky(next)).toBe(100);
    // Finished: the consumed basket is gone from Play, in the tab too.
    expect(play.purchases).toEqual([]);
    expect(keptPlay(tab, 'kill-before-finish').purchases).toEqual([]);
  });

  it('kill before the save: the reloaded page grants the paid purchase exactly once and finishes it', async () => {
    const storage = killable(memoryStorage());
    const tab = tabSession();
    const s = await session(storage, mockStore('kill-before-save', keptPlay(tab, 'kill-before-save')));
    storage.hang = true;
    await s.purchases.buy('basketL');
    await settle();
    storage.hang = false;
    const next = await session(storage, mockStore('kill-before-save', keptPlay(tab, 'kill-before-save')));
    expect(pysanky(next)).toBe(0);
    expect(await next.purchases.reconcile()).toBe('checked');
    expect(next.granted).toHaveLength(1);
    expect(pysanky(next)).toBe(1200);
    const third = await session(storage, mockStore('kill-before-save', keptPlay(tab, 'kill-before-save')));
    expect(await third.purchases.reconcile()).toBe('checked');
    expect(third.granted).toEqual([]);
    expect(pysanky(third)).toBe(1200);
    expect(keptPlay(tab, 'kill-before-save').purchases).toEqual([]);
  });

  it('pending: still pending after a reload, settles in the new page (its timer re-armed), granted once', async () => {
    const storage = killable(memoryStorage());
    const tab = tabSession();
    const s = await session(
      storage,
      mockStore('pending', keptPlay(tab, 'pending'), () => undefined),
    );
    await s.purchases.buy('starter');
    await s.purchases.idle();
    expect(s.granted).toEqual([]);
    const timers: (() => void)[] = [];
    const next = await session(
      storage,
      mockStore('pending', keptPlay(tab, 'pending'), (settleIt) => timers.push(settleIt)),
    );
    expect(timers).toHaveLength(1);
    expect(await next.purchases.reconcile()).toBe('checked');
    expect(next.granted).toEqual([]);
    timers[0]?.();
    await next.purchases.idle();
    expect(next.granted).toHaveLength(1);
    expect(pysanky(next)).toBe(300);
    expect(keptPlay(tab, 'pending').purchases).toMatchObject([
      { productId: 'starter', pending: false, acknowledged: true },
    ]);
  });

  it('a mode that failed once stays answered after a reload; tokens never repeat', async () => {
    const tab = tabSession();
    const first = mockStore('fail', keptPlay(tab, 'fail'));
    expect(await first.order('basketS')).toBe('failed');
    expect(await first.order('basketS')).toBe('sent');
    const second = mockStore('fail', keptPlay(tab, 'fail'));
    expect(await second.order('basketM')).toBe('sent');
    const tokens = keptPlay(tab, 'fail').purchases.map((p) => p.token);
    expect(tokens).toHaveLength(2);
    expect(new Set(tokens).size).toBe(2);
  });

  it('a record kept for another ?store= mode is an empty Play (a manual ok run never leaks into refund)', async () => {
    const tab = tabSession();
    await mockStore('ok', keptPlay(tab, 'ok')).order('noAds');
    expect(keptPlay(tab, 'ok').purchases).toHaveLength(1);
    expect(keptPlay(tab, 'refund').purchases).toEqual([]);
    expect(await mockStore('refund', keptPlay(tab, 'refund')).owned()).toEqual([]);
  });

  it('a stale counter never mints a token Play already holds', async () => {
    const tab = tabSession();
    const held = { productId: 'basketS', token: 'mock-token-3', pending: false, acknowledged: false };
    tab.setItem(MOCK_PLAY_KEY, JSON.stringify({ mode: 'ok', purchases: [held], tried: [], n: 2 }));
    const play = keptPlay(tab, 'ok');
    await mockStore('ok', play).order('basketM');
    const tokens = play.purchases.map((p) => p.token);
    expect(tokens).toHaveLength(2);
    expect(new Set(tokens).size).toBe(2);
  });

  it('storeService: a tab whose sessionStorage cannot be touched still gets a working mock (memory only)', async () => {
    const was = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });
    try {
      const service = await storeService('ok', false);
      expect(await service.order('basketS')).toBe('sent');
      expect(await service.owned()).toHaveLength(1);
    } finally {
      if (was) Object.defineProperty(globalThis, 'sessionStorage', was);
      else Reflect.deleteProperty(globalThis, 'sessionStorage');
    }
  });

  it('a missing, broken or foreign record is an empty Play; a storage that throws is memory only', async () => {
    for (const text of [null, '{', '{"purchases":[{"productId":"gold","token":"x"}]}', '[]']) {
      const tab = tabSession();
      if (text !== null) tab.setItem(MOCK_PLAY_KEY, text);
      expect(keptPlay(tab, 'ok').purchases).toEqual([]);
    }
    const blocked: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    };
    const play = keptPlay(blocked, 'ok');
    expect(await mockStore('ok', play).order('noAds')).toBe('sent');
    expect(play.purchases).toHaveLength(1);
  });
});

describe('sha256Hex (ADR 021: lowercase hex, secure context only)', () => {
  it('hashes in a secure context', async () => {
    const g = globalThis as { isSecureContext?: boolean | undefined };
    const was = g.isSecureContext;
    g.isSecureContext = true;
    try {
      expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    } finally {
      g.isSecureContext = was;
    }
  });

  it('refuses outside one (no grant without a hash)', async () => {
    const g = globalThis as { isSecureContext?: boolean | undefined };
    const was = g.isSecureContext;
    g.isSecureContext = false;
    try {
      expect(await sha256Hex('abc')).toBeNull();
    } finally {
      g.isSecureContext = was;
    }
  });
});

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
