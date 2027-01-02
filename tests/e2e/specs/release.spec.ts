// The store's own build in a browser (plan M9-14): every other spec runs the test build, which carries debug code. Here a
// player's first minutes go by touch alone — the intro, a tap on the ground, the first field, its reward — and a reload
// finds them again. No hook of the test build exists: what is read is what a player sees.
import type { Page } from '@playwright/test';
import { closeWelcome, intro } from '../helpers/story.ts';
import { expect, test } from '../helpers/test.ts';
import { waitReady } from '../helpers/world.ts';

test.use({ baseURL: 'http://127.0.0.1:4318', timezoneId: 'Europe/Kyiv' });

const T0 = new Date('2026-06-01T10:00:00Z').getTime();
const field = (page: Page) => page.locator('[data-building="field"]');

/** Everything the browser complains of: errors, and a word about the CSP. */
function complaints(page: Page): string[] {
  const out: string[] = [];
  page.on('pageerror', (e) => out.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' || /content security policy/i.test(m.text())) out.push(m.text());
  });
  return out;
}

test('a first launch: the intro read through, a tap, the first field, its reward; a reload keeps them', async ({
  page,
}) => {
  const said = complaints(page);
  await page.clock.install({ time: T0 });
  await page.goto('/');
  await waitReady(page);

  await expect(intro(page)).toBeVisible();
  const scenes = page.getByRole('dialog');
  for (const n of [1, 2]) await scenes.getByRole('button', { name: `Далі · ${String(n)}/3` }).tap();
  await scenes.getByRole('button').last().tap();
  await expect(scenes).toHaveCount(0);

  // The arrow's box has no size of its own: its words are what is seen.
  const arrow = page.locator('[data-hint="tap"][data-on]');
  await expect(arrow.locator('> span').first()).toBeVisible();
  const at = await arrow.evaluate((e: HTMLElement) => [parseFloat(e.style.left), parseFloat(e.style.top)]);
  await page.touchscreen.tap(at[0] ?? 0, (at[1] ?? 0) - 4);
  await expect(page.locator('[data-hint="field"][data-on] > span').first()).toBeVisible();
  await field(page)
    .getByRole('button', { name: /^Купити/ })
    .tap();
  await expect(field(page)).toContainText(/Рів\.\s*1/);
  await page.locator('[data-quest="chain"] [data-claim]').tap();

  await page.clock.runFor(5000);
  await page.reload();
  await waitReady(page);
  await expect(field(page)).toContainText(/Рів\.\s*1/);
  await expect(intro(page)).toHaveCount(0);
  expect(said).toEqual([]);
});

test('the debug parameters and hooks are not there', async ({ page }) => {
  await page.goto('/?state=rich&freeze&ui=0&lang=en');
  await waitReady(page);
  await closeWelcome(page);
  await expect(page.getByRole('tab', { name: 'Хутір' })).toBeVisible();
  await expect(field(page)).not.toContainText(/Рів\.\s*[1-9]/);
  expect(await page.evaluate(() => Object.keys(window).filter((k) => k.startsWith('__CK')))).toEqual([]);
});
