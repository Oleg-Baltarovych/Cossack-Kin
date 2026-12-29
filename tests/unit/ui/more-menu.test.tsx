// @vitest-environment jsdom
// «Ще» as a menu of pages (plan M4.5 UI-11, SPEC §6.1 «Оболонка M4.5», Q4/Q5/Q14/Q20): the offline limit on top, four
// entries in order, a page in the same sheet at full height under «‹ Назад»; «‹ Назад», Esc and the system back return
// to the menu one layer per press (focus on the page's entry), the next Esc collapses the sheet; a tab press drops the
// page and «Ще» always opens its menu; «Завдання» carries the red dot and still says what it is; the chain done shows
// its own line; «Про гру» names the author, the version and every runtime library with its licence.
import { readFileSync } from 'node:fs';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHORES } from '../../../src/content/quests.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { CREDITS } from '../../../src/ui/components/AboutPage.tsx';
import { Panel, type PanelProps } from '../../../src/ui/components/Panel.tsx';
import { appBackStack } from '../../../src/ui/backStack.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { menuEntry, openMorePage } from './morePage.ts';
import { withOwnLevels } from '../core/land1.ts';

const T0 = 1_763_400_000_000;

vi.stubGlobal('fetch', () => new Promise(() => undefined));

const game = (): GameState => createInitialState({ seed: 5, now: T0 });

/** The chain's first step done (its field bought): a claim waits on the chain. */
const fieldBuilt = (s: GameState): GameState => ({
  ...s,
  village: withOwnLevels(s.village, { field: 1 }),
});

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
  it('Завдання · Календар · Вісті дня · Досягнення · Крамниця · Скарбниця · Налаштування · Про гру first, each with its line; the offline limit is in Settings', async () => {
    mount(game());
    fireEvent.click(moreTab());
    const list = await menu();
    const entries = within(list).getAllByRole('button');
    expect(entries.map((b) => b.getAttribute('data-more'))).toEqual([
      'quests',
      'calendar',
      'news',
      'achievements',
      'shop',
      'treasury',
      'settings',
      'about',
    ]);
    // Each entry is named by its page alone; its quiet line is the description.
    for (const name of [
      'Завдання',
      'Календар',
      'Вісті дня',
      'Досягнення',
      'Крамниця',
      'Скарбниця',
      'Налаштування',
      'Про гру',
    ])
      expect(within(list).getByRole('button', { name })).toBeTruthy();
    const about = within(list).getByRole('button', { name: 'Про гру' });
    expect(document.getElementById(about.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Автор, ліцензії, версія',
    );
    expect(screen.queryByRole('group', { name: 'Поки тебе немає' })).toBeNull();
    // No page head on the menu.
    expect(screen.queryByRole('button', { name: 'Назад до меню «Ще»' })).toBeNull();
    const settings = await openMorePage('Налаштування');
    expect(within(settings).getByRole('group', { name: 'Поки тебе немає' })).toBeTruthy();
  });

  it('«‹ Назад»: its name holds its visible word in uk and en (label in name)', async () => {
    mount(game());
    await openMorePage('Скарбниця');
    const uk = backButton();
    expect(uk.getAttribute('aria-label')).toContain(uk.textContent.trim());
    cleanup();
    mount({ ...game(), settings: { ...game().settings, lang: 'en' } });
    await openMorePage('Treasury');
    const en = screen.getByRole('button', { name: 'Back to the «More» menu' });
    expect(en.textContent.trim()).toBe('Back');
    expect(en.getAttribute('aria-label')).toContain('Back');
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
    // The news on top, and the entry still says what the page is.
    expect(document.getElementById(quests.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      'Нагорода чекаєНаказ кошового й справи',
    );
    // One dot only: the tab's own dot is for the sheet down (core tabMarks).
    expect(document.querySelectorAll('[data-dot]')).toHaveLength(1);
    expect((await menuEntry('Скарбниця')).querySelector('[data-dot]')).toBeNull();
  });

  it('no claim: no dot on «Завдання»', async () => {
    mount(game());
    fireEvent.click(moreTab());
    expect((await menuEntry('Завдання')).querySelector('[data-dot]')).toBeNull();
  });

  it('the sheet down with a claim: the dot on the tab, and «Ще» still opens its menu (the dot on «Завдання»)', async () => {
    mount(fieldBuilt(game()), { initial: 'collapsed' });
    expect(moreTab().querySelector('[data-dot]')).not.toBeNull();
    fireEvent.click(moreTab());
    const list = await menu();
    expect(within(list).getByRole('button', { name: 'Завдання' }).querySelector('[data-dot]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Назад до меню «Ще»' })).toBeNull();
  });

  it('«Завдання» with the chain all done: its line says so, the chore stands under it', async () => {
    const s = game();
    mount({ ...s, quests: { ...s.quests, chain: { kind: 'done' } } });
    const page = await openMorePage('Завдання');
    expect(page.querySelector('[data-done]')?.textContent).toBe('Усі накази кошового виконано.');
    expect(page.querySelector('[data-quest="chore"]')?.textContent).toMatch(/Справа: \d+ з \d+/);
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
    expect(page.querySelector('[data-version]')?.textContent).toBe(`Версія ${__CK_VERSION__}`);
    expect(page.textContent).toContain(`Версія ${__CK_VERSION__}`);
    for (const c of CREDITS) {
      expect(page.textContent).toContain(c.name);
      expect(page.textContent).toContain(`Ліцензія ${c.license}, ${c.holder}`);
    }
    expect(page.textContent).toContain('Press Start 2P');
    expect(page.textContent).toContain('SIL OFL 1.1');
    expect(page.textContent).toContain('суспільне надбання');
  });

  it('credits every dependency of package.json, and copied code only from THIRD_PARTY.md', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };
    const packages = CREDITS.flatMap((c) => (c.pkg === null ? [] : [c.pkg]));
    expect([...packages].sort()).toEqual(Object.keys(pkg.dependencies).sort());
    const third = readFileSync('THIRD_PARTY.md', 'utf8');
    for (const c of CREDITS) if (c.pkg === null) expect(third).toContain(c.name);
  });

  it('en: the author line as the owner writes it', async () => {
    mount({ ...game(), settings: { ...game().settings, lang: 'en' } });
    const page = await openMorePage('About');
    expect(page.textContent).toContain('Author: Oleg Baltarovych');
  });
});
