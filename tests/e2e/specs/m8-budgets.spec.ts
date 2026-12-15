// M8 budgets (plan M8-18; AC 10, 11; SPEC §12.4): (1) the M8 DOM states over the world — the daily/return/festive
// presets with the shop, the calendar and the return window open — stay within the game's draw calls (30) and particles
// (300) by day and by night; the scenes themselves are m8-scene.spec's (every zone, 3 squads). (2) The M8 code stays out
// of a fresh start: no shop/quests/ads/purchases/save chunk is fetched by a new game (the byte ceiling itself is
// startup.spec for the test build and `pnpm check:dist` for production: 491 000 B, M8 aim 487 000 B).
import type { Page } from '@playwright/test';
import { PARTICLE_BUDGET, SPEC_MAX_DRAW_CALLS } from '../helpers/budgets.ts';
import { openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, readStats } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

async function within(page: Page, name: string): Promise<void> {
  const s = await readStats(page);
  expect(s.drawCalls, `${name}: draw calls`).toBeGreaterThan(0);
  expect(s.drawCalls, `${name}: draw calls`).toBeLessThanOrEqual(SPEC_MAX_DRAW_CALLS);
  expect(s.particles, `${name}: particles`).toBeLessThanOrEqual(PARTICLE_BUDGET);
}

test.describe('M8-18 budgets: the DOM states over the world', () => {
  for (const time of ['13:00', '23:00'] as const) {
    test(`shop, calendar and quests pages open on state=festive, ${time}`, async ({ page }) => {
      await gotoReady(page, `/?seed=1&state=festive&ads=ready&store=ok&freeze&ui=1&still&time=${time}`);
      await within(page, `festive ${time}`);
      for (const entry of ['Крамниця', 'Календар', 'Завдання'] as const) {
        await openMorePage(page, 'Ще', entry);
        await within(page, `${entry} ${time}`);
        await page.getByRole('button', { name: /^Назад до меню/u }).click();
      }
    });

    test(`the return window with «▶ ×2» over the world, ${time}`, async ({ page }) => {
      await gotoReady(page, `/?seed=1&state=return2&ads=ready&freeze&ui=1&still&time=${time}`);
      await expect(page.getByRole('dialog', { name: 'З поверненням!' })).toBeVisible();
      await within(page, `return2 ${time}`);
    });

    test(`state=daily with every offer ready (fair built, two squads), ${time}`, async ({ page }) => {
      await gotoReady(page, `/?seed=1&state=daily&ads=ready&freeze&ui=1&still&time=${time}`);
      await within(page, `daily ${time}`);
    });
  }
});

test.describe('M8-18 budgets: the start', () => {
  test('a new game fetches no M8 chunk (shop, quests, purchases, Play, AdMob, save code)', async ({ page }) => {
    const fetched: string[] = [];
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname.replace(/^\/+/, '');
      if (path.endsWith('.js')) fetched.push(path);
    });
    await gotoReady(page, '/?seed=1&freeze&ui=1&still&time=13:00&state=fresh');
    const m8 =
      /^assets\/(ShopPage|ShopIcon|QuestsPage|pysankyPages|store|playStore|admobNative|save-gate|save-migrations)-/u;
    expect(
      fetched.filter((p) => m8.test(p)),
      'lazy M8 chunks fetched by a new game',
    ).toEqual([]);
    // (The «▶» button chunk is preloaded on purpose after the first frame — Q18 default — so it is not listed.)
    // The control: the same page does fetch one once its entry is opened (the pattern matches real file names).
    await openMorePage(page, 'Ще', 'Крамниця');
    expect(fetched.some((p) => /^assets\/ShopPage-/u.test(p))).toBe(true);
  });
});
