// A save the game refuses (whole checksum, the gate says no — ADR 024, plan M8-04b): the screen «Збереження не
// відкривається» instead of a fresh game; nothing is written however long it stays; «Почати заново» keeps both slots
// as `ck.save_refused_a/b`, then a fresh game starts and Settings offers the kept copy. A second tab sees `OtherTab`.
// `@screens`: the screen and its confirmation at 390×844 (no world under them: day and night do not apply).
import type { Page } from '@playwright/test';
import { encodeSave, SAVE_VERSION } from '../../../src/core/save/encode.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { openMorePage } from '../helpers/more.ts';
import { closeWelcome } from '../helpers/story.ts';
import { expect, test } from '../helpers/test.ts';
import { waitReady } from '../helpers/world.ts';

const URL = '/?time=13:00&seed=3&ui=1&still';
const T0 = Date.UTC(2026, 5, 1, 10);

/** A v7 save the gate refuses: pysanky held ≠ earned − spent (a reducer that broke the ledger — our bug). */
function refused(seq: number): string {
  const s = createInitialState({ seed: 11, now: T0 });
  return encodeSave({ ...s, currencies: { ...s.currencies, pysanky: 5 } }, seq);
}
const SLOTS = { a: refused(8), b: refused(9) };

/** Both slots hold the refused save — once per tab, so a reload finds what the game left there. */
async function seedRefused(page: Page): Promise<void> {
  await page.addInitScript((slots) => {
    if (sessionStorage.getItem('seeded') !== null) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('ck.save_a', slots.a);
    localStorage.setItem('ck.save_b', slots.b);
  }, SLOTS);
}

const stored = (page: Page) =>
  page.evaluate(() => ({
    a: localStorage.getItem('ck.save_a'),
    b: localStorage.getItem('ck.save_b'),
    refusedA: localStorage.getItem('ck.save_refused_a'),
    refusedB: localStorage.getItem('ck.save_refused_b'),
  }));

const screenOf = (page: Page) => page.getByRole('alertdialog', { name: 'Збереження не відкривається' });

test.describe('M8-04b a refused save (ADR 024)', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('the screen, no write in 15 minutes; «Почати заново» keeps both slots aside and starts a fresh game', async ({
    page,
  }) => {
    await page.clock.install({ time: T0 });
    await seedRefused(page);
    await page.goto(URL);
    await expect(screenOf(page)).toBeVisible();
    await expect(page.getByRole('banner')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Зберегти копію' })).toBeFocused();
    // Autosave would have written twice over by now (every 10 s): nothing runs, nothing is written.
    await page.clock.runFor(15 * 60_000);
    expect(await stored(page)).toEqual({ a: SLOTS.a, b: SLOTS.b, refusedA: null, refusedB: null });

    await page.getByRole('button', { name: 'Почати заново' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Почати заново?' });
    await expect(confirm.getByRole('button', { name: 'Скасувати' })).toBeFocused();
    await confirm.getByRole('button', { name: 'Почати нову гру' }).click();
    await waitReady(page);
    await closeWelcome(page);
    const after = await stored(page);
    expect([after.refusedA, after.refusedB]).toEqual([SLOTS.a, SLOTS.b]);
    expect([after.a, after.b]).not.toContain(SLOTS.a);
    expect([after.a, after.b]).not.toContain(SLOTS.b);

    const settings = await openMorePage(page, 'Ще', 'Налаштування');
    await expect(settings.getByRole('group', { name: 'Відкладене збереження' })).toBeVisible();
  });

  test('a save from a newer game: «Онови гру», nothing written over it (M9-03)', async ({ page }) => {
    const newer = JSON.stringify({ version: SAVE_VERSION + 1, seq: 1, checksum: 0, payload: '{}' });
    await page.clock.install({ time: T0 });
    await page.addInitScript((env) => {
      localStorage.setItem('ck.save_a', env);
    }, newer);
    await page.goto(URL);
    await expect(page.getByRole('alertdialog', { name: 'Онови гру' })).toBeVisible();
    await expect(page.getByRole('banner')).toHaveCount(0);
    await page.clock.runFor(60_000);
    expect(await stored(page)).toEqual({ a: newer, b: null, refusedA: null, refusedB: null });
  });

  test('a second tab sees «Гра вже відкрита»; the slots stay as they were', async ({ page, context }) => {
    await seedRefused(page);
    await page.goto(URL);
    await expect(screenOf(page)).toBeVisible();
    const other = await context.newPage();
    await other.goto(URL);
    await expect(other.getByRole('alertdialog', { name: 'Гра вже відкрита' })).toBeVisible();
    await other.close();
    expect(await stored(page)).toEqual({ a: SLOTS.a, b: SLOTS.b, refusedA: null, refusedB: null });
  });
});

test.describe('M8-04b refused-save screen baselines @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('the screen and its confirmation (uk)', async ({ page }) => {
    await seedRefused(page);
    await page.goto(URL);
    await expect(screenOf(page)).toBeVisible();
    // No world on this screen: no frames to count for `cameraSettled` (the same as a paused clock).
    await expectBaseline(page, 'm804b-save-refused', { pausedClock: true });
    await page.getByRole('button', { name: 'Почати заново' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Почати заново?' })).toBeVisible();
    await expectBaseline(page, 'm804b-save-refused-confirm', { pausedClock: true });
  });
});
