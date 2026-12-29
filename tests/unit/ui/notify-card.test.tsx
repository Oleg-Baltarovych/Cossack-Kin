// @vitest-environment jsdom
// The player's consent to notifications (ADR 027, M6-12; SPEC §3.9): the game's own question once, after the player
// took the first raid's loot (his own press, M6-19) and after every other window; only «Так» asks the system; a refusal is a no; the web has no word of it. The
// Settings switch shows what will really come and says where a refusing phone allows it.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NOTIFY } from '../../../src/content/meta-time.ts';
import { Big } from '../../../src/core/big.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { applyRaids } from '../../../src/core/systems/raids-actions.ts';
import type { RaidRoll } from '../../../src/core/systems/raids.ts';
import { mockNotifications, type NotificationService } from '../../../src/platform/notifications.ts';
import { DEFAULT_PREFS } from '../../../src/platform/prefs.ts';
import { createSaver } from '../../../src/platform/saves.ts';
import { memoryStorage } from '../../../src/platform/storage.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { SettingsPage } from '../../../src/ui/components/SettingsPage.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { appPrefs } from '../../../src/ui/prefs.ts';
import { preloadRaidUi } from '../../../src/ui/raidChunks.ts';
import { TransferHostContext, type TransferHost } from '../../../src/ui/transferHost.ts';
import { LAND1_BEAT_IDS } from '../core/land1.ts';

const T0 = 1_763_400_000_000;
vi.stubGlobal('fetch', () => new Promise(() => undefined));

const fresh = (): GameState => createInitialState({ seed: 5, now: T0 });
/** One raid sent, back and claimed. */
const raided = (): GameState => {
  const s = fresh();
  return { ...s, stats: { ...s.stats, raidsSent: 1, raidsDone: 1 } };
};

/** The mock with its requests counted. */
function phone(mode: 'ask' | 'denied') {
  const service = mockNotifications(mode);
  const asked = vi.fn(() => service.requestPermission());
  return { service: { ...service, requestPermission: asked } satisfies NotificationService, asked };
}

type Service = NotificationService | Promise<NotificationService> | null;
const host = (notify: Service): TransferHost => ({
  saver: createSaver(memoryStorage(), null),
  notice: 'none',
  notify: notify ? Promise.resolve(notify).then((service) => ({ service })) : null,
});

function mountGame(state: GameState, notify: Service, notice: 'none' | 'restored' = 'none') {
  const store = createStore(state);
  render(
    <GameProvider store={store} now={() => T0}>
      <TransferHostContext value={host(notify)}>
        <GameUi world={null} notice={notice} />
      </TransferHostContext>
    </GameProvider>,
  );
  return store;
}

const card = () => screen.queryByRole('dialog', { name: 'Сповіщати?' });

beforeAll(preloadRaidUi);
beforeEach(() => {
  act(() => {
    appPrefs().set({ ...DEFAULT_PREFS });
  });
});
afterEach(cleanup);

describe('«Сповіщати?»', () => {
  it('waits for the first raid’s loot to be claimed; then it asks, says the limits, and takes the focus itself', () => {
    const store = mountGame(fresh(), phone('ask').service);
    expect(card()).toBeNull();
    act(() => {
      store.replace(raided());
    });
    expect(card()).toBe(document.activeElement);
    expect(card()?.textContent).toContain(`Не більше ${String(NOTIFY.perDay)} на день`);
    expect(card()?.textContent).toContain(`${String(NOTIFY.quietStart)}:00 до ${String(NOTIFY.quietEnd)}:00`);
  });

  it('a squad only back asks nothing (no window under a tapping finger); «Забрати», its chest, then the card', async () => {
    const s = fresh();
    const [, ...rest] = s.raids.slots;
    const raid: RaidRoll = {
      region: 'porohy',
      tier: 'm30',
      startedAt: T0 - 1_800_000,
      returnAt: T0,
      success: true,
      rumor: false,
      hurries: 0,
      loot: { ducats: Big.from(10), glory: Big.from(1), pysanky: 0, relic: null },
    };
    const store = mountGame(
      {
        ...s,
        army: { infantry: 60 },
        story: { seen: LAND1_BEAT_IDS },
        stats: { ...s.stats, raidsSent: 1 },
        raids: { ...s.raids, slots: [{ kind: 'returned', raid }, ...rest] },
      },
      phone('ask').service,
    );
    expect(card()).toBeNull();
    act(() => {
      store.run((x) => applyRaids(x, { type: 'claimRaid', slot: 0 }, T0), T0);
    });
    expect(store.getState().stats.raidsDone).toBe(1);
    const chest = await screen.findByRole('dialog', { name: /^Здобич/u });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(within(chest).getByRole('button', { name: 'Забрати' }));
    // The first press may only finish the chest's show; the second closes it.
    if (chest.isConnected) fireEvent.click(within(chest).getByRole('button', { name: 'Забрати' }));
    expect(card()).toBe(screen.getByRole('dialog'));
  });

  it('«Так» asks the system and switches them on; the card never comes back', async () => {
    const { service, asked } = phone('ask');
    const store = mountGame(raided(), service);
    expect(asked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Так' }));
    await waitFor(() => {
      expect(card()).toBeNull();
    });
    expect(asked).toHaveBeenCalledOnce();
    expect(appPrefs().get().notify).toBe('on');
    act(() => {
      store.replace({ ...raided() });
    });
    expect(card()).toBeNull();
  });

  it('«Так», then a refusal of the system → off', async () => {
    mountGame(raided(), phone('denied').service);
    fireEvent.click(screen.getByRole('button', { name: 'Так' }));
    await waitFor(() => {
      expect(card()).toBeNull();
    });
    expect(appPrefs().get().notify).toBe('off');
  });

  it.each([
    ['«Ні»', () => fireEvent.click(screen.getByRole('button', { name: 'Ні' }))],
    ['Esc', () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })],
  ])('%s → off, the system is never asked', (_, press) => {
    const { service, asked } = phone('ask');
    mountGame(raided(), service);
    press();
    expect(card()).toBeNull();
    expect(appPrefs().get().notify).toBe('off');
    expect(asked).not.toHaveBeenCalled();
  });

  it('a service that did not load: the card closes and nothing is decided', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const lost = Promise.reject<NotificationService>(new Error('no chunk'));
    mountGame(raided(), lost);
    fireEvent.click(screen.getByRole('button', { name: 'Так' }));
    await waitFor(() => {
      expect(card()).toBeNull();
    });
    expect(appPrefs().get().notify).toBe('unset');
    warn.mockRestore();
  });

  it('comes after the other windows, one at a time', () => {
    mountGame(raided(), phone('ask').service, 'restored');
    expect(card()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Зрозуміло' }));
    expect(card()).not.toBeNull();
  });

  it('stays when a beat comes due under it; the beat follows the answer', () => {
    const store = mountGame(raided(), phone('ask').service);
    const first = card();
    act(() => {
      store.tick(T0 + 1000);
    });
    // A new game's first tick brings «Берег Дніпра».
    expect(store.getState().story.seen).not.toEqual(raided().story.seen);
    expect(card()).toBe(first);
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Ні' }));
    expect(card()).toBeNull();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('never without notifications here (the web), nor once answered', () => {
    mountGame(raided(), null);
    expect(card()).toBeNull();
    cleanup();
    act(() => {
      appPrefs().set({ notify: 'off' });
    });
    mountGame(raided(), phone('ask').service);
    expect(card()).toBeNull();
  });
});

describe('the Settings switch', () => {
  const DENIED = /Телефон не дозволяє грі сповіщення/;
  const mount = (notify: Service) =>
    render(
      <GameProvider store={createStore(fresh())} now={() => T0}>
        <TransferHostContext value={host(notify)}>
          <SettingsPage />
        </TransferHostContext>
      </GameProvider>,
    );
  const toggle = () => screen.getByRole('switch', { name: 'Сповіщення' });

  it('is not on a page that cannot notify (the web)', () => {
    mount(null);
    expect(screen.queryByRole('switch', { name: 'Сповіщення' })).toBeNull();
  });

  it('on: asks the system; off: at once, without it', async () => {
    const { service, asked } = phone('ask');
    mount(service);
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle());
    await waitFor(() => {
      expect(toggle().getAttribute('aria-checked')).toBe('true');
    });
    expect(appPrefs().get().notify).toBe('on');
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    expect(appPrefs().get().notify).toBe('off');
    expect(asked).toHaveBeenCalledOnce();
    expect(screen.queryByText(DENIED)).toBeNull();
  });

  it('a phone that refuses: off whatever the pref says, and the line where to allow it', async () => {
    act(() => {
      appPrefs().set({ notify: 'on' });
    });
    mount(phone('denied').service);
    expect((await screen.findByText(DENIED)).getAttribute('role')).toBe('status');
    expect(toggle().getAttribute('aria-checked')).toBe('false');
    fireEvent.click(toggle());
    await waitFor(() => {
      expect(appPrefs().get().notify).toBe('off');
    });
    expect(toggle().getAttribute('aria-checked')).toBe('false');
  });

  it('back from the phone’s settings with a yes: the line goes', async () => {
    let answer: 'denied' | 'granted' = 'denied';
    mount({ ...mockNotifications('denied'), permission: () => Promise.resolve(answer) });
    await screen.findByText(DENIED);
    answer = 'granted';
    fireEvent(document, new Event('visibilitychange'));
    await waitFor(() => {
      expect(screen.queryByText(DENIED)).toBeNull();
    });
  });
});
