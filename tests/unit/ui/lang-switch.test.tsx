// @vitest-environment jsdom
// The language switch (Settings, «Ще») with en not yet loaded — its table is a lazy chunk: the game stays in uk until the
// table is here, then switches whole; never a frame of en state with uk or raw-key text. Fresh modules: the shared
// setup (tests/unit/setup/locales.ts) has already loaded en into the cached i18n module.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const T0 = 1_763_400_000_000;

afterEach(cleanup);

describe('Settings language switch with a lazy en table', () => {
  it('applies en only once its table has loaded', async () => {
    vi.resetModules();
    const { createInitialState } = await import('../../../src/core/state.ts');
    const { createStore } = await import('../../../src/core/store.ts');
    const { Panel } = await import('../../../src/ui/components/Panel.tsx');
    const { GameProvider } = await import('../../../src/ui/hooks/useGame.ts');
    const i18n = await import('../../../src/i18n/index.ts');
    expect(i18n.langLoaded('en')).toBe(false);

    const store = createStore(createInitialState({ seed: 1, now: T0 }));
    render(
      <GameProvider store={store} now={() => T0}>
        <Panel />
      </GameProvider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Ще' }));
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    // Not yet: the state (and every string) stays uk while the table loads.
    expect(store.getState().settings.lang).toBe('uk');
    expect(screen.getByRole('tab', { name: 'Ще' })).toBeTruthy();

    expect(await screen.findByRole('tab', { name: 'More' })).toBeTruthy();
    expect(store.getState().settings.lang).toBe('en');
    expect(i18n.langLoaded('en')).toBe(true);
  });
});
