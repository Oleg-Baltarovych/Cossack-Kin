// «Назад» and Esc (plan M4.5 UI-04, SPEC §6.7 Q14): one stack closes the topmost window. The web build keeps one guard
// history entry (same URL) only while a window is open: the browser's Back closes the window and the page stays; with
// nothing open Back leaves as it always did (no trap); a reload with a window open leaves one plain entry.
// Esc with two layers (a window over the open sheet) closes only the window, the next Esc the sheet.
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

const GAME = '/?seed=1&state=mid&ui=1&time=13:00&freeze';

/** A page before the game in history, so «Back with nothing open» has somewhere to go. */
async function fromBlank(page: Page): Promise<void> {
  await page.goto('/luts/1300.png');
  await gotoReady(page, GAME);
}

async function openMap(page: Page) {
  await page.getByRole('tab', { name: 'Січ' }).click();
  await page.getByRole('button', { name: 'Загін 1: обрати похід' }).click();
  const map = page.getByRole('dialog', { name: /^Мапа походів/ });
  await expect(map).toBeVisible();
  return map;
}

const historyLength = (page: Page) => page.evaluate(() => history.length);
const onGame = (page: Page) => page.evaluate(() => new URL(location.href).searchParams.get('state') === 'mid');

test.describe('UI-04 back stack', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('browser Back closes the raid map and stays; with nothing open Back leaves as before', async ({ page }) => {
    await fromBlank(page);
    const before = await historyLength(page);
    const map = await openMap(page);
    await expect.poll(() => historyLength(page)).toBe(before + 1);
    await page.goBack();
    await expect(map).toBeHidden();
    expect(await onGame(page)).toBe(true);
    await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    // Nothing open: no guard is left, so the next Back is the browser's.
    await page.goBack();
    await expect.poll(() => page.evaluate(() => location.pathname)).toBe('/luts/1300.png');
  });

  test('a window closed by its own button drops its guard: Back then leaves at once', async ({ page }) => {
    await fromBlank(page);
    const map = await openMap(page);
    await page.keyboard.press('Escape');
    await expect(map).toBeHidden();
    await expect.poll(() => page.evaluate(() => history.state as unknown)).toBeNull();
    await page.goBack();
    await expect.poll(() => page.evaluate(() => location.pathname)).toBe('/luts/1300.png');
  });

  test('Esc with two layers closes only the top: the sources window, then the sheet', async ({ page }) => {
    await gotoReady(page, GAME);
    const sheet = page.locator('section[data-state]');
    await page.getByRole('tab', { name: 'Січ' }).click();
    await expect(sheet).not.toHaveAttribute('data-state', 'collapsed');
    const state = await sheet.getAttribute('data-state');
    // The «Походи» chip (the HUD has its own power chip since UI-09).
    await page
      .getByRole('tabpanel')
      .getByRole('button', { name: /^Сила війська .* — джерела$/ })
      .click();
    const sources = page.getByRole('dialog', { name: /джерела$/ });
    await expect(sources).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sources).toBeHidden();
    await expect(sheet).toHaveAttribute('data-state', state ?? '');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveAttribute('data-state', 'collapsed');
  });

  test('a reload with a window open leaves a plain entry: Back closes the next window, never the game, then leaves', async ({
    page,
  }) => {
    await fromBlank(page);
    await openMap(page);
    const opened = await historyLength(page);
    await page.reload();
    await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    // The old guard is a plain entry now: the page stays on it (a step back at boot could leave the game, M6-17).
    await expect.poll(() => page.evaluate(() => history.state as unknown)).toBeNull();
    expect(await historyLength(page)).toBe(opened);
    const map = await openMap(page);
    await page.goBack();
    await expect(map).toBeHidden();
    expect(await onGame(page)).toBe(true);
    // One Back over the plain entry changes nothing; the next is the browser's.
    await page.goBack();
    expect(await onGame(page)).toBe(true);
    await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    await page.goBack();
    await expect.poll(() => page.evaluate(() => location.pathname)).toBe('/luts/1300.png');
  });
});
