// @vitest-environment jsdom
// The section рушник is a stamp on a page's FIRST heading only (owner decision (b), 2026-12-04; ADR 014 «As built»,
// SPEC §6.1): every later heading of the same page or window is plain ochre words. Each page with section headings is
// rendered here; a second stamp, or a stamp on a later heading, fails.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyOffline } from '../../../src/core/offline.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { Panel } from '../../../src/ui/components/Panel.tsx';
import { ReturnModal } from '../../../src/ui/components/ReturnModal.tsx';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { GameProvider } from '../../../src/ui/hooks/useGame.ts';
import { openMorePage } from './morePage.ts';
import { withOwnLevels } from '../core/land1.ts';

vi.stubGlobal('fetch', () => new Promise(() => undefined));

const T0 = 1_763_400_000_000;
const HOUR = 3_600_000;

afterEach(cleanup);

function mountPanel(state: GameState, now: number) {
  render(
    <GameProvider store={createStore(state)} now={() => now}>
      <Panel />
    </GameProvider>,
  );
}

/**
 * The page's section headings in document order (every heading under `root` but the window's own title — its name, on
 * the title plaque), and the section stamps under `root`.
 */
function headingsOf(root: HTMLElement) {
  const title = root.getAttribute('aria-labelledby');
  const headings = [...root.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6, [role="heading"]')].filter(
    (h) => title === null || h.id !== title,
  );
  const stamps = [...root.querySelectorAll<HTMLElement>('[data-rushnyk="section"]')];
  return { headings, stamps };
}

/** Exactly one stamp, inside the first heading; at least `min` headings on the page (so «later» ones exist). */
function expectStampOnFirstOnly(root: HTMLElement, min: number) {
  const { headings, stamps } = headingsOf(root);
  expect(headings.length).toBeGreaterThanOrEqual(min);
  expect(stamps).toHaveLength(1);
  expect(headings[0]?.contains(stamps[0] ?? null)).toBe(true);
  for (const later of headings.slice(1)) expect(later.querySelector('[data-rushnyk]')).toBeNull();
}

describe('the section рушник: a stamp on the first heading of a page only (owner decision 2026-12-04)', () => {
  it('«Ще › Налаштування»: the language heading has it; format, screen, sound, offline, transfer, reset — plain', async () => {
    mountPanel(createInitialState({ seed: 5, now: T0 }), T0);
    const page = await openMorePage('Налаштування');
    expectStampOnFirstOnly(page, 7);
    expect(headingsOf(page).headings[0]?.textContent).toBe('Мова');
  });

  it('«Ще › Крамниця»: «За писанки» stamped, «Прикраси» and «Покупки» plain (M8-12, M8-19)', async () => {
    mountPanel(createInitialState({ seed: 5, now: T0 }), T0);
    const page = await openMorePage('Крамниця');
    expectStampOnFirstOnly(page, 3);
    expect(headingsOf(page).headings[0]?.textContent).toBe('За писанки');
  });

  it('«Ще › Про гру»: libraries stamped, font and references plain', async () => {
    mountPanel(createInitialState({ seed: 5, now: T0 }), T0);
    const page = await openMorePage('Про гру');
    expectStampOnFirstOnly(page, 3);
  });

  it('«Культура»: «Герої» stamped, «Гілки культури» plain', async () => {
    const s = presetState('culture', 1, FROZEN_NOW);
    mountPanel(s, FROZEN_NOW);
    fireEvent.click(screen.getByRole('tab', { name: 'Культура' }));
    const panel = screen.getByRole('tabpanel');
    const branches = await within(panel).findByRole('region', { name: 'Гілки культури' });
    expectStampOnFirstOnly(panel, 2);
    expect(headingsOf(branches).stamps).toHaveLength(0);
  });

  it('the return window: «Що далі» is its first heading, stamped', () => {
    const farm = createInitialState({ seed: 9, now: T0 });
    const back = applyOffline({ ...farm, village: withOwnLevels(farm.village, { field: 20 }) }, T0 + 2 * HOUR).state;
    render(
      <GameProvider store={createStore(back)} now={() => T0 + 2 * HOUR}>
        <ReturnModal />
      </GameProvider>,
    );
    expectStampOnFirstOnly(screen.getByRole('dialog'), 1);
  });
});
