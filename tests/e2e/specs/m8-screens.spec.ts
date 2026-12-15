// M8 screen baselines (plan M8-18; AC 11): Linux baselines of the M8 DOM surfaces at 390×844, day 13:00 and night
// 23:00, `?freeze&still` on a fixed clock — the shop, the calendar, «Щоденні»/«Тижневі», the return window with «▶ ×2»,
// the cosmetics block and the fair's row. NOT repeated here (already pinned): the scene with the cosmetics, the fair's
// garlands and three squads — m8-scene.spec `m8-festive-*`/`m8-starter-*` (every zone, both lands, day + night); the
// «▶» on the raid cards and the other M8-08/M8-12 frames stay review shots (daily-ads.spec, shop.spec → reports/screens).
// Local runs write `reports/screens/<date>/baseline-<name>-<project>.png`; the Linux PNGs come from CI's
// `update_snapshots` only. Pixel-exactness of the pages (tap size, clipping) is asserted in those specs, not here.
import type { Locator, Page } from '@playwright/test';
import { expectBaseline } from '../helpers/baseline.ts';
import { openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

const TIMES = ['13:00', '23:00'] as const;

const url = (state: string, ads: string, time: string, store = 'ok') =>
  `/?seed=1&state=${state}&ads=${ads}&store=${store}&freeze&ui=1&still&time=${time}`;

/** The sheet's own transition and every animation finished before a shot. */
const settle = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

/** Scrolls the sheet's own scroller so `el` starts at its top (a page shot shows what is on screen). */
async function scrollTo(el: Locator): Promise<void> {
  await el.evaluate((e) => {
    let s = e.parentElement;
    while (s && !/auto|scroll/u.test(getComputedStyle(s).overflowY)) s = s.parentElement;
    if (s) s.scrollTop += e.getBoundingClientRect().top - s.getBoundingClientRect().top;
  });
}

test.describe('M8-18 screens @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only (Linux baselines: CI)');
  test.use({ timezoneId: 'UTC' });

  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z').getTime());
  });

  for (const time of TIMES) {
    const t = time.replace(':', '');

    test(`shop, ${time}`, async ({ page }) => {
      await gotoReady(page, url('daily', 'ready', time));
      const shop = await openMorePage(page, 'Ще', 'Крамниця');
      await expect(shop.locator('[data-product]').first()).toBeVisible();
      await settle(page);
      await expectBaseline(page, `m8-shop-${t}`);
    });

    test(`cosmetics block, ${time}`, async ({ page }) => {
      // `store=off`: a scripted Play knows none of the preset's purchases and would revoke the starter set at the start check.
      await gotoReady(page, url('festive', 'ready', time, 'off'));
      const shop = await openMorePage(page, 'Ще', 'Крамниця');
      await scrollTo(shop.locator('[data-cosmetics]'));
      await settle(page);
      await expectBaseline(page, `m8-cosmetics-${t}`);
    });

    test(`calendar, ${time}`, async ({ page }) => {
      await gotoReady(page, url('daily', 'ready', time, 'off'));
      await openMorePage(page, 'Ще', 'Календар');
      await settle(page);
      await expectBaseline(page, `m8-calendar-${t}`);
    });

    test(`daily and weekly quests, ${time}`, async ({ page }) => {
      await gotoReady(page, url('daily', 'ready', time, 'off'));
      await openMorePage(page, 'Ще', 'Завдання');
      const quests = page.locator('[data-page="quests"]');
      await expect(quests.locator('[data-daily]')).toBeVisible();
      await scrollTo(quests.locator('[data-daily]'));
      await settle(page);
      await expectBaseline(page, `m8-quests-daily-${t}`);
      await scrollTo(quests.locator('[data-weekly]'));
      await settle(page);
      await expectBaseline(page, `m8-quests-weekly-${t}`);
    });

    test(`return window with «▶ ×2», ${time}`, async ({ page }) => {
      await gotoReady(page, url('return2', 'ready', time, 'off'));
      const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
      await expect(dialog.locator('[data-ad="return"]')).toBeVisible();
      await settle(page);
      await expectBaseline(page, `m8-return-ads-${t}`);
    });

    test(`the fair's row on the farm sheet, ${time}`, async ({ page }) => {
      await gotoReady(page, url('daily', 'ready', time, 'off'));
      await page.getByRole('tab', { name: 'Хутір' }).click();
      const fair = page.locator('section[data-state] [data-fair]');
      await expect(fair).toBeVisible();
      await scrollTo(fair);
      await settle(page);
      await expectBaseline(page, `m8-fair-${t}`);
    });
  }
});
