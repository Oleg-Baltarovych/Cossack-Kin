// The phone's shell in the real page: the storage (plan M9-03, ADR 034) and «Зберегти файлом» (M9-04). The page is told
// it is a native shell, so main.tsx opens Capacitor Preferences before it reads anything. The plugins are the real
// packages; here their own web sides stand for the phone: Preferences keeps `CapacitorStorage.*` keys, so what the game
// keeps, and where, can be seen; Share asks `navigator.share`.
import type { Page } from '@playwright/test';
import { levelOf } from '../../../src/core/levels.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import type { GameState } from '../../../src/core/state.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { openMorePage } from '../helpers/more.ts';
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

/** The page believes it runs in the phone's shell; the plugins' own web sides stand for the phone. */
const asPhone = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    Object.assign(window, {
      Capacitor: { isNativePlatform: () => true },
      CapacitorCustomPlatform: { name: 'phone', plugins: {} },
    });
  });

test.describe('M9-03, M9-04 the phone shell', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('the game and the settings live in Preferences and come back after a restart', async ({ page }) => {
    await asPhone(page);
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

  test('«Зберегти файлом» opens the share sheet, not a download', async ({ page }) => {
    await asPhone(page);
    await page.addInitScript(() => {
      Object.assign(navigator, {
        share: (data: ShareData) => {
          document.documentElement.dataset['shared'] = data.title;
          return Promise.resolve();
        },
      });
    });
    let downloads = 0;
    page.on('download', () => (downloads += 1));
    await page.goto('/?time=13:00&seed=3&ui=1');
    await waitReady(page);
    await closeWelcome(page);
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    await settings.getByRole('button', { name: 'Зберегти файлом' }).click();
    await expect(settings.getByText('Файл cossack-kin-save.txt передано.')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-shared', 'cossack-kin-save.txt');
    expect(downloads).toBe(0);
  });
});
