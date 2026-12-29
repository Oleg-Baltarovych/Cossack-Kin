// M6 baselines the specs of the single features lack (plan M6-17; AC 13): their UI is shot on 390 (and news at 360),
// so here are the other widths. `m6-screens-chip-360` / `-412`: the guest's chip with its «▶», the M6 window under the
// HUD, by day on the narrowest phone and at night on the widest. `m6-screens-sources-360`: all four rows of the day's
// bonuses in «— джерела» on the narrowest phone. `m6-screens-story` (M6-19): a story beat with its reward, at 390 and,
// in larger text, at 360. Linux baselines: CI only.
import type { Page } from '@playwright/test';
import type {} from '../../../src/ui/debug/gameDebug.ts';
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

/** «Гонець з городка»: the first hires' beat — a portrait, a text and a reward. */
async function story(page: Page, large = false): Promise<void> {
  await gotoReady(page, '/?seed=1&freeze&still&noswatch&ui=1&state=rich&time=13:00');
  if (large)
    await page.evaluate(() => {
      window.__CK_GAME__?.prefs.set({ text: 'large' });
    });
  await page.evaluate(() => {
    const game = window.__CK_GAME__;
    for (let i = 0; i < 10 && !game?.dispatch({ type: 'hire', n: 3 }).includes('StoryBeatReached'); i++)
      game?.dispatch({ type: 'buyBuilding', id: 'field', mode: 10 });
  });
  await expect(page.getByRole('dialog', { name: 'Гонець з городка' }).locator('dd')).toBeVisible();
  await expect(page.locator('[data-portrait] > span')).toBeAttached();
}

test.describe('M6-17 screens @screens', () => {
  test.describe('390', () => {
    only(390);
    test('a story beat', async ({ page }) => {
      await story(page);
      await expectBaseline(page, 'm6-screens-story');
    });
  });

  test.describe('360', () => {
    only(360);
    test('a story beat, larger text', async ({ page }) => {
      await story(page, true);
      await expectBaseline(page, 'm6-screens-story');
    });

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
