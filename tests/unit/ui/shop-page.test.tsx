// @vitest-environment jsdom
// «Ще › Крамниця» (plan M8-12 AC; SPEC §4.2–§4.5): every state the page shows — the web build's line, no Play products
// (no card), an order PENDING, failed, saving off, purchased («Куплено» from `PurchaseGranted`, never from the UI),
// «Без реклами» held; the sinks affordable, short and at their limit with «зараз → після»; a cosmetic set bought, its
// items worn and taken off; the starter pack mentioned once after the first Bloom; the offline limit's 24-h ceiling in
// its sources window.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { SINKS } from '../../../src/content/monetization.ts';
import { COSMETIC_SETS, PRODUCT_IDS, SHOP_UI, type ProductId } from '../../../src/content/products.ts';
import { RAIDS } from '../../../src/content/raids.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { applyPrestige } from '../../../src/core/systems/prestige.ts';
import { earnPysanky } from '../../../src/core/systems/reward.ts';
import { applyShop } from '../../../src/core/systems/shop.ts';
import { NBSP } from '../../../src/i18n/index.ts';
import { createSaver } from '../../../src/platform/saves.ts';
import { memoryStorage } from '../../../src/platform/storage.ts';
import type { OrderResult, Purchases, StoreProduct } from '../../../src/platform/store.ts';
import { ShopPage } from '../../../src/ui/components/ShopPage.tsx';
import { SourcesList } from '../../../src/ui/components/SourcesList.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { TransferHostContext, type TransferHost } from '../../../src/ui/transferHost.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { bloomed } from '../core/prestige-states.ts';
import { menuEntry } from './morePage.ts';

const T0 = 1_763_400_000_000;
const fresh = (): GameState => createInitialState({ seed: 5, now: T0 });

interface FakePlay {
  readonly purchases: Purchases;
  /** Play reports a purchase of `id` (PENDING or PURCHASED). */
  readonly report: (id: ProductId, pending: boolean) => void;
  /** Report listeners still subscribed. */
  readonly listening: () => number;
}

function fakePlay(
  opts: { products?: readonly StoreProduct[]; buy?: OrderResult | 'unsaved'; canBuy?: boolean } = {},
): FakePlay {
  const listeners = new Set<(id: ProductId, pending: boolean) => void>();
  const purchases: Purchases = {
    reconcile: () => Promise.resolve('checked'),
    buy: () => Promise.resolve(opts.buy ?? 'sent'),
    canBuy: () => opts.canBuy ?? true,
    products: () =>
      Promise.resolve(opts.products ?? PRODUCT_IDS.map((productId) => ({ productId, price: `${productId}$` }))),
    idle: () => Promise.resolve(),
    onReport: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
  return {
    purchases,
    report: (id, pending) => {
      for (const l of listeners) l(id, pending);
    },
    listening: () => listeners.size,
  };
}

function mount(state: GameState, host: Partial<TransferHost> | null, ui: ReactNode = <ShopPage />): GameStore {
  const store = createStore(state);
  const full: TransferHost | null =
    host === null ? null : { saver: createSaver(memoryStorage(), null), notice: 'none', ...host };
  render(
    <GameProvider store={store} now={() => store.getState().time.lastSeen}>
      <TransferHostContext value={full}>{ui}</TransferHostContext>
    </GameProvider>,
  );
  return store;
}

const withPlay = (state: GameState, play: FakePlay): GameStore =>
  mount(state, { play: true, purchases: () => Promise.resolve(play.purchases) });

/** The page's own read-out (the cards' order lines are their own status regions). */
const pageSaid = (): string | null => document.querySelector('[data-said]')?.textContent ?? null;

const card = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`no ${sel}`);
  return el;
};

afterEach(cleanup);

describe('«Крамниця»: the head and Play products (M8-12)', () => {
  it('the head: pysanky held and the pysanka-craft fact (§16)', async () => {
    mount(earnPysanky(fresh(), 42), { play: false });
    const page = await screen.findByRole('region', { name: 'Крамниця' });
    expect(within(page).getByText('Писанок у тебе: 42')).toBeTruthy();
    expect(within(page).getByText(/воском/)).toBeTruthy();
  });

  it('the web build: one line, no product card, no purchases chunk asked for', () => {
    let asked = false;
    mount(fresh(), {
      play: false,
      purchases: () => {
        asked = true;
        return Promise.reject(new Error('never'));
      },
    });
    expect(screen.getByText('Покупки — у версії з Google Play.')).toBeTruthy();
    expect(document.querySelector('[data-product]')).toBeNull();
    expect(asked).toBe(false);
  });

  it('no products from Play: no card, a line that says so', async () => {
    withPlay(fresh(), fakePlay({ products: [] }));
    expect(await screen.findByText(/Товари Google Play зараз недоступні/)).toBeTruthy();
    expect(document.querySelector('[data-product]')).toBeNull();
  });

  it('a card per product Play sells, priced only by Play; a product Play does not list has no card', async () => {
    withPlay(fresh(), fakePlay({ products: [{ productId: 'basketM', price: '199,99 ₴' }] }));
    const buy = await screen.findByRole('button', { name: /^Купити: Великий кошик писанок, 199,99 ₴$/ });
    expect(buy.textContent).toBe('199,99 ₴');
    expect(document.querySelectorAll('[data-product]')).toHaveLength(1);
  });

  it('PENDING: the button off, «Очікує оплати» beside it; then the grant (by the platform) says «Куплено»', async () => {
    const play = fakePlay();
    const store = withPlay(fresh(), play);
    const buy = await screen.findByRole('button', { name: /^Купити: Кошик писанок/ });
    fireEvent.click(buy);
    act(() => {
      play.report('basketS', true);
    });
    await waitFor(() => {
      expect(buy.hasAttribute('disabled')).toBe(true);
    });
    const note = document.getElementById(buy.getAttribute('aria-describedby') ?? '');
    expect(note?.textContent).toMatch(/^Очікує оплати/);
    // Announced: the order line is an always-mounted status region of its card.
    expect(note?.getAttribute('role')).toBe('status');
    // The UI granted nothing: the pysanky come only with the platform's `grantPurchase`.
    expect(store.getState().currencies.pysanky).toBe(0);
    act(() => {
      play.report('basketS', false);
      store.run(
        (s, n) =>
          applyShop(
            s,
            { type: 'grantPurchase', productId: 'basketS', tokenHash: '0'.repeat(64), acknowledged: false },
            n,
          ),
        T0,
      );
    });
    // Back to idle: on, no order line left.
    expect(buy.hasAttribute('disabled')).toBe(false);
    expect(buy.hasAttribute('aria-describedby')).toBe(false);
    expect(card('[data-product="basketS"] [role="status"]').textContent).toBe('');
    expect(pageSaid()).toMatch(/^Куплено: Кошик писанок\. \+100/);
    expect(document.querySelector('[data-gain]')?.textContent).toBe('+100');
  });

  it('an order in flight: off, «Зачекай…» beside it', async () => {
    let send: (r: OrderResult) => void = () => undefined;
    const play = fakePlay();
    const held: Purchases = { ...play.purchases, buy: () => new Promise((r) => (send = r)) };
    mount(fresh(), { play: true, purchases: () => Promise.resolve(held) });
    const buy = await screen.findByRole('button', { name: /^Купити: Без реклами/ });
    fireEvent.click(buy);
    expect(buy.hasAttribute('disabled')).toBe(true);
    expect(document.getElementById(buy.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Зачекай…');
    await act(async () => {
      send('cancelled');
      await Promise.resolve();
    });
    expect(buy.hasAttribute('disabled')).toBe(false);
  });

  it('an order Play never answers: after `orderWaitMs` the failure line, the button on again (M8-19)', async () => {
    const play = fakePlay();
    const hung: Purchases = { ...play.purchases, buy: () => new Promise<OrderResult>(() => undefined) };
    mount(fresh(), { play: true, purchases: () => Promise.resolve(hung) });
    const buy = await screen.findByRole('button', { name: /^Купити: Без реклами/ });
    vi.useFakeTimers();
    try {
      fireEvent.click(buy);
      const note = () => document.getElementById(buy.getAttribute('aria-describedby') ?? '')?.textContent;
      expect(note()).toBe('Зачекай…');
      act(() => {
        vi.advanceTimersByTime(SHOP_UI.orderWaitMs - 1);
      });
      expect(buy.hasAttribute('disabled')).toBe(true);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(buy.hasAttribute('disabled')).toBe(false);
      expect(note()).toBe('Покупка не вдалася. Спробуй ще раз.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('Play gives the restore pointer; the products load in a live region', async () => {
    let answer: (p: Purchases) => void = () => undefined;
    mount(fresh(), { play: true, purchases: () => new Promise((r) => (answer = r)) });
    const page = await screen.findByRole('region', { name: 'Крамниця' });
    expect(within(page).getByText('Завантаження товарів…').getAttribute('role')).toBe('status');
    expect(within(page).getByText(/«Відновити покупки» — у Налаштуваннях/)).toBeTruthy();
    await act(async () => {
      answer(fakePlay().purchases);
      await Promise.resolve();
    });
  });

  it('the purchases chunk fails: the «none» line and «Спробувати ще раз», which loads the products', async () => {
    const play = fakePlay();
    let fail = true;
    mount(fresh(), {
      play: true,
      purchases: () => (fail ? Promise.reject(new Error('chunk')) : Promise.resolve(play.purchases)),
    });
    expect(await screen.findByText(/Товари Google Play зараз недоступні/)).toBeTruthy();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Спробувати ще раз' }));
    expect(await screen.findByRole('button', { name: /^Купити: Кошик писанок/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Спробувати ще раз' })).toBeNull();
  });

  it('a page closed before Play answered leaves no report listener behind', async () => {
    const play = fakePlay();
    let answer: (p: Purchases) => void = () => undefined;
    mount(fresh(), { play: true, purchases: () => new Promise((r) => (answer = r)) });
    cleanup();
    await act(async () => {
      answer(play.purchases);
      await Promise.resolve();
    });
    expect(play.listening()).toBe(0);
  });

  it('an order that fails: a retry line, the button works again', async () => {
    withPlay(fresh(), fakePlay({ buy: 'failed' }));
    const buy = await screen.findByRole('button', { name: /^Купити: Без реклами/ });
    fireEvent.click(buy);
    await waitFor(() => {
      expect(card('[data-product="noAds"]').textContent).toMatch(/Покупка не вдалася/);
    });
    expect(buy.hasAttribute('disabled')).toBe(false);
  });

  it('saving off: buying off, with the reason', async () => {
    withPlay(fresh(), fakePlay({ canBuy: false }));
    const buy = await screen.findByRole('button', { name: /^Купити: Скриня писанок/ });
    fireEvent.click(buy);
    await waitFor(() => {
      expect(buy.hasAttribute('disabled')).toBe(true);
    });
    expect(card('[data-product="basketL"]').textContent).toMatch(/запис збережень вимкнено/);
  });

  it('«Без реклами» and the starter pack held: «Куплено», no buy button; baskets still for sale', async () => {
    const s = applyShop(fresh(), { type: 'setEntitlements', noAds: true, starter: true }, T0).state;
    withPlay(s, fakePlay());
    await screen.findByRole('button', { name: /^Купити: Кошик писанок/ });
    for (const id of ['noAds', 'starter']) {
      const c = card(`[data-product="${id}"]`);
      expect(within(c).queryByRole('button')).toBeNull();
      expect(c.textContent).toMatch(/Куплено/);
    }
  });
});

describe('«Крамниця»: sinks for pysanky (M8-12)', () => {
  it('affordable: «Загони: 2 → 3» and the price; a buy spends it and the card says «Уже твоє»', async () => {
    const price = SINKS.raidSlot.limit.price;
    const store = mount(earnPysanky(fresh(), price), { play: false });
    const c = card('[data-sink="raidSlot"]');
    expect(c.textContent).toContain(`Загони: ${String(RAIDS.slots)} → ${String(RAIDS.slotsBought)}`);
    const buy = within(c).getByRole('button', { name: `Купити: Третій загін у похід, ${String(price)}${NBSP}писанок` });
    fireEvent.click(buy);
    expect(store.getState().currencies.pysanky).toBe(0);
    expect(c.textContent).toMatch(/Уже твоє/);
    expect(within(c).queryByRole('button')).toBeNull();
    await waitFor(() => {
      expect(pageSaid()).toBe('Куплено: Третій загін у похід.');
    });
  });

  it('two quick taps on «Попутний вітер» buy it once', () => {
    const store = mount(earnPysanky(fresh(), 5000), { play: false });
    const bought: string[] = [];
    store.onEvents((events) => {
      for (const e of events) if (e.type === 'SinkBought') bought.push(e.id);
    });
    const buy = within(card('[data-sink="tailwind"]')).getByRole('button');
    fireEvent.click(buy);
    fireEvent.click(buy);
    expect(bought).toEqual(['tailwind']);
  });

  it('the tailwind line joins its parts with the skin’s dots (never a dot at a line end)', () => {
    mount(earnPysanky(fresh(), 5000), { play: false });
    const c = card('[data-sink="tailwind"]');
    expect(c.querySelectorAll('[data-dot-item]')).toHaveLength(2);
  });

  it('not affordable: off, «Бракує N писанок» as its description (words, not colour)', () => {
    const price = SINKS.offlineHour.limit.prices[0];
    mount(earnPysanky(fresh(), price - 5), { play: false });
    const buy = within(card('[data-sink="offlineHour"]')).getByRole('button');
    expect(buy.hasAttribute('disabled')).toBe(true);
    expect(document.getElementById(buy.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      `Бракує 5${NBSP}писанок`,
    );
  });

  it('«Попутний вітер» at its daily limit: no button, «На сьогодні все»', () => {
    let s = earnPysanky(fresh(), 5000);
    for (let i = 0; i < SINKS.tailwind.limit.perDay; i += 1)
      s = applyShop(s, { type: 'buySink', id: 'tailwind' }, s.time.lastSeen).state;
    mount(s, { play: false });
    const c = card('[data-sink="tailwind"]');
    expect(within(c).queryByRole('button')).toBeNull();
    expect(c.textContent).toMatch(/На сьогодні все/);
    expect(c.textContent).toContain(`Сьогодні ще: 0 з ${String(SINKS.tailwind.limit.perDay)}`);
  });
});

describe('«Крамниця»: cosmetics (M8-12)', () => {
  it('a land set bought: its items listed; «Вдягнути» wears one («Вдягнено»), «Зняти» takes it off', () => {
    const price = COSMETIC_SETS.khortytsia.source.pysanky;
    const store = mount(earnPysanky(fresh(), price), { play: false });
    const set = card('[data-set="khortytsia"]');
    fireEvent.click(within(set).getByRole('button', { name: /^Купити: Святковий хутір/ }));
    const wear = within(set).getByRole('button', { name: 'Вдягнути: Вінок на вітряку' });
    fireEvent.click(wear);
    expect(store.getState().shop.equipped.windmill).toBe('khortytsia.windmill');
    const item = card('[data-item="khortytsia.windmill"]');
    // «Вдягнено» is a badge of its own, not glued to the name.
    expect(item.querySelector('[data-worn-badge]')?.textContent).toBe('Вдягнено');
    fireEvent.click(within(item).getByRole('button', { name: 'Зняти: Вінок на вітряку' }));
    expect(store.getState().shop.equipped.windmill).toBeUndefined();
  });

  it('a set not owned lists what is in it, so nobody buys blind', () => {
    mount(fresh(), { play: false });
    for (const set of ['khortytsia', 'velykyi-luh', 'starter'] as const) {
      const c = card(`[data-set="${set}"]`);
      expect(c.querySelectorAll('[data-dot-item]')).toHaveLength(COSMETIC_SETS[set].items.length);
    }
    expect(card('[data-set="khortytsia"]').textContent).toContain('Вінок на вітряку');
  });

  it('a set before its land: locked with the land named; the starter set only with its product', () => {
    mount(fresh(), { play: false });
    expect(card('[data-set="velykyi-luh"]').textContent).toMatch(/Відкриється в краї «Великий Луг»/);
    expect(within(card('[data-set="velykyi-luh"]')).queryByRole('button')).toBeNull();
    expect(card('[data-set="starter"]').textContent).toMatch(/Лише зі стартовим набором/);
  });
});

describe('the shop’s one reminder (SPEC §4.5)', () => {
  it('after the first Bloom the «Крамниця» entry says the starter pack is there — no dot, no window', async () => {
    const s = bloomed(2);
    const moved = applyPrestige(s, { type: 'resettle' }, s.time.lastSeen).state;
    const store = createStore(moved);
    render(
      <GameProvider store={store} now={() => moved.time.lastSeen}>
        <TransferHostContext value={{ saver: createSaver(memoryStorage(), null), notice: 'none', play: true }}>
          <GameUi world={null} notice="none" />
        </TransferHostContext>
      </GameProvider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Ще' }));
    const entry = await menuEntry('Крамниця');
    expect(document.getElementById(entry.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(
      /^Стартовий набір тут/,
    );
    expect(entry.querySelector('[data-dot]')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the offline limit’s sources at the 24-h ceiling (M8-10 follow-up)', () => {
  it('a «Стеля» row with 24 h when the sources pass it', () => {
    const node = LEGACY_NODES.find((n) => n.effect.kind === 'offlineCapSec');
    if (!node) throw new Error('setup');
    mount({ ...fresh(), legacyTree: { [node.id]: 40 } }, null, <SourcesList field="offlineCapSec" />);
    const row = document.querySelector('[data-row="ceiling"]');
    expect(row?.textContent).toMatch(/^Стеля\d/);
    cleanup();
    mount(fresh(), null, <SourcesList field="offlineCapSec" />);
    expect(document.querySelector('[data-row="ceiling"]')).toBeNull();
  });
});
