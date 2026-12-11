// @vitest-environment jsdom
// The return window's «До Січі» inside GameUi (UI-13 reviews): it claims, the sheet opens on «Січ» and the focus lands
// on its tab — never on the body or the inert layer; a story beat the absence fired still comes after the return
// window, over the sheet already on «Січ».
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Big } from '../../../src/core/big.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { withOwnLevels } from '../core/land1.ts';

const T0 = 1_763_400_000_000;
const HOUR = 3600_000;
const MIN = 60_000;

vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);

/** A played farm with squad 1 on a 30-min raid; `hired` leaves the messenger beat to fire at the return. */
function away(hired: boolean): GameState {
  const s = createInitialState({ seed: 3, now: T0 });
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(1e6) },
    village: withOwnLevels(s.village, { field: 30 }),
    army: { infantry: hired ? 3 : 0 },
    stats: { ...s.stats, hires: hired ? 3 : 0, raidsSent: 1 },
    story: { seen: hired ? ['khortytsia.shore'] : ['khortytsia.shore', 'khortytsia.messenger'] },
    raids: {
      ...s.raids,
      slots: [
        {
          kind: 'running',
          raid: {
            region: 'porohy',
            tier: 'm30',
            startedAt: T0,
            returnAt: T0 + 30 * MIN,
            success: true,
            rumor: false,
            hurries: 0,
            loot: { ducats: Big.from(100), glory: Big.from(10), pysanky: 0, relic: null },
          },
        },
        { kind: 'idle' },
        { kind: 'idle' },
      ],
    },
  };
}

function mount(state: GameState): GameStore {
  const store = createStore(state);
  render(
    <GameProvider store={store} now={() => T0 + 2 * HOUR}>
      <GameUi world={null} notice="none" />
    </GameProvider>,
  );
  act(() => {
    store.resume(T0 + 2 * HOUR);
  });
  return store;
}

afterEach(cleanup);

describe('«До Січі» in GameUi (UI-13)', () => {
  it('claims, opens the sheet on «Січ» and puts the focus on its tab (not the body, not an inert layer)', () => {
    const store = mount(away(false));
    const back = screen.getByRole('dialog', { name: 'З поверненням!' });
    fireEvent.click(within(back).getByRole('button', { name: 'До Січі' }));
    expect(store.getState().returnReport).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    const sich = screen.getByRole('tab', { name: 'Січ' });
    expect(sich.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(sich);
    expect(document.activeElement?.closest('[inert]')).toBeNull();
  });

  it('a beat the absence fired still comes after the return window; the sheet under it is already on «Січ»', () => {
    mount(away(true));
    const back = screen.getByRole('dialog', { name: 'З поверненням!' });
    fireEvent.click(within(back).getByRole('button', { name: 'До Січі' }));
    // The beat window opens on its own and holds the focus; the lead landed under it (the layer is inert).
    const beat = screen.getByRole('dialog', { name: 'Гонець з городка' });
    expect(document.activeElement).toBe(beat);
    const sich = screen.getByRole('tab', { name: 'Січ', hidden: true });
    expect(sich.getAttribute('aria-selected')).toBe('true');
    fireEvent.click(within(beat).getByRole('button', { name: 'Гаразд' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Січ' }).getAttribute('aria-selected')).toBe('true');
  });
});
