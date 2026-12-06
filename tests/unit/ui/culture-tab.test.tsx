// @vitest-environment jsdom
// The «Культура» tab (plan M4-12, SPEC §10.3): between «Січ» and «Ще», the «Герої» block on top — a card per hero who
// came (level of the cap, each effect «зараз → після» in % and absolute for the shared picker, «Підвищити» with its price, the refusal in
// its description), a silhouette and «Прийде, коли…» for one who did not — the branch trees below (M4-13), and the red dot from
// core `cultureClaimable` while the sheet is down.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CULTURE_NODES } from '../../../src/content/culture.ts';
import { STORY_BEATS } from '../../../src/content/story.ts';
import { Big } from '../../../src/core/big.ts';
import { cultureClaimable, heroesView } from '../../../src/core/culture-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { formatBig, formatDuration, formatPrice, NBSP, t } from '../../../src/i18n/index.ts';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { amountLine } from '../../../src/ui/effectText.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import type { Text } from '../../../src/ui/hooks/useText.ts';
import { pickMode } from './pickMode.ts';
import { withLevels } from '../../../src/core/levels.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));

const culture = (lang: 'uk' | 'en' = 'uk'): GameState => {
  const s = presetState('culture', 1, FROZEN_NOW);
  return { ...s, settings: { ...s.settings, lang } };
};

function mount(store: GameStore, initial: 'half' | 'collapsed' = 'half') {
  render(
    <GameProvider store={store} now={() => FROZEN_NOW}>
      <Panel initial={initial} />
    </GameProvider>,
  );
}

async function openCulture(store: GameStore, name = 'Культура'): Promise<HTMLElement> {
  mount(store);
  fireEvent.click(screen.getByRole('tab', { name }));
  const panel = screen.getByRole('tabpanel');
  // The tab is a lazy chunk (M4-13): wait for its content.
  await within(panel).findByRole('region', { name: /^(Гілки культури|Culture branches)$/ });
  return panel;
}

const card = (panel: HTMLElement, id: string): HTMLElement => {
  const li = panel.querySelector<HTMLElement>(`[data-hero="${id}"]`);
  if (!li) throw new Error(`no card ${id}`);
  return li;
};

afterEach(cleanup);

/** The text of `state`'s language and number format, as `useText` gives the cards. */
const textOf = (state: GameState): Text => {
  const { lang, numberFormat } = state.settings;
  return {
    lang,
    t: (key, params) => t(lang, key, params),
    num: (v) => formatBig(typeof v === 'number' ? Big.from(v) : v, lang, numberFormat),
    short: (v) => formatPrice(v, lang, numberFormat),
    dur: (sec) => formatDuration(lang, sec),
  };
};

describe('«Культура» tab (M4-12)', () => {
  it('stands between «Січ» and «Край» (UI-08: five tabs)', () => {
    mount(createStore(culture()));
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Хутір', 'Січ', 'Культура', 'Край', 'Ще']);
  });

  it('a hero who came: level of the cap, effect now → after, «Підвищити» for the picker’s count and price', async () => {
    const store = createStore(culture());
    const panel = await openCulture(store);
    const heroes = within(panel).getByRole('region', { name: 'Герої' });
    expect(
      within(heroes)
        .getAllByRole('listitem')
        .filter((li) => li.dataset['hero']),
    ).toHaveLength(3);
    const otaman = card(panel, 'otaman');
    expect(otaman.textContent).toContain('Кошовий отаман');
    expect(otaman.textContent).toContain('Рів. 4/25');
    // 2 % a level (content): 8 % now, 10 % after one more.
    expect(otaman.textContent).toContain(`+8${NBSP}% → +10${NBSP}% сили війська`);
    const v = heroesView(store.getState(), 1).find((h) => h.id === 'otaman');
    const price = v?.price ? formatBig(v.price, 'uk', store.getState().settings.numberFormat) : '';
    const button = within(otaman).getByRole<HTMLButtonElement>('button', {
      name: `Підвищити «Кошовий отаман» на 1 рів. за ${price} слави`,
    });
    expect(button.disabled).toBe(false);
    // The count it buys is on the button itself; no reason line while it can be pressed.
    expect(button.textContent).toContain('Підвищити +1');
    expect(button.getAttribute('aria-describedby')).toBeNull();
    fireEvent.click(button);
    expect(store.getState().heroes.otaman).toBe(5);
    expect(card(panel, 'otaman').textContent).toContain('Рів. 5/25');
  });

  it('×10 too dear: the button is off and says why (aria-describedby); the button names the ×10', async () => {
    const store = createStore(culture());
    const panel = await openCulture(store);
    pickMode(panel, '×10');
    expect(heroesView(store.getState(), 10).find((h) => h.id === 'otaman')?.blocked).toBe('glory');
    const otaman = card(panel, 'otaman');
    const button = within(otaman).getByRole<HTMLButtonElement>('button', { name: /^Підвищити/ });
    expect(button.disabled).toBe(true);
    const note = document.getElementById(button.getAttribute('aria-describedby') ?? '');
    // The first hero out of reach says how much glory is missing (UI-10, Q8), after the glory icon.
    expect(note?.textContent).toMatch(/^Бракує \d/u);
    expect(note?.querySelector('[data-icon="glory"]')).not.toBeNull();
    expect(button.getAttribute('aria-label')).toContain('на 10 рів.');
    expect(button.textContent).toContain('Підвищити +10');
    expect(otaman.textContent).toContain(`+8${NBSP}% → +28${NBSP}% сили війська`);
  });

  it('each effect with its own quantity shows its absolute now → after for the picker (AC M4 п. 2, as the node card)', async () => {
    const store = createStore(culture());
    const panel = await openCulture(store);
    const text = textOf(store.getState());
    const check = (mode: 1 | 10): void => {
      let lines = 0;
      for (const v of heroesView(store.getState(), mode)) {
        for (const e of v.effects) {
          if (e.amount === null) continue;
          expect(e.amount.after, `${v.id} ${e.kind}`).not.toBeNull();
          // The whole line, glue spans included: «сила 75,1 → 76,2», «Похід: 4 год → 3 год 52 хв».
          expect(card(panel, v.id).textContent).toContain(amountLine(text, e.amount));
          lines++;
        }
      }
      // Отаман's power, Кобзар's glory, Характерник's raid time.
      expect(lines).toBe(3);
    };
    check(1);
    pickMode(panel, '×10');
    check(10);
    // The raid line names the raid it measures (M4-14).
    const raid = heroesView(store.getState(), 10)
      .flatMap((h) => h.effects)
      .find((e) => e.kind === 'raidTime')?.amount;
    if (raid?.unit !== 'raidSec') throw new Error('no raid amount');
    expect(card(panel, 'kharakternyk').textContent).toContain(t('uk', `raid.tier.${raid.tier}.name`));
  });

  it('reductions read as what they are, never as a minus range (M4-12 review)', async () => {
    const panel = await openCulture(createStore(culture()));
    expect(card(panel, 'kobzar').textContent).toContain(`знижка 1${NBSP}% → 2${NBSP}% на культуру`);
    expect(card(panel, 'kharakternyk').textContent).toContain(`походи коротші: 1${NBSP}% → 2${NBSP}%`);
    expect(panel.textContent).not.toMatch(/-\d/);
  });

  it('a hero at the cap: the button off, «Найвищий рівень» in its description, the effect without an arrow', async () => {
    const s = culture();
    const panel = await openCulture(createStore({ ...s, heroes: { ...s.heroes, kobzar: 25 } }));
    const kobzar = card(panel, 'kobzar');
    const button = within(kobzar).getByRole<HTMLButtonElement>('button', { name: 'Підвищити «Кобзар»' });
    expect(button.disabled).toBe(true);
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Найвищий рівень');
    expect(kobzar.textContent).toContain(`знижка 25${NBSP}% на культуру`);
    expect(kobzar.textContent).not.toContain('→');
  });

  it('a hero who has not come: a silhouette, no name, no button, and when he comes', async () => {
    const s = createInitialState({ seed: 5, now: FROZEN_NOW });
    const panel = await openCulture(createStore(s));
    for (const id of ['otaman', 'kobzar', 'kharakternyk']) {
      const li = card(panel, id);
      expect(li.textContent).toContain('Невідомий гість');
      expect(li.querySelector('[data-silhouette]')).not.toBeNull();
      expect(within(li).queryByRole('button')).toBeNull();
    }
    expect(card(panel, 'otaman').textContent).toContain('Прийде, коли Майдан сягне рівня 10');
    expect(card(panel, 'kharakternyk').textContent).toContain('Прийде на Січ після перемог у походах: 15');
    expect(panel.textContent).not.toContain('Кошовий отаман');
  });

  it('the branches: how far each is learned, or the lock and when it opens', async () => {
    const open = await openCulture(createStore(culture()));
    const region = within(open).getByRole('region', { name: 'Гілки культури' });
    expect(within(region).getByRole('group', { name: 'Музика' }).textContent).toContain('Вивчено 1 з 6');
    expect(within(region).getByRole('group', { name: 'Звичаї' }).textContent).toContain('Вивчено 1 з 6');
    cleanup();
    const closed = await openCulture(createStore(createInitialState({ seed: 5, now: FROZEN_NOW })));
    const shut = within(closed).getByRole('region', { name: 'Гілки культури' });
    expect(shut.textContent).toContain('Відкриється, коли в передмісті стане шинок');
    expect(shut.textContent).toContain('Відкриється, коли на Січі стане церква');
  });

  it('en: the tab, the level and the button read in English', async () => {
    const panel = await openCulture(createStore(culture('en')), 'Culture');
    const otaman = card(panel, 'otaman');
    expect(otaman.textContent).toContain('Lv 4/25');
    expect(otaman.textContent).toContain(`+8${NBSP}% → +10${NBSP}% army power`);
    expect(within(otaman).getByRole('button', { name: /^Level up Koshovyi otaman by 1 lv for / })).toBeDefined();
  });
});

const dot = () => screen.getByRole('tab', { name: 'Культура' }).querySelector('[data-dot]');

describe('red dot on «Культура» (M4-12, Q13)', () => {
  it('the sheet down and something new to take: the dot, said in the tab’s description', () => {
    const s = culture();
    expect(cultureClaimable(s)).toBe(true);
    mount(createStore(s), 'collapsed');
    expect(dot()).not.toBeNull();
    const tab = screen.getByRole('tab', { name: 'Культура' });
    expect(document.getElementById(tab.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Нове в культурі');
  });

  it('nothing new to take (no glory): no dot; and none while the sheet is open', () => {
    const rich = culture();
    const poor = { ...rich, currencies: { ...rich.currencies, glory: Big.from(0) } };
    expect(cultureClaimable(poor)).toBe(false);
    mount(createStore(poor), 'collapsed');
    expect(dot()).toBeNull();
    cleanup();
    mount(createStore(rich), 'half');
    expect(dot()).toBeNull();
  });
});

describe('red dot comes with something new during play (M4-16, Q13)', () => {
  it('a hero arriving lights it; further ranks of learned nodes never do', () => {
    const base = culture();
    // Every node learned once, the otaman levelled: plenty of glory, nothing new — no dot.
    const all = Object.fromEntries(CULTURE_NODES.map((n) => [n.id, 1]));
    const kobzarBeat = STORY_BEATS.find((b) => b.reward?.kind === 'unlock' && b.reward.hero === 'kobzar');
    if (kobzarBeat?.trigger.kind !== 'building') throw new Error('the kobzar comes with a building level');
    const { id, level } = kobzarBeat.trigger;
    const s: GameState = {
      ...base,
      culture: all,
      heroes: { otaman: 4 },
      currencies: { ...base.currencies, ducats: Big.from(1e30), glory: Big.from(1e30) },
      village: withLevels(base.village, { [id]: level - 1 }),
      story: { seen: base.story.seen.filter((x) => x !== kobzarBeat.id) },
    };
    expect(cultureClaimable(s)).toBe(false);
    const store = createStore(s);
    mount(store, 'collapsed');
    expect(dot()).toBeNull();
    act(() => {
      store.dispatch({ type: 'buyBuilding', id, mode: 1 }, FROZEN_NOW);
    });
    expect(store.getState().heroes.kobzar).toBe(1);
    expect(dot()).not.toBeNull();
  });
});
