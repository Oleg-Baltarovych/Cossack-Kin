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
import { CULTURE_NODES } from '../../../src/content/culture.ts';
import { FAIR_INCOME_MULT } from '../../../src/content/economy.ts';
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
import { AD_HUSH, AD_HUSH_ATTR as AD_HUSH_ATTR_UI, AD_SHOW_LIMIT_MS, usePlace } from '../../../src/ui/adPlace.ts';
import { STORK } from '../../../src/content/meta.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import { advance } from '../../../src/core/advance.ts';
import type { GameEvent } from '../../../src/core/events.ts';
import { hashUnit } from '../../../src/core/rng.ts';
import { storkFlight, storkSlot } from '../../../src/core/systems/stork.ts';
import { AD_HUSH_ATTR, AD_HUSH_EVENT } from '../../../src/audio/config.ts';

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

  it('the fair row names the × this player gets and who raises it (M6-10); ×2 and no such line without the node', async () => {
    const s = daily();
    mount(s, fakeAds(), <AdPlaces place="fair" />);
    expect((await screen.findByText(/^Ярмарковий день/u)).textContent).toMatch(/дохід ×2 на/u);
    expect(document.querySelector('[data-source-line="fairMult"]')).toBeNull();
    cleanup();
    const rank = 3;
    const share = (CULTURE_NODES.find((n) => n.id === 'music.troisti')?.effects[0]?.perRank ?? 0) * rank;
    const times = String(Number((FAIR_INCOME_MULT * (1 + share)).toFixed(2))).replace('.', ',');
    const learned = { ...s, culture: { ...s.culture, 'music.troisti': rank } };
    const store = mount(learned, fakeAds(), <AdPlaces place="fair" />);
    expect((await screen.findByText(/^Ярмарковий день/u)).textContent).toMatch(new RegExp(`дохід ×${times} на`, 'u'));
    expect(document.querySelector('[data-source-line="fairMult"]')?.textContent).toMatch(
      new RegExp(`^\\+${String(Math.round(share * 100))}\\s%.*Троїсті музики$`, 'u'),
    );
    act(() => {
      const now = store.getState();
      store.replace({ ...now, boosts: { ...now.boosts, fairUntil: now.time.lastSeen + 20 * MIN } });
    });
    expect(screen.getByText(/^Ярмарковий день/u).textContent).toMatch(new RegExp(`дохід ×${times} ще 20\\s`, 'u'));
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
  /** What the audio chunk hears: at every hush event, whether `<html>` carries the mark, in order. */
  function listen(): { readonly heard: boolean[]; readonly stop: () => void } {
    const heard: boolean[] = [];
    const on = (): void => {
      heard.push(document.documentElement.hasAttribute(AD_HUSH_ATTR));
    };
    document.addEventListener(AD_HUSH_EVENT, on);
    return {
      heard,
      stop: () => {
        document.removeEventListener(AD_HUSH_EVENT, on);
      },
    };
  }

  /** A show whose result and close the test gives: `finish(r)` settles the result, `close()` the ad's `closed`. */
  function scripted(ads: Fake, heard?: readonly boolean[]) {
    const s: { finish: (r: AdResult) => void; close: () => void; atShow: boolean[] } = {
      finish: () => undefined,
      close: () => undefined,
      atShow: [],
    };
    ads.show.mockImplementation(() => {
      s.atShow = [...(heard ?? [])];
      const closed = new Promise<void>((r) => (s.close = r));
      return Object.assign(new Promise<AdResult>((r) => (s.finish = r)), { closed });
    });
    return s;
  }

  const flush = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };

  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.removeAttribute(AD_HUSH_ATTR);
  });

  it('the UI’s names are the ones the audio chunk reads', () => {
    expect(AD_HUSH_EVENT).toMatch(/^ck:/);
    expect(AD_HUSH).toBe(AD_HUSH_EVENT);
    expect(AD_HUSH_ATTR_UI).toBe(AD_HUSH_ATTR);
  });

  it.each([
    ['rewarded', 2 * CALENDAR.pysanky[0]],
    ['dismissed', 0],
    ['failed', 0],
  ] as const)(
    'hush on before the ad shows; `%s` grants %i and the hush holds until the ad closes',
    async (result, delta) => {
      const { heard, stop } = listen();
      const ads = fakeAds();
      const show = scripted(ads, heard);
      const store = mount(daily(), ads, <CalendarPage />);
      const before = store.getState().currencies.pysanky;
      fireEvent.click(await doubleButton());
      expect(show.atShow).toEqual([true]); // Silent before the ad's own sound.
      await act(async () => {
        show.finish(result);
        await flush();
      });
      expect(store.getState().currencies.pysanky - before).toBe(delta); // The grant at the result…
      expect(heard).toEqual([true]); // …the end card still up: still hushed.
      await act(async () => {
        show.close();
        await flush();
      });
      expect(heard).toEqual([true, false]);
      expect(document.documentElement.hasAttribute(AD_HUSH_ATTR)).toBe(false);
      stop();
    },
  );

  it('an SDK that throws or rejects: the hush ends, «Реклама недоступна» shows, the buttons are free', async () => {
    for (const how of ['throw', 'reject'] as const) {
      const { heard, stop } = listen();
      const ads = fakeAds();
      ads.show.mockImplementation(() => {
        if (how === 'throw') throw new Error('sdk');
        return Promise.reject(new Error('sdk'));
      });
      mount(daily(), ads, <CalendarPage />);
      const button = await doubleButton();
      fireEvent.click(button);
      await waitFor(() => {
        expect(heard, how).toEqual([true, false]);
      });
      await waitFor(() => {
        expect(screen.getAllByText('Реклама недоступна, спробуй пізніше').length, how).toBeGreaterThan(0);
      });
      expect(button.hasAttribute('disabled'), how).toBe(false);
      stop();
      cleanup();
    }
  });

  it('a second click while an ad shows: one show, one hush', async () => {
    const { heard, stop } = listen();
    const ads = fakeAds();
    const show = scripted(ads);
    mount(daily(), ads, <CalendarPage />);
    const button = await doubleButton();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(ads.show).toHaveBeenCalledTimes(1);
    expect(heard).toEqual([true]);
    await act(async () => {
      show.finish('dismissed');
      show.close();
      await flush();
    });
    expect(heard).toEqual([true, false]);
    stop();
  });

  it('the page unmounts mid-ad, then `rewarded`: granted once, the hush ends', async () => {
    const { heard, stop } = listen();
    const ads = fakeAds();
    const show = scripted(ads);
    const store = mount(daily(), ads, <CalendarPage />);
    const before = store.getState().currencies.pysanky;
    fireEvent.click(await doubleButton());
    cleanup();
    await act(async () => {
      show.finish('rewarded');
      show.close();
      await flush();
    });
    expect(store.getState().currencies.pysanky - before).toBe(2 * CALENDAR.pysanky[0]);
    expect(store.getState().stats.adsRewarded).toBe(1);
    expect(heard).toEqual([true, false]);
    stop();
  });

  it(`a show that never settles: after AD_SHOW_LIMIT_MS the hush ends, the buttons are free, «Реклама недоступна»; a late \`rewarded\` still grants once`, async () => {
    const { heard, stop } = listen();
    const ads = fakeAds();
    const show = scripted(ads);
    const store = mount(daily(), ads, <CalendarPage />);
    const before = store.getState().currencies.pysanky;
    const button = await doubleButton();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(button);
    act(() => {
      vi.advanceTimersByTime(AD_SHOW_LIMIT_MS - 1);
    });
    expect(heard).toEqual([true]);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(heard).toEqual([true, false]);
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(screen.getAllByText('Реклама недоступна, спробуй пізніше').length).toBeGreaterThan(0);
    vi.useRealTimers();
    await act(async () => {
      show.finish('rewarded');
      show.close();
      await flush();
    });
    expect(store.getState().currencies.pysanky - before).toBe(2 * CALENDAR.pysanky[0]);
    expect(store.getState().stats.adsRewarded).toBe(1);
    expect(heard).toEqual([true, false]); // No second hush.
    expect(screen.queryByText('Реклама недоступна, спробуй пізніше')).toBeNull();
    stop();
  });

  it('the result came but the ad never closes: busy and hushed until AD_SHOW_LIMIT_MS, then free', async () => {
    const { heard, stop } = listen();
    const ads = fakeAds();
    const show = scripted(ads);
    const store = mount(
      daily(),
      ads,
      <>
        <CalendarPage />
        <ShopPage />
      </>,
    );
    const before = store.getState().currencies.pysanky;
    const button = await doubleButton();
    // Another placement shows the busy flag (the calendar's own ×2 is gone once granted).
    const gift = document.querySelector<HTMLButtonElement>('button[data-ad="gift"]');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(button);
    await act(async () => {
      show.finish('rewarded');
      await flush();
    });
    expect(store.getState().currencies.pysanky - before).toBe(2 * CALENDAR.pysanky[0]); // Granted at the reward.
    act(() => {
      vi.advanceTimersByTime(AD_SHOW_LIMIT_MS - 1);
    });
    expect(heard).toEqual([true]);
    expect(gift?.getAttribute('aria-busy')).toBe('true'); // The ad is still up: no second show.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(heard).toEqual([true, false]);
    expect(gift?.getAttribute('aria-busy')).toBeNull();
    expect(screen.queryByText('Реклама недоступна, спробуй пізніше')).toBeNull(); // It paid: no failure said.
    expect(store.getState().stats.adsRewarded).toBe(1);
    stop();
  });

  it('a timed-out show’s late result never frees a newer show', async () => {
    const ads = fakeAds();
    const first = scripted(ads);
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
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(button);
    act(() => {
      vi.advanceTimersByTime(AD_SHOW_LIMIT_MS);
    });
    expect(gift?.disabled).toBe(false);
    const second = scripted(ads);
    if (gift) fireEvent.click(gift);
    expect(ads.show).toHaveBeenCalledTimes(2);
    expect(button.getAttribute('aria-busy')).toBe('true');
    await act(async () => {
      first.finish('dismissed');
      first.close();
      await flush();
    });
    expect(button.getAttribute('aria-busy')).toBe('true'); // Still the gift's ad on screen.
    await act(async () => {
      second.finish('rewarded');
      second.close();
      await flush();
    });
    expect(button.getAttribute('aria-busy')).toBeNull();
  });

  it('a stale placement (no ad ready by the click): no hush, the show fails', async () => {
    const { heard, stop } = listen();
    let ready = true;
    const ads = { ...fakeAds({ result: 'failed' }), isReady: () => ready };
    mount(daily(), ads, <CalendarPage />);
    const button = await doubleButton();
    ready = false;
    await act(async () => {
      fireEvent.click(button);
      await flush();
    });
    expect(heard).toEqual([]);
    stop();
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
      await flush();
    });
    expect(heard).toEqual([true, false]);
    expect(audioLoaded.count).toBe(0);
    stop();
  });
});

describe('a window placement judged at the show’s start (review M6-08)', () => {
  /** A button on `usePlace(placement, ref)`. */
  function Probe({ placement, slot }: { placement: 'stork'; slot: number }): ReactNode {
    const p = usePlace(placement, slot);
    return (
      <button
        type="button"
        onClick={() => {
          p.run(null);
        }}
      >
        go
      </button>
    );
  }

  it('the stork’s «▶ 10 хв» offered inside its window and finished after it still pays', async () => {
    let s = presetState('daily', 1, FROZEN_NOW);
    let slot = storkSlot(s.time.lastSeen) + 1;
    while (hashUnit(s.seed, slot) < STORK.pysankaChance) slot++;
    const f = storkFlight(s.seed, slot);
    s = applyAny(s, { type: 'catchStork', slot }, f.start).state;
    const shown = f.end + STORK.adWindowSec * 1000 - 1000;
    s = advance(s, shown).state;
    let finish: (r: AdResult) => void = () => undefined;
    const ads = fakeAds({ hold: new Promise((r) => (finish = r)) });
    const clock = { t: shown };
    const store = createStore(s);
    render(
      <GameProvider store={store} now={() => clock.t}>
        <AdsContext value={ads}>
          <Probe placement="stork" slot={slot} />
        </AdsContext>
      </GameProvider>,
    );
    const events: GameEvent[] = [];
    store.onEvent((e) => events.push(e));
    fireEvent.click(screen.getByRole('button', { name: 'go' }));
    clock.t = shown + 40_000; // the ad ends past the window
    await act(async () => {
      finish('rewarded');
      await Promise.resolve();
    });
    expect(events.filter((e) => e.type === 'StorkToppedUp')).toHaveLength(1);
    expect(events.some((e) => e.type === 'ActionRejected')).toBe(false);
  });
});
