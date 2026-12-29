// @vitest-environment jsdom
// SPEC §6.1 «Підказки рядків» (UI-10, ADR 029): the buy amount, «Найвигідніше» on core `bestBuy`'s row, the time to the
// price (core `shortfall`) on every button that waits, one delta, and a lock instead of a price.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import { bestBuy, shortfall } from '../../../src/core/hint-selectors.ts';
import { farmRowView, sichRowView, visibleSichIds } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { KHORTYTSIA } from '../../../src/content/villages/khortytsia.ts';
import { formatPrice, formatShortDuration, t } from '../../../src/i18n/index.ts';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { pickMode } from './pickMode.ts';
import { withOwnLevels } from '../core/land1.ts';

const T0 = 1_763_400_000_000;

// The icon atlas stays «loading» (its failure path has its own file): icons are read by `data-icon`.
vi.stubGlobal('fetch', () => new Promise(() => undefined));

/** A farm with income (no windmill: the time is exact) and some ducats. */
function farm(over: { ducats: number; levels?: Partial<GameState['village']['levels']> }): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(over.ducats) },
    village: withOwnLevels(s.village, { field: 30, garden: 12, apiary: 4, ...over.levels }),
  };
}

function mount(store: GameStore) {
  render(
    <GameProvider store={store} now={() => store.getState().time.lastSeen}>
      <Panel initial="full" />
    </GameProvider>,
  );
  return screen.getByRole('tabpanel');
}

const rowOf = (panel: HTMLElement, id: string): HTMLElement => {
  const row = panel.querySelector<HTMLElement>(`[data-building="${id}"]`);
  if (!row) throw new Error(`no row ${id}`);
  return row;
};

afterEach(cleanup);

describe('buy amount (ADR 029)', () => {
  it('every amount in sight, one press to any; the arrows move and choose, one stop in the tab order', () => {
    const panel = mount(createStore(farm({ ducats: 0 })));
    const picker = within(panel).getByRole('radiogroup', { name: 'Скільки купувати' });
    const radios = within(picker).getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['×1', '×10', '×25', 'Макс']);
    const chosen = () => radios.filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.textContent);
    expect(chosen()).toEqual(['×1']);
    fireEvent.click(within(picker).getByRole('radio', { name: 'Макс' }));
    expect(chosen()).toEqual(['Макс']);
    fireEvent.keyDown(picker, { key: 'ArrowRight' });
    expect(chosen()).toEqual(['×1']);
    fireEvent.keyDown(picker, { key: 'ArrowLeft' });
    expect(chosen()).toEqual(['Макс']);
    expect(document.activeElement?.textContent).toBe('Макс');
    expect(radios.filter((r) => r.tabIndex === 0).map((r) => r.textContent)).toEqual(['Макс']);
  });
});

describe('«Найвигідніше» (UI-10, Q6/Q7)', () => {
  it('marks exactly the row of core bestBuy for the picker’s mode, as a word read with the button', () => {
    const state = farm({ ducats: 500 });
    const panel = mount(createStore(state));
    for (const [shown, mode] of [
      ['×1', 1],
      ['×10', 10],
    ] as const) {
      pickMode(panel, shown);
      const best = bestBuy(state, mode);
      expect(best).not.toBeNull();
      const marked = [...panel.querySelectorAll<HTMLElement>('[data-best]')];
      expect(marked.map((r) => r.dataset['building'])).toEqual([best]);
      const button = within(marked[0] ?? panel).getByRole('button', { name: /^Купити/ });
      const said = (button.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent);
      expect(said).toContain('Найвигідніше');
    }
  });
});

describe('the wait on the button (ADR 029, Q8)', () => {
  const waitText = (state: GameState, price: Big, currency: 'ducats' | 'glory'): string => {
    const f = shortfall(state, price, currency, true);
    if (f.affordInSec === null) return t('uk', 'ui.row.short');
    if (f.affordUnder) return t('uk', 'ui.hint.affordUnder');
    const duration = formatShortDuration('uk', f.affordInSec);
    return t('uk', f.affordApprox ? 'ui.hint.affordApprox' : 'ui.hint.afford', { duration });
  };

  it('every row short of ducats names the core’s time to its price, under the price', () => {
    const state = farm({ ducats: 0 });
    const panel = mount(createStore(state));
    const short = KHORTYTSIA.buildings.filter((b) => farmRowView(state, b.id, 1).blocked === 'ducats');
    expect(short.length).toBeGreaterThan(1);
    const waits = short.map((b) => {
      const v = farmRowView(state, b.id, 1);
      const want = waitText(state, v.price, 'ducats');
      const button = within(rowOf(panel, b.id)).getByRole('button', { name: /^Купити/ });
      expect(button.textContent).toBe(`${formatPrice(v.price, 'uk', 'words')}${want}`);
      return want;
    });
    // The case is real: rows wait for different times.
    expect(new Set(waits).size).toBeGreaterThan(1);
  });

  it('the wait follows the ticks', () => {
    const store = createStore(farm({ ducats: 0 }));
    const panel = mount(store);
    const text = (): string => within(rowOf(panel, 'field')).getByRole('button', { name: /^Купити/ }).textContent;
    const before = text();
    act(() => {
      for (let i = 1; i <= 1200; i += 1) store.tick(T0 + i * 100);
    });
    expect(text()).not.toBe(before);
  });

  it('the Sich: glory rows wait for glory', () => {
    const s0 = farm({ ducats: 0 });
    const state: GameState = { ...s0, currencies: { ...s0.currencies, glory: Big.from(1) } };
    const panel = mount(createStore(state));
    fireEvent.click(screen.getByRole('tab', { name: 'Січ' }));
    const id = visibleSichIds(state).find((x) => sichRowView(state, x, 1).blocked === 'glory');
    if (id === undefined) throw new Error('no Sich row out of reach');
    const button = within(rowOf(panel, id)).getByRole('button', { name: /^Купити/ });
    expect(button.querySelector('[data-icon="glory"]')).not.toBeNull();
    expect(button.textContent).toContain(waitText(state, sichRowView(state, id, 1).price, 'glory'));
  });
});

describe('one delta, lock ≠ dear (UI-10, audit M5/M10)', () => {
  it('a farm row shows one «+N/с» gain and the level of the next ×N, never «now → after»', () => {
    const state = farm({ ducats: 0 });
    const panel = mount(createStore(state));
    const field = rowOf(panel, 'field');
    expect(field.textContent).not.toContain('→');
    const v = farmRowView(state, 'field', 1);
    expect(field.textContent).toContain(
      t('uk', 'ui.row.milestone', { mult: v.nextMilestone?.mult ?? 0, level: v.nextMilestone?.level ?? 0 }),
    );
    expect(field.textContent).toMatch(/\+[\d,]+\S*\/с/u);
  });

  it('a Sich building closed by a condition shows the lock on its button, not a grey price', () => {
    const panel = mount(createStore(farm({ ducats: 0 })));
    fireEvent.click(screen.getByRole('tab', { name: 'Січ' }));
    const button = within(panel).getAllByRole<HTMLButtonElement>('button', { name: /: закрито$/ })[0];
    if (!button) throw new Error('no locked row');
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe('Закрито');
    expect(button.querySelector('[data-icon="lock"]')).not.toBeNull();
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(
      /^Відкриється/u,
    );
  });
});
