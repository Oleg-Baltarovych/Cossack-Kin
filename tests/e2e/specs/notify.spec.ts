// Notifications in the real page (plan M6-12; ADR 027, SPEC §3.9) on the scripted mock (`?notify=`): the soft card comes
// once the first raid was claimed; alerts are planned only while the page is hidden and only after a «Так»; the Settings switch; a
// system that refuses is explained; a web page without notifications shows neither the card nor the switch.
import type { Page } from '@playwright/test';
import { NOTIFY } from '../../../src/content/meta-time.ts';
import { steadyModifiers } from '../../../src/core/modifiers.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import type { GameState } from '../../../src/core/state.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

const planned = (page: Page) =>
  page.evaluate(() => window.__CK_GAME__?.notifications().map(({ id, at }) => ({ id, at })) ?? []);
const card = (page: Page) => page.getByRole('dialog', { name: 'Сповіщати?' });

async function gameState(page: Page): Promise<GameState> {
  const r = validateState(JSON.parse(await page.evaluate(() => window.__CK_GAME__?.state() ?? 'null')));
  if (!r.ok) throw new Error(`page state invalid: ${r.error.reason} at ${r.error.path}`);
  return r.state;
}

async function setVisibility(page: Page, state: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

test.describe('M6-12 notifications', () => {
  test('«Так» on the card: nothing on screen, the raids once hidden, nothing again on the way back', async ({
    page,
  }) => {
    await gotoReady(page, '/?state=raids&seed=5&time=13:00&ui=1&notify=ask');
    await expect(card(page)).toBeVisible();
    await setVisibility(page, 'hidden');
    expect(await planned(page)).toEqual([]);
    await setVisibility(page, 'visible');
    await card(page).getByRole('button', { name: 'Так' }).click();
    await expect(card(page)).toBeHidden();
    expect(await planned(page)).toEqual([]);
    await setVisibility(page, 'hidden');
    await expect.poll(async () => (await planned(page)).map((p) => p.id)).toContain('raid.0');
    await setVisibility(page, 'visible');
    await expect.poll(() => planned(page)).toEqual([]);
  });

  test('«Комора майже повна» counts from the moment of leaving; the switch turns it off', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-06-10T09:00:00Z') });
    await gotoReady(page, '/?state=mid&seed=5&time=13:00&ui=1&notify=ask');
    const start = (await gameState(page)).time.lastSeen;
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    const toggle = settings.getByRole('switch', { name: 'Сповіщення' });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.clock.runFor(5_000);
    await expect.poll(async () => (await gameState(page)).time.lastSeen).toBeGreaterThanOrEqual(start + 5_000);

    await setVisibility(page, 'hidden');
    await expect.poll(async () => (await planned(page)).map((p) => p.id)).toContain('storage.0');
    const left = await gameState(page);
    expect((await planned(page)).find((p) => p.id === 'storage.0')?.at).toBe(
      left.time.lastSeen + steadyModifiers(left).offlineCapSec * NOTIFY.storeShare * 1000,
    );

    await setVisibility(page, 'visible');
    await expect.poll(() => planned(page)).toEqual([]);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await setVisibility(page, 'hidden');
    // The plan of a hidden page is made at once: a second look after a round trip is enough.
    await gameState(page);
    expect(await planned(page)).toEqual([]);
  });

  test('a system refusal leaves nothing planned, and Settings says why', async ({ page }) => {
    await gotoReady(page, '/?state=raids&seed=5&time=13:00&ui=1&notify=denied');
    await card(page).getByRole('button', { name: 'Так' }).click();
    await expect(card(page)).toBeHidden();
    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    await expect(settings.getByRole('switch', { name: 'Сповіщення' })).toHaveAttribute('aria-checked', 'false');
    await expect(settings.getByText(/^Телефон не дозволяє/u)).toBeVisible();
    await setVisibility(page, 'hidden');
    await gameState(page);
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
