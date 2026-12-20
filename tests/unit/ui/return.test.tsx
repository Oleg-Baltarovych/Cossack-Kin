// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE } from '../../../src/content/economy.ts';
import { Big } from '../../../src/core/big.ts';
import { KHORTYTSIA } from '../../../src/content/villages/khortytsia.ts';
import { applyOffline } from '../../../src/core/offline.ts';
import { formatBig, NBSP } from '../../../src/i18n/index.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { ReturnModal } from '../../../src/ui/components/ReturnModal.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { withOwnLevels } from '../core/land1.ts';

const T0 = 1_763_400_000_000;
const HOUR = 3600_000;

function farm(lang: GameState['settings']['lang'] = 'uk', infantry = 0): GameState {
  // Seed 16: no rain in the 4 h after T0 (M6-07: rain lifts the field and the garden; the sums below are by hand).
  const s = createInitialState({ seed: 16, now: T0 });
  return {
    ...s,
    village: withOwnLevels(s.village, { field: 20, garden: 10 }),
    army: { infantry },
    settings: { ...s.settings, lang },
  };
}

function mount(state: GameState, now: number, onSich?: () => void) {
  const store = createStore(state);
  render(
    <GameProvider store={store} now={() => now}>
      <ReturnModal {...(onSich ? { onSich } : {})} />
    </GameProvider>,
  );
  return store;
}

afterEach(cleanup);

describe('ReturnModal (M1-18)', () => {
  it('shows nothing without a report', () => {
    mount(farm(), T0);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('2 hours away: the time with plurals, the ducats from the report; «Забрати» credits them and closes', () => {
    const back = applyOffline(farm(), T0 + 2 * HOUR + 5 * 60_000).state;
    const report = back.returnReport;
    if (!report) throw new Error('no report');
    const store = mount(back, T0 + 2 * HOUR + 5 * 60_000);
    const dialog = screen.getByRole('dialog', { name: 'З поверненням!' });
    expect(dialog.textContent).toContain(`Час відсутності: 2${NBSP}години 5${NBSP}хвилин`);
    expect(dialog.textContent).not.toContain('ліміт досягнуто');
    // 20 fields + 10 gardens (both at tier 10: ×2) for 7500 s (M2-27: 12/s + 48/s = 450 тис.): the window prints the
    // report's own number.
    const prodOf = (id: string): number => KHORTYTSIA.buildings.find((b) => b.id === id)?.baseProd ?? NaN;
    const rate = 20 * prodOf('field') * 2 + 10 * prodOf('garden') * 2;
    expect(report.ducats.toNumber()).toBeCloseTo(rate * 7500, 6);
    expect(dialog.textContent).toContain(`Дукати+${formatBig(report.ducats, 'uk', 'words')}`);
    expect(dialog.textContent).toContain('+450 тис.');
    const before = store.getState().currencies.ducats;
    fireEvent.click(screen.getByRole('button', { name: 'Забрати' }));
    expect(store.getState().currencies.ducats.eq(before.add(report.ducats))).toBe(true);
    expect(store.getState().returnReport).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Esc (and «Назад», the same stack — UI-04) is «Забрати»: credited once, the window closes', () => {
    const now = T0 + 2 * HOUR;
    const back = applyOffline(farm(), now).state;
    const report = back.returnReport;
    if (!report) throw new Error('no report');
    const store = mount(back, now);
    const before = store.getState().currencies.ducats;
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(store.getState().currencies.ducats.eq(before.add(report.ducats))).toBe(true);
    expect(store.getState().returnReport).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('over the limit: says only 8 hours were counted; glory shows when there is some', () => {
    const now = T0 + 11 * HOUR;
    const back = applyOffline(farm('uk', 1), now).state;
    mount(back, now);
    const text = screen.getByRole('dialog').textContent;
    expect(text).toContain(`Час відсутності: 11${NBSP}годин`);
    expect(text).toContain(`Зараховано: ${String(OFFLINE.capSec / 3600)}${NBSP}годин (ліміт досягнуто).`);
    expect(text).toContain('Слава');
  });

  it('a clock set back: earns nothing and says why', () => {
    const back = applyOffline(farm(), T0 - HOUR).state;
    mount(back, T0 - HOUR);
    const text = screen.getByRole('dialog').textContent;
    expect(text).toContain('Годинник пристрою перевели назад');
    expect(text).not.toContain('Дукати');
  });

  it('nothing built yet: says so instead of «+0»', () => {
    const empty = createInitialState({ seed: 9, now: T0 });
    mount(applyOffline(empty, T0 + HOUR).state, T0 + HOUR);
    expect(screen.getByRole('dialog').textContent).toContain('нічого не нажито');
  });

  it('English', () => {
    const now = T0 + HOUR;
    mount(applyOffline(farm('en'), now).state, now);
    const dialog = screen.getByRole('dialog', { name: 'Welcome back!' });
    expect(dialog.textContent).toContain(`Time away: 1${NBSP}hour`);
    expect(dialog.textContent).not.toMatch(/\p{Script=Cyrillic}/u);
    screen.getByRole('button', { name: 'Collect' });
  });

  it('the window takes the focus (no ring on its button until the keyboard moves there); Tab reaches «Забрати»', () => {
    mount(applyOffline(farm(), T0 + HOUR).state, T0 + HOUR);
    const dialog = screen.getByRole('dialog');
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Забрати' }));
  });
});

describe('ReturnModal: the raids line (M3-12, §0.1 П8)', () => {
  const MIN = 60_000;
  const roll = (region: 'porohy' | 'tavan' | 'samara', startedAt: number, tier: 'm30' | 'h4' = 'm30') => ({
    region,
    tier,
    startedAt,
    returnAt: startedAt + (tier === 'm30' ? 30 : 240) * MIN,
    success: true,
    rumor: false,
    hurries: 0 as const,
    loot: { ducats: Big.from(100), glory: Big.from(10), pysanky: 0, relic: null },
  });
  const withRaids = (slots: GameState['raids']['slots'], lang: GameState['settings']['lang'] = 'uk'): GameState => {
    const s = farm(lang, 30);
    return { ...s, raids: { ...s.raids, slots }, stats: { ...s.stats, raidsSent: 3 } };
  };

  it('what came back while away waits on «Січ»: the count with plurals and the regions; one still away says when', () => {
    const idle = { kind: 'idle' } as const;
    const s = withRaids([
      { kind: 'running', raid: roll('porohy', T0) },
      { kind: 'running', raid: roll('tavan', T0) },
      idle,
    ]);
    const now = T0 + HOUR;
    mount(applyOffline(s, now).state, now);
    expect(screen.getByRole('dialog').textContent).toContain(
      `Походи: 2${NBSP}повернулися (Пороги, Тавань) — скрині чекають на Січі`,
    );
    cleanup();
    const one = withRaids([
      { kind: 'running', raid: roll('samara', T0) },
      { kind: 'running', raid: roll('porohy', T0, 'h4') },
      idle,
    ]);
    mount(applyOffline(one, now).state, now);
    const text = screen.getByRole('dialog').textContent;
    expect(text).toContain(`Походи: 1${NBSP}повернувся (Самара) — скриня чекає на Січі`);
    expect(text).toMatch(new RegExp(`Ще в дорозі: 1${NBSP}загін\\. Повернуться о \\d\\d:\\d\\d`, 'u'));
  });

  it('no raid back or away: no line; English plurals', () => {
    mount(applyOffline(farm(), T0 + HOUR).state, T0 + HOUR);
    expect(screen.getByRole('dialog').textContent).not.toContain('Походи');
    cleanup();
    const s = withRaids(
      [{ kind: 'running', raid: roll('porohy', T0) }, { kind: 'running', raid: roll('samara', T0) }, { kind: 'idle' }],
      'en',
    );
    mount(applyOffline(s, T0 + HOUR).state, T0 + HOUR);
    expect(screen.getByRole('dialog').textContent).toContain(`Raids: 2${NBSP}came back (`);
    expect(screen.getByRole('dialog').textContent).toContain('the chests wait at the Sich');
  });
});

describe('ReturnModal: «Що далі» (UI-13, UX audit H6)', () => {
  const MIN = 60_000;
  const raid = (startedAt: number) => ({
    region: 'porohy' as const,
    tier: 'm30' as const,
    startedAt,
    returnAt: startedAt + 30 * MIN,
    success: true,
    rumor: false,
    hurries: 0 as const,
    loot: { ducats: Big.from(100), glory: Big.from(10), pysanky: 0, relic: null },
  });
  const idle = { kind: 'idle' } as const;
  const withSlots = (slots: GameState['raids']['slots']): GameState => {
    const s = farm('uk', 30);
    return { ...s, raids: { ...s.raids, slots }, stats: { ...s.stats, raidsSent: 1 } };
  };
  const hours = (sec: number): string => `${String(sec / 3600)}${NBSP}годин`;

  it('the offline limit as a plain fact, also when nothing was cut; no lead while no squad waits', () => {
    const onSich = vi.fn();
    mount(applyOffline(farm(), T0 + HOUR).state, T0 + HOUR, onSich);
    const next = screen.getByRole('heading', { name: 'Що далі' });
    expect(next.parentElement?.textContent).toContain(`Офлайн-ліміт: ${hours(OFFLINE.capSec)}`);
    expect(screen.queryByRole('button', { name: 'До Січі' })).toBeNull();
    // A squad still on the road: nothing to collect at the Sich yet.
    cleanup();
    mount(
      applyOffline(withSlots([{ kind: 'running', raid: raid(T0 + HOUR) }, idle, idle]), T0 + HOUR).state,
      T0 + HOUR,
      onSich,
    );
    expect(screen.queryByRole('button', { name: 'До Січі' })).toBeNull();
  });

  it('«До Січі» does two things: claims the return (the purse grows, the window closes), then leads to the Sich', () => {
    const onSich = vi.fn();
    const now = T0 + HOUR;
    const back = applyOffline(withSlots([{ kind: 'running', raid: raid(T0) }, idle, idle]), now).state;
    const report = back.returnReport;
    if (!report) throw new Error('no report');
    const store = mount(back, now, onSich);
    const lead = screen.getByRole('button', { name: 'До Січі' });
    expect(lead.className).not.toBe(screen.getByRole('button', { name: 'Забрати' }).className);
    const before = store.getState().currencies.ducats;
    fireEvent.click(lead);
    expect(store.getState().currencies.ducats.eq(before.add(report.ducats))).toBe(true);
    expect(store.getState().returnReport).toBeNull();
    expect(onSich).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a clock set back: no «Що далі» while nothing waits (nothing was counted)', () => {
    mount(applyOffline(farm(), T0 - HOUR).state, T0 - HOUR, vi.fn());
    expect(screen.queryByRole('heading', { name: 'Що далі' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'До Січі' })).toBeNull();
  });

  it('a clock set back with a squad back: the chest still waits — «Що далі» with «До Січі», no limit line', () => {
    const back = applyOffline(withSlots([{ kind: 'returned', raid: raid(T0 - 2 * HOUR) }, idle, idle]), T0 - HOUR);
    expect(back.state.returnReport?.reason).toBe('clockBack');
    mount(back.state, T0 - HOUR, vi.fn());
    screen.getByRole('heading', { name: 'Що далі' });
    screen.getByRole('button', { name: 'До Січі' });
    expect(screen.getByRole('dialog').textContent).not.toContain('Офлайн-ліміт');
  });

  it('«До Січі» is described by the raids line: readers hear where it leads (the chests waiting there)', () => {
    mount(
      applyOffline(withSlots([{ kind: 'running', raid: raid(T0) }, idle, idle]), T0 + HOUR).state,
      T0 + HOUR,
      vi.fn(),
    );
    const lead = screen.getByRole('button', { name: 'До Січі' });
    const said = (lead.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id));
    expect(said.map((el) => el?.textContent).join(' ')).toMatch(/чекає на Січі/u);
  });

  it('Esc (and «Назад») with «До Січі» shown only claims: it never leads', () => {
    const onSich = vi.fn();
    const now = T0 + HOUR;
    const store = mount(
      applyOffline(withSlots([{ kind: 'running', raid: raid(T0) }, idle, idle]), now).state,
      now,
      onSich,
    );
    screen.getByRole('button', { name: 'До Січі' });
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(store.getState().returnReport).toBeNull();
    expect(onSich).not.toHaveBeenCalled();
  });

  it('English', () => {
    const s = { ...withSlots([{ kind: 'running', raid: raid(T0) }, idle, idle]) };
    const en = { ...s, settings: { ...s.settings, lang: 'en' as const } };
    mount(applyOffline(en, T0 + HOUR).state, T0 + HOUR, vi.fn());
    screen.getByRole('heading', { name: 'What next' });
    screen.getByRole('button', { name: 'To the Sich' });
    expect(screen.getByRole('dialog').textContent).toContain('Offline limit:');
  });
});
