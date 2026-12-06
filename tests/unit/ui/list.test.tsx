// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Profiler, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { Hud } from '../../../src/ui/components/Hud.tsx';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { FarmRow } from '../../../src/ui/components/Rows.tsx';
import { ShortBy } from '../../../src/ui/components/ShortBy.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { menuEntry } from './morePage.ts';
import { levelOf } from '../../../src/core/levels.ts';
import { withOwnLevels } from '../core/land1.ts';

const T0 = 1_763_400_000_000;

function makeState(over: { ducats?: number; field?: number; lang?: GameState['settings']['lang'] } = {}): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(over.ducats ?? 10) },
    village: withOwnLevels(s.village, { field: over.field ?? 0 }),
    settings: { ...s.settings, lang: over.lang ?? 'uk' },
  };
}

function mount(store: GameStore, ui: ReactNode, clock = { now: T0 }) {
  return render(
    <GameProvider store={store} now={() => clock.now}>
      {ui}
    </GameProvider>,
  );
}

afterEach(cleanup);

describe('building rows (M1-17)', () => {
  it('a row re-renders only when its own view changes, not on every tick', () => {
    // 20 fields earn ducats every tick; the fair (5G) stays out of reach, so its row has nothing new to show.
    // 150 ducats: level 21 of the field (~164) becomes affordable a few ticks in.
    const store = createStore(makeState({ ducats: 150, field: 20 }));
    const commits = { fair: 0, field: 0 };
    mount(
      store,
      <>
        <Profiler id="fair" onRender={() => (commits.fair += 1)}>
          <FarmRow id="fair" mode={1} />
        </Profiler>
        <Profiler id="field" onRender={() => (commits.field += 1)}>
          <FarmRow id="field" mode="max" />
        </Profiler>
      </>,
    );
    const mounted = { ...commits };
    act(() => {
      for (let i = 1; i <= 50; i += 1) store.tick(T0 + i * 100);
    });
    expect(store.getState().currencies.ducats.gt(10)).toBe(true);
    expect(commits.fair).toBe(mounted.fair);
    // The field turns affordable mid-way: that row does follow the ticks.
    expect(commits.field).toBeGreaterThan(mounted.field);

    act(() => {
      store.replace(makeState({ ducats: 1e11, field: 20 }));
    });
    expect(commits.fair).toBe(mounted.fair + 1);
    expect(screen.getAllByRole<HTMLButtonElement>('button').map((b) => b.disabled)).toEqual([false, false]);
  });

  it('the nearest row follows the ticks only in its «Бракує N» words; a farther row out of reach stays put (UI-10)', () => {
    // Both rows out of reach for the whole run; only `nearest` mounts the live shortage. The row views carry `gain` and
    // `milestoneLeft` (a fresh nested object in a view would re-render the farther row on every tick too).
    const store = createStore(makeState({ ducats: 0, field: 20 }));
    const commits = { near: 0, far: 0 };
    mount(
      store,
      <>
        <Profiler id="near" onRender={() => (commits.near += 1)}>
          <FarmRow id="garden" mode={1} nearest />
        </Profiler>
        <Profiler id="far" onRender={() => (commits.far += 1)}>
          <FarmRow id="fair" mode={1} />
        </Profiler>
      </>,
    );
    const mounted = { ...commits };
    act(() => {
      for (let i = 1; i <= 50; i += 1) store.tick(T0 + i * 100);
    });
    expect(commits.far).toBe(mounted.far);
    expect(commits.near).toBeGreaterThan(mounted.near);
    expect(screen.getAllByRole<HTMLButtonElement>('button').every((b) => b.disabled)).toBe(true);
  });

  it('ShortBy falls back to the plain reason once the price is in reach', () => {
    const store = createStore(makeState({ ducats: 1e6 }));
    mount(store, <ShortBy price={Big.from(10)} currency="ducats" fallback="Бракує дукатів" />);
    screen.getByText('Бракує дукатів');
  });

  it('buying through the button raises the level; a refused buy is a disabled button with the reason', () => {
    const store = createStore(makeState({ ducats: 10 }));
    mount(store, <Panel />);
    const field = screen.getByRole('button', { name: /Пшеничне поле/ });
    fireEvent.click(field);
    expect(levelOf(store.getState().village, 'field')).toBe(1);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: /Город/ }).disabled).toBe(true);
    expect(screen.getAllByText('Бракує дукатів').length).toBeGreaterThan(0);
  });

  it('tabs: the Sich lists the hire row, locked buildings with their condition, and no land-5 foundry', () => {
    mount(createStore(makeState()), <Panel />);
    fireEvent.click(screen.getByRole('tab', { name: 'Січ' }));
    expect(screen.getByRole('tab', { name: 'Січ' }).getAttribute('aria-selected')).toBe('true');
    const list = screen.getByRole('tabpanel');
    within(list).getByText('Найм козаків');
    within(list).getByText(/Відкриється, коли всі будівлі хутора матимуть рівень 25/);
    expect(within(list).queryByText('Пушкарня')).toBeNull();
  });

  it('tabs take the camera to their zone (M2-02) when chosen (click / Enter / Space); «Культура» and «Ще» have none', () => {
    const zones: string[] = [];
    mount(
      createStore(makeState()),
      <Panel
        onZone={(z) => {
          zones.push(z);
        }}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Січ' }));
    // Manual activation (M2-13): arrows only move the focus.
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Січ' }), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Культура' }), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Край' }), { key: 'ArrowRight' });
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Ще' }), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Хутір' }));
    expect(zones).toEqual(['sich']);
    // «Край» (UI-08, Q15): reached by the arrows, never chosen before M5 — no tab change, no camera.
    const kray = screen.getByRole('tab', { name: 'Край' });
    expect(kray.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(kray);
    expect(kray.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tab', { name: 'Січ' }).getAttribute('aria-selected')).toBe('true');
    expect(zones).toEqual(['sich']);
    // «Культура» (M4-12, ADR 011): chosen, it moves no camera.
    fireEvent.click(screen.getByRole('tab', { name: 'Культура' }));
    expect(screen.getByRole('tab', { name: 'Культура' }).getAttribute('aria-selected')).toBe('true');
    expect(zones).toEqual(['sich']);
    fireEvent.click(screen.getByRole('tab', { name: 'Хутір' }));
    expect(zones).toEqual(['sich', 'farm']);
  });

  it('Home/End move the focus to the first and last tab (roving tabindex); the tab panel is focusable', () => {
    const zones: string[] = [];
    mount(
      createStore(makeState()),
      <Panel
        onZone={(z) => {
          zones.push(z);
        }}
      />,
    );
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Хутір' }), { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Ще' }));
    expect(screen.getByRole('tab', { name: 'Ще' }).tabIndex).toBe(0);
    expect(screen.getByRole('tab', { name: 'Хутір' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Ще' }), { key: 'Home' });
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'Хутір' }));
    expect(zones).toEqual([]);
    expect(screen.getByRole('tabpanel').tabIndex).toBe(0);
  });

  it('the tab follows the zone the camera settles in, without moving the camera or focus, never leaving «Ще»', () => {
    let emit: (zone: 'farm' | 'suburb' | 'sich') => void = () => undefined;
    const zones: string[] = [];
    mount(
      createStore(makeState()),
      <Panel
        onZone={(z) => {
          zones.push(z);
        }}
        zoneSource={(listener) => {
          emit = listener;
          listener('sich'); // the current zone at once (the world started at the Sich)
          return () => undefined;
        }}
      />,
    );
    const selected = (name: string): string | null => screen.getByRole('tab', { name }).getAttribute('aria-selected');
    expect(selected('Січ')).toBe('true');
    const focused = document.activeElement;
    act(() => {
      emit('suburb'); // the suburb's buildings are in the farm list
    });
    expect(selected('Хутір')).toBe('true');
    expect(document.activeElement).toBe(focused);
    fireEvent.click(screen.getByRole('tab', { name: 'Ще' }));
    act(() => {
      emit('sich');
    });
    expect(selected('Ще')).toBe('true');
    expect(zones).toEqual([]); // following the camera never sends it anywhere
  });

  it('the language setting switches every string, and English has no Ukrainian left (no text outside i18n)', async () => {
    const store = createStore(makeState({ field: 12 }));
    const { container } = mount(
      store,
      <>
        <Hud />
        <Panel />
      </>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Ще' }));
    fireEvent.click(await menuEntry('Налаштування'));
    fireEvent.click(await screen.findByRole('radio', { name: 'English' }));
    expect(store.getState().settings.lang).toBe('en');
    const visible = (): string => container.textContent.replace('Українська', '');
    const clean = (): void => {
      expect(visible()).not.toMatch(/\p{Script=Cyrillic}/u);
      expect(visible()).not.toMatch(/\b(ui|building|sich|wind|about)\.[a-z]/);
    };
    // The settings page itself, then each tab; «More»: the menu and every page (UI-11).
    clean();
    for (const tab of ['Farm', 'Sich', 'More']) {
      fireEvent.click(screen.getByRole('tab', { name: tab }));
      clean();
    }
    for (const page of ['Tasks', 'Treasury', 'About']) {
      fireEvent.click(screen.getByRole('tab', { name: 'More' }));
      fireEvent.click(await menuEntry(page));
      await screen.findByRole('region', { name: page });
      clean();
    }
  });
});
