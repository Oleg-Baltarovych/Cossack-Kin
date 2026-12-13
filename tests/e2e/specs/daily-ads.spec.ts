// «Календар», «Щоденні»/«Тижневі» and the rewarded placements (plan M8-08). Functional (390): with the web ads mock
// ready (`?ads=ready`, the test build's default is `off`) a «▶» on the calendar grants the doubled reward after the
// mock's `rewarded`, and with «Без реклами» (`?ads=noads`) the gold button doubles at once with no «▶». @screens — review
// shots → reports/screens/<date>/m8-08-<place>-<variant>-<time>-<project>.png on `state=daily` (every offer ready) and
// `state=return2` (the return window past the first day), by day and by night. Each shot checks that every button of
// the region is at least --tap high and nothing is cut.
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { screensDir } from '../helpers/reports.ts';
import { gotoReady } from '../helpers/world.ts';
import { openMorePage } from '../helpers/more.ts';

const url = (state: string, ads: string, time = '13:00') =>
  `/?seed=1&state=${state}&ads=${ads}&freeze&ui=1&still&time=${time}`;

/** M8-08 buttons under --tap or cut inside `root`. */
const problems = (root: Locator) =>
  root.evaluate((box) => {
    const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    const out: string[] = [];
    // The M8-08 parts only: the ad buttons, the calendar/daily/weekly/fair blocks and the gold claim buttons.
    const ours =
      '[data-ad], [data-page="calendar"] button, [data-daily] button, [data-weekly] button, [data-fair] button';
    for (const b of box.querySelectorAll<HTMLElement>(ours))
      if (b.offsetHeight < tap - 1 || b.scrollWidth > b.clientWidth + 1) out.push(`button ${b.textContent}`);
    return out;
  });

async function shot(page: Page, root: Locator, name: string): Promise<void> {
  expect(await problems(root)).toEqual([]);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: join(screensDir(), `m8-08-${name}-${test.info().project.name}.png`),
    scale: 'device',
    animations: 'disabled',
  });
}

test.describe('M8-08 daily and ads', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('calendar «▶ ×2» grants after the ad; «Без реклами» doubles at once', async ({ page }) => {
    await gotoReady(page, url('daily', 'ready'));
    let cal = await openMorePage(page, 'Ще', 'Календар');
    await expect(cal.locator('[data-cell="claimed"]')).toHaveCount(1);
    await cal.locator('[data-ad="calendarDouble"]').click();
    await expect(cal.locator('[data-cell="claimed"]')).toHaveCount(2);

    await gotoReady(page, url('daily', 'noads'));
    cal = await openMorePage(page, 'Ще', 'Календар');
    await expect(cal.getByText(/▶/u)).toHaveCount(0);
    await cal.getByRole('button', { name: /×2/u }).first().click();
    await expect(cal.locator('[data-cell="claimed"]')).toHaveCount(2);
  });

  test('no ads (test-build default): no «▶» anywhere on the calendar', async ({ page }) => {
    await gotoReady(page, url('daily', 'off'));
    const cal = await openMorePage(page, 'Ще', 'Календар');
    await expect(cal.getByText(/▶/u)).toHaveCount(0);
    await expect(cal.getByRole('button', { name: /^Забрати/u })).toBeEnabled();
  });
});

test.describe('M8-08 daily and ads @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const time of ['13:00', '23:00'] as const) {
    const t = time.replace(':', '');
    for (const ads of ['ready', 'noads'] as const) {
      test(`calendar, quests, raids, fair — ${ads}, ${time}`, async ({ page }) => {
        await gotoReady(page, url('daily', ads, time));
        const cal = await openMorePage(page, 'Ще', 'Календар');
        await shot(page, cal, `calendar-${ads}-${t}`);

        await page.getByRole('button', { name: /^Назад до меню/u }).click();
        await page
          .getByRole('list', { name: 'Сторінки «Ще»' })
          .getByRole('button', { name: 'Завдання', exact: true })
          .click();
        // The page: the story quests' region and, beside it, the «Щоденні» / «Тижневі» regions.
        await expect(page.getByRole('region', { name: 'Завдання', exact: true })).toBeVisible();
        const quests = page.locator('[data-page="quests"]');
        await expect(quests.getByRole('region', { name: 'Щоденні' })).toBeVisible();
        await expect(quests.getByRole('region', { name: 'Тижневі' })).toBeVisible();
        await expect(quests.locator('[data-daily]')).toBeVisible();
        await quests.locator('[data-daily]').scrollIntoViewIfNeeded();
        await shot(page, quests, `quests-daily-${ads}-${t}`);
        await quests.locator('[data-weekly]').scrollIntoViewIfNeeded();
        await shot(page, quests, `quests-weekly-${ads}-${t}`);

        await page.getByRole('tab', { name: 'Січ' }).click();
        const sheet = page.locator('section[data-state]');
        await expect(sheet.getByRole('button', { name: /Забрати/u }).first()).toBeVisible();
        await shot(page, sheet, `raids-${ads}-${t}`);

        await page.getByRole('tab', { name: 'Хутір' }).click();
        const fair = sheet.locator('[data-fair]');
        await expect(fair).toBeVisible();
        await fair.scrollIntoViewIfNeeded();
        await shot(page, sheet, `fair-${ads}-${t}`);
      });
    }

    test(`return window «▶ ×2», ${time}`, async ({ page }) => {
      await gotoReady(page, url('return2', 'ready', time));
      const dialog = page.getByRole('dialog');
      await expect(dialog.locator('[data-ad]')).toBeVisible();
      await shot(page, dialog, `return-ready-${t}`);
    });
  }
});
