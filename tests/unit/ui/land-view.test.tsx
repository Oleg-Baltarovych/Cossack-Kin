// @vitest-environment jsdom
// The view of a land of the kin in the app (plan M5-19, SPEC §3.6, Q8): «Подивитися» on a land's row restarts the
// world over a read-only view of that land (its levels at the Bloom, no events) — the HUD and the sheet inert,
// «Повернутися» focused, the view world given to nothing that acts; Esc or «Повернутися» restart the current land's
// world and the focus goes back to «Подивитися»; a window that opens on its own (the return window) or a move to another
// land ends it. Nothing of the game changes. The render chunk is a stand-in that records what each world reads.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VillageId } from '../../../src/content/lands.ts';
import { levelOf } from '../../../src/core/levels.ts';
import type { GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { mockAds } from '../../../src/platform/ads.ts';
import type { Saver } from '../../../src/platform/saves.ts';
import { NBSP } from '../../../src/i18n/index.ts';
import { App } from '../../../src/ui/App.tsx';
import { bloomed, HOUR, moved } from '../core/prestige-states.ts';

interface View {
  getState(): GameState;
  onEvent(l: unknown): () => void;
}
interface Started {
  readonly land: VillageId;
  readonly game: View;
  taps: number;
  destroyed: boolean;
}
const worlds: Started[] = [];

vi.mock('../../../src/render/index.ts', () => ({
  startWorld: (_host: HTMLElement, game: View) => {
    const w: Started = { land: game.getState().village.id, game, taps: 0, destroyed: false };
    worlds.push(w);
    const off = (): (() => void) => () => undefined;
    const noGuests = { bird: null, visitor: null };
    return Promise.resolve({
      land: w.land,
      destroy: () => {
        w.destroyed = true;
      },
      setLessMotion: () => undefined,
      onTap: () => {
        w.taps += 1;
        return () => undefined;
      },
      onZoneChange: off,
      zoom: () => 0,
      onZoom: () => () => undefined,
      focusZone: () => undefined,
      reveal: () => undefined,
      mark: () => undefined,
      buildingOnScreen: () => null,
      guests: { now: () => noGuests, onChange: off, onTap: off, at: () => null },
    });
  },
}));
vi.stubGlobal('fetch', () => new Promise(() => undefined));

const saver: Saver = {
  enabled: false,
  save: () => undefined,
  writeNow: () => Promise.resolve(false),
  erase: () => Promise.resolve(false),
  failures: () => 0,
};

function mount(state: GameState): GameStore {
  const store = createStore(state);
  render(
    <App
      game={{
        store,
        now: () => store.getState().time.lastSeen,
        live: false,
        ui: true,
        saver,
        purchases: () => Promise.reject(new Error('no purchases in this test')),
        play: false,
        notifications: null,
        notifies: false,
        notice: 'none',
        ads: mockAds('off', () => ({ noAds: false })),
      }}
    />,
  );
  return store;
}

/** The world on screen: the last one started and not destroyed. */
const shown = (): Started | undefined => worlds.filter((w) => !w.destroyed).at(-1);
const viewing = (): boolean => document.querySelector('[data-view]') !== null;

/** Opens «Край» and presses «Подивитися» on land 1's row; returns that button. */
async function openView(): Promise<HTMLElement> {
  await waitFor(() => {
    expect(shown()?.land).toBe('velykyi-luh');
  });
  fireEvent.click(screen.getByRole('tab', { name: /Край/u }));
  const button = await screen.findByRole('button', { name: 'Подивитися на землю: Хортиця · Край 1' });
  button.focus();
  fireEvent.click(button);
  await screen.findByRole('button', { name: 'Повернутися' });
  await waitFor(() => {
    expect(shown()?.land).toBe('khortytsia');
  });
  return button;
}

beforeEach(() => {
  worlds.length = 0;
});
afterEach(cleanup);

describe('the view of a land of the kin (M5-19)', () => {
  it('«Подивитися»: land 1’s world at its Bloom levels, read-only; the board, the focus, the inert HUD and sheet', async () => {
    const seed = 1;
    const store = mount(moved(seed));
    const before = store.getState();
    const opener = await openView();
    const view = shown();
    if (!view) throw new Error('a view world expected');
    // The world of the land left behind at its levels (prestige-states: `moved` = `bloomed` + the move).
    const bloom = bloomed(seed);
    const id = 'field';
    expect(levelOf(bloom.village, id)).toBeGreaterThan(0);
    expect(levelOf(view.game.getState().village, id)).toBe(levelOf(bloom.village, id));
    // The previous world (land 2) was torn down; the view world takes no taps (no economy) and hears no events.
    expect(worlds.filter((w) => w.land === 'velykyi-luh').every((w) => w.destroyed)).toBe(true);
    expect(view.taps).toBe(0);
    const back = screen.getByRole('button', { name: 'Повернутися' });
    expect(document.activeElement).toBe(back);
    const board = screen.getByRole('region', { name: 'Хортиця · Край 1' });
    // The one-letter «в» glued to its word (Testing Library folds the NBSP, so read the node).
    expect(within(board).getByText(/день Розквіту/u).textContent).toContain(`в${NBSP}день`);
    // Read on entry: the button names the land and the note (M5-19 review).
    expect(
      back
        .getAttribute('aria-describedby')
        ?.split(' ')
        .map((id) => document.getElementById(id)?.textContent),
    ).toEqual(['Хортиця · Край 1', expect.stringMatching(/^Земля роду/u)]);
    expect(viewing()).toBe(true);
    expect(opener.closest('[inert]')).not.toBeNull();
    expect(back.closest('[inert]')).toBeNull();
    expect(store.getState()).toBe(before);
  });

  it('«Повернутися»: the current land’s world again, the focus back on «Подивитися»', async () => {
    const store = mount(moved(2));
    const before = store.getState();
    const opener = await openView();
    fireEvent.click(screen.getByRole('button', { name: 'Повернутися' }));
    expect(viewing()).toBe(false);
    await waitFor(() => {
      expect(shown()?.land).toBe('velykyi-luh');
    });
    // A world is recorded here as it begins to start: it takes taps, and the view's is destroyed, only later.
    await waitFor(() => {
      expect(worlds.filter((w) => !w.destroyed)).toHaveLength(1);
      expect(shown()?.taps).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('button', { name: 'Повернутися' })).toBeNull();
    expect(opener.closest('[inert]')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(store.getState()).toBe(before);
  });

  it('Esc ends it like «Повернутися»', async () => {
    mount(moved(3));
    const opener = await openView();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Повернутися' }), { key: 'Escape' });
    expect(viewing()).toBe(false);
    expect(document.activeElement).toBe(opener);
    await waitFor(() => {
      expect(shown()?.land).toBe('velykyi-luh');
    });
  });

  it('a return with a report (its window opens on its own) ends the view; the window keeps the focus', async () => {
    const store = mount(moved(1));
    await openView();
    act(() => {
      store.resume(store.getState().time.lastSeen + 3 * HOUR);
    });
    expect(store.getState().returnReport).not.toBeNull();
    expect(viewing()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Повернутися' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'З поверненням!' }));
    await waitFor(() => {
      expect(shown()?.land).toBe('velykyi-luh');
    });
  });

  it('an import of another land ends it for good: importing the first land back shows no view (M5-19 review)', async () => {
    const store = mount(moved(2));
    const own = store.getState();
    await openView();
    act(() => {
      store.replace(bloomed(2));
    });
    act(() => {
      store.replace(own);
    });
    expect(viewing()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Повернутися' })).toBeNull();
    await waitFor(() => {
      expect(shown()?.game.getState()).toBe(store.getState());
    });
  });

  it('a same-land import without the viewed land ends the view; the played world comes back (M5-19 review)', async () => {
    const store = mount(moved(1));
    await openView();
    act(() => {
      store.replace({ ...store.getState(), completedVillages: [] });
    });
    await waitFor(() => {
      expect(viewing()).toBe(false);
    });
    expect(screen.queryByRole('button', { name: 'Повернутися' })).toBeNull();
    await waitFor(() => {
      expect(shown()?.game.getState()).toBe(store.getState());
    });
    await waitFor(() => {
      expect(worlds.filter((w) => !w.destroyed)).toHaveLength(1);
    });
  });

  it('a move to another land (an imported save) ends it', async () => {
    const store = mount(moved(2));
    await openView();
    act(() => {
      store.replace(bloomed(2));
    });
    expect(viewing()).toBe(false);
    expect(screen.queryByRole('button', { name: 'Повернутися' })).toBeNull();
    await waitFor(() => {
      expect(shown()?.land).toBe('khortytsia');
    });
    expect(shown()?.game.getState()).toBe(store.getState());
  });
});
