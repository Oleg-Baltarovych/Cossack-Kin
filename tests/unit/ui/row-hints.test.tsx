// @vitest-environment jsdom
// UI-10 (SPEC §6.1 «Підказки рядків», Q6–Q8, audit M5/M10): the buy-amount chip, «Найвигідніше» on core `bestBuy`'s
// row, «Бракує N · ≈ час» from core `shortfall` on the nearest row only, one delta, and a lock instead of a price.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import { bestBuy, nearestShort, shortfall } from '../../../src/core/hint-selectors.ts';
import { farmRowView } from '../../../src/core/selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { KHORTYTSIA } from '../../../src/content/villages/khortytsia.ts';
import { formatPrice, formatShortDuration, t } from '../../../src/i18n/index.ts';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { pickMode } from './pickMode.ts';
import { withLevels } from '../../../src/core/levels.ts';

const T0 = 1_763_400_000_000;

// The icon atlas stays «loading» (its failure path has its own file): icons are read by `data-icon`.
vi.stubGlobal('fetch', () => new Promise(() => undefined));

/** A farm with income (no windmill: the time is exact) and some ducats. */
function farm(over: { ducats: number; levels?: Partial<GameState['village']['levels']> }): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(over.ducats) },
    village: withLevels(s.village, { field: 30, garden: 12, apiary: 4, ...over.levels }),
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

describe('buy-amount chip (UI-10)', () => {
  it('one chip in the sheet head steps ×1 → ×10 → ×25 → Макс → ×1; its name says the amount', () => {
    const panel = mount(createStore(farm({ ducats: 0 })));
    const chip = within(panel).getByRole('button', { name: 'Скільки купувати: ×1' });
    const seen = [chip.textContent];
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(chip);
      seen.push(chip.textContent);
    }
    expect(seen).toEqual(['×1', '×10', '×25', 'Макс', '×1']);
    // It says what the next press sets, shows where it stands (4 pips, one on), and a press is read out.
    expect(document.getElementById(chip.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Натисніть — ×10');
    expect(chip.querySelectorAll('[data-on]')).toHaveLength(1);
    within(panel).getByText('Купувати по ×1');
    expect(within(panel).queryByRole('group', { name: 'Скільки купувати' })).toBeNull();
  });
});

describe('«Найвигідніше» (UI-10, Q6/Q7)', () => {
  it('marks exactly the row of core bestBuy for the chip’s mode, as a word read with the button', () => {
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

describe('«Бракує N · час» (UI-10, Q8)', () => {
  it('the nearest unaffordable row says the core shortfall and its time; farther rows only the plain reason', () => {
    const state = farm({ ducats: 0 });
    const panel = mount(createStore(state));
    const nearest = KHORTYTSIA.buildings.find((b) => farmRowView(state, b.id, 1).blocked === 'ducats')?.id;
    if (!nearest) throw new Error('no row out of reach');
    const v = farmRowView(state, nearest, 1);
    const f = shortfall(state, v.price, 'ducats', true);
    expect(f.shortBy).not.toBeNull();
    expect(f.affordInSec).not.toBeNull();
    const buy = within(rowOf(panel, nearest)).getByRole('button', { name: /^Купити/ });
    const note = document.getElementById(buy.getAttribute('aria-describedby') ?? '');
    expect(note?.textContent).toBe(
      `Бракує ${formatPrice(f.shortBy ?? Big.from(0), 'uk', 'words')} · ${
        f.affordUnder ? t('uk', 'ui.hint.affordUnder') : formatShortDuration('uk', f.affordInSec ?? 0)
      }`,
    );
    expect(panel.querySelectorAll('[data-note="hidden"]').length).toBeGreaterThan(0);
    for (const hidden of panel.querySelectorAll('[data-note="hidden"]'))
      expect(hidden.textContent).toBe('Бракує дукатів');
  });

  it('the amount follows the ticks on the nearest row only', () => {
    const store = createStore(farm({ ducats: 0 }));
    const panel = mount(store);
    const shown = (): string =>
      [...panel.querySelectorAll('li p')].find((p) => /^Бракує \d/u.test(p.textContent))?.textContent ?? '';
    const before = shown();
    act(() => {
      for (let i = 1; i <= 300; i += 1) store.tick(T0 + i * 100);
    });
    expect(shown()).not.toBe(before);
  });
});

describe('Sich: the nearest glory row (UI-10)', () => {
  it('only core nearestShort’s Sich row says «Бракує N», its number by the glory icon', () => {
    const s0 = farm({ ducats: 0 });
    const state: GameState = { ...s0, currencies: { ...s0.currencies, glory: Big.from(1) } };
    const panel = mount(createStore(state));
    fireEvent.click(screen.getByRole('tab', { name: 'Січ' }));
    const id = nearestShort(state, 1, 'sich');
    if (id === null) throw new Error('no Sich row out of reach');
    const live = [...panel.querySelectorAll('li[data-building] p')].filter((p) => /^Бракує \d/u.test(p.textContent));
    expect(live.map((p) => p.closest('li')?.getAttribute('data-building'))).toEqual([id]);
    expect(live[0]?.querySelector('[data-icon="glory"]')).not.toBeNull();
  });
});

describe('one delta, lock ≠ dear (UI-10, audit M5/M10)', () => {
  it('a farm row shows one «+N/с» gain and the levels to the next ×N, never «now → after»', () => {
    const state = farm({ ducats: 0 });
    const panel = mount(createStore(state));
    const field = rowOf(panel, 'field');
    expect(field.textContent).not.toContain('→');
    const v = farmRowView(state, 'field', 1);
    expect(field.textContent).toContain(
      t('uk', 'ui.row.milestone', { mult: v.nextMilestone?.mult ?? 0, left: v.milestoneLeft ?? 0 }),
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
