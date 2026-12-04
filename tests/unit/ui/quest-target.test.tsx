// @vitest-environment jsdom
// A tap on a quest leads to its target (plan M3-15, SPEC §10.3, SPEC-REVIEW R-M2-25): the title is a button; it opens
// the target's tab at half with the row lit and current (a building, the hire row, a raid slot), the camera follows
// (`onReveal` for a building, `onZone` for the Sich), and a counter with no row shows a hint instead. Read out.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SHEET } from '../../../src/content/juice.ts';
import { QUEST_CHAIN } from '../../../src/content/quests.ts';
import { STORY_BEAT_IDS } from '../../../src/content/story.ts';
import { Big } from '../../../src/core/big.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { Panel, type PanelProps } from '../../../src/ui/components/Panel.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { openMorePage } from './morePage.ts';
import { preloadRaidUi } from '../../../src/ui/raidChunks.ts';

const T0 = 1_763_400_000_000;

vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);

function game(): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return { ...s, currencies: { ...s.currencies, ducats: Big.from(1e6) } };
}

function onStep(s: GameState, id: string): GameState {
  const index = QUEST_CHAIN.findIndex((q) => q.id === id);
  if (index < 0) throw new Error(`no step ${id}`);
  return { ...s, quests: { ...s.quests, chain: { kind: 'listed', index, base: 0 } } };
}

/** A done chore that pays takes the strip (`stripQuestKind`). */
function onChoreDone(s: GameState, id: 'chore.taps50' | 'chore.purchases10'): GameState {
  const stat = id === 'chore.taps50' ? 'taps' : 'purchases';
  return {
    ...s,
    quests: { ...s.quests, chores: { ...s.quests.chores, active: id, base: 0 } },
    stats: { ...s.stats, [stat]: 100 },
  };
}

function mount(state: GameState, props: PanelProps = {}) {
  render(
    <GameProvider store={createStore(state)} now={() => T0}>
      <Panel {...props} />
    </GameProvider>,
  );
}

const strip = () => screen.getByRole('region', { name: 'Завдання' });
const go = (scope: HTMLElement) => within(scope).getByRole('button', { name: /показати ціль$/ });
const tab = (name: string) => screen.getByRole('tab', { name });
const toggle = () => screen.getByRole('button', { name: 'Шторка' });
/** What a tap on the handle does next (its description, UI-08 review). */
const handleNext = () => document.getElementById(toggle().getAttribute('aria-describedby') ?? '')?.textContent;
const currentRow = () =>
  within(screen.getByRole('tabpanel'))
    .getAllByRole('listitem')
    .filter((li) => li.getAttribute('aria-current') === 'true');
const TAP_HINT = 'Тапай по землі хутора — кожен тап рахується.';
/** The hint on screen (aria-hidden: the status line reads it). */
const hint = () => document.querySelector<HTMLElement>('[data-hint]');
const isLit = (el: Element | undefined) => /lit/.test(el?.className ?? '');
/** The quest read-out: the Panel's own status line (a child of the sheet, outside the strip and the lists). */
const readOut = () => document.querySelector('section[data-state] > p[role="status"]')?.textContent ?? '';

afterEach(cleanup);
// The «Походи» block and the chest are lazy chunks GameUi preloads once the world is ready (M5-02): here before any test.
beforeAll(preloadRaidUi);

describe('the quest strip leads to its target (M3-15)', () => {
  it('a farm step: «Хутір» at half, the building row lit and current, the camera to the building', () => {
    vi.useFakeTimers();
    try {
      const onReveal = vi.fn();
      const onZone = vi.fn();
      mount(onStep(game(), 'khortytsia.windmill1'), { initial: 'collapsed', onReveal, onZone });
      fireEvent.click(toggle());
      fireEvent.click(tab('Січ'));
      onZone.mockClear();
      // From full too: the target sets exactly half.
      fireEvent.click(toggle());
      expect(handleNext()).toBe('Тап — згорнути');
      fireEvent.click(go(strip()));
      expect(tab('Хутір').getAttribute('aria-selected')).toBe('true');
      expect(handleNext()).toBe('Тап — на весь екран');
      const [row] = currentRow();
      expect(currentRow()).toHaveLength(1);
      expect(row?.textContent).toContain('Вітряк');
      expect(isLit(row)).toBe(true);
      expect(onReveal).toHaveBeenCalledWith('windmill', expect.any(Number), true);
      expect(onZone).not.toHaveBeenCalled();
      expect(readOut()).toBe('Ціль — на вкладці «Хутір», рядок підсвічено.');
      // The rim fades after SHEET.highlightMs; the row stays current.
      act(() => {
        vi.advanceTimersByTime(SHEET.highlightMs);
      });
      expect(isLit(currentRow()[0])).toBe(false);
      expect(currentRow()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a Sich building step: «Січ», its row lit', () => {
    const onReveal = vi.fn();
    mount(onStep(game(), 'khortytsia.kurins1'), { onReveal });
    fireEvent.click(go(strip()));
    expect(tab('Січ').getAttribute('aria-selected')).toBe('true');
    expect(currentRow()[0]?.textContent).toContain('Курені');
    expect(isLit(currentRow()[0])).toBe(true);
    expect(onReveal).toHaveBeenCalledWith('kurins', expect.any(Number), true);
  });

  it('a hire step: «Січ», the hire row lit, the camera to the Sich', () => {
    const onZone = vi.fn();
    const onReveal = vi.fn();
    mount(onStep(game(), 'khortytsia.hire3'), { onZone, onReveal });
    fireEvent.click(go(strip()));
    expect(tab('Січ').getAttribute('aria-selected')).toBe('true');
    const [row] = currentRow();
    expect(row?.textContent).toContain('Найм козаків');
    expect(isLit(row)).toBe(true);
    expect(onZone).toHaveBeenCalledWith('sich');
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('a raid step: «Січ», the first idle slot lit with its «Обрати похід»', () => {
    const onZone = vi.fn();
    mount(onStep(game(), 'khortytsia.raid1'), { onZone, onChooseRaid: vi.fn() });
    fireEvent.click(go(strip()));
    expect(tab('Січ').getAttribute('aria-selected')).toBe('true');
    const [card] = currentRow();
    expect(card?.textContent).toContain('Загін 1');
    expect(isLit(card)).toBe(true);
    expect(within(card ?? document.body).getByRole('button', { name: /Обрати похід|загону 1/i })).toBeDefined();
    expect(onZone).toHaveBeenCalledWith('sich');
  });

  it('a tap chore: the camera to the farm, the sheet down (the ground free), a hint on screen and read out', () => {
    vi.useFakeTimers();
    try {
      const onZone = vi.fn();
      const onReveal = vi.fn();
      mount(onChoreDone(onStep(game(), 'khortytsia.kurins1'), 'chore.taps50'), { onZone, onReveal });
      // «Забрати» stays a button of its own beside the title.
      expect(within(strip()).getByRole('button', { name: /^Забрати нагороду/ })).toBeDefined();
      fireEvent.click(go(strip()));
      expect(onZone).toHaveBeenCalledWith('farm');
      expect(onReveal).not.toHaveBeenCalled();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(hint()?.textContent).toBe(TAP_HINT);
      expect(readOut()).toBe(TAP_HINT);
      act(() => {
        vi.advanceTimersByTime(SHEET.hintMs);
      });
      expect(hint()).toBeNull();
      expect(readOut()).toBe('');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a hint: a press on it, or any action in the sheet, dismisses it; the list never moves for it', () => {
    mount(onChoreDone(game(), 'chore.purchases10'));
    const list = screen.getByRole('tabpanel');
    const before = list.innerHTML;
    fireEvent.click(go(strip()));
    expect(hint()?.textContent).toBe('Купуй рівні будь-яких будівель — рахуються всі.');
    expect(currentRow()).toHaveLength(0);
    // The hint lies outside the list (over the world): nothing inside the tab panel changed.
    expect(list.contains(hint())).toBe(false);
    expect(list.innerHTML).toBe(before);
    fireEvent.pointerDown(hint() ?? document.body);
    expect(hint()).toBeNull();
    fireEvent.click(go(strip()));
    expect(hint()).not.toBeNull();
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Хутір' }), { key: 'ArrowRight' });
    expect(hint()).toBeNull();
  });

  it('a locked Sich goal: its row lit, but the reason said and shown instead of «lit»', () => {
    mount(onStep(game(), 'khortytsia.church1'));
    fireEvent.click(go(strip()));
    expect(tab('Січ').getAttribute('aria-selected')).toBe('true');
    expect(currentRow()[0]?.textContent).toContain('Покрови');
    const reason = 'Ще закрито. Відкриється, коли всі будівлі хутора матимуть рівень 25.';
    expect(readOut()).toBe(reason);
    expect(hint()?.textContent).toBe(reason);
  });

  it('a goal whose row this land does not show: no row lit, the reason instead of «lit»', () => {
    const s = game();
    mount({
      ...s,
      quests: { ...s.quests, chain: { kind: 'generated', goal: { kind: 'sich', id: 'cannonry', level: 1 } } },
    });
    fireEvent.click(go(strip()));
    expect(tab('Січ').getAttribute('aria-selected')).toBe('true');
    expect(currentRow()).toHaveLength(0);
    expect(readOut()).toBe('Ще закрито. Відкриється в 5-му краї.');
    expect(readOut()).not.toContain('підсвічено');
  });

  it('a hire step whose row exists but is not locked says «lit»; a row missing from the DOM is never called lit', () => {
    mount(onStep(game(), 'khortytsia.hire3'));
    fireEvent.click(go(strip()));
    expect(readOut()).toBe('Ціль — на вкладці «Січ», рядок підсвічено.');
  });

  it('the full lines on «Ще» › «Завдання» lead too: the chain step opens «Хутір» on its row', async () => {
    mount(onStep(game(), 'khortytsia.apiary1'));
    const board = await openMorePage('Завдання');
    const [chain] = within(board).getAllByRole('listitem');
    fireEvent.click(go(chain ?? board));
    expect(tab('Хутір').getAttribute('aria-selected')).toBe('true');
    expect(currentRow()[0]?.textContent).toContain('Пасіка');
    expect(readOut()).toBe('Ціль — на вкладці «Хутір», рядок підсвічено.');
  });

  it('the title is a button named for its quest, described by its progress and reward', () => {
    mount(onStep(game(), 'khortytsia.windmill1'));
    const b = go(strip());
    expect(b.getAttribute('aria-label')).toMatch(/^.+ — показати ціль$/);
    const described = (b.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    expect(described).toContain('0 з 1');
  });
});

describe('culture targets lead into «Культура» (M4-16)', () => {
  /** The music branch open (the tavern), glory for its root, every beat seen; `heroes` stored as after their beats. */
  function cultured(extra: Partial<GameState> = {}): GameState {
    const s = game();
    return {
      ...s,
      village: { ...s.village, levels: { ...s.village.levels, tavern: 1 } },
      currencies: { ...s.currencies, glory: Big.from(1e9) },
      story: { seen: [...STORY_BEAT_IDS] },
      ...extra,
    };
  }
  const node = (id: string) => document.querySelector<HTMLElement>(`[data-node="${id}"]`);

  it('«culture1»: the tab, no camera, the node lit with its card open, read out', async () => {
    const onZone = vi.fn();
    mount(onStep(cultured(), 'khortytsia.culture1'), { onZone });
    fireEvent.click(go(strip()));
    expect(tab('Культура').getAttribute('aria-selected')).toBe('true');
    expect(onZone).not.toHaveBeenCalled();
    // Full: the node and its sticky card do not fit a half sheet.
    expect(handleNext()).toBe('Тап — згорнути');
    // The tab is a lazy chunk: the node comes with it, its card open, and only then is it called lit.
    const card = await screen.findByRole('region', { name: 'Кобзарські думи' });
    expect(card.getAttribute('data-card')).toBe('music.dumy');
    expect(node('music.dumy')?.hasAttribute('data-lit')).toBe(true);
    expect(node('music.dumy')?.getAttribute('aria-expanded')).toBe('true');
    await waitFor(
      () => {
        expect(readOut()).toBe('Ціль — на вкладці «Культура», рядок підсвічено.');
      },
      { timeout: 3000 },
    );
  });

  it('«culture1» with the branch still closed: the node, but the branch condition instead of «lit»', async () => {
    const s = cultured();
    mount(
      onStep({ ...s, village: { ...s.village, levels: { ...s.village.levels, tavern: 0 } } }, 'khortytsia.culture1'),
    );
    fireEvent.click(go(strip()));
    await screen.findByRole('region', { name: 'Кобзарські думи' });
    const reason = 'Ще закрито. Відкриється, коли в передмісті стане шинок.';
    await waitFor(
      () => {
        expect(readOut()).toBe(reason);
      },
      { timeout: 3000 },
    );
    expect(hint()?.textContent).toBe(reason);
  });

  it('«Підвищ героя»: the hero’s card lit and current', async () => {
    const s = cultured({ heroes: { otaman: 1 } });
    mount({ ...s, quests: { ...s.quests, chores: { ...s.quests.chores, active: 'chore.hero1', base: 0 } } });
    // The chain step shows on the strip; the chores' own line is on «Ще» › «Завдання».
    const board = await openMorePage('Завдання');
    const chore = within(board).getAllByRole('button', { name: /показати ціль$/ })[1];
    if (!chore) throw new Error('no chore line');
    fireEvent.click(chore);
    expect(tab('Культура').getAttribute('aria-selected')).toBe('true');
    const card = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-target="hero.otaman"]');
      if (!el) throw new Error('no card yet');
      return el;
    });
    expect(card.hasAttribute('data-lit')).toBe(true);
    expect(card.getAttribute('aria-current')).toBe('true');
  });
});
