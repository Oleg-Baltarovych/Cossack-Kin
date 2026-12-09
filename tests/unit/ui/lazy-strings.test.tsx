// @vitest-environment jsdom
// Strings by area (M5-02, the start budget): the raids, «Культура» and «Про гру» strings ship in their lazy chunks
// (`src/i18n/areas/<area>.ts`, `addStrings` at import), not in the start table. A smoke check: with the raid chunks
// preloaded and the culture tab and pages loaded, those areas on screen read as text, never as `ui.raids.title`. It
// cannot tell which module registered a table (any loaded chunk does it for all), so it does not prove a start-side
// module safe: that every source naming an area key imports the area itself is tests/unit/i18n/areas.test.ts.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createStore } from '../../../src/core/store.ts';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { GameUi } from '../../../src/ui/App.tsx';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { preloadRaidUi } from '../../../src/ui/raidChunks.ts';
import { openMorePage } from './morePage.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);

afterEach(cleanup);
beforeAll(preloadRaidUi);

/** Text and accessible names that still read as a key of a lazy area (`t` shows a missing key as itself). */
const RAW_KEY =
  /\b(?:ui\.(?:raids|map|chest|treasury|node|hero|heroes)|raid|region|relic|culture|hero|effect|about)\.[\w.]+/u;
function rawKeys(root: HTMLElement): string[] {
  const found: string[] = [];
  const text = root.textContent;
  if (RAW_KEY.test(text)) found.push(text.match(RAW_KEY)?.[0] ?? text);
  for (const el of root.querySelectorAll('[aria-label],[aria-description],[title]'))
    for (const name of ['aria-label', 'aria-description', 'title']) {
      const v = el.getAttribute(name);
      if (v !== null && RAW_KEY.test(v)) found.push(v);
    }
  return found;
}

describe('the lazy areas on screen read as text, never as keys (M5-02)', () => {
  it('«Січ» (the «Походи» block), «Культура», «Скарбниця», «Про гру»', async () => {
    const store = createStore(presetState('culture', 1, FROZEN_NOW));
    render(
      <GameProvider store={store} now={() => store.getState().time.lastSeen}>
        <GameUi world={null} notice="none" />
      </GameProvider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: /^Січ/ }));
    const raids = screen.getByRole('region', { name: 'Походи' });
    expect(within(raids).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(rawKeys(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: /^Культура/ }));
    // The first import of the culture chunk in this file (its transform) can outlast findBy's default second.
    await screen.findByRole('region', { name: 'Гілки культури' }, { timeout: 10_000 });
    expect(rawKeys(document.body)).toEqual([]);
    await openMorePage('Скарбниця');
    expect(rawKeys(document.body)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /Назад/ }));
    await openMorePage('Про гру');
    expect(rawKeys(document.body)).toEqual([]);
  });
});

/** A land's own keys (ADR 019): its buildings, quests, beats, regions, relics, Sich special, water and nets. */
const LAND_KEY =
  /(?:building|quest|story|region|relic|sich|water|nets|glossary)\.velykyi-luh\.[\w.]+|relic\.(?:tulumbas|pechatka)\.[\w.]+/u;

describe('land 2 on screen reads as text once its table is loaded (M5-15)', () => {
  it('the quest strip, the rows, «Січ» and «Скарбниця» with both of its relics found', async () => {
    const { loadLandStrings } = await import('../../../src/i18n/lands.ts');
    const luh = presetState('luh', 1, FROZEN_NOW);
    const store = createStore({ ...luh, relics: ['tulumbas', 'pechatka'] });
    const ui = (
      <GameProvider store={store} now={() => store.getState().time.lastSeen}>
        <GameUi world={null} notice="none" />
      </GameProvider>
    );
    // Without the table the strip shows its key — the check below can see one.
    render(ui);
    expect(document.body.textContent).toMatch(LAND_KEY);
    cleanup();
    await loadLandStrings('velykyi-luh');
    render(ui);
    const landKeys = (): string[] => {
      const found = document.body.textContent.match(LAND_KEY);
      return [...(found ?? []), ...rawKeys(document.body)];
    };
    expect(landKeys()).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: /^Січ/ }));
    expect(landKeys()).toEqual([]);
    await openMorePage('Скарбниця');
    expect(screen.getByText('Тулумбас')).toBeTruthy();
    expect(landKeys()).toEqual([]);
  });
});
