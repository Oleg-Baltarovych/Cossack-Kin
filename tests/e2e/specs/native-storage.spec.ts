// The phone's storage in the real page (plan M9-03, ADR 034): the page is told it is a native shell, so main.tsx opens
// Capacitor Preferences before it reads anything. The plugin is the real package; here its own web side stands for the
// phone's disk (keys `CapacitorStorage.*`), so what the game keeps, and where, can be seen.
import type { Page } from '@playwright/test';
import { levelOf } from '../../../src/core/levels.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import type { GameState } from '../../../src/core/state.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { closeWelcome } from '../helpers/story.ts';
import { expect, test } from '../helpers/test.ts';
import { waitReady } from '../helpers/world.ts';

const DISK = 'CapacitorStorage.';

async function gameState(page: Page): Promise<GameState> {
  const r = validateState(JSON.parse(await page.evaluate(() => window.__CK_GAME__?.state() ?? 'null')));
  if (!r.ok) throw new Error(`page state invalid: ${r.error.reason} at ${r.error.path}`);
  return r.state;
}
const keys = (page: Page): Promise<string[]> => page.evaluate(() => Object.keys(localStorage).sort());

test.describe('M9-03 the phone storage', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('the game and the settings live in Preferences and come back after a restart', async ({ page }) => {
    await page.addInitScript(() => {
      Object.assign(window, {
        Capacitor: { isNativePlatform: () => true },
        CapacitorCustomPlatform: { name: 'phone', plugins: { Preferences: {} } },
      });
    });
    await page.goto('/?time=13:00&seed=3&ui=1');
    await waitReady(page);
    await closeWelcome(page);
    await page.getByRole('button', { name: /^Купити .*Пшеничне поле/ }).click();
    const before = await gameState(page);
    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ music: 2 }));

    await page.reload();
    await waitReady(page);
    const after = await gameState(page);
    expect(after.seed).toBe(before.seed);
    expect(levelOf(after.village, 'field')).toBe(1);
    expect(await page.evaluate(() => window.__CK_GAME__?.prefs.get().music)).toBe(2);
    const kept = await keys(page);
    expect(kept).toEqual(expect.arrayContaining([`${DISK}ck.prefs`, `${DISK}ck.save_a`]));
    expect(kept.filter((key) => key.startsWith('ck.'))).toEqual([]);
  });
});
