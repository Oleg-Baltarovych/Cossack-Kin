// @vitest-environment jsdom
// «Ще › Досягнення» (plan M6-15; SPEC §3.9): all 52 shown, what can be taken first, what is taken last; a claim pays its
// pysanky, moves the row and hands the focus on; the entry's dot follows, the tab's does not.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACHIEVEMENTS } from '../../../src/content/meta.ts';
import type { GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { achievementCount } from '../../../src/core/systems/meta-actions.ts';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { menuEntry, openMorePage } from './morePage.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));
afterEach(cleanup);

function game(stats: Partial<GameState['stats']>, claimed: GameState['achievements'] = []): GameState {
  const s = presetState('fresh', 1, FROZEN_NOW);
  return { ...s, stats: { ...s.stats, ...stats }, achievements: claimed };
}
function mount(state: GameState) {
  const store = createStore(state);
  render(
    <GameProvider store={store} now={() => FROZEN_NOW}>
      <Panel />
    </GameProvider>,
  );
  return store;
}
const rows = (root: HTMLElement, section?: string): string[] =>
  [...root.querySelectorAll<HTMLElement>(`${section ? `[data-section="${section}"] ` : ''}[data-achievement]`)].map(
    (r) => r.dataset.achievement ?? '',
  );
const sections = (root: HTMLElement): string[] =>
  [...root.querySelectorAll<HTMLElement>('[data-section]')].map((s) => s.dataset.section ?? '');

describe('«Досягнення»', () => {
  it('all 52, each once; claimable first, claimed last, the rest by theme with its progress', async () => {
    mount(game({ storks: 30, newsAnswered: 5, purchases: 40 }, ['news1']));
    const page = await openMorePage('Досягнення');
    expect(ACHIEVEMENTS.list).toHaveLength(52);
    expect(rows(page).sort()).toEqual(ACHIEVEMENTS.list.map((a) => a.id).sort());
    expect(sections(page)).toEqual(['ready', 'farm', 'army', 'culture', 'nature', 'kin', 'days', 'claimed']);
    expect(rows(page, 'ready')).toEqual(['purchases10', 'storks1', 'storks25']);
    expect(rows(page, 'claimed')).toEqual(['news1']);
    // One heading a section, the stamp on the first.
    expect(page.querySelectorAll('[data-rushnyk="section"]')).toHaveLength(1);
    const news = page.querySelector('[data-achievement="news30"]');
    expect(news?.textContent).toContain('5 з 30');
    expect(news?.querySelector<HTMLElement>('[aria-hidden="true"] > span')?.style.width).toBe('16%');
    expect(news?.querySelector('button')).toBeNull();
    expect(page.textContent).toContain('Забрано 1 з 52');
    // Nothing overflows its counter: capped at the goal.
    expect(page.querySelector('[data-achievement="purchases100"]')?.textContent).toContain('40 з 100');
  });

  it('«Забрати» pays its pysanky as shown, once; the row goes to the end, the focus to the next one to take', async () => {
    const store = mount(game({ storks: 30, purchases: 40 }));
    const page = await openMorePage('Досягнення');
    const def = ACHIEVEMENTS.list.find((a) => a.id === 'storks1');
    if (!def) throw new Error('storks1');
    expect(achievementCount(store.getState(), def.counter)).toBeGreaterThanOrEqual(def.n);
    const before = store.getState().currencies.pysanky;
    const button = within(page).getByRole('button', { name: /^Забрати за «Лелека прилетів»: / });
    fireEvent.click(button);
    expect(store.getState().currencies.pysanky).toBe(before + def.pysanky);
    expect(rows(page, 'claimed')).toEqual(['storks1']);
    expect(rows(page, 'ready')).toEqual(['purchases10', 'storks25']);
    expect(document.activeElement).toBe(within(page).getByRole('button', { name: /«Лелечий приятель»/ }));
    expect(page.querySelector('[role="status"]')?.textContent).toMatch(/^«Лелека прилетів»: нагорода — 1.писанка$/);
    expect(page.querySelector('[data-gain]')?.textContent).toBe(`+${String(def.pysanky)}`);
    fireEvent.click(within(page).getByRole('button', { name: /«Лелечий приятель»/ }));
    fireEvent.click(within(page).getByRole('button', { name: /«Господар»/ }));
    // None left: the focus stays on the page, not on <body>.
    expect(document.activeElement).toBe(page);
    expect(sections(page)[0]).toBe('farm');
  });

  it('the entry has the dot while one can be taken; the tab never lights for it (SPEC §3.9)', async () => {
    const store = mount(game({ storks: 1 }));
    fireEvent.click(screen.getByRole('tab', { name: 'Ще' }));
    const entry = await menuEntry('Досягнення');
    expect(entry.querySelector('[data-dot]')).not.toBeNull();
    expect(entry.textContent).toContain('Нагорода чекає');
    fireEvent.click(entry);
    const page = await screen.findByRole('region', { name: 'Досягнення' });
    fireEvent.click(within(page).getByRole('button', { name: /^Забрати за/ }));
    expect(store.getState().achievements).toEqual(['storks1']);
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'Назад до меню «Ще»' }));
    });
    expect((await menuEntry('Досягнення')).querySelector('[data-dot]')).toBeNull();
  });
});
