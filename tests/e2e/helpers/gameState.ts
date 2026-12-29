// The live game's state and the stored slots, for specs that compare them (settings flows, transfers).
import type { Page } from '@playwright/test';
import { chooseSave } from '../../../src/core/save/load.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import { type GameState } from '../../../src/core/state.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';

/** The page's game state through the dev/test hook, validated as a save would be. */
export async function gameState(page: Page): Promise<GameState> {
  const r = validateState(JSON.parse(await page.evaluate(() => window.__CK_GAME__?.state() ?? 'null')));
  if (!r.ok) throw new Error(`page state invalid: ${r.error.reason} at ${r.error.path}`);
  return r.state;
}

export interface Stored {
  readonly prefs: string | null;
  readonly a: string | null;
  readonly b: string | null;
}

/** `ck.prefs` and both save slots, byte for byte. */
export const stored = (page: Page): Promise<Stored> =>
  page.evaluate(() => ({
    prefs: localStorage.getItem('ck.prefs'),
    a: localStorage.getItem('ck.save_a'),
    b: localStorage.getItem('ck.save_b'),
  }));

/** The game the next boot would load from the slots (the real choice, ADR 017: the last write). */
export function newestSaved(slots: Pick<Stored, 'a' | 'b'>): GameState | null {
  const choice = chooseSave(slots.a, slots.b, MIGRATIONS);
  return choice.kind === 'loaded' ? choice.state : null;
}

/** Dispatches one action in the page; the event types it produced. */
export const dispatch = (page: Page, action: Parameters<NonNullable<Window['__CK_GAME__']>['dispatch']>[0]) =>
  page.evaluate((a) => window.__CK_GAME__?.dispatch(a) ?? [], action);

/** Puts `save` into slot A before the page's scripts, once a tab: a reload finds what the game itself wrote. */
export async function seedSaveOnce(page: Page, save: string): Promise<void> {
  await page.addInitScript((text) => {
    if (sessionStorage.getItem('e2e.seeded') !== null) return;
    sessionStorage.setItem('e2e.seeded', '1');
    localStorage.setItem('ck.save_a', text);
  }, save);
}
