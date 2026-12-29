// M6 baselines the specs of the single features lack (plan M6-17; AC 13): their UI is shot on 390 (and news at 360),
// so here are the other widths. `m6-screens-chip-360` / `-412`: the guest's chip with its «▶», the M6 window under the
// HUD, by day on the narrowest phone and at night on the widest. `m6-screens-sources-360`: all four rows of the day's
// bonuses in «— джерела» on the narrowest phone. Linux baselines: CI only.
import type { Page } from '@playwright/test';
import { expectBaseline } from '../helpers/baseline.ts';
import { moreMenu } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

const only = (width: number): void => {
  test.skip(({ viewport }) => viewport?.width !== width, `baselines on the ${String(width)} project only`);
};

/** The bird of seed 160 nine seconds into its flight (m6-guests). */
async function chip(page: Page, time: string): Promise<void> {
  await gotoReady(page, `/?seed=160&freeze=9&guests=on&still&noswatch&ui=1&state=daily&ads=ready&time=${time}`);
  await page.locator('[data-guest="bird"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-guest-chip="bird"] [data-ad]')).toBeVisible();
  // The keyboard's ring is not what is judged: the chip as a tap leaves it.
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
}

test.describe('M6-17 screens @screens', () => {
  test.describe('360', () => {
    only(360);
    test('the guest’s chip by day', async ({ page }) => {
      await chip(page, '13:00');
      await expectBaseline(page, 'm6-screens-chip');
    });

    test('the four bonuses of the day in «— джерела»', async ({ page }) => {
      // Seed 3 of `state=news`: rain, the deal and the potter's income buff (m6-news); the fair by its «▶».
      await gotoReady(page, '/?seed=3&freeze&still&ui=1&noswatch&state=news&ads=ready&time=13:00');
      await page.getByRole('tab', { name: 'Ще' }).click();
      await moreMenu(page)
        .getByRole('button', { name: /^Вісті дня/u })
        .click();
      await page.locator('[data-news-answer="a"]').getByRole('button').first().click();
      await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: 'Хутір' }).click();
      await page.locator('[data-fair] [data-ad]').click();
      await page.getByRole('button', { name: /^Дохід .* — джерела$/u }).click();
      const box = page.getByRole('dialog', { name: 'Дохід: джерела' });
      await expect(box.locator('[data-row="day"]')).toHaveCount(4);
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      await expectBaseline(page, 'm6-screens-sources');
    });
  });

  test.describe('412', () => {
    only(412);
    test('the guest’s chip at night', async ({ page }) => {
      await chip(page, '23:00');
      await expectBaseline(page, 'm6-screens-chip');
    });
  });
});
