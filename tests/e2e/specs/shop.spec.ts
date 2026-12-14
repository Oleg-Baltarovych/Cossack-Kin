// «Ще › Крамниця» (plan M8-12; SPEC §4.2–§4.5). Functional (390): with the web mocks (`?store=ok&ads=ready`, the test
// build's default is `off`) «Дарунок» grants its pysanky after the ad, a basket bought through the mock store is
// granted by the platform's protocol («Куплено», +pysanky), a sink spends pysanky; the default web build (`off`) shows
// one line instead of products and no «Покупки» block in Settings. @screens — review shots → reports/screens/<date>/
// m8-12-shop-<n>-<time>-<project>.png on `state=daily` (day 2, pysanky to spend), by day and by night, a screenful at a
// time. Each shot checks that every button of the page is at least --tap high and nothing is cut.
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { moreBack, moreMenu, openMorePage } from '../helpers/more.ts';
import { screensDir } from '../helpers/reports.ts';
import { gotoReady } from '../helpers/world.ts';

const url = (store: string, ads: string, time = '13:00') =>
  `/?seed=1&state=daily&store=${store}&ads=${ads}&freeze&ui=1&still&time=${time}`;

/** Buttons of the page under --tap or cut. */
const problems = (root: Locator) =>
  root.evaluate((box) => {
    const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    const out: string[] = [];
    for (const b of box.querySelectorAll<HTMLElement>('button'))
      if (b.offsetHeight < tap - 1 || b.scrollWidth > b.clientWidth + 1) out.push(`button ${b.textContent}`);
    return out;
  });

const pysanky = async (shop: Locator): Promise<number> =>
  Number((await shop.locator('[data-pysanky]').textContent())?.replace(/\D/gu, ''));

test.describe('M8-12 shop', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('«Дарунок» after the ad; a basket granted by the store’s protocol; a sink spends pysanky', async ({ page }) => {
    await gotoReady(page, url('ok', 'ready'));
    const shop = await openMorePage(page, 'Ще', 'Крамниця');
    const status = shop.locator('[role="status"]').last();
    const start = await pysanky(shop);

    await shop.locator('[data-ad="gift"]').click();
    await expect(status).toContainText('Отримано');
    const afterGift = await pysanky(shop);
    expect(afterGift).toBeGreaterThan(start);

    await shop.locator('[data-buy="basketS"]').click();
    await expect(status).toContainText('Куплено: Кошик писанок');
    const afterBasket = await pysanky(shop);
    expect(afterBasket).toBeGreaterThan(afterGift);

    const tailwind = shop.locator('[data-buy="tailwind"]');
    await expect(tailwind).toBeEnabled();
    await tailwind.click();
    await expect(status).toContainText('Куплено: Попутний вітер');
    expect(await pysanky(shop)).toBeLessThan(afterBasket);
  });

  test('the web build (no store): one line, no product, no «Покупки» in Settings', async ({ page }) => {
    await gotoReady(page, url('off', 'off'));
    const shop = await openMorePage(page, 'Ще', 'Крамниця');
    await expect(shop.getByText('Покупки — у версії з Google Play.')).toBeVisible();
    await expect(shop.locator('[data-product]')).toHaveCount(0);
    await moreBack(page).click();
    await moreMenu(page).getByRole('button', { name: 'Налаштування', exact: true }).click();
    const settings = page.getByRole('region', { name: 'Налаштування', exact: true });
    await expect(settings).toBeVisible();
    await expect(settings.getByRole('group', { name: 'Покупки' })).toHaveCount(0);
  });
});

async function shots(page: Page, shop: Locator, t: string): Promise<void> {
  expect(await problems(shop)).toEqual([]);
  await page.evaluate(() => document.fonts.ready);
  // A long page: a screenful at a time (an element shot inside the scroller captures only what is on screen).
  const parts = ['[data-pysanky]', '[data-sinks]', '[data-cosmetics]', '[data-products]'];
  for (const [i, sel] of parts.entries()) {
    await shop.locator(sel).evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
    });
    await page.screenshot({
      path: join(screensDir(), `m8-12-shop-${String(i + 1)}-${t}-${test.info().project.name}.png`),
      scale: 'device',
      animations: 'disabled',
    });
  }
}

test.describe('M8-12 shop @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const time of ['13:00', '23:00'] as const) {
    test(`shop page — store ok, ads ready, ${time}`, async ({ page }) => {
      await gotoReady(page, url('ok', 'ready', time));
      const shop = await openMorePage(page, 'Ще', 'Крамниця');
      await expect(shop.locator('[data-product]').first()).toBeVisible();
      await expect(shop.locator('[data-gift]')).toBeVisible();
      await shots(page, shop, time.replace(':', ''));
    });
  }
});
