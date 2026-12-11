// @vitest-environment jsdom
// en is a lazy chunk. When its table cannot load, the player's choice is never given up: the state and the save keep
// `en`, the UI shows uk until the table arrives (a background retry at start, the next tap in Settings), and a tap's
// failure says so on screen. The chunk is mocked here so it can fail, hang or load on demand; fresh modules per test
// (the shared setup has already loaded en into the cached i18n module).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const chunk = {
  mode: 'ok' as 'ok' | 'fail' | 'gate',
  requests: 0,
  loads: 0,
  open: (): void => undefined,
};

/**
 * The en chunk, mocked for the next fresh registry: `fail` rejects (read at each load, so a retry can succeed),
 * `gate` hangs until `chunk.open()`.
 */
function mockEnChunk(): void {
  vi.doMock('../../../src/i18n/locales/en.json', async (importOriginal) => {
    chunk.requests += 1;
    if (chunk.mode === 'gate')
      await new Promise<void>((resolve) => {
        chunk.open = resolve;
      });
    const real = await importOriginal<{ default: unknown }>();
    return {
      get default() {
        chunk.loads += 1;
        if (chunk.mode === 'fail') throw new Error('chunk failed to load (test)');
        return real.default;
      },
    };
  });
}

const T0 = 1_763_400_000_000;

async function fresh() {
  vi.resetModules();
  mockEnChunk();
  const [i18n, stateMod, storeMod, panel, useGame] = await Promise.all([
    import('../../../src/i18n/index.ts'),
    import('../../../src/core/state.ts'),
    import('../../../src/core/store.ts'),
    import('../../../src/ui/components/Panel.tsx'),
    import('../../../src/ui/hooks/useGame.ts'),
  ]);
  return { i18n, ...stateMod, ...storeMod, ...panel, ...useGame };
}

beforeEach(() => {
  chunk.mode = 'ok';
  chunk.loads = 0;
  chunk.requests = 0;
});
afterEach(() => {
  cleanup();
  vi.doUnmock('../../../src/i18n/locales/en.json');
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('saved en whose table fails at start', () => {
  it('keeps en in the state and the save, shows uk, and switches to en when a background retry loads it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { createInitialState } = await fresh();
    const { encodeSave } = await import('../../../src/core/save/encode.ts');
    const saved = createInitialState({ seed: 3, now: T0 });
    const enGame = { ...saved, settings: { ...saved.settings, lang: 'en' as const } };
    localStorage.setItem('ck.save_a', encodeSave(enGame));
    const before = localStorage.getItem('ck.save_a');

    chunk.mode = 'fail';
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    const { initGame, LANG_RETRY_MS } = await import('../../../src/ui/game.ts');
    const { GameProvider } = await import('../../../src/ui/hooks/useGame.ts');
    const { Panel } = await import('../../../src/ui/components/Panel.tsx');
    const i18n = await import('../../../src/i18n/index.ts');
    const game = await initGame();
    if (game === null || 'kind' in game) throw new Error('the save did not load');

    expect(game.store.getState().settings.lang).toBe('en');
    expect(i18n.langLoaded('en')).toBe(false);
    expect(localStorage.getItem('ck.save_a')).toBe(before);
    render(
      <GameProvider store={game.store} now={game.now}>
        <Panel />
      </GameProvider>,
    );
    expect(screen.getByRole('tab', { name: 'Ще' })).toBeTruthy();
    // The next autosave (into the other slot) writes en, not the uk on screen.
    game.saver.save(game.store.getState());
    const { decodeSave } = await import('../../../src/core/save/decode.ts');
    await vi.waitFor(() => {
      expect(localStorage.getItem('ck.save_b')).not.toBeNull();
    });
    const langs = ['ck.save_a', 'ck.save_b'].map((key) => {
      const d = decodeSave(localStorage.getItem(key) ?? '', null);
      return d.ok ? d.state.settings.lang : null;
    });
    expect(langs).toEqual(['en', 'en']);

    chunk.mode = 'ok';
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LANG_RETRY_MS[0] ?? 0);
    });
    vi.useRealTimers();
    await vi.waitFor(() => {
      expect(i18n.langLoaded('en')).toBe(true);
    });
    expect(await screen.findByRole('tab', { name: 'More' })).toBeTruthy();
    expect(game.store.getState().settings.lang).toBe('en');
  });
});

describe('Settings language switch with a lazy en table', () => {
  /** «Ще» › «Налаштування» (lazy menu and page, UI-11), the switch on screen. */
  async function mount(m: Awaited<ReturnType<typeof fresh>>) {
    const store = m.createStore(m.createInitialState({ seed: 1, now: T0 }));
    render(
      <m.GameProvider store={store} now={() => T0}>
        <m.Panel />
      </m.GameProvider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Ще' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Налаштування' })); // no HUD here: the menu's entry
    await screen.findByRole('radio', { name: 'English' });
    return store;
  }

  it('applies en only once its table has loaded', async () => {
    const m = await fresh();
    const store = await mount(m);
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    // Not yet: the state (and every string) stays uk while the table loads.
    expect(store.getState().settings.lang).toBe('uk');
    expect(await screen.findByRole('tab', { name: 'More' })).toBeTruthy();
    expect(store.getState().settings.lang).toBe('en');
  });

  it('a failed load leaves the language as it is and says so; the next tap tries again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const m = await fresh();
    const store = await mount(m);
    chunk.mode = 'fail';
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(await screen.findByText('Мову не завантажено. Спробуйте ще раз.')).toBeTruthy();
    expect(store.getState().settings.lang).toBe('uk');

    chunk.mode = 'ok';
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    expect(await screen.findByRole('tab', { name: 'More' })).toBeTruthy();
    expect(store.getState().settings.lang).toBe('en');
    expect(chunk.loads).toBe(2);
    expect(screen.queryByText('The language did not load. Try again.')).toBeNull();
  });

  it('the last tap wins: uk tapped while en still loads stays uk', async () => {
    const m = await fresh();
    const store = await mount(m);
    chunk.mode = 'gate';
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    await vi.waitFor(() => {
      expect(chunk.requests).toBe(1);
    });
    fireEvent.click(screen.getByRole('radio', { name: 'Українська' }));
    await act(async () => {
      chunk.open();
      await vi.waitFor(() => {
        expect(m.i18n.langLoaded('en')).toBe(true);
      });
    });
    expect(store.getState().settings.lang).toBe('uk');
    expect(screen.getByRole('tab', { name: 'Ще' })).toBeTruthy();
  });
});
