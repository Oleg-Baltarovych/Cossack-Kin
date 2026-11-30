// Device prefs live (plan UI-03, ADR 016, SPEC §6.8): «більший текст» and «менше руху» flip without a reload —
// the font vars step by one device px per font px, `html[data-motion]` follows prefs ⊕ the system (an explicit choice
// beats it, Q9) and the world stills its particles at once; the switch and `?still` give the same world frame.
// Until the settings page (UI-12) the switch is the dev/test hook `__CK_GAME__.prefs`.
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import type { PrefsPatch } from '../../../src/ui/prefs.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { gotoReady, readStats } from '../helpers/world.ts';

const BASE = '/?time=13:00&freeze&seed=1&state=showcase';

const setPrefs = (page: Page, patch: PrefsPatch) =>
  page.evaluate((p) => {
    window.__CK_GAME__?.prefs.set(p);
  }, patch);

/** Device px per font px of both text sizes, and `html[data-text]`. */
const fonts = (page: Page) =>
  page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    const device = (v: string): number => (parseFloat(css.getPropertyValue(v)) * devicePixelRatio) / 8;
    return {
      text: document.documentElement.dataset['text'],
      s: device('--font-s'),
      m: device('--font-m'),
      px: css.getPropertyValue('--px'),
      tap: css.getPropertyValue('--tap'),
    };
  });

const motion = (page: Page) => page.evaluate(() => document.documentElement.dataset['motion'] ?? null);

/** Waits until the world drew `n` more frames (a flip lands on the next one). */
async function frames(page: Page, n = 3): Promise<void> {
  const from = (await readStats(page)).frames;
  await expect.poll(async () => (await readStats(page)).frames).toBeGreaterThanOrEqual(from + n);
}

/** Marks the page: a reload would lose the mark. */
const mark = (page: Page) =>
  page.evaluate(() => {
    document.documentElement.dataset['e2eMark'] = '1';
  });
const marked = (page: Page) => page.evaluate(() => document.documentElement.dataset['e2eMark'] === '1');

test('larger text steps the font vars by one device px per font px, live; --px and --tap stay', async ({ page }) => {
  await gotoReady(page, `${BASE}&ui=1`);
  await mark(page);
  const normal = await fonts(page);
  expect(normal.text).toBe('normal');
  expect(Number.isInteger(normal.s) && Number.isInteger(normal.m)).toBe(true);
  await setPrefs(page, { text: 'large' });
  const large = await fonts(page);
  expect(large).toEqual({ ...normal, text: 'large', s: normal.s + 1, m: normal.m + 1 });
  await setPrefs(page, { text: 'normal' });
  expect(await fonts(page)).toEqual(normal);
  expect(await marked(page)).toBe(true);
});

test('«менше руху» follows prefs ⊕ the system live, and the world stills its particles at once', async ({ page }) => {
  await gotoReady(page, `${BASE}&ui=0`);
  await mark(page);
  await frames(page);
  const moving = (await readStats(page)).particles;
  expect(moving, 'the showcase scene has smoke at 13:00').toBeGreaterThan(0);
  expect(await motion(page)).toBeNull();

  // «Система» follows the system setting both ways.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(() => motion(page)).toBe('reduced');
  await expect.poll(async () => (await readStats(page)).particles).toBe(0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect.poll(() => motion(page)).toBeNull();
  await expect.poll(async () => (await readStats(page)).particles).toBe(moving);

  // An explicit choice beats the system (Q9).
  await setPrefs(page, { motion: 'less' });
  expect(await motion(page)).toBe('reduced');
  await expect.poll(async () => (await readStats(page)).particles).toBe(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await setPrefs(page, { motion: 'full' });
  expect(await motion(page)).toBeNull();
  await expect.poll(async () => (await readStats(page)).particles).toBe(moving);
  expect(await marked(page)).toBe(true);
});

test('the switch and ?still give the same world frame', async ({ page }) => {
  await gotoReady(page, `${BASE}&ui=0&still`);
  expect(await motion(page)).toBe('reduced');
  await frames(page);
  const still = await page.locator('canvas').screenshot();

  await gotoReady(page, `${BASE}&ui=0`);
  await frames(page);
  const moving = await page.locator('canvas').screenshot();
  await setPrefs(page, { motion: 'less' });
  await frames(page);
  const switched = await page.locator('canvas').screenshot();
  expect(switched.equals(still), 'switched frame = ?still frame').toBe(true);
  expect(moving.equals(still), 'the frame differs with motion on (else the test proves nothing)').toBe(false);
});
