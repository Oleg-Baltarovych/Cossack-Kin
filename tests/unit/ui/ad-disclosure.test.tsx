// @vitest-environment jsdom
// The «▶» disclosure (plan M8-19; owner 2026-12-15 «Рядок у вікні»): the ad buttons keep their short words, and each
// window, page or block with them shows ONE quiet line «▶ — перегляд реклами, нагорода після неї» while any «▶» shows
// — none with «Без реклами» (its rewards come at once) and none without an ad. A ×2 previews what it grants: the
// calendar's «З ×2: 4 → 8 писанок» is what the ad then credits.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import type { AdResult, AdsService } from '../../../src/platform/ads.ts';
import { AdsContext } from '../../../src/ui/adsHost.ts';
import { CalendarPage, DailyWeekly } from '../../../src/ui/components/Daily.tsx';
import { Gift } from '../../../src/ui/components/ShopPage.tsx';
import { ReturnModal } from '../../../src/ui/components/ReturnModal.tsx';
import { RaidsBlock } from '../../../src/ui/components/Raids.tsx';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';

const LINE = '▶ — перегляд реклами, нагорода після неї';

function fakeAds({ ready = true, noAds = false }: { ready?: boolean; noAds?: boolean } = {}): AdsService {
  return {
    isReady: () => ready,
    showRewarded: vi.fn(() => Promise.resolve<AdResult>('rewarded')),
    rights: () => ({ noAds }),
    refreshConsent: () => undefined,
    privacyOptionsRequired: () => false,
    showPrivacyOptions: () => Promise.resolve(),
    subscribe: () => () => undefined,
  };
}

function mount(state: GameState, ads: AdsService, ui: ReactNode): GameStore {
  const store = createStore(state);
  render(
    <GameProvider store={store} now={() => store.getState().time.lastSeen}>
      <AdsContext value={ads}>{ui}</AdsContext>
    </GameProvider>,
  );
  return store;
}

const lines = (): readonly Element[] => screen.queryAllByText(LINE);
const daily = (): GameState => presetState('daily', 1, FROZEN_NOW);

afterEach(cleanup);

describe('one «▶» line per window, page or block (M8-19)', () => {
  it('calendar: the line with the «▶ ×2»; the preview is what the ad credits', async () => {
    const store = mount(daily(), fakeAds(), <CalendarPage />);
    const ad = await screen.findByRole('button', { name: /^×2: реклама/ });
    expect(lines()).toHaveLength(1);
    const preview = document.querySelector('[data-ad-preview]')?.textContent ?? '';
    const m = /^З ×2: (\d+) → (\d+)/u.exec(preview);
    expect(m, preview).not.toBeNull();
    const before = store.getState().currencies.pysanky;
    await act(async () => {
      fireEvent.click(ad);
      await Promise.resolve();
    });
    expect(store.getState().currencies.pysanky - before).toBe(Number(m?.[2]));
  });

  it('«Без реклами»: no line (the gold «Забрати ×2» is instant), the preview stays', async () => {
    mount(daily(), fakeAds({ ready: false, noAds: true }), <CalendarPage />);
    await screen.findByRole('button', { name: 'Забрати ×2' });
    expect(lines()).toHaveLength(0);
    expect(document.querySelector('[data-ad-preview]')).not.toBeNull();
  });

  it('no ad loaded: no «▶», no line', async () => {
    mount(daily(), fakeAds({ ready: false }), <CalendarPage />);
    await screen.findByRole('region', { name: 'Календар' });
    expect(lines()).toHaveLength(0);
  });

  it('«Щоденні» + «Тижневі»: one line for the page’s «▶»', async () => {
    mount(daily(), fakeAds(), <DailyWeekly />);
    await screen.findAllByRole('button', { name: /: реклама, / });
    expect(lines()).toHaveLength(1);
  });

  it('the return window: the line and «З ×2: …» under its buttons; with «Без реклами» only the preview', async () => {
    mount(presetState('return2', 1, FROZEN_NOW), fakeAds(), <ReturnModal />);
    await screen.findByRole('button', { name: /^×2: реклама/ });
    expect(await screen.findAllByText(LINE)).toHaveLength(1);
    expect(document.querySelector('[data-ad-preview]')?.textContent).toMatch(/^З ×2: \+.+ дук\./u);
    cleanup();
    mount(presetState('return2', 1, FROZEN_NOW), fakeAds({ ready: false, noAds: true }), <ReturnModal />);
    await screen.findByRole('button', { name: 'Забрати ×2' });
    expect(lines()).toHaveLength(0);
    expect(document.querySelector('[data-ad-preview]')).not.toBeNull();
  });

  it('the raid block and the shop’s gift: one line each', async () => {
    const raids = presetState('daily', 1, FROZEN_NOW);
    mount(raids, fakeAds(), <RaidsBlock />);
    const n = (await screen.findAllByRole('button', { name: /: реклама, / })).length;
    expect(n).toBeGreaterThan(0);
    expect(lines()).toHaveLength(1);
    cleanup();
    mount(daily(), fakeAds(), <Gift />);
    await screen.findByRole('button', { name: /^Відкрити: реклама, дарунок/ });
    expect(lines()).toHaveLength(1);
  });
});
