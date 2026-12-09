// @vitest-environment jsdom
// «Родове дерево» and «Землі роду» on the «Край» tab (plan M5-16; SPEC §3.6; Q5, Q7): a node card per node with its
// rank, «зараз → після» and «Вивчити» for regalia (off with its reason on it), «Господар»'s switch once learned
// (`settings.autoBuy`), the lands of the kin with the glory tribute and one «Забрати» for the pool; land 1 before any
// move says what a land of the kin is.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KRAY_OPENS, PRESTIGE } from '../../../src/content/prestige.ts';
import { LEGACY_MAX_RANK, LEGACY_NODES, legacyPrice } from '../../../src/content/legacy-tree.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { FROZEN_NOW } from '../../../src/ui/debug/gameDebug.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { moved } from '../core/prestige-states.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));

afterEach(cleanup);

function mount(state: GameState): { store: GameStore; events: GameEvent[] } {
  const store = createStore(state);
  const events: GameEvent[] = [];
  store.onEvents((e) => events.push(...e));
  render(
    <GameProvider store={store} now={() => store.getState().time.lastSeen}>
      <Panel initial="half" />
    </GameProvider>,
  );
  return { store, events };
}

const openKray = async (): Promise<void> => {
  fireEvent.click(screen.getByRole('tab', { name: /Край/ }));
  await screen.findByRole('heading', { name: 'Родове дерево' });
};
const card = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-legacy="${id}"]`);
  if (!el) throw new Error(`no card ${id}`);
  return el;
};
const learn = (id: string): HTMLButtonElement => within(card(id)).getByRole('button', { name: /^Вивчити/u });
const reason = (el: HTMLElement): string =>
  (el.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((x) => document.getElementById(x)?.textContent ?? '')
    .join('');

/** Land 2 just entered, every rank still to buy, with `regalia`. */
const fresh2 = (regalia: number): GameState => {
  const s = moved(1, { chest: 0 });
  return { ...s, legacyTree: {}, currencies: { ...s.currencies, regalia } };
};

describe('«Родове дерево» (M5-16)', () => {
  it('with regalia to spend: every node pressable, a press learns one rank and spends its price', async () => {
    const { store, events } = mount(fresh2(60));
    await openKray();
    for (const n of LEGACY_NODES) expect(learn(n.id).disabled).toBe(false);
    expect(within(card('glory')).getByText('Ранг 0/10')).toBeDefined();
    fireEvent.click(learn('glory'));
    const glory = LEGACY_NODES.find((n) => n.id === 'glory');
    if (!glory) throw new Error('no glory node');
    expect(store.getState().legacyTree.glory).toBe(1);
    expect(store.getState().currencies.regalia).toBe(60 - legacyPrice(glory, 0));
    expect(events.some((e) => e.type === 'LegacyBought')).toBe(true);
    expect(within(card('glory')).getByText('Ранг 1/10')).toBeDefined();
  });

  it('the effect «зараз → після»: the income share and its absolute number, the offline limit, the purse, the steward', async () => {
    mount(fresh2(60));
    await openKray();
    expect(card('glory').textContent).toMatch(/\+0\s%\s→\s\+10\s%\sдоходу/u);
    expect(card('glory').textContent).toMatch(/\/с → .+\/с/u);
    expect(card('harbor').textContent).toMatch(/Офлайн-ліміт: .+ → .+/u);
    expect(card('chest').textContent).toMatch(/Старт краю «Великий Луг»: .+ → .+/u);
    expect(card('steward').textContent).toMatch(/Між купівлями: не купує → 1\sхвилина/u);
  });

  it('nothing affordable: «Вивчити» off, the reason on it, quiet (no icon)', async () => {
    mount(fresh2(0));
    await openKray();
    for (const n of LEGACY_NODES) {
      expect(learn(n.id).disabled).toBe(true);
      expect(reason(learn(n.id))).toBe('Бракує клейнодів');
    }
    expect(screen.getByText(/^У роду 0\sклейнодів$/u)).toBeDefined();
  });

  it('at the top rank: «Найвищий ранг», no price', async () => {
    const s = fresh2(60);
    mount({ ...s, legacyTree: { harbor: LEGACY_MAX_RANK.harbor } });
    await openKray();
    const b = within(card('harbor')).getByRole('button', { name: 'Вивчити «Тиха пристань»' });
    expect(b.hasAttribute('disabled')).toBe(true);
    expect(reason(b)).toBe('Найвищий ранг');
  });

  it('«Господар»: the switch only once learned; it turns `settings.autoBuy` and says its state in words', async () => {
    const { store } = mount(fresh2(60));
    await openKray();
    expect(within(card('steward')).queryByRole('switch')).toBeNull();
    fireEvent.click(learn('steward'));
    const sw = within(card('steward')).getByRole('switch', { name: 'Господар купує' });
    const was = store.getState().settings.autoBuy;
    expect(sw.getAttribute('aria-checked')).toBe(String(was));
    fireEvent.click(sw);
    expect(store.getState().settings.autoBuy).toBe(!was);
    expect(sw.getAttribute('aria-checked')).toBe(String(!was));
    expect(sw.textContent).toBe(was ? 'Вимк.' : 'Увімк.');
  });
});

describe('«Землі роду» (M5-16)', () => {
  it('land 1 before any move: what a land of the kin is, no «Забрати»', async () => {
    const s0 = createInitialState({ seed: 1, now: FROZEN_NOW });
    mount({
      ...s0,
      village: { ...s0.village, sichLevels: { ...s0.village.sichLevels, [KRAY_OPENS.id]: KRAY_OPENS.level } },
    });
    await openKray();
    const lands = screen.getByRole('region', { name: 'Землі роду' });
    expect(within(lands).getByText(/стає землею роду/u)).toBeDefined();
    expect(within(lands).queryByRole('button')).toBeNull();
  });

  it('land 2: Khortytsia a land of the kin, the tribute «≈ N слави · стеля через …», «Забрати» pays it', async () => {
    const s = fresh2(0);
    const { store, events } = mount({
      ...s,
      tribute: { claimedAt: s.time.lastSeen - 2 * PRESTIGE.tributeMarkSec * 1000 },
    });
    await openKray();
    const lands = screen.getByRole('region', { name: 'Землі роду' });
    expect(within(lands).getByText('Хортиця · Край 1')).toBeDefined();
    expect(lands.textContent).toMatch(/≈ .+ слави · стеля через 22\sгод/u);
    const glory = store.getState().currencies.glory;
    fireEvent.click(within(lands).getByRole('button', { name: /^Забрати данину: /u }));
    expect(store.getState().currencies.glory.gt(glory)).toBe(true);
    expect(events.some((e) => e.type === 'TributeClaimed')).toBe(true);
    // Paid: the pool starts again — nothing to claim on this tick, the reason on the button.
    const claim = within(lands).getByRole('button', { name: /^Забрати данину: /u });
    expect(claim.hasAttribute('disabled')).toBe(true);
    expect(reason(claim)).toBe('Данина ще набігає');
  });
});
