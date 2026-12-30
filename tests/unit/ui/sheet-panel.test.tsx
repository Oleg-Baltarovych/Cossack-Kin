// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { Panel, type Lead, type PanelProps } from '../../../src/ui/components/Panel.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';

const T0 = 1_763_400_000_000;

function mount(props: PanelProps = {}) {
  const s = createInitialState({ seed: 5, now: T0 });
  const store = createStore({ ...s, currencies: { ...s.currencies, ducats: Big.from(100) } });
  return render(
    <GameProvider store={store} now={() => T0}>
      <Panel {...props} />
    </GameProvider>,
  );
}

const toggle = () => screen.getByRole('button', { name: 'Шторка' });
/** What a tap on the handle does next (its description, UI-08 review). */
const handleNext = () => document.getElementById(toggle().getAttribute('aria-describedby') ?? '')?.textContent;

afterEach(cleanup);

describe('bottom sheet (M2-13): states, keyboard, aria', () => {
  it('starts half; the bar button walks half → full → collapsed → half with aria-expanded and a label per state', () => {
    mount();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(handleNext()).toBe('Тап — на весь екран');
    expect(screen.getByRole('tabpanel').hidden).toBe(false);

    fireEvent.click(toggle());
    expect(handleNext()).toBe('Тап — згорнути');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(handleNext()).toBe('Тап — розгорнути');
    // Collapsed: only the tab bar; the list is out of the page (and of the accessibility tree).
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(5);

    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('tabpanel').hidden).toBe(false);
  });

  it('«Згорнути» stands over the half sheet only: a press shows the whole village, the focus goes to the handle', () => {
    mount();
    const fold = screen.getByRole('button', { name: 'Згорнути' });
    fold.focus();
    fireEvent.click(fold);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('button', { name: 'Згорнути' })).toBeNull();
    expect(document.activeElement).toBe(toggle());
    fireEvent.click(toggle()); // half again
    expect(screen.getByRole('button', { name: 'Згорнути' })).toBeTruthy();
    fireEvent.click(toggle()); // full: the list is all there is, the handle folds it
    expect(screen.queryByRole('button', { name: 'Згорнути' })).toBeNull();
  });

  it('the button controls the list (aria-controls)', () => {
    mount();
    expect(toggle().getAttribute('aria-controls')).toBe(screen.getByRole('tabpanel').id);
  });

  it('Esc collapses from full and from half; focus inside the hidden list moves to the bar button', () => {
    mount({ initial: 'full' });
    const buy = within(screen.getByRole('tabpanel')).getAllByRole('button')[0];
    if (!buy) throw new Error('no button in the list');
    buy.focus();
    fireEvent.keyDown(buy, { key: 'Escape' });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle());

    cleanup();
    mount();
    fireEvent.keyDown(screen.getByRole('tabpanel'), { key: 'Escape' });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('while collapsed, arrows only move the focus along the tabs: the sheet stays shut, no camera move', () => {
    const onZone = vi.fn();
    mount({ initial: 'collapsed', onZone });
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Хутір' }), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Січ' }), { key: 'End' });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(onZone).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Ще' }));
  });

  it('Esc collapses the open sheet wherever the focus is; not while a window makes the sheet inert', () => {
    mount();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    cleanup();
    const view = mount();
    view.container.setAttribute('inert', '');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('choosing a tab while collapsed opens half', () => {
    mount({ initial: 'collapsed' });
    fireEvent.click(screen.getByRole('tab', { name: 'Січ' }));
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('tab', { name: 'Січ' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').hidden).toBe(false);
  });

  it('a tapped building opens half on its list with its row marked current; then the camera may clear it', () => {
    vi.useFakeTimers();
    try {
      const onReveal = vi.fn();
      const onZone = vi.fn();
      const view = mount({ initial: 'collapsed', reveal: null, onReveal, onZone });
      const rerender = (props: PanelProps) => {
        const s = createInitialState({ seed: 5, now: T0 });
        view.rerender(
          <GameProvider store={createStore(s)} now={() => T0}>
            <Panel {...props} />
          </GameProvider>,
        );
      };
      rerender({ initial: 'collapsed', reveal: { building: 'kurins' }, onReveal, onZone });
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(screen.getByRole('tab', { name: 'Січ' }).getAttribute('aria-selected')).toBe('true');
      const current = within(screen.getByRole('tabpanel'))
        .getAllByRole('listitem')
        .filter((li) => li.getAttribute('aria-current') === 'true');
      expect(current).toHaveLength(1);
      expect(current[0]?.textContent).toContain('Курені');
      // A tab change from a tap moves no camera.
      expect(onZone).not.toHaveBeenCalled();

      // The rim fades, but the row stays the current one until the player does something in the sheet.
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      const marked = () => screen.queryAllByRole('listitem').filter((li) => li.getAttribute('aria-current'));
      expect(marked()).toHaveLength(1);
      fireEvent.pointerDown(screen.getByRole('tabpanel'));
      expect(marked()).toHaveLength(0);
      rerender({ reveal: { building: 'windmill' }, onReveal, onZone });
      expect(screen.getByRole('tab', { name: 'Хутір' }).getAttribute('aria-selected')).toBe('true');
      const lit = screen.getAllByRole('listitem').find((li) => li.getAttribute('aria-current'));
      expect(lit?.textContent).toContain('Вітряк');
    } finally {
      vi.useRealTimers();
    }
  });

  it('the tapped building is the selected one while its row is current and the sheet open (M2-29 world outline)', () => {
    const onSelect = vi.fn();
    const view = mount({ initial: 'collapsed', reveal: null, onSelect });
    expect(onSelect).toHaveBeenLastCalledWith(null);
    const rerender = (props: PanelProps) => {
      view.rerender(
        <GameProvider store={createStore(createInitialState({ seed: 5, now: T0 }))} now={() => T0}>
          <Panel {...props} />
        </GameProvider>,
      );
    };
    rerender({ initial: 'collapsed', reveal: { building: 'windmill' }, onSelect });
    expect(onSelect).toHaveBeenLastCalledWith('windmill');
    // Collapsing hides the row: nothing is selected; opening again shows it.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onSelect).toHaveBeenLastCalledWith(null);
    fireEvent.click(toggle());
    expect(onSelect).toHaveBeenLastCalledWith('windmill');
    // Another tab: the row is no longer current.
    fireEvent.click(screen.getByRole('tab', { name: 'Січ' }));
    expect(onSelect).toHaveBeenLastCalledWith(null);
  });

  it('a press on a card shows its building: the list stays when it stands clear, else the sheet goes down', () => {
    vi.useFakeTimers();
    try {
      const onSelect = vi.fn();
      const clear = vi.fn(() => true);
      mount({ onSelect, onShow: clear });
      fireEvent.click(screen.getByRole('button', { name: 'Показати на хуторі: Пшеничне поле' }));
      expect(clear).toHaveBeenCalledWith('field', expect.any(Number));
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(onSelect).toHaveBeenLastCalledWith('field');

      cleanup();
      const hidden = vi.fn(() => false);
      mount({ onSelect, onShow: hidden });
      fireEvent.click(screen.getByRole('button', { name: 'Показати на хуторі: Город' }));
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      // Not built yet: the empty place says whose it is, and its outline goes with the moment.
      expect(screen.getByRole('status').textContent).toBe('Тут буде: Город');
      expect(onSelect).toHaveBeenLastCalledWith('garden');
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(onSelect).toHaveBeenLastCalledWith(null);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a press on a card without a world, or of a building it has no place for, changes nothing', () => {
    mount({ onShow: () => null });
    fireEvent.click(screen.getByRole('button', { name: 'Показати на хуторі: Город' }));
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByText(/показано|Тут буде/)).toBeNull();
  });

  it('the HUD gear (UI-08, UI-11) leads to «Ще» › the Settings page: the sheet full, the page focused, nothing selected', async () => {
    const onSelect = vi.fn();
    const onZone = vi.fn();
    const store = createStore(createInitialState({ seed: 5, now: T0 }));
    const view = render(
      <GameProvider store={store} now={() => T0}>
        <Panel initial="collapsed" onSelect={onSelect} onZone={onZone} />
      </GameProvider>,
    );
    view.rerender(
      <GameProvider store={store} now={() => T0}>
        <Panel initial="collapsed" onSelect={onSelect} onZone={onZone} lead={{ kind: 'settings' }} />
      </GameProvider>,
    );
    expect(screen.getByRole('tab', { name: 'Ще' }).getAttribute('aria-selected')).toBe('true');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('section[data-state]')?.getAttribute('data-state')).toBe('full');
    const page = await screen.findByRole('region', { name: 'Налаштування' });
    await waitFor(() => {
      expect(document.activeElement).toBe(page);
    });
    expect(screen.getByRole('button', { name: 'Назад до меню «Ще»' })).toBeTruthy();
    expect(onSelect).toHaveBeenLastCalledWith(null);
    expect(onZone).not.toHaveBeenCalled();
  });

  it('the gear leads again on a second press after the player moved on (a new aim per press, UI-08 review)', async () => {
    const store = createStore(createInitialState({ seed: 5, now: T0 }));
    const at = (lead: Lead) => (
      <GameProvider store={store} now={() => T0}>
        <Panel initial="collapsed" lead={lead} />
      </GameProvider>
    );
    const view = render(at({ kind: 'settings' }));
    const settings = () => screen.findByRole('region', { name: 'Налаштування' });
    const page = await settings();
    await waitFor(() => {
      expect(document.activeElement).toBe(page);
    });
    // Esc: the page → the menu (UI-11, one layer per press); then the sheet collapses.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(await screen.findByRole('list', { name: 'Сторінки «Ще»' })).toBeTruthy();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getByRole('tab', { name: 'Хутір' }));
    expect(screen.getByRole('tab', { name: 'Хутір' }).getAttribute('aria-selected')).toBe('true');
    view.rerender(at({ kind: 'settings' }));
    expect(screen.getByRole('tab', { name: 'Ще' }).getAttribute('aria-selected')).toBe('true');
    const again = await settings();
    await waitFor(() => {
      expect(document.activeElement).toBe(again);
    });
  });

  it('«Край» (UI-08 review, UI-09): a tap is never silent — the reason is said and shown; the tab names it as its description', () => {
    mount();
    const kray = screen.getByRole('tab', { name: 'Край' });
    expect(document.getElementById(kray.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Відкриється з церквою',
    );
    fireEvent.click(kray);
    expect(kray.getAttribute('aria-selected')).toBe('false');
    expect(screen.getAllByText('Відкриється з церквою').length).toBeGreaterThanOrEqual(2);
  });

  it('«Культура» before «Музика» opens (UI-09, Q15): a lock and the condition, yet the tab is chosen', () => {
    mount();
    const culture = screen.getByRole('tab', { name: 'Культура' });
    expect(culture.getAttribute('aria-disabled')).toBeNull();
    expect(culture.querySelector('[data-lock]')).not.toBeNull();
    expect(document.getElementById(culture.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Відкриється, коли в передмісті стане шинок',
    );
    fireEvent.click(culture);
    expect(culture.getAttribute('aria-selected')).toBe('true');
    // The tap says the condition (read out and over the world), beside the tab's own description.
    const said = screen.getAllByText('Відкриється, коли в передмісті стане шинок');
    expect(said.length).toBeGreaterThanOrEqual(3);
    expect(said.some((e) => e.closest('[role="status"]') !== null)).toBe(true);
    // The farm tab has no lock.
    expect(screen.getByRole('tab', { name: 'Хутір' }).querySelector('[data-lock]')).toBeNull();
  });
});
