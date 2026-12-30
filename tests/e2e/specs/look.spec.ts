// The UI's looks (ADR 030) and a card's press (owner 2026-12-30). Every other spec shows the default, dark look; here the
// light one, chosen in the player's record, and «Авто» by the hour. @screens: the light look's baselines.
import type { Page } from '@playwright/test';
import { PREFS_KEY, DEFAULT_PREFS, type LookChoice } from '../../../src/platform/prefs.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { expect, test } from '../helpers/test.ts';
import { cameraSettled, gotoReady } from '../helpers/world.ts';

const choose = (page: Page, look: LookChoice) =>
  page.addInitScript(
    ([key, record]) => {
      localStorage.setItem(key, record);
    },
    [PREFS_KEY, JSON.stringify({ ...DEFAULT_PREFS, look })] as const,
  );
const url = (state: string, time = '13:00') => `/?ui=1&seed=1&freeze&still&time=${time}&state=${state}`;

test.describe('the looks (ADR 030)', () => {
  for (const [look, time, shown] of [
    ['dark', '13:00', 'night'],
    ['light', '23:00', 'day'],
    ['auto', '13:00', 'day'],
    ['auto', '21:30', 'night'],
  ] as const)
    test(`${look} at ${time}: the ${shown} column, and its рушник`, async ({ page }) => {
      await choose(page, look);
      await gotoReady(page, url('mid', time));
      await expect(page.locator('html')).toHaveAttribute('data-look', shown);
      const strip = page.locator('[data-rushnyk="sheet"] [data-frame]');
      await expect(strip).toHaveCSS('border-image-source', shown === 'night' ? /rushnyk-night\.png/ : /rushnyk\.png/);
    });
});

test.describe('a press on a building card shows it in the world', () => {
  const press = (page: Page, id: string) =>
    page.locator(`li[data-building="${id}"]`).click({ position: { x: 150, y: 20 } });
  const at = (page: Page, id: 'field' | 'garden') => page.evaluate((b) => window.__CK__?.buildingAt(b) ?? null, id);
  const sheet = (page: Page) => page.locator('section[data-state]');

  test('the field stands above the list: the list stays; the garden is under it: the sheet goes down', async ({
    page,
  }) => {
    await gotoReady(page, '/?ui=1&seed=1&still&time=13:00&state=mid');
    expect(await at(page, 'field')).toBeNull();
    await press(page, 'field');
    await expect.poll(() => at(page, 'field')).not.toBeNull();
    await expect(sheet(page)).toHaveAttribute('data-state', 'half');

    await press(page, 'garden');
    await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed');
    await expect.poll(() => at(page, 'garden')).not.toBeNull();
  });

  test('the price button on the same card still buys and moves nothing', async ({ page }) => {
    await gotoReady(page, '/?ui=1&seed=1&still&time=13:00&state=mid');
    await cameraSettled(page);
    const row = page.locator('li[data-building="field"]');
    const level = await row.getByText(/^Рів\./).textContent();
    await row.getByRole('button', { name: /^Купити/ }).click();
    await expect(row.getByText(/^Рів\./)).not.toHaveText(level ?? '');
    await expect(sheet(page)).toHaveAttribute('data-state', 'half');
    expect(await at(page, 'field')).toBeNull();
  });
});

test.describe('the light look @screens', () => {
  test.beforeEach(({ page }) => choose(page, 'light'));
  test('the farm list', async ({ page }) => {
    await gotoReady(page, url('mid'));
    await expectBaseline(page, 'look-light-farm');
  });
  test('the return window', async ({ page }) => {
    await gotoReady(page, url('away'));
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectBaseline(page, 'look-light-return');
  });
  test('heroes and the culture tree', async ({ page }) => {
    await gotoReady(page, url('culture'));
    await page.getByRole('tab', { name: 'Культура' }).click();
    await expect(page.locator('[data-culture]')).toBeVisible();
    await expectBaseline(page, 'look-light-culture');
  });
});
