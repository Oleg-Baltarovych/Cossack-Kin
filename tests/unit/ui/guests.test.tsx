// @vitest-environment jsdom
// The bird and the visitor in the UI (plan M6-15; SPEC §2.6, §3.9, §4.3): what a tap in the world or the guest's own
// button does, what the chip says (the event's reward), when «▶» is offered and when it is not, and «Товар дня».
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { STORK, VISITOR_BUFFS } from '../../../src/content/meta.ts';
import { ADS } from '../../../src/content/monetization.ts';
import { DEAL } from '../../../src/content/meta-time.ts';
import { BUILDING_IDS } from '../../../src/content/lands.ts';
import { dealBuildingAt } from '../../../src/core/modifiers.ts';
import type { GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { storkPaysPysanka } from '../../../src/core/systems/meta-actions.ts';
import { storkAt, storkSlot } from '../../../src/core/systems/stork.ts';
import { visibleVisit } from '../../../src/core/systems/visitors.ts';
import { NBSP } from '../../../src/i18n/index.ts';
import type { AdResult, AdsService } from '../../../src/platform/ads.ts';
import type { GuestKind, GuestsNow } from '../../../src/render/guests.ts';
import { AdsContext } from '../../../src/ui/adsHost.ts';
import { DealLine, Guests } from '../../../src/ui/components/Guests.tsx';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';

const MIN = 60_000;
/** Seeds whose slot at FROZEN_NOW has a bird in the air just then, or a visitor on screen (searched once). */
const BIRD_SEED = 160;
const LIRNYK_SEED = 241;
const CHUMAK_SEED = 127;
const HANCHAR_SEED = 14;

interface AdOpts {
  readonly ready?: boolean;
  readonly noAds?: boolean;
  /** The show: rewarded at once by default. */
  readonly result?: Promise<AdResult>;
}
function fakeAds({ ready = true, noAds = false, result = Promise.resolve('rewarded') }: AdOpts = {}) {
  const show = vi.fn(() => result);
  const ads: AdsService = {
    isReady: () => ready,
    showRewarded: show,
    rights: () => ({ noAds }),
    refreshConsent: () => undefined,
    privacyOptionsRequired: () => false,
    showPrivacyOptions: () => Promise.resolve(),
    subscribe: () => () => undefined,
  };
  return { ads, show };
}

/** The world's side: who can be tapped, and a tap. */
function fakeWorld(first: GuestsNow) {
  let now = first;
  const changes = new Set<() => void>();
  const taps = new Set<(g: GuestKind) => void>();
  return {
    world: {
      guests: {
        now: () => now,
        at: () => null,
        onChange: (l: () => void) => {
          changes.add(l);
          return () => changes.delete(l);
        },
        onTap: (l: (g: GuestKind) => void) => {
          taps.add(l);
          return () => taps.delete(l);
        },
      },
    },
    set: (next: GuestsNow) => {
      act(() => {
        now = next;
        for (const l of changes) l();
      });
    },
    tap: (g: GuestKind) => {
      act(() => {
        for (const l of taps) l(g);
      });
    },
  };
}

function mount(state: GameState, first: GuestsNow, opts: AdOpts = {}) {
  const clock = { t: state.time.lastSeen };
  const store: GameStore = createStore(state);
  const w = fakeWorld(first);
  const a = fakeAds(opts);
  const page = (over: { readonly paused?: boolean; readonly covered?: boolean } = {}) => (
    <GameProvider store={store} now={() => clock.t}>
      <AdsContext value={a.ads}>
        <Guests world={w.world} {...over} />
        <button type="button">сторінка</button>
      </AdsContext>
    </GameProvider>
  );
  const { rerender } = render(page());
  return {
    store,
    clock,
    ...w,
    ...a,
    /** What stands over the chip: a window, the raised sheet. */
    cover: (over: Parameters<typeof page>[0]) => {
      rerender(page(over));
    },
  };
}

const chip = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-guest-chip]');
const chipText = (): string => chip()?.textContent ?? '';
const adButton = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>('button[data-ad]');
const status = (): string => document.querySelector('p[role="status"]')?.textContent ?? '';
const birdOf = (slot: number, kind: 'stork' | 'magpie' = 'stork'): GuestsNow => ({
  bird: { kind, slot },
  visitor: null,
});

const flying = (): { state: GameState; slot: number } => {
  const state = presetState('daily', BIRD_SEED, FROZEN_NOW);
  return { state, slot: storkSlot(FROZEN_NOW) };
};
/** `state` with this slot's reward a pysanka instead of income: another slot in the air at another time. */
function withPysanka(): { state: GameState; slot: number } {
  const state = presetState('daily', BIRD_SEED, FROZEN_NOW);
  for (let slot = storkSlot(FROZEN_NOW); ; slot++) {
    if (!storkPaysPysanka(state.seed, slot)) continue;
    for (let t = slot * STORK.slotSec * 1000; ; t += 1000)
      if (storkAt(state.seed, t)) return { state: { ...state, time: { ...state.time, lastSeen: t } }, slot };
  }
}
function visiting(seed: number): { state: GameState; now: GuestsNow; slot: number } {
  const state = presetState('daily', seed, FROZEN_NOW);
  const v = visibleVisit(state.seed, FROZEN_NOW, state.settings.tzOffsetMin);
  if (!v) throw new Error(`no visit for seed ${String(seed)}`);
  return { state, slot: v.slot, now: { bird: null, visitor: { id: v.visitor, slot: v.slot, tapped: false } } };
}

/** The ad's chunk is fetched by the first chip that has an offer; from then on it is there at once. */
beforeAll(async () => {
  const { state, slot } = flying();
  mount(state, birdOf(slot)).tap('bird');
  await waitFor(() => {
    expect(adButton()).not.toBeNull();
  });
  cleanup();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the bird’s chip (M6-15)', () => {
  it('a tap on it catches it: the chip shows what the event granted, and the «60 с» it stands for', () => {
    const { state, slot } = flying();
    expect(storkPaysPysanka(state.seed, slot)).toBe(false);
    const g = mount(state, birdOf(slot));
    const before = g.store.getState().currencies.ducats;
    g.tap('bird');
    expect(g.store.getState().stork.slot).toBe(slot);
    expect(g.store.getState().currencies.ducats.gt(before)).toBe(true);
    expect(chipText()).toMatch(/^Лелека на щастя: \+[\d,]+\s?\S* дук\./u);
    expect(chipText()).toContain(`Дохід за ${String(STORK.incomeSec)}${NBSP}секунд`);
  });

  it('winter’s magpie has its own words, the same reward', () => {
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot, 'magpie'));
    expect(status()).toBe('Над хутором летить сорока');
    g.tap('bird');
    expect(chipText()).toMatch(/^Сорока на хвості принесла: \+/u);
  });

  it('«▶ 10 хв» on an income catch: nothing before `rewarded`, then the 10 minutes and the offer is gone', async () => {
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot));
    g.tap('bird');
    const button = adButton();
    expect(button?.textContent).toBe('▶ 10 хв');
    const before = g.store.getState().currencies.ducats;
    if (button) fireEvent.click(button);
    expect(g.show).toHaveBeenCalledWith('stork');
    expect(g.store.getState().currencies.ducats.eq(before)).toBe(true);
    await waitFor(() => {
      expect(chipText()).toMatch(/^І ще: \+/u);
    });
    expect(chipText()).toContain(`Разом дохід за 10${NBSP}хвилин`);
    expect(g.store.getState().currencies.ducats.gt(before)).toBe(true);
    expect(adButton()).toBeNull();
  });

  it('a pysanka brings no «▶» (there is no income to add to)', () => {
    const { state, slot } = withPysanka();
    const g = mount(state, birdOf(slot));
    g.tap('bird');
    expect(chipText()).toContain(`+1${NBSP}писанка`);
    expect(chipText()).not.toContain('Дохід за');
    expect(adButton()).toBeNull();
  });

  it('the «▶» goes with core’s window, ads or not', async () => {
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot));
    g.tap('bird');
    expect(adButton()).not.toBeNull();
    const end = (storkAt(state.seed, FROZEN_NOW)?.end ?? 0) + STORK.adWindowSec * 1000;
    act(() => {
      g.clock.t = end + 1000;
      g.store.tick(end + 1000);
    });
    await waitFor(() => {
      expect(adButton()).toBeNull();
    });
  });

  it('no ad loaded: the chip without «▶»; «Без реклами»: the same place with no ad shown', async () => {
    const { state, slot } = flying();
    const none = mount(state, birdOf(slot), { ready: false });
    none.tap('bird');
    expect(chip()).not.toBeNull();
    expect(adButton()).toBeNull();
    cleanup();
    const paid = mount(state, birdOf(slot), { ready: false, noAds: true });
    paid.tap('bird');
    const button = adButton();
    expect(button?.textContent).toBe(`Забрати дохід за 10${NBSP}хвилин`);
    if (button) fireEvent.click(button);
    await waitFor(() => {
      expect(chipText()).toMatch(/^І ще: \+/u);
    });
    expect(paid.show).not.toHaveBeenCalled();
  });

  it('two taps on one bird: one catch', () => {
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot));
    g.tap('bird');
    g.tap('bird');
    expect(g.store.getState().stats.storks).toBe(state.stats.storks + 1);
  });
});

describe('the visitor’s chip (M6-15)', () => {
  it('a tap gives this visit’s buff once; again — the same chip, no second buff', () => {
    const { state, now, slot } = visiting(LIRNYK_SEED);
    const g = mount(state, now);
    g.tap('visitor');
    const { boosts, visitors } = g.store.getState();
    expect(visitors.slot).toBe(slot);
    expect(boosts.visitor).toMatchObject({ id: 'lirnyk', until: FROZEN_NOW + VISITOR_BUFFS.durationSec * 1000 });
    expect(chipText()).toContain(`Лірник грає: ціна культури -10${NBSP}%`);
    expect(chipText()).toContain(`Ще 30${NBSP}хвилин`);
    g.set({ bird: null, visitor: { id: 'lirnyk', slot, tapped: true } });
    g.tap('visitor');
    expect(g.store.getState().stats.visitorBuffs).toBe(state.stats.visitorBuffs + 1);
    expect(chipText()).toContain('Лірник грає');
  });

  it('«▶ Вдвічі довше» doubles what is left once, then the offer is gone', async () => {
    const { state, now } = visiting(LIRNYK_SEED);
    const g = mount(state, now);
    g.tap('visitor');
    const button = adButton();
    expect(button?.textContent).toBe('▶ Вдвічі довше');
    // How long in all, from core's own offer.
    expect(button?.getAttribute('aria-label')).toContain(`бонус триватиме ще 1${NBSP}година`);
    if (button) fireEvent.click(button);
    expect(g.store.getState().boosts.visitor?.doubled).toBe(false);
    await waitFor(() => {
      expect(adButton()).toBeNull();
    });
    expect(g.store.getState().boosts.visitor).toMatchObject({
      doubled: true,
      until: FROZEN_NOW + ADS.placements.visitor.reward.mult * VISITOR_BUFFS.durationSec * 1000,
    });
    expect(chipText()).toContain(`Ще 1${NBSP}година`);
  });

  it('no «▶» while the day already gives the most (note c): the чумак pays at once, an idle buff says so', () => {
    const chumak = visiting(CHUMAK_SEED);
    const g = mount(chumak.state, chumak.now);
    g.tap('visitor');
    expect(chipText()).toMatch(/^Чумак привіз сіль: 10 хв доходу\+/u);
    expect(adButton()).toBeNull();
    cleanup();
    // The hanchar's +10 % under a fair day (×2): the clamp leaves nothing of it.
    const { state, now, slot } = visiting(LIRNYK_SEED);
    const idle: GameState = {
      ...state,
      visitors: { slot },
      boosts: {
        ...state.boosts,
        fairUntil: FROZEN_NOW + 20 * MIN,
        visitor: { id: 'hanchar', until: FROZEN_NOW + 30 * MIN, doubled: false },
      },
    };
    const h = mount(idle, { bird: null, visitor: { ...(now.visitor ?? { slot }), id: 'hanchar', slot, tapped: true } });
    h.tap('visitor');
    expect(chipText()).toContain(`Гончар на ярмарку: дохід +10${NBSP}%`);
    expect(chipText()).toContain('Зараз діє більший бонус');
    expect(adButton()).toBeNull();
  });

  it('tapped, and the buff is over: the chip says this visit is heard', () => {
    const { state, slot } = visiting(LIRNYK_SEED);
    const g = mount({ ...state, visitors: { slot } }, { bird: null, visitor: { id: 'lirnyk', slot, tapped: true } });
    g.tap('visitor');
    expect(chipText()).toContain('Бонус цього візиту вже отримано');
    expect(adButton()).toBeNull();
  });
});

describe('without seeing or aiming (M6-15)', () => {
  it('each guest is a button and a line of the live region, exactly while he can be tapped', async () => {
    const { state, slot } = flying();
    const g = mount(state, { bird: null, visitor: null });
    expect(screen.queryByRole('button', { name: /лелеку|кобзаря/u })).toBeNull();
    g.set(birdOf(slot));
    expect(status()).toBe('Над хутором летить лелека');
    fireEvent.click(screen.getByRole('button', { name: 'Зловити лелеку' }));
    expect(g.store.getState().stork.slot).toBe(slot);
    // What came of it is read out, and the focus goes to the chip as the button goes.
    expect(status()).toMatch(/^Лелека на щастя: .*Дохід за 60.*Є пропозиція: ▶ 10 хв\.$/u);
    await waitFor(() => {
      expect(document.activeElement).toBe(chip());
    });
    g.set({ bird: null, visitor: { id: 'kobzar', slot: 9, tapped: false } });
    expect(screen.queryByRole('button', { name: 'Зловити лелеку' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Привітати кобзаря' })).toBeTruthy();
    g.set({ bird: null, visitor: { id: 'kobzar', slot: 9, tapped: true } });
    expect(screen.queryByRole('button', { name: 'Привітати кобзаря' })).toBeNull();
  });

  it('the chip closes by its button, by itself once read, and stays while an ad is on offer', () => {
    vi.useFakeTimers();
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot), { ready: false });
    g.tap('bird');
    fireEvent.click(screen.getByRole('button', { name: 'Закрити' }));
    expect(chip()).toBeNull();
    cleanup();
    const read = mount(state, birdOf(slot), { ready: false });
    read.tap('bird');
    act(() => {
      vi.advanceTimersByTime(4900);
    });
    expect(chip()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(chip()).toBeNull();
    cleanup();
    const offer = mount(state, birdOf(slot));
    offer.tap('bird');
    act(() => {
      vi.advanceTimersByTime(19_000);
    });
    expect(chip()).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(chip()).toBeNull();
  });
});

describe('the chip’s time (M6-15 review)', () => {
  const pass = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  /** A caught bird's chip with its «▶», on a clock of the test's. */
  function caught(opts: AdOpts = {}) {
    vi.useFakeTimers();
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot), opts);
    g.tap('bird');
    return g;
  }
  const show = () => {
    const b = adButton();
    if (!b) throw new Error('no «▶»');
    // A finger's press gives the focus too.
    b.focus();
    fireEvent.click(b);
  };

  it('a reward 6 s after the catch stands its own 5 s: the first stage’s time is not the second’s', async () => {
    let pay: (r: AdResult) => void = () => undefined;
    caught({ result: new Promise((done) => (pay = done)) });
    await pass(3000);
    show();
    await pass(3000);
    pay('rewarded');
    await pass(0);
    expect(chipText()).toMatch(/^І ще: \+/u);
    adButton()?.blur();
    await pass(4800);
    expect(chipText()).toMatch(/^І ще: \+/u);
    await pass(300);
    expect(chip()).toBeNull();
  });

  it('an ad still on screen at 21 s: the chip waits for it', async () => {
    let pay: (r: AdResult) => void = () => undefined;
    caught({ result: new Promise((done) => (pay = done)) });
    await pass(10_000);
    show();
    await pass(11_000);
    expect(chip()).not.toBeNull();
    pay('rewarded');
    await pass(0);
    expect(chipText()).toMatch(/^І ще: \+/u);
  });

  it('a failure stands to be read, with its time anew', async () => {
    let fail: (r: AdResult) => void = () => undefined;
    caught({ result: new Promise((done) => (fail = done)) });
    await pass(17_000);
    show();
    await pass(4000);
    fail('failed');
    await pass(0);
    expect(chipText()).toContain('Реклама недоступна');
    act(() => {
      screen.getByRole('button', { name: 'сторінка' }).focus();
    });
    await pass(10_000);
    expect(chipText()).toContain('Реклама недоступна');
    await pass(11_000);
    expect(chip()).toBeNull();
  });

  it('the buff runs out under the ad, which is dismissed: the chip still goes by itself', async () => {
    vi.useFakeTimers();
    let end: (r: AdResult) => void = () => undefined;
    const { state, now } = visiting(LIRNYK_SEED);
    const g = mount(state, now, { result: new Promise((done) => (end = done)) });
    g.tap('visitor');
    show();
    await pass(1000);
    act(() => {
      g.clock.t = FROZEN_NOW + VISITOR_BUFFS.durationSec * 1000 + 1000;
      g.store.tick(g.clock.t);
    });
    expect(adButton()).toBeNull();
    end('dismissed');
    await pass(21_000);
    expect(chip()).toBeNull();
  });

  it('the buff turns idle under the ad, which pays: the chip still goes by itself', async () => {
    vi.useFakeTimers();
    let pay: (r: AdResult) => void = () => undefined;
    const { state, now } = visiting(HANCHAR_SEED);
    const g = mount(state, now, { result: new Promise((done) => (pay = done)) });
    g.tap('visitor');
    show();
    await pass(1000);
    // The fair's day begins: its ×2 leaves nothing of the hanchar's +10 %.
    act(() => {
      g.store.run(
        (s) => ({ state: { ...s, boosts: { ...s.boosts, fairUntil: FROZEN_NOW + 20 * MIN } }, events: [] }),
        g.clock.t,
      );
    });
    expect(chipText()).toContain('Зараз діє більший бонус');
    pay('rewarded');
    await pass(0);
    expect(g.store.getState().boosts.visitor?.doubled).toBe(true);
    await pass(21_000);
    expect(chip()).toBeNull();
  });

  it('a finger’s focus does not hold it: only the keyboard’s, which one sees, does', async () => {
    const matches = vi.spyOn(HTMLElement.prototype, 'matches').mockImplementation(function (
      this: HTMLElement,
      selector: string,
    ) {
      return selector !== ':focus-visible' && Element.prototype.matches.call(this, selector);
    });
    caught({ ready: false });
    act(() => {
      chip()?.focus();
    });
    await pass(5100);
    expect(chip()).toBeNull();
    matches.mockRestore();
  });

  it('it stands still while the keyboard’s focus is inside, a window is over it or the sheet covers it', async () => {
    const g = caught({ ready: false });
    for (const [on, off] of [
      [
        () => {
          fireEvent.keyDown(document.body, { key: 'Tab' });
          chip()?.focus();
        },
        () => {
          screen.getByRole('button', { name: 'сторінка' }).focus();
        },
      ],
      [
        () => {
          g.cover({ paused: true });
        },
        () => {
          g.cover({});
        },
      ],
      [
        () => {
          g.cover({ covered: true });
        },
        () => {
          g.cover({});
        },
      ],
    ] as const) {
      act(on);
      await pass(60_000);
      expect(chip()).not.toBeNull();
      act(off);
      await pass(1000);
    }
    // 3 of its 5 s are gone.
    await pass(1900);
    expect(chip()).not.toBeNull();
    await pass(200);
    expect(chip()).toBeNull();
  });

  it('under the raised sheet it is out of sight', () => {
    const g = caught();
    expect(chip()?.hasAttribute('data-covered')).toBe(false);
    g.cover({ covered: true });
    expect(chip()?.hasAttribute('data-covered')).toBe(true);
  });

  it('caught from the keyboard under the raised sheet: the focus stays with the guests, not on the hidden chip', () => {
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot));
    g.cover({ covered: true });
    const button = screen.getByRole('button', { name: 'Зловити лелеку' });
    button.focus();
    fireEvent.click(button);
    g.set({ bird: null, visitor: null });
    expect(chip()).not.toBeNull();
    expect(document.activeElement).toBe(document.querySelector('[data-guests]'));
  });

  it('another game: the last one’s chip is gone', () => {
    const g = caught();
    act(() => {
      g.store.replace(presetState('fresh', 7, FROZEN_NOW));
    });
    expect(chip()).toBeNull();
  });

  it('Esc with the keyboard’s focus inside closes the chip alone, over a page or the sheet; elsewhere it is not its', () => {
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot));
    const left: string[] = [];
    // As the sheet's own listener: only an Esc nobody took.
    const sheet = (e: KeyboardEvent): void => {
      if (!e.defaultPrevented) left.push(e.key);
    };
    window.addEventListener('keydown', sheet);
    g.tap('bird');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(chip()).not.toBeNull();
    expect(left).toEqual(['Escape']);
    left.length = 0;
    act(() => {
      fireEvent.keyDown(document.body, { key: 'Tab' });
      screen.getByRole('button', { name: 'Закрити' }).focus();
    });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    window.removeEventListener('keydown', sheet);
    expect(chip()).toBeNull();
    expect(left).toEqual(['Tab']);
    expect(document.activeElement).toBe(document.querySelector('[data-guests]'));
  });

  it('closed from the keyboard, the focus stays in its place; a finger’s focus elsewhere is left alone', () => {
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot));
    g.tap('bird');
    const close = screen.getByRole('button', { name: 'Закрити' });
    close.focus();
    fireEvent.click(close);
    expect(document.activeElement).toBe(document.querySelector('[data-guests]'));
    g.set({ bird: null, visitor: null });
  });
});

describe('the chip as one thing (M6-15 review)', () => {
  it('a group named by its head; the amount never breaks between its number and its unit', () => {
    const { state, slot } = flying();
    const g = mount(state, birdOf(slot));
    g.tap('bird');
    const group = screen.getByRole('group', { name: /^Лелека на щастя: \+/u });
    expect(group).toBe(chip());
    const whole = [...group.querySelectorAll('span')].find((x) => x.className.includes('whole'));
    expect(whole?.textContent).toMatch(/^\+[\d,]+.*дук\.$/u);
  });

  it('«Без реклами»: the visitor’s button says what it does', () => {
    const { state, now } = visiting(LIRNYK_SEED);
    const g = mount(state, now, { ready: false, noAds: true });
    g.tap('visitor');
    expect(ADS.placements.visitor.reward.mult).toBe(2);
    expect(adButton()?.textContent).toBe('Подовжити вдвічі');
    expect(status()).toContain('Є пропозиція: Подовжити вдвічі.');
  });
});

describe('«Товар дня» in the row (M6-15)', () => {
  it('in the day’s building’s row alone', () => {
    const state = presetState('daily', 5, FROZEN_NOW);
    render(
      <GameProvider store={createStore(state)} now={() => FROZEN_NOW}>
        {BUILDING_IDS.map((id) => (
          <div key={id} data-row={id}>
            <DealLine id={id} />
          </div>
        ))}
      </GameProvider>,
    );
    const lines = [...document.querySelectorAll('[data-deal]')];
    expect(lines.map((l) => l.parentElement?.dataset['row'])).toEqual([dealBuildingAt(state, FROZEN_NOW)]);
    expect(lines[0]?.textContent).toBe(`Товар дня: дохід +${String(Math.round((DEAL.mult - 1) * 100))}${NBSP}%`);
  });
});
