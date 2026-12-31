// The loading screen (plan M9-20): on screen before any script, over the page until the world's first frame, and never
// in the way of a screen that has no world.
import { join } from 'node:path';
import type { Page, Route } from '@playwright/test';
import { screensDir } from '../helpers/reports.ts';
import { expect, test } from '../helpers/test.ts';
import { READY_TIMEOUT_MS, waitReady } from '../helpers/world.ts';

const WORLD = /\/assets\/render-[\w-]+\.js$/;
const topmost = (page: Page): Promise<boolean> =>
  page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight - 40)?.closest('#loading') !== null);

test('stands without any script: the mill in the middle, the game’s name under it', async ({ page }, info) => {
  const held: Route[] = [];
  await page.route(/\.js$/, (route) => void held.push(route));
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.locator('#loading p')).toBeVisible();
  // Nothing is painted before the start stylesheet, which blocks the render; a script can measure sooner.
  await expect(page.locator('#loading .mill')).toHaveCSS('position', 'absolute');
  const mill = await page.locator('#loading .mill').boundingBox();
  const size = page.viewportSize();
  expect(mill).toEqual({
    x: ((size?.width ?? 0) - 192) / 2,
    y: ((size?.height ?? 0) - 192) / 2,
    width: 192,
    height: 192,
  });
  expect(await page.evaluate(() => document.getAnimations().length), 'the sails turn').toBe(1);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(screensDir(), `m920-loading-${info.project.name.replace('@', '-')}.png`) });
  await Promise.all(held.splice(0).map((route) => route.continue()));
  await page.unroute(/\.js$/);
});

test('covers the page until the world is ready, then leaves it', async ({ page }) => {
  let release = (): void => undefined;
  const wait = new Promise<void>((resolve) => (release = resolve));
  await page.route(WORLD, async (route) => {
    await wait;
    await route.continue();
  });
  await page.goto('/?seed=1&state=mid');
  await expect(page.getByRole('banner')).toBeAttached();
  expect(await topmost(page)).toBe(true);
  release();
  await waitReady(page);
  expect(await topmost(page)).toBe(false);
});

test('a world that does not load: the game and the retry, no loading screen', async ({ page }) => {
  await page.route(WORLD, (route) => route.abort());
  await page.goto('/?seed=1&state=mid');
  // The first failure reloads the page once (chunkReload.ts); the second boot says so.
  await expect(page.getByRole('button', { name: 'Спробувати ще' })).toBeVisible({ timeout: 2 * READY_TIMEOUT_MS });
  await expect(page.locator('#loading')).toHaveCount(0);
  await expect(page.getByRole('banner')).toBeVisible();
});

test('the game open in another tab: that screen, no loading screen', async ({ page, context }) => {
  await page.goto('/?seed=1');
  await waitReady(page);
  const second = await context.newPage();
  await second.goto('/?seed=1');
  await expect(second.getByRole('alertdialog')).toBeVisible();
  await expect(second.locator('#loading')).toHaveCount(0);
});
