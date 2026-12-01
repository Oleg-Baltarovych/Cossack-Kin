// @vitest-environment jsdom
// «Ще» as a menu of pages (plan M4.5 UI-11, SPEC §6.1 «Оболонка M4.5», Q4/Q5/Q14/Q20): the offline limit on top, four
// entries in order, a page in the same sheet at full height under «‹ Назад»; «‹ Назад», Esc and the system back return
// to the menu one layer per press (focus on the page's entry), the next Esc collapses the sheet; leaving the tab drops
// the page; «Завдання» carries the red dot; the «Ще» dot followed opens «Завдання» with the waiting quest lit; «Про гру»
// names the author, the version and every runtime library with its licence.
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHORES } from '../../../src/content/quests.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { choreQuest } from '../../../src/core/systems/quests.ts';
import { CREDIT_PACKAGES, CREDITS } from '../../../src/ui/components/AboutPage.tsx';
import { Panel, type PanelProps } from '../../../src/ui/components/Panel.tsx';
import { appBackStack } from '../../../src/ui/backStack.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { menuEntry, openMorePage } from './morePage.ts';

const T0 = 1_763_400_000_000;

vi.stubGlobal('fetch', () => new Promise(() => undefined));

const game = (): GameState => createInitialState({ seed: 5, now: T0 });

/** The chain's first step done (its field bought): a claim waits on the chain. */
const fieldBuilt = (s: GameState): GameState => ({
  ...s,
  village: { ...s.village, levels: { ...s.village.levels, field: 1 } },
});

/** The active chore done (the chain step still open): a claim waits on the chore. */
function choreDone(s: GameState): GameState {
  const q = choreQuest(s);
  return { ...s, stats: { ...s.stats, [q.goal.stat]: q.base + q.goal.n } };
}

function mount(state: GameState, props: PanelProps = {}) {
  render(
    <GameProvider store={createStore(state)} now={() => T0}>
      <Panel {...props} />
    </GameProvider>,
  );
}

const sheet = () => document.querySelector('section[data-state]')?.getAttribute('data-state');
const menu = () => screen.findByRole('list', { name: 'Сторінки «Ще»' });
const backButton = () => screen.getByRole('button', { name: 'Назад до меню «Ще»' });
const moreTab = () => screen.getByRole('tab', { name: 'Ще' });

afterEach(cleanup);

describe('«Ще» menu (UI-11)', () => {
  it('the offline limit on top, then Завдання · Скарбниця · Налаштування · Про гру, each with its line', async () => {
    mount(game());
    fireEvent.click(moreTab());
    const list = await menu();
    const entries = within(list).getAllByRole('button');
    expect(entries.map((b) => b.getAttribute('data-more'))).toEqual(['quests', 'treasury', 'settings', 'about']);
    // Each entry is named by its page alone; its quiet line is the description.
    for (const name of ['Завдання', 'Скарбниця', 'Налаштування', 'Про гру'])
      expect(within(list).getByRole('button', { name })).toBeTruthy();
    const about = within(list).getByRole('button', { name: 'Про гру' });
    expect(document.getElementById(about.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Автор, ліцензії, версія',
    );
    expect(screen.getByRole('region', { name: 'Поки тебе немає' })).toBeTruthy();
    // No page head on the menu.
    expect(screen.queryByRole('button', { name: 'Назад до меню «Ще»' })).toBeNull();
  });

  it('an entry opens its page full height under «‹ Назад»; «Назад» returns to the menu, its entry focused', async () => {
    mount(game());
    const page = await openMorePage('Скарбниця');
    expect(sheet()).toBe('full');
    expect(screen.getByRole('heading', { name: 'Скарбниця' })).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Сторінки «Ще»' })).toBeNull();
    expect(page.getAttribute('data-page')).toBe('treasury');
    backButton().focus();
    fireEvent.click(backButton());
    const entry = await menuEntry('Скарбниця');
    await waitFor(() => {
      expect(document.activeElement).toBe(entry);
    });
    expect(sheet()).toBe('full');
  });

  it('Esc: the page → the menu → the sheet collapses (one layer per press)', async () => {
    mount(game());
    await openMorePage('Про гру');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await menu();
    expect(sheet()).toBe('full');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(sheet()).toBe('collapsed');
  });

  it('the system back closes the page only; on the menu the stack is empty (the browser keeps its back)', async () => {
    mount(game());
    await openMorePage('Налаштування');
    expect(appBackStack().size()).toBe(1);
    act(() => {
      appBackStack().back();
    });
    await menu();
    expect(appBackStack().size()).toBe(0);
    expect(sheet()).toBe('full');
  });

  it('the page is UI state only: leaving the tab drops it, «Ще» again shows the menu', async () => {
    mount(game());
    await openMorePage('Скарбниця');
    fireEvent.click(screen.getByRole('tab', { name: 'Хутір' }));
    expect(appBackStack().size()).toBe(0);
    fireEvent.click(moreTab());
    expect(await menu()).toBeTruthy();
    // Choosing «Ще» again on a page also goes back to the menu.
    fireEvent.click(await menuEntry('Про гру'));
    await screen.findByRole('region', { name: 'Про гру' });
    fireEvent.click(moreTab());
    expect(await menu()).toBeTruthy();
  });

  it('«Завдання» carries the red dot while a claim waits (the sheet open), said in its description', async () => {
    mount(fieldBuilt(game()));
    fireEvent.click(moreTab());
    const quests = await menuEntry('Завдання');
    expect(quests.querySelector('[data-dot]')).not.toBeNull();
    expect(document.getElementById(quests.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Є нагорода');
    // One dot only: the tab's own dot is for the sheet down (core tabMarks).
    expect(document.querySelectorAll('[data-dot]')).toHaveLength(1);
    expect((await menuEntry('Скарбниця')).querySelector('[data-dot]')).toBeNull();
  });

  it('no claim: no dot on «Завдання»', async () => {
    mount(game());
    fireEvent.click(moreTab());
    expect((await menuEntry('Завдання')).querySelector('[data-dot]')).toBeNull();
  });

  it('the «Ще» dot followed: the sheet down, a chain claim → «Завдання» at full height, the chain line lit', async () => {
    mount(fieldBuilt(game()), { initial: 'collapsed' });
    expect(moreTab().querySelector('[data-dot]')).not.toBeNull();
    fireEvent.click(moreTab());
    const page = await screen.findByRole('region', { name: 'Завдання' });
    expect(sheet()).toBe('full');
    const lit = await waitFor(() => {
      const el = page.querySelector('[data-lit]');
      if (!el) throw new Error('nothing lit yet');
      return el;
    });
    expect(lit.getAttribute('data-target')).toBe('quest.chain');
  });

  it('a chore claim lights the chore line; back goes to the menu', async () => {
    mount(choreDone(game()), { initial: 'collapsed' });
    fireEvent.click(moreTab());
    const page = await screen.findByRole('region', { name: 'Завдання' });
    await waitFor(() => {
      expect(page.querySelector('[data-lit]')?.getAttribute('data-target')).toBe('quest.chore');
    });
    fireEvent.click(backButton());
    expect(await menu()).toBeTruthy();
  });

  it('with no claim the collapsed «Ще» opens the menu, never a page', async () => {
    const s = game();
    mount(
      { ...s, quests: { ...s.quests, chores: { ...s.quests.chores, claims: CHORES.maxClaimsPerDay } } },
      {
        initial: 'collapsed',
      },
    );
    fireEvent.click(moreTab());
    expect(await menu()).toBeTruthy();
  });
});

describe('«Про гру» (UI-11, Q20)', () => {
  it('the author, the version, every runtime library with its licence, the font under the OFL, the references', async () => {
    mount(game());
    const page = await openMorePage('Про гру');
    expect(page.textContent).toContain('Автор: Олег Балтарович');
    expect(page.textContent).toContain(`Версія ${__CK_VERSION__}`);
    for (const c of CREDITS) {
      expect(page.textContent).toContain(c.name);
      expect(page.textContent).toContain(`Ліцензія ${c.license}, ${c.holder}`);
    }
    expect(page.textContent).toContain('Press Start 2P');
    expect(page.textContent).toContain('SIL OFL 1.1');
    expect(page.textContent).toContain('суспільне надбання');
  });

  it('credits every dependency of package.json, and nothing that is not one or copied code', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };
    const credited = CREDITS.map((c) => CREDIT_PACKAGES[c.name]);
    expect(credited.every((p) => p !== undefined)).toBe(true);
    expect(credited.filter((p): p is string => typeof p === 'string').sort()).toEqual(
      Object.keys(pkg.dependencies).sort(),
    );
    // Copied code (no package) is listed in THIRD_PARTY.md.
    const third = readFileSync('THIRD_PARTY.md', 'utf8');
    for (const c of CREDITS) if (CREDIT_PACKAGES[c.name] === null) expect(third).toContain(c.name);
  });
});
