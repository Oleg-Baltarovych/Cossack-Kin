// @vitest-environment jsdom
// M5-19 review: the view's chunk fails to load — «Закрити» (or Esc) on the failed board ends the view, the sheet is
// usable again and the played world comes back. The rest as land-view.test.tsx: the view of a land of the kin in the app (plan M5-19, SPEC §3.6, Q8): «Подивитися» on a land's row restarts the
// world over a read-only view of that land (its levels at the Bloom, no events) — the HUD and the sheet inert,
// «Повернутися» focused, the view world given to nothing that acts; Esc or «Повернутися» restart the current land's
// world and the focus goes back to «Подивитися»; a window that opens on its own (the return window) or a move to another
// land ends it. Nothing of the game changes. The render chunk is a stand-in that records what each world reads.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VillageId } from '../../../src/content/lands.ts';
import type { GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { mockAds } from '../../../src/platform/ads.ts';
import type { Saver } from '../../../src/platform/saves.ts';
import { App } from '../../../src/ui/App.tsx';
import { moved } from '../core/prestige-states.ts';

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
// The view's chunk is gone (an offline web build, a deploy replaced it): the board and the view world both fail.
vi.mock('../../../src/ui/components/LandView.tsx', () => Promise.reject(new Error('chunk gone')));
vi.stubGlobal('fetch', () => new Promise(() => undefined));
vi.spyOn(console, 'error').mockImplementation(() => undefined);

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

async function openView(): Promise<HTMLElement> {
  await waitFor(() => {
    expect(shown()?.land).toBe('velykyi-luh');
  });
  fireEvent.click(screen.getByRole('tab', { name: /Край/u }));
  const button = await screen.findByRole('button', { name: 'Подивитися на землю: Хортиця · Край 1' });
  button.focus();
  fireEvent.click(button);
  return button;
}

beforeEach(() => {
  worlds.length = 0;
});
afterEach(cleanup);

describe('the land view, its chunk failed (M5-19 review)', () => {
  for (const close of ['button', 'Escape'] as const)
    it(`${close === 'button' ? '«Закрити»' : 'Esc'} ends the view: the layer is live, the played world back`, async () => {
      const store = mount(moved(1));
      const opener = await openView();
      expect(viewing()).toBe(true);
      // The failed board (its loading line had a «Закрити» of its own before).
      await screen.findByText('Не вдалося завантажити');
      const exit = screen.getByRole('button', { name: 'Закрити' });
      if (close === 'button') fireEvent.click(exit);
      else fireEvent.keyDown(exit, { key: 'Escape' });
      expect(viewing()).toBe(false);
      expect(opener.closest('[inert]')).toBeNull();
      await waitFor(() => {
        expect(shown()?.game.getState()).toBe(store.getState());
      });
      await waitFor(() => {
        expect(screen.queryByRole('alert')).toBeNull();
      });
    });
});
