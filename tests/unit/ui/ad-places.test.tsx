// @vitest-environment jsdom
// Rewarded placements in the UI (plan M8-08 AC; SPEC §4.3, §4.5; ADR 021): every state a placement shows — ready,
// capped, cooldown (with its countdown), locked (nothing), «Без реклами» (instant, no «▶»), the SDK failing («Реклама
// недоступна») and dismissed (nothing) — and the rules around them: the reward only after `rewarded`, one show at a
// time, no watched-ad offer on the game's first day, and «Забрати ×2» in the return window's claim's place. M7-11: the
// sound hushes around a shown ad (an event the audio chunk hears — never a load of it), not around «Без реклами».
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GameState } from '../../../src/core/state.ts';
import { CALENDAR } from '../../../src/content/monetization.ts';
import { calendarDay } from '../../../src/core/systems/daily.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { applyAds } from '../../../src/core/systems/ads.ts';
import { NBSP } from '../../../src/i18n/index.ts';
import type { AdResult, AdsService } from '../../../src/platform/ads.ts';
import { AdsContext } from '../../../src/ui/adsHost.ts';
import { AdPlaces } from '../../../src/ui/components/AdButton.tsx';
import { CalendarPage } from '../../../src/ui/components/Daily.tsx';
import { ShopPage } from '../../../src/ui/components/ShopPage.tsx';
import { ReturnModal } from '../../../src/ui/components/ReturnModal.tsx';
import { RaidsBlock } from '../../../src/ui/components/Raids.tsx';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { AD_HUSH } from '../../../src/ui/adPlace.ts';
import { AD_HUSH_EVENT } from '../../../src/audio/config.ts';

/** The audio chunk's entry, counted if anything imports it (the hush must never load it — M7-11). */
const audioLoaded = vi.hoisted(() => ({ count: 0 }));
vi.mock('../../../src/audio/audio.ts', () => {
  audioLoaded.count += 1;
  return { startAudio: () => undefined };
});

const MIN = 60_000;

interface Fake extends AdsService {
  readonly show: ReturnType<typeof vi.fn<(p: string) => Promise<AdResult>>>;
}

/** A scripted ads service: `ready` loaded, `noAds` owned, every show resolves `result` (or waits for `hold`). */
function fakeAds({
  ready = true,
  noAds = false,
  result = 'rewarded',
  hold,
}: {
  ready?: boolean;
  noAds?: boolean;
  result?: AdResult;
  hold?: Promise<AdResult>;
} = {}): Fake {
  const show = vi.fn(() => hold ?? Promise.resolve(result));
  return {
    show,
    isReady: () => ready,
    showRewarded: show,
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
    <GameProvider store={store} now={() => state.time.lastSeen}>
      <AdsContext value={ads}>{ui}</AdsContext>
    </GameProvider>,
  );
  return store;
}

const daily = (): GameState => presetState('daily', 1, FROZEN_NOW);
const doubleButton = () => screen.findByRole('button', { name: '×2: реклама, подвоїти нагороду дня' });

afterEach(cleanup);

describe('a placement’s states (M8-08)', () => {
  it('ready: «▶ ×2» beside the gold «Забрати»; the reward comes only after `rewarded`', async () => {
    let finish: (r: AdResult) => void = () => undefined;
    const ads = fakeAds({ hold: new Promise((r) => (finish = r)) });
    const store = mount(daily(), ads, <CalendarPage />);
    const button = await doubleButton();
    expect(button.textContent).toBe('▶ ×2');
    expect(screen.getByRole('button', { name: /^Забрати нагороду дня/ })).toBeTruthy();
    const before = store.getState().currencies.pysanky;
    fireEvent.click(button);
    expect(ads.show).toHaveBeenCalledWith('calendarDouble');
    expect(store.getState().currencies.pysanky).toBe(before); // nothing while the ad shows
    await act(async () => {
      finish('rewarded');
      await Promise.resolve();
    });
    // Today's step claimed and doubled.
    expect(store.getState().currencies.pysanky).toBe(before + 2 * CALENDAR.pysanky[0]);
    expect(store.getState().stats.adsRewarded).toBe(1);
  });

  it('one show at a time: another placement’s «▶» is off and shows nothing while an ad shows', async () => {
    let finish: (r: AdResult) => void = () => undefined;
    const ads = fakeAds({ hold: new Promise((r) => (finish = r)) });
    mount(
      daily(),
      ads,
      <>
        <CalendarPage />
        <ShopPage />
      </>,
    );
    const button = await doubleButton();
    const gift = document.querySelector<HTMLButtonElement>('button[data-ad="gift"]');
    expect(gift?.disabled).toBe(false);
    fireEvent.click(button);
    // Another placement's «▶» while the first ad shows: off, and pressing it shows nothing (the flag is module-wide —
    // a per-placement guard would let the gift's ad start over the calendar's).
    await waitFor(() => {
      expect(gift?.disabled).toBe(true);
    });
    if (gift) fireEvent.click(gift);
    fireEvent.click(button);
    expect(ads.show).toHaveBeenCalledTimes(1);
    expect(ads.show).toHaveBeenCalledWith('calendarDouble');
    expect(button.getAttribute('aria-busy')).toBe('true');
    // Closed without a reward: the buttons come back (the show's flag is module-wide).
    await act(async () => {
      finish('dismissed');
      await Promise.resolve();
    });
    expect(button.hasAttribute('disabled')).toBe(false);
  });

  it('capped: the button stays off with «Ліміт вичерпано» beside it (not by colour alone)', async () => {
    const s = daily();
    const capped = { ...s, ads: { ...s.ads, day: s.quests.daily.day, counts: { fair: 8 } } };
    mount(capped, fakeAds(), <AdPlaces place="fair" />);
    const button = await screen.findByRole('button', { name: /^\+.+: реклама, ярмарковий день/u });
    expect(button.hasAttribute('disabled')).toBe(true);
    const note = document.getElementById(button.getAttribute('aria-describedby') ?? '');
    expect(note?.textContent).toBe('Ліміт вичерпано');
  });

  it('cooldown: «Дарунок» counts down («Ще 1 година 50 хвилин до наступної») to the end of its 2 h, off meanwhile', async () => {
    const s0 = daily();
    const at = s0.time.lastSeen;
    const s = applyAds(s0, { type: 'adReward', placement: 'gift', proof: 'rewarded' }, at, { noAds: false }).state;
    // Ten minutes later on the store's clock.
    const store = mount({ ...s, time: { ...s.time, lastSeen: at + 10 * MIN } }, fakeAds(), <ShopPage />);
    const button = await screen.findByRole('button', { name: /^Відкрити: реклама, дарунок/ });
    expect(button.hasAttribute('disabled')).toBe(true);
    const note = () => document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(note()).toBe(`Ще 1${NBSP}година 50${NBSP}хвилин до наступної`);
    // The store's clock moves the countdown.
    act(() => {
      store.replace({ ...store.getState(), time: { ...store.getState().time, lastSeen: at + 2 * 60 * MIN - 30_000 } });
    });
    expect(note()).toBe(`Ще 30${NBSP}секунд до наступної`);
  });

  it('locked: nothing to act on, no button (a squad on the road has no ×2, one back has no «Швидше»)', async () => {
    mount(daily(), fakeAds(), <RaidsBlock />);
    const cards = await screen.findAllByRole('listitem');
    const back = cards.find((c) => c.getAttribute('data-slot') === 'returned');
    const road = cards.find((c) => c.getAttribute('data-slot') === 'running');
    expect(back && within(back).queryByRole('button', { name: /Швидше|скоротити/ })).toBeNull();
    expect(road && within(road).queryByRole('button', { name: /подвоїти/ })).toBeNull();
    expect(road && within(road).getByRole('button', { name: /скоротити решту дороги загону 2/ })).toBeTruthy();
  });

  it('«Без реклами»: one gold «Забрати ×2», no «▶», no ad shown — the grant at once', async () => {
    const ads = fakeAds({ ready: false, noAds: true });
    const store = mount(daily(), ads, <CalendarPage />);
    const button = await screen.findByRole('button', { name: 'Забрати ×2' });
    expect(button.textContent).toBe('Забрати ×2');
    expect(screen.queryByRole('button', { name: /^Забрати нагороду дня/ })).toBeNull();
    expect(screen.queryByText(/▶/)).toBeNull();
    const before = store.getState().currencies.pysanky;
    fireEvent.click(button);
    expect(ads.show).not.toHaveBeenCalled();
    expect(store.getState().currencies.pysanky).toBe(before + 2 * CALENDAR.pysanky[0]);
  });

  it('SDK failed: no reward, «Реклама недоступна, спробуй пізніше» read out', async () => {
    const ads = fakeAds({ result: 'failed' });
    const store = mount(daily(), ads, <CalendarPage />);
    const before = store.getState();
    const button = await doubleButton();
    // The live region is there before the failure (an inserted region is not announced); only its words change.
    const regions = screen.getAllByRole('status');
    fireEvent.click(button);
    const said = await waitFor(() => {
      const r = screen.getAllByRole('status').find((e) => e.textContent === 'Реклама недоступна, спробуй пізніше');
      expect(r).toBeDefined();
      return r;
    });
    expect(regions).toContain(said);
    // Seen too: the line under the button names the cause.
    expect(screen.getAllByText('Реклама недоступна, спробуй пізніше')).toHaveLength(2);
    expect(store.getState().currencies.pysanky).toBe(before.currencies.pysanky);
    expect(store.getState().ads).toEqual(before.ads);
  });

  it('dismissed: no reward and no message', async () => {
    const ads = fakeAds({ result: 'dismissed' });
    const store = mount(daily(), ads, <CalendarPage />);
    const before = store.getState().currencies.pysanky;
    const button = await doubleButton();
    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });
    expect(ads.show).toHaveBeenCalledTimes(1);
    expect(store.getState().currencies.pysanky).toBe(before);
    expect(screen.queryByText('Реклама недоступна, спробуй пізніше')).toBeNull();
    expect(button.hasAttribute('disabled')).toBe(false);
  });

  it('no ad loaded (web production) or the game’s first day (§4.5): no «▶» anywhere', async () => {
    mount(daily(), fakeAds({ ready: false }), <CalendarPage />);
    await screen.findByRole('region', { name: 'Календар' });
    expect(screen.queryByText(/▶/)).toBeNull();
    cleanup();
    const day1 = presetState('raids', 1, FROZEN_NOW);
    mount(day1, fakeAds(), <RaidsBlock />);
    await screen.findAllByRole('listitem');
    expect(screen.queryByText(/▶/)).toBeNull();
  });
});

describe('the return window’s «▶ ×2» (M8-08)', () => {
  const back = (): GameState => presetState('return2', 1, FROZEN_NOW);

  it('ready: «▶ ×2» after the lazy chunk, «Забрати» stays the gold claim', async () => {
    mount(back(), fakeAds(), <ReturnModal />);
    expect(await screen.findByRole('button', { name: '×2: реклама, подвоїти дохід за час відсутності' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Забрати' })).toBeTruthy();
  });

  it('«Без реклами»: «Забрати ×2» takes the claim’s place; it credits the report twice over', async () => {
    const store = mount(back(), fakeAds({ ready: false, noAds: true }), <ReturnModal />);
    const double = await screen.findByRole('button', { name: 'Забрати ×2' });
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Забрати' })).toBeNull();
    });
    const report = store.getState().returnReport;
    const ducats = store.getState().currencies.ducats;
    fireEvent.click(double);
    expect(store.getState().returnReport).toBeNull();
    expect(report && store.getState().currencies.ducats.sub(ducats).gt(report.ducats)).toBe(true);
  });

  it('a fresh game’s first day has none: just «Забрати»', async () => {
    const away = presetState('away', 3, FROZEN_NOW);
    expect(calendarDay(away)[1]).toBe(false); // still the game's first day
    mount(away, fakeAds(), <ReturnModal />);
    await screen.findByRole('button', { name: 'Забрати' });
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByText(/▶/)).toBeNull();
  });

  it('a calendar claim shows its pysanky: «+N» beside the counter, which hops (no coins fly for pysanky)', async () => {
    const store = mount(daily(), fakeAds({ ready: false }), <CalendarPage />);
    const before = store.getState().currencies.pysanky;
    expect(document.querySelector('[data-gain]')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: /^Забрати нагороду дня/u }));
    const got = store.getState().currencies.pysanky - before;
    expect(got).toBeGreaterThan(0);
    expect(document.querySelector('[data-gain]')?.textContent).toBe(`+${String(got)}`);
    expect(document.querySelector('[data-pysanky] [data-hop]')).not.toBeNull();
  });
});

describe('the ad hush (M7-11, SPEC §7.4)', () => {
  /** What the audio chunk hears: every hush event on `document`, its `detail` (on/off) in order. */
  function listen(): { readonly heard: boolean[]; readonly stop: () => void } {
    const heard: boolean[] = [];
    const on = (e: Event): void => {
      heard.push(e instanceof CustomEvent && e.detail === true);
    };
    document.addEventListener(AD_HUSH_EVENT, on);
    return {
      heard,
      stop: () => {
        document.removeEventListener(AD_HUSH_EVENT, on);
      },
    };
  }

  it('the UI’s event name is the one the audio chunk listens for', () => {
    expect(AD_HUSH_EVENT).toMatch(/^ck:/);
    expect(AD_HUSH).toBe(AD_HUSH_EVENT);
  });

  it.each(['rewarded', 'dismissed', 'failed'] as const)(
    'hush on before the ad shows, off once it ends `%s`',
    async (result) => {
      const { heard, stop } = listen();
      let finish: (r: AdResult) => void = () => undefined;
      const ads = fakeAds({ hold: new Promise((r) => (finish = r)) });
      let atShow: boolean[] = [];
      ads.show.mockImplementation(() => {
        atShow = [...heard];
        return new Promise((r) => (finish = r));
      });
      mount(daily(), ads, <CalendarPage />);
      fireEvent.click(await doubleButton());
      expect(atShow).toEqual([true]); // Silent before the ad's own sound.
      expect(heard).toEqual([true]); // Held through the show.
      await act(async () => {
        finish(result);
        await Promise.resolve();
      });
      expect(heard).toEqual([true, false]);
      stop();
    },
  );

  it('an SDK that throws or rejects: the hush still ends, and «Реклама недоступна» shows', async () => {
    for (const how of ['throw', 'reject'] as const) {
      const { heard, stop } = listen();
      const ads = fakeAds();
      ads.show.mockImplementation(() => {
        if (how === 'throw') throw new Error('sdk');
        return Promise.reject(new Error('sdk'));
      });
      mount(daily(), ads, <CalendarPage />);
      const button = await doubleButton();
      await act(async () => {
        fireEvent.click(button);
        await Promise.resolve();
      });
      expect(heard, how).toEqual([true, false]);
      expect(screen.getAllByText('Реклама недоступна, спробуй пізніше').length, how).toBeGreaterThan(0);
      expect(button.hasAttribute('disabled'), how).toBe(false); // Not stuck «showing».
      stop();
      cleanup();
    }
  });

  it('«Без реклами» (ADR 010): granted at once, no ad, no hush', async () => {
    const { heard, stop } = listen();
    const ads = fakeAds({ ready: false, noAds: true });
    const store = mount(daily(), ads, <CalendarPage />);
    const before = store.getState().currencies.pysanky;
    fireEvent.click(await screen.findByRole('button', { name: 'Забрати ×2' }));
    expect(store.getState().currencies.pysanky).toBeGreaterThan(before);
    expect(heard).toEqual([]);
    stop();
  });

  it('audio not started: the ad hushes and comes back without loading the audio chunk', async () => {
    const { heard, stop } = listen();
    const ads = fakeAds({ result: 'rewarded' });
    mount(daily(), ads, <CalendarPage />);
    await act(async () => {
      fireEvent.click(await doubleButton());
      await Promise.resolve();
    });
    expect(heard).toEqual([true, false]);
    expect(audioLoaded.count).toBe(0);
    stop();
  });
});
