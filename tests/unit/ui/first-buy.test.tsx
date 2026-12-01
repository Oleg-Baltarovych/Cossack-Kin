// @vitest-environment jsdom
// A fresh game's first purchase (plan M4-16, UX audit M9, review): once no window is open, the first chain step's row
// is lit on the tab the player is on — no tab or height change, no aria-current — and stays lit until the first
// purchase or a press in the list. It waits (not consumed) while the sheet is down or on another tab, a window that
// opens within a sheet snap puts it off until it closes, and it comes once a session.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHEET } from '../../../src/content/juice.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';

const T0 = 1_763_400_000_000;
const HOUR = 3600_000;

vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);

/** A new game whose welcome scene was seen: nothing bought yet. */
const fresh = (): GameState => ({ ...createInitialState({ seed: 3, now: T0 }), story: { seen: ['khortytsia.shore'] } });

function mount(state: GameState): GameStore {
  const store = createStore(state);
  render(
    <GameProvider store={store} now={() => T0}>
      <GameUi world={null} notice="none" />
    </GameProvider>,
  );
  return store;
}

const fieldRow = () => document.querySelector<HTMLElement>('li[data-target="field"]');
const isLit = () => /lit/.test(fieldRow()?.className ?? '');
const tab = (name: string) => screen.getByRole('tab', { name });
const toggle = () => screen.getByRole('button', { name: 'Шторка' });
/** What a tap on the handle does next (its description, UI-08 review). */
const handleNext = () => document.getElementById(toggle().getAttribute('aria-describedby') ?? '')?.textContent;
const wait = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('first-buy guide (M4-16)', () => {
  it('lights the field row a snap after load: same tab and height, no aria-current; stays past highlightMs', () => {
    mount(fresh());
    expect(isLit()).toBe(false);
    wait(SHEET.snapMs);
    expect(isLit()).toBe(true);
    expect(fieldRow()?.getAttribute('aria-current')).toBeNull();
    expect(tab('Хутір').getAttribute('aria-selected')).toBe('true');
    expect(handleNext()).toBe('Тап — на весь екран');
    wait(SHEET.highlightMs * 3);
    expect(isLit()).toBe(true);
  });

  it('the first purchase ends it; so does a press in the list', () => {
    const store = mount(fresh());
    wait(SHEET.snapMs);
    act(() => {
      store.dispatch({ type: 'buyBuilding', id: 'field', mode: 1 }, T0);
    });
    expect(store.getState().stats.purchases).toBe(1);
    expect(isLit()).toBe(false);
    cleanup();
    mount(fresh());
    wait(SHEET.snapMs);
    expect(isLit()).toBe(true);
    const list = screen.getByRole('tabpanel').querySelector('[data-scroll]');
    if (!list) throw new Error('no list');
    fireEvent.pointerDown(list);
    expect(isLit()).toBe(false);
  });

  it('a window opening within the snap puts it off; it comes once the window closes', () => {
    const store = mount(fresh());
    act(() => {
      store.resume(T0 + 2 * HOUR);
    });
    wait(SHEET.snapMs * 2);
    expect(isLit()).toBe(false);
    const back = screen.getByRole('dialog', { name: 'З поверненням!' });
    fireEvent.click(within(back).getByRole('button', { name: 'Забрати' }));
    wait(SHEET.snapMs);
    expect(isLit()).toBe(true);
  });

  it('not consumed while the sheet is down or on another tab: shown when the farm list is on screen', () => {
    mount(fresh());
    fireEvent.click(tab('Січ'));
    wait(SHEET.snapMs);
    fireEvent.click(toggle());
    fireEvent.click(toggle());
    expect(handleNext()).toBe('Тап — розгорнути');
    fireEvent.click(tab('Хутір'));
    expect(isLit()).toBe(true);
    // Once a session: a press ends it, and coming back to the tab does not light it again.
    const list = screen.getByRole('tabpanel').querySelector('[data-scroll]');
    if (!list) throw new Error('no list');
    fireEvent.pointerDown(list);
    fireEvent.click(tab('Січ'));
    fireEvent.click(tab('Хутір'));
    wait(SHEET.snapMs * 2);
    expect(isLit()).toBe(false);
  });
});
