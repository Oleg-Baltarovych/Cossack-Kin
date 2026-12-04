// @vitest-environment jsdom
// The raid map's own chunk (M4-14 review): while it loads the slot says so, and if the import fails it says that —
// either way with «Закрити» and Esc, since the rest of the UI is inert under it; closing gives the focus back.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { Big } from '../../../src/core/big.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { preloadRaidUi } from '../../../src/ui/raidChunks.ts';

vi.mock('../../../src/ui/components/RaidMap.tsx', () => Promise.reject(new Error('chunk gone')));
vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);
vi.spyOn(console, 'error').mockImplementation(() => undefined);

afterEach(cleanup);
// The «Походи» block and the chest are lazy chunks GameUi preloads once the world is ready (M5-02): here before any test.
beforeAll(preloadRaidUi);

const T0 = 1_763_400_000_000;

function game(): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(1e6) },
    army: { infantry: 120 },
    story: { seen: [...STORY_BEAT_IDS] },
  };
}

describe('the lazy raid map (M4-14 review)', () => {
  it('loading, then a failed import: «Закрити» and Esc close it, the focus comes back to the squad', async () => {
    const store = createStore(game());
    render(
      <GameProvider store={store} now={() => store.getState().time.lastSeen}>
        <GameUi world={null} notice="none" />
      </GameProvider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: /^Січ/ }));
    const open = (): HTMLElement => {
      const b = screen.getByRole('button', { name: 'Загін 1: обрати похід' });
      b.focus();
      fireEvent.click(b);
      return b;
    };
    let opener = open();
    expect(screen.getByText('Завантаження…')).toBeTruthy();
    expect(document.querySelector('[inert]')).not.toBeNull();
    const alert = await screen.findByRole('alert');
    fireEvent.click(within(alert).getByRole('button', { name: 'Закрити' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.querySelector('[inert]')).toBeNull();
    expect(document.activeElement).toBe(opener);
    opener = open();
    await screen.findByRole('alert');
    await act(async () => {
      fireEvent.keyDown(window, { key: 'Escape' });
      await Promise.resolve();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('tabpanel').hidden).toBe(false);
    expect(document.activeElement).toBe(opener);
  });
});
