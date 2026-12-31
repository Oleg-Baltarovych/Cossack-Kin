// @vitest-environment jsdom
// «Вісті дня» (plan M6-15; SPEC §2.6, §4.3): the window «Ще › Вісті дня» opens. Both answers say what they give and give
// just that; «▶ ×2» under each gives that very answer doubled, only after `rewarded` — closed early or not shown it
// leaves the news waiting and says so; «Без реклами» doubles at once; one ad a day. After the answer: what was received.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NEWS } from '../../../src/content/news.ts';
import { advance } from '../../../src/core/advance.ts';
import { newsView } from '../../../src/core/meta-selectors.ts';
import type { GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { newsWaiting } from '../../../src/core/systems/daily.ts';
import { AREA_TABLES } from '../i18n/tables.ts';
import type { AdResult, AdsService } from '../../../src/platform/ads.ts';
import { AdsContext } from '../../../src/ui/adsHost.ts';
import { appBackStack } from '../../../src/ui/backStack.ts';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { GLOSSARY, termOf } from '../../../src/ui/glossary.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { menuEntry } from './morePage.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));

const DAY = 86_400_000;
/** The preset on its game day 5: past the news' first day, an ordinary one. */
const NOW = FROZEN_NOW + 3 * DAY;
const base = (seed: number): GameState => advance(presetState('daily', seed, FROZEN_NOW), NOW).state;
/** A game whose waiting news has a `kind` answer, and which one. */
function withAnswer(kind: 'buff' | 'incomeMinutes' | 'pysanky', visitor?: string): { state: GameState; pick: 0 | 1 } {
  for (let seed = 1; seed < 80; seed++) {
    const state = base(seed);
    const v = newsView(state);
    for (const pick of [0, 1] as const) {
      const r = v?.answers[pick].reward;
      if (r?.kind === kind && (visitor === undefined || (r.kind === 'buff' && r.visitor === visitor)))
        return { state, pick };
    }
  }
  throw new Error(`no news with ${kind}`);
}

interface Opts {
  readonly ready?: boolean;
  readonly noAds?: boolean;
  readonly result?: Promise<AdResult>;
  readonly show?: () => Promise<AdResult>;
}
async function open(
  state: GameState,
  { ready = false, noAds = false, result = Promise.resolve('rewarded'), show: shows = () => result }: Opts = {},
) {
  const clock = { t: state.time.lastSeen };
  const store = createStore(state);
  const show = vi.fn(shows);
  const ads: AdsService = {
    isReady: () => ready,
    showRewarded: show,
    rights: () => ({ noAds }),
    refreshConsent: () => undefined,
    privacyOptionsRequired: () => false,
    showPrivacyOptions: () => Promise.resolve(),
    subscribe: () => () => undefined,
  };
  render(
    <GameProvider store={store} now={() => clock.t}>
      <AdsContext value={ads}>
        <Panel />
      </AdsContext>
    </GameProvider>,
  );
  fireEvent.click(screen.getByRole('tab', { name: /^(Ще|More)$/ }));
  const entry = await menuEntry(/^(Вісті дня|News of the day)$/);
  fireEvent.click(entry);
  const dialog = await screen.findByRole('dialog', { name: /^(Вісті дня|News of the day)$/ });
  return { store, clock, show, dialog, entry };
}
const answers = (d: HTMLElement): HTMLElement[] => [...d.querySelectorAll<HTMLElement>('[data-news-answer]')];
const pickOf = (d: HTMLElement, i: 0 | 1): HTMLButtonElement => {
  const b = answers(d)[i]?.querySelector('button');
  if (!b) throw new Error('no answer');
  return b;
};
const adOf = (d: HTMLElement, i: 0 | 1): HTMLButtonElement | null =>
  answers(d)[i]?.querySelector<HTMLButtonElement>('button[data-ad]') ?? null;
const gives = (b: HTMLElement): string => b.querySelector('[data-gives]')?.textContent ?? '';
const got = (d: HTMLElement): string => d.querySelector('[data-news-got] dd')?.textContent ?? '';
const status = (d: HTMLElement): string => d.querySelector('p[role="status"]')?.textContent ?? '';

afterEach(cleanup);

describe('the news window', () => {
  it.each([0, 1] as const)(
    'answer %i: gives exactly what its button said, once, and says when the next comes',
    async (i) => {
      for (let seed = 1; seed <= 6; seed++) {
        const { store, dialog } = await open(base(seed));
        const v = newsView(store.getState());
        if (!v) throw new Error('a news expected');
        expect(dialog.querySelector('[data-news-text]')?.textContent).toBe(
          AREA_TABLES['news']?.uk[`news.${v.id}.text`],
        );
        const about = dialog.getAttribute('aria-describedby') ?? '';
        expect(document.getElementById(about)?.textContent).toContain(
          dialog.querySelector('[data-news-text]')?.textContent,
        );
        const said = gives(pickOf(dialog, i));
        expect(said).not.toBe('');
        fireEvent.click(pickOf(dialog, i));
        expect(got(dialog)).toBe(said);
        expect(status(dialog)).toBe(`Отримано: ${said}`);
        expect(answers(dialog)).toHaveLength(0);
        expect(dialog.textContent).toContain('Наступна вість прийде завтра.');
        expect(store.getState().news.n).toBe(1);
        expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Закрити' }));
        cleanup();
      }
    },
  );

  it('opens with the focus on itself, never on an answer; Esc and the system back close it unanswered', async () => {
    const { store, dialog, entry } = await open(base(1));
    expect(entry.querySelector('[data-dot]')).not.toBeNull();
    expect(document.activeElement).toBe(dialog);
    act(() => {
      appBackStack().back();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(entry);
    await screen.findByRole('dialog');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(newsWaiting(store.getState())).toBe(true);
    // The sheet and its menu stand as they were.
    expect(screen.getByRole('list', { name: 'Сторінки «Ще»' })).toBeTruthy();
  });

  it('answered: the entry’s dot goes; opened again it says when the next one comes', async () => {
    const { dialog, entry } = await open(base(2));
    fireEvent.click(pickOf(dialog, 0));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрити' }));
    expect(entry.querySelector('[data-dot]')).toBeNull();
    fireEvent.click(entry);
    const again = await screen.findByRole('dialog');
    expect(answers(again)).toHaveLength(0);
    expect(again.textContent).toContain('Наступна прийде завтра.');
  });

  it('while Koliada runs the window says what it gives, news or none; other days nothing', async () => {
    const line = 'Коляда. Писанки від птахів, вістей і походів:\u00a0×2';
    const { dialog } = await open(presetState('news', 1, Date.UTC(2026, 11, 28, 12)));
    expect(dialog.textContent).toContain(line);
    fireEvent.click(pickOf(dialog, 0));
    expect(dialog.textContent).toContain(line);
    cleanup();
    expect((await open(base(1))).dialog.textContent).not.toContain('Коляда');
  });

  it('before the first news: which day it comes', async () => {
    const { dialog } = await open(presetState('daily', 1, FROZEN_NOW));
    expect(dialog.textContent).toContain('Перша вість прийде на 4-й день гри.');
  });

  it('open past midnight: the answer’s result stays; closed and opened, the new day’s news waits', async () => {
    const { store, clock, dialog, entry } = await open(base(3));
    fireEvent.click(pickOf(dialog, 0));
    const said = got(dialog);
    clock.t += DAY;
    act(() => {
      store.tick(clock.t);
    });
    expect(newsWaiting(store.getState())).toBe(true);
    expect(got(dialog)).toBe(said);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрити' }));
    fireEvent.click(entry);
    expect(answers(await screen.findByRole('dialog'))).toHaveLength(2);
  });

  it('open while none waits, the next one comes in place', async () => {
    const { store, clock, dialog } = await open(presetState('daily', 1, FROZEN_NOW));
    expect(answers(dialog)).toHaveLength(0);
    clock.t += 3 * DAY;
    act(() => {
      store.tick(clock.t);
    });
    expect(answers(dialog)).toHaveLength(2);
  });

  it('a buff that replaces a running one says so', async () => {
    const { state } = withAnswer('buff');
    const busy: GameState = {
      ...state,
      stats: { ...state.stats, visitorBuffs: 1 },
      boosts: { ...state.boosts, visitor: { id: 'lirnyk', until: NOW + 600_000, doubled: false } },
    };
    const { dialog } = await open(busy);
    expect(dialog.textContent).toContain('Новий бонус замінить той, що діє зараз.');
    cleanup();
    expect((await open(state)).dialog.textContent).not.toContain('замінить');
  });
});

describe('«▶ ×2» on the news', () => {
  it.each(['incomeMinutes', 'pysanky', 'buff'] as const)(
    '%s: the ad gives the same answer doubled, as its button said, only after `rewarded`',
    async (kind) => {
      const { state, pick } = withAnswer(kind);
      let settle: (r: AdResult) => void = () => undefined;
      const result = new Promise<AdResult>((r) => (settle = r));
      const { store, show, dialog } = await open(state, { ready: true, result });
      const ad = adOf(dialog, pick);
      if (!ad) throw new Error('no ad');
      expect(dialog.querySelector('[data-ad-disclosure]')?.textContent).toMatch(/^▶ — перегляд реклами/);
      const words = ad.textContent;
      expect(words).toMatch(/^▶ ×2: /);
      expect(ad.getAttribute('aria-label')).toContain('реклама');
      fireEvent.click(ad);
      expect(show).toHaveBeenCalledTimes(1);
      // The ad is on: nothing given, nothing answers, nothing closes.
      expect(store.getState().news.n).toBe(0);
      expect(pickOf(dialog, 0).disabled && pickOf(dialog, 1).disabled).toBe(true);
      act(() => {
        appBackStack().back();
      });
      expect(screen.queryByRole('dialog')).not.toBeNull();
      await act(async () => {
        settle('rewarded');
        await result;
      });
      await waitFor(() => {
        expect(got(dialog)).not.toBe('');
      });
      expect(words).toBe(`▶ ×2: ${got(dialog)}`);
      expect(store.getState().news.n).toBe(1);
      expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Закрити' }).disabled).toBe(false);
    },
  );

  it.each([
    ['dismissed', 'Рекламу закрито завчасно, нагороди не було. Вість досі чекає на відповідь.'],
    ['failed', 'Вість досі чекає на відповідь.'],
  ] as const)(
    '%s: nothing given, the news waits and the window says so; the plain answer still works',
    async (r, line) => {
      const { store, dialog } = await open(base(1), { ready: true, result: Promise.resolve(r) });
      const before = store.getState().currencies;
      fireEvent.click(adOf(dialog, 0) as HTMLButtonElement);
      await waitFor(() => {
        expect(status(dialog)).toBe(line);
      });
      expect(store.getState().news.n).toBe(0);
      expect(store.getState().currencies).toEqual(before);
      if (r === 'failed') expect(dialog.textContent).toContain('Реклама недоступна, спробуй пізніше');
      fireEvent.click(pickOf(dialog, 1));
      expect(store.getState().news.n).toBe(1);
    },
  );

  it('the status speaks of the last ad only: A closed early, then B not shown', async () => {
    const results: AdResult[] = ['dismissed', 'failed'];
    const { dialog } = await open(base(1), {
      ready: true,
      show: () => Promise.resolve(results.shift() ?? 'failed'),
    });
    fireEvent.click(adOf(dialog, 0) as HTMLButtonElement);
    await waitFor(() => {
      expect(status(dialog)).toContain('закрито завчасно');
    });
    fireEvent.click(adOf(dialog, 1) as HTMLButtonElement);
    await waitFor(() => {
      expect(status(dialog)).toBe('Вість досі чекає на відповідь.');
    });
    expect(answers(dialog)[0]?.textContent).not.toContain('Реклама недоступна');
    expect(answers(dialog)[1]?.textContent).toContain('Реклама недоступна');
  });

  it('while an ad is on the window has the focus; closed early, it goes back to the button pressed', async () => {
    let settle: (r: AdResult) => void = () => undefined;
    const result = new Promise<AdResult>((r) => (settle = r));
    const { dialog } = await open(base(1), { ready: true, result });
    const ad = adOf(dialog, 1) as HTMLButtonElement;
    ad.focus();
    fireEvent.click(ad);
    expect(document.activeElement).toBe(dialog);
    await act(async () => {
      settle('dismissed');
      await result;
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(adOf(dialog, 1));
    });
  });

  it.each([
    [2 * 3600, false],
    [40 * 60, true],
  ] as const)(
    'the potter’s buff under a fair of %i s more: «▶ ×2» only if the doubled hour outlives it (%s)',
    async (sec, offered) => {
      const { state, pick } = withAnswer('buff', 'hanchar');
      const fair: GameState = { ...state, boosts: { ...state.boosts, fairUntil: NOW + sec * 1000 } };
      const { dialog } = await open(fair, { ready: true });
      expect(answers(dialog)[pick]?.textContent).toContain('цей нічого не додає');
      expect(adOf(dialog, pick) !== null).toBe(offered);
      expect(adOf(dialog, pick === 0 ? 1 : 0)).not.toBeNull();
      cleanup();
      // «Без реклами»: nothing to double, the plain answer.
      const own = await open(fair, { noAds: true });
      expect(/×2/.test(gives(pickOf(own.dialog, pick)))).toBe(offered);
    },
  );

  it('no ad loaded: no «▶», no line about ads, both answers as they are', async () => {
    const { dialog } = await open(base(1));
    expect(adOf(dialog, 0) ?? adOf(dialog, 1)).toBeNull();
    expect(dialog.querySelector('[data-ad-disclosure]')).toBeNull();
    expect(pickOf(dialog, 0).disabled).toBe(false);
  });

  it('«Без реклами»: the answer itself is the doubled one, at once, no ad and no «▶»', async () => {
    const { store, show, dialog } = await open(base(1), { noAds: true });
    expect(dialog.querySelectorAll('button[data-ad]')).toHaveLength(0);
    expect(dialog.textContent).not.toContain('▶');
    const said = gives(pickOf(dialog, 0));
    expect(said).toMatch(/^×2: /);
    const plain = newsView(store.getState())?.answers[0].granted;
    if (plain?.currency !== 'pysanky') throw new Error('seed 1: pysanky');
    const before = store.getState().currencies.pysanky;
    fireEvent.click(pickOf(dialog, 0));
    expect(show).not.toHaveBeenCalled();
    expect(`×2: ${got(dialog)}`).toBe(said);
    expect(store.getState().news.n).toBe(1);
    expect(store.getState().currencies.pysanky - before).toBe(2 * plain.amount);
  });

  it('one a day: with today’s used, the button is off with its reason; a plain answer stays', async () => {
    const s = base(1);
    const used: GameState = { ...s, ads: { ...s.ads, day: s.quests.daily.day, counts: { ...s.ads.counts, news: 1 } } };
    const { dialog } = await open(used, { ready: true });
    expect(adOf(dialog, 0)?.disabled).toBe(true);
    expect(dialog.textContent).toContain('Ліміт вичерпано');
    // The «▶» still stands there: so does what it is.
    expect(dialog.querySelector('[data-ad-disclosure]')).not.toBeNull();
    expect(gives(pickOf(dialog, 0))).not.toMatch(/×2/);
  });
});

describe('the glossary of the English news', () => {
  const en = AREA_TABLES['news']?.en ?? {};
  it('every news that names a term explains it, and only those', () => {
    for (const { id } of NEWS.list) {
      const text = ['title', 'text', 'a', 'b'].map((p) => String(en[`news.${id}.${p}`])).join(' ');
      const named = GLOSSARY.filter((g) => new RegExp(`\\b${g}\\b`, 'i').test(text));
      expect(termOf(id) === undefined ? [] : [termOf(id)], id).toEqual(named);
    }
  });

  it('en: a disclosure with the word’s meaning; uk knows its own words', async () => {
    const at = (lang: 'uk' | 'en'): GameState => {
      for (let seed = 1; seed < 300; seed++) {
        const s = base(seed);
        if (newsView(s)?.id === 'lirnyk') return { ...s, settings: { ...s.settings, lang } };
      }
      throw new Error('no lirnyk');
    };
    const { dialog } = await open(at('en'));
    const word = dialog.querySelector<HTMLDetailsElement>('details[data-glossary="lirnyk"]');
    expect(word?.querySelector('summary')?.textContent).toBe('What is “lirnyk”?');
    expect(word?.textContent).toContain('hurdy-gurdy');
    cleanup();
    expect((await open(at('uk'))).dialog.querySelector('details')).toBeNull();
  });
});
