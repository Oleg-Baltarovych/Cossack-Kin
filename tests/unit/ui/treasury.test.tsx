// @vitest-environment jsdom
// «Ще › Скарбниця» (plan M3-12, §0.1 П5, SPEC §3.4): the relic collection — found ones with their bonus and fact,
// unfound ones as a silhouette with where to look (from the shortest tier that can find one) and, when the pity makes
// the next find sure, «реліквія близько» — the same fact as the map card.
import { cleanup, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
// A no-break space keeps «+5 %» on one line (M3-12 review).
import { NBSP } from '../../../src/i18n/index.ts';
import { pityThreshold, relicsOfLand, type RelicId } from '../../../src/content/relics.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { openMorePage } from './morePage.ts';
import { moved } from '../core/prestige-states.ts';

const T0 = 1_763_400_000_000;
/** Land 1's relics: these games are in Khortytsia (M5-13: the treasury lists the land's own and the found ones). */
const RELIC_DEFS = relicsOfLand('khortytsia');

// The atlases never arrive (an icon keeps its box and id while the page loads lazily, UI-11): pictures by id.
vi.stubGlobal('fetch', () => new Promise(() => undefined));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);

function game(relics: readonly RelicId[], pity = 0, lang: 'uk' | 'en' = 'uk'): GameState {
  const s = createInitialState({ seed: 5, now: T0 });
  return { ...s, relics, raids: { ...s.raids, pity }, settings: { ...s.settings, lang } };
}

function mount(state: GameState) {
  render(
    <GameProvider store={createStore(state)} now={() => T0}>
      <Panel />
    </GameProvider>,
  );
  return openMorePage(/^(Скарбниця|Treasury)$/);
}

afterEach(cleanup);

describe('Скарбниця (M3-12)', () => {
  it('a found relic: its name, its bonus and fact; an unfound one: a silhouette and where to look', async () => {
    const box = await mount(game(['porokhivnytsia']));
    expect(box.textContent).toContain(`Знайдено 1 з ${String(RELIC_DEFS.length)}`);
    const items = within(within(box).getByRole('list', { name: 'Реліквії' })).getAllByRole('listitem');
    expect(items).toHaveLength(RELIC_DEFS.length);
    const [pernach, flask] = items as [HTMLElement, HTMLElement];
    expect(flask.textContent).toContain('Порохівниця');
    expect(flask.textContent).toContain(`+10${NBSP}% здобичі`);
    expect(flask.textContent).toContain('з рогу');
    expect(flask.querySelector('[data-icon="porokhivnytsia"]')).not.toBeNull();
    // The unfound one gives away neither its name nor its bonus — only its outline and the hint.
    expect(pernach.textContent).toContain('Невідома реліквія');
    expect(pernach.textContent).toContain(`Трапляється в походах — 30${NBSP}хвилин і довше`);
    // Each silhouette names its own shortest tier, in a form that reads right for any duration («1 година і довше»).
    const kobza = items.find((li) => li.querySelector('[data-icon="kobza-unknown"]') !== null);
    expect(kobza?.textContent).toContain(`Трапляється в походах — 1${NBSP}година і довше`);
    expect(pernach.textContent).not.toContain('Пернач');
    expect(pernach.textContent).not.toContain('сили');
    expect(pernach.querySelector('[data-icon="pernach-unknown"]')).not.toBeNull();
    expect(box.textContent).not.toContain('реліквія близько');
  });

  it('the pity: one qualifying success short — «Старі козаки кажуть: реліквія близько»', async () => {
    const box = await mount(game([], pityThreshold(0) - 1));
    expect(box.textContent).toContain('Знайдено 0 з');
    expect(box.textContent).toContain('Старі козаки кажуть: реліквія близько');
  });

  it('every relic found: says so, no hint; English', async () => {
    const all = RELIC_DEFS.map((r) => r.id);
    const box = await mount(game(all));
    expect(box.textContent).toContain('Усі реліквії краю знайдено');
    expect(box.textContent).not.toContain('Трапляється');
    cleanup();
    const en = await mount(game([], 0, 'en'));
    expect(en.textContent).toContain('Found 0 of');
    expect(en.textContent).toContain('Unknown relic');
    expect(en.textContent).not.toMatch(/\p{Script=Cyrillic}/u);
  });

  it('land 2 (M5-13): the found land-1 relic and land 2’s two silhouettes with their own tiers', async () => {
    const s = moved(8);
    const box = await mount({ ...s, relics: ['pernach'], settings: { ...s.settings, lang: 'uk' } });
    const items = within(within(box).getByRole('list', { name: 'Реліквії' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]?.querySelector('[data-icon="pernach"]')).not.toBeNull();
    expect(items[1]?.querySelector('[data-icon="tulumbas-unknown"]')).not.toBeNull();
    expect(items[2]?.querySelector('[data-icon="pechatka-unknown"]')).not.toBeNull();
    expect(items[1]?.textContent).toContain(`Трапляється в походах — 30${NBSP}хвилин і довше`);
    expect(items[2]?.textContent).toContain(`Трапляється в походах — 1${NBSP}година і довше`);
    expect(box.textContent).toContain('Знайдено 1 з 3');
  });
});
