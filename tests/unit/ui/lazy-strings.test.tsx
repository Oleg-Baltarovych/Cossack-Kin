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
