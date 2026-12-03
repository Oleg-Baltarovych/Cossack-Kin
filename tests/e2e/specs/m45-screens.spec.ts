// Linux baselines of the M4.5 shell screens that had none (plan UI-16): the HUD + five-tab bar with the raid dot, the
// locked «Культура» and «Край» of a new game, the two HUD explanation windows (UI-09) and the return window with
// «Що далі» (UI-13). uk, 13:00, frozen, `still`; compared on Linux only (helpers/baseline.ts).
import type { Page } from '@playwright/test';
import { expectBaseline } from '../helpers/baseline.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

const url = (state: string) => `/?time=13:00&freeze&seed=1&state=${state}&ui=1&lang=uk&still`;

test.describe('UI-16 shell baselines @screens', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z').getTime());
  });

  const settle = (page: Page) =>
    page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

  test('HUD, tab bar and the raid dot (uk)', async ({ page }) => {
    await gotoReady(page, url('raids'));
    await page.getByRole('tab', { name: 'Хутір' }).click();
    await settle(page);
    await expectBaseline(page, 'ui16-shell-raids');
  });

  test('a new game: «Культура» and «Край» locked (uk)', async ({ page }) => {
    await gotoReady(page, url('fresh'));
    await page.keyboard.press('Escape');
    await settle(page);
    await expectBaseline(page, 'ui16-shell-fresh');
  });

  for (const [name, chip, title] of [
    ['kharch', /^Харч .* — пояснення$/, 'Харч'],
    ['defence', /^Оборона .* — пояснення$/, 'Оборона'],
  ] as const)
    test(`the ${name} explanation window (uk)`, async ({ page }) => {
      await gotoReady(page, url('raids'));
      await page.locator('header').getByRole('button', { name: chip }).click();
      await expect(page.getByRole('dialog', { name: title, exact: true })).toBeVisible();
      await settle(page);
      await expectBaseline(page, `ui16-explain-${name}`);
    });

  test('the return window with «Що далі» (uk)', async ({ page }) => {
    await gotoReady(page, url('away'));
    await expect(page.getByRole('dialog', { name: 'З поверненням!' })).toBeVisible();
    await settle(page);
    await expectBaseline(page, 'ui16-return');
  });
});
