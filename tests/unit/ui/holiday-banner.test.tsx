// @vitest-environment jsdom
// The holiday's banner (plan M6-15; SPEC §3.9, ADR 026): on the holiday's own local date, once a session, what it gives
// in content's numbers and how long it lasts; it gives way to a guest's chip, a new tier, a window and the raised sheet.
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../../../src/core/events.ts';
import type { GameState } from '../../../src/core/state.ts';
import type { GuestKind, GuestsNow } from '../../../src/render/guests.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
const KOLIADA = Date.UTC(2026, 11, 26, 12);
const POKROVA_EVE = Date.UTC(2026, 8, 30, 21, 59);
const EASTER = Date.UTC(2026, 3, 13, 12);

/** Of the session's own core: a `Big` of another copy of the module is not its number. */
const game = async (now: number, tz = 0): Promise<GameState> => {
  const { createInitialState } = await import('../../../src/core/state.ts');
  const s = createInitialState({ seed: 1, now });
  return { ...s, settings: { ...s.settings, tzOffsetMin: tz } };
};
const NOBODY: GuestsNow = { bird: null, visitor: null };

/** A new session: the banner's memory is the module's. */
beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function mount(from: GameState | Promise<GameState>) {
  const state = await from;
  const { Guests } = await import('../../../src/ui/components/Guests.tsx');
  const { GameProvider } = await import('../../../src/ui/hooks/useGame.ts');
  const { createStore } = await import('../../../src/core/store.ts');
  const clock = { t: state.time.lastSeen };
  const store = createStore(state);
  const taps = new Set<(g: GuestKind) => void>();
  const world = {
    guests: {
      now: () => NOBODY,
      at: () => null,
      onChange: () => () => undefined,
      onTap: (l: (g: GuestKind) => void) => {
        taps.add(l);
        return () => taps.delete(l);
      },
    },
  };
  const page = (over: { paused?: boolean; covered?: boolean } = {}) => (
    <GameProvider store={store} now={() => clock.t}>
      <Guests world={world} {...over} />
    </GameProvider>
  );
  let view = render(page());
  return {
    store,
    clock,
    cover: (over: Parameters<typeof page>[0]) => {
      view.rerender(page(over));
    },
    remount: () => {
      view.unmount();
      view = render(page());
    },
  };
}
const banner = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-guest-chip="holiday"]');
const later = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
};

describe('the holiday’s banner', () => {
  it('Koliada: its name, ×2 pysanky and where from, the time left; read out; closed, it does not come back', async () => {
    const g = await mount(game(KOLIADA));
    expect(banner()?.textContent).toContain('Коляда');
    expect(banner()?.textContent).toContain('Писанки від птахів, вістей і походів:\u00a0×2');
    expect(banner()?.textContent).toContain('Ще 11');
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Коляда. Писанки від птахів');
    const close = banner()?.querySelector('button');
    if (!close) throw new Error('no ×');
    expect(close.getAttribute('aria-label')).toBe('Закрити');
    fireEvent.click(close);
    expect(banner()).toBeNull();
    // Another world, the same session.
    g.remount();
    expect(banner()).toBeNull();
  });

  it('its world goes while it stands (the land view): the next one shows it again, until it is read', async () => {
    const g = await mount(game(KOLIADA));
    later(3000);
    g.remount();
    expect(banner()?.textContent).toContain('Коляда');
    later(9100);
    expect(banner()).toBeNull();
    g.remount();
    expect(banner()).toBeNull();
  });

  it('goes by itself once read, not while a window or the sheet is over it', async () => {
    const g = await mount(game(KOLIADA));
    later(4000);
    g.cover({ paused: true });
    later(60_000);
    expect(banner()).not.toBeNull();
    g.cover({ covered: true });
    later(60_000);
    expect(banner()?.dataset.covered).toBe('true');
    g.cover({});
    later(4900);
    expect(banner()).not.toBeNull();
    later(200);
    expect(banner()).toBeNull();
  });

  it('waits for a window to close before it comes', async () => {
    const state = await game(KOLIADA);
    const g = await mount({ ...state, time: { ...state.time, lastSeen: Date.UTC(2026, 11, 23, 12) } });
    expect(banner()).toBeNull();
    g.cover({ paused: true });
    g.clock.t = Date.UTC(2026, 11, 24, 1);
    act(() => {
      g.store.tick(g.clock.t);
    });
    expect(banner()).toBeNull();
    g.cover({});
    expect(banner()).not.toBeNull();
  });

  it('an open game: Pokrova begins at the player’s own midnight, and its banner goes with it', async () => {
    // Zone +2 h: the local 1 October starts at 22:00 UTC.
    const g = await mount(game(POKROVA_EVE, 120));
    expect(banner()).toBeNull();
    g.clock.t = POKROVA_EVE + 2 * MIN;
    act(() => {
      g.store.tick(g.clock.t);
    });
    expect(banner()?.textContent).toContain('Покрова');
    expect(banner()?.textContent).toContain('Слава: ×2');
    g.clock.t = POKROVA_EVE + 25 * HOUR;
    act(() => {
      g.store.tick(g.clock.t);
    });
    expect(banner()).toBeNull();
  });

  it('Easter: how many of its tasks the daily ones may hold', async () => {
    await mount(game(EASTER));
    expect(banner()?.textContent).toContain('Великдень');
    expect(banner()?.textContent).toMatch(/До щоденних завдань можуть додатися 3\sвеликодні/);
  });

  it('a new tier’s banner has the place: this one hides and its time stands still', async () => {
    const g = await mount(game(KOLIADA));
    const { TIER_CELEBRATION_MS } = await import('../../../src/content/juice.ts');
    const e: GameEvent = { type: 'TierReached', zone: 'farm', id: 'field', tier: 1 };
    act(() => {
      g.store.run((s) => ({ state: { ...s }, events: [e] }), g.clock.t);
    });
    expect(banner()?.dataset.covered).toBe('true');
    later(TIER_CELEBRATION_MS + 10);
    expect(banner()).not.toBeNull();
    expect(banner()?.dataset.covered).toBeUndefined();
  });

  it.each([
    ['koliada', KOLIADA],
    ['easter', EASTER],
    ['kupala', Date.UTC(2026, 5, 23, 22)],
    ['pokrova', Date.UTC(2026, 9, 1, 12)],
  ])('%s: its emblem from its own sheet, said to nobody; without the sheet the words stand alone', async (id, at) => {
    const { default: emblem } = await import('../../../assets-src/gen/holiday/emblem/index.ts');
    const { buildAtlases } = await import('../../../tools/lib/sprites/atlas.ts');
    const { loadSpritePalettes } = await import('../../../tools/lib/sprites/load.ts');
    const sheet = buildAtlases([emblem], loadSpritePalettes().forAtlas('holiday'))[0]?.json;
    const flush = (): Promise<void> =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
    const fetched = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(sheet) }));
    vi.stubGlobal('fetch', fetched);
    await mount(game(at));
    await flush();
    expect(fetched.mock.calls).toEqual([['/atlases/holiday.json']]);
    const shown = banner()?.querySelector<HTMLElement>('[data-emblem]');
    expect(shown?.dataset.emblem).toBe(id);
    expect(shown?.getAttribute('aria-hidden')).toBe('true');
    cleanup();
    vi.resetModules();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    await mount(game(at));
    await flush();
    await flush();
    expect(banner()?.textContent).not.toBe('');
    expect(banner()?.querySelector('[data-emblem], .emblem')).toBeNull();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('an ordinary day: nothing', async () => {
    await mount(game(Date.UTC(2026, 10, 17, 12)));
    expect(banner()).toBeNull();
  });
});
