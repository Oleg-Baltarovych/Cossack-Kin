// Notifications in the real page (plan M6-12; ADR 027, SPEC §3.9) on the scripted mock (`?notify=`): the soft card comes
// once a raid is back and nothing is planned before «Так»; the Settings switch turns the plan off and on; a system that
// refuses is explained; a web page without notifications shows neither the card nor the switch.
import type { Page } from '@playwright/test';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

const planned = (page: Page) => page.evaluate(() => window.__CK_GAME__?.notifications().map((n) => n.id) ?? []);
const card = (page: Page) => page.getByRole('dialog', { name: 'Сповіщати?' });

test.describe('M6-12 notifications', () => {
  test('nothing is planned before «Так»; the switch turns the plan off and on', async ({ page }) => {
    await gotoReady(page, '/?state=raids&seed=5&time=13:00&freeze&ui=1&notify=ask');
    await expect(card(page)).toBeVisible();
    expect(await planned(page)).toEqual([]);
    await card(page).getByRole('button', { name: 'Так' }).click();
    await expect(card(page)).toBeHidden();
    await expect.poll(() => planned(page)).not.toEqual([]);

    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    const toggle = settings.getByRole('switch', { name: 'Сповіщення' });
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => planned(page)).toEqual([]);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => planned(page)).not.toEqual([]);
  });

  test('a system refusal leaves nothing planned, and Settings says why', async ({ page }) => {
    await gotoReady(page, '/?state=raids&seed=5&time=13:00&freeze&ui=1&notify=denied');
    await card(page).getByRole('button', { name: 'Так' }).click();
    await expect(card(page)).toBeHidden();
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    await expect(settings.getByRole('switch', { name: 'Сповіщення' })).toHaveAttribute('aria-checked', 'false');
    await expect(settings.getByText(/^Телефон не дозволяє/u)).toBeVisible();
    expect(await planned(page)).toEqual([]);
  });

  test('the web page has no card and no switch', async ({ page }) => {
    await gotoReady(page, '/?state=raids&seed=5&time=13:00&freeze&ui=1');
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    await expect(settings.getByRole('switch', { name: 'Вібрація' })).toBeVisible();
    await expect(settings.getByRole('switch', { name: 'Сповіщення' })).toHaveCount(0);
    await expect(card(page)).toHaveCount(0);
  });
});
