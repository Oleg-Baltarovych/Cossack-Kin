// Linux baselines of the M5 screens (plan M5-20; compared on Linux only, helpers/baseline.ts; CI's `update_snapshots`
// dispatch makes them): the «Край» tab before and after the Bloom, its resettle window, the legacy tree, the lands of the
// kin; land 2's world in every zone by day and at night, and in the flood; the view of land 1 from land 2.
// uk, frozen clock and world, `?still` (the UI's motion off), `?noswatch` (no dev palette swatch in a shot).
// Land 2 is one `state=luh` game: levels of the floodplain and the island Sich, the nets out, the water of the seed.
import type { Page } from '@playwright/test';
import { expectBaseline } from '../helpers/baseline.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, readStats, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z').getTime());
});

const settle = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

const ui = (state: string, time = '13:00') => `/?time=${time}&freeze&still&noswatch&seed=1&state=${state}&ui=1&lang=uk`;

/** «Край» open, the sheet full (the whole tab scrolls in one list), at rest. */
async function openKray(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Край', exact: true }).click();
  await expect(page.locator('[data-kray]')).toBeVisible();
  await page.getByRole('button', { name: 'Шторка' }).click();
  await settle(page);
}

/**
 * The tab scrolled to `selector` at the top of the sheet's scroller (a long tab is shot a screenful at a time,
 * testing.md). Only the scroller moves: `scrollIntoView` also scrolls the page itself and leaves a blank band.
 */
async function scrollTo(page: Page, selector: string): Promise<void> {
  await page.locator(selector).evaluate((el) => {
    let box: HTMLElement | null = el.parentElement;
    while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/u.test(getComputedStyle(box).overflowY)))
      box = box.parentElement;
    if (!box) throw new Error('no scroller above the target');
    box.scrollTop += el.getBoundingClientRect().top - box.getBoundingClientRect().top;
  });
  await settle(page);
  // Two frames after the scroll: the DOM sheets snap their boxes when a scroll ends.
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            done();
          });
        });
      }),
  );
}

test.describe('M5-20 «Край» @screens', () => {
  test('before the Bloom (land 1, the church built)', async ({ page }) => {
    await gotoReady(page, ui('showcase'));
    await openKray(page);
    await expectBaseline(page, 'm5-kray-before');
  });

  test('at the Bloom: the move offered', async ({ page }) => {
    await gotoReady(page, ui('bloom'));
    await openKray(page);
    await expectBaseline(page, 'm5-kray-bloom');
  });

  test('the resettle window', async ({ page }) => {
    await gotoReady(page, ui('bloom'));
    await openKray(page);
    await page.locator('[data-kray]').getByRole('button', { name: 'Переселитися' }).click();
    await expect(page.getByRole('alertdialog', { name: 'Переселитися?' })).toBeVisible();
    await settle(page);
    await expectBaseline(page, 'm5-kray-confirm');
  });

  test('the legacy tree with regalia to spend', async ({ page }) => {
    await gotoReady(page, ui('moved'));
    await openKray(page);
    await scrollTo(page, '#kray-legacy');
    await expectBaseline(page, 'm5-kray-tree');
  });

  test('the lands of the kin with the tribute piled up', async ({ page }) => {
    await gotoReady(page, ui('luh'));
    await openKray(page);
    await scrollTo(page, '[data-land]');
    await expectBaseline(page, 'm5-kray-lands');
  });
});

test.describe('M5-20 land 2 world @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const zone of ['farm', 'suburb', 'sich'] as const)
    for (const [time, key] of [
      ['13:00', '1300'],
      ['23:00', '2300'],
    ] as const)
      test(`${zone} at ${time}`, async ({ page }) => {
        await gotoReady(page, `/?time=${time}&freeze&still&noswatch&seed=1&state=luh&zone=${zone}`);
        expect((await readStats(page)).drawCalls).toBeGreaterThan(0);
        await expectBaseline(page, `m5-luh-${zone}-${key}`);
      });

  for (const [zone, time, key] of [
    ['farm', '13:00', '1300'],
    ['sich', '23:00', '2300'],
  ] as const)
    test(`the flood: ${zone} at ${time}`, async ({ page }) => {
      await gotoReady(page, `/?time=${time}&freeze&still&noswatch&seed=1&state=luh&zone=${zone}&water=flood`);
      expect((await readStats(page)).drawCalls).toBeGreaterThan(0);
      await expectBaseline(page, `m5-luh-flood-${zone}-${key}`);
    });
});

test.describe('M5-20 view of a land of the kin @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const [time, key] of [
    ['13:00', '1300'],
    ['23:00', '2300'],
  ] as const)
    test(`land 1 from land 2 at ${time}`, async ({ page }) => {
      await gotoReady(page, ui('moved', time));
      await openKray(page);
      await page.getByRole('button', { name: 'Подивитися на землю: Хортиця · Край 1' }).click();
      await expect(page.getByRole('button', { name: 'Повернутися' })).toBeFocused();
      await expect.poll(() => page.evaluate(() => window.__CK__?.land ?? null), { timeout: 20_000 }).toBe('khortytsia');
      await waitReady(page);
      await settle(page);
      await expectBaseline(page, `m5-view-${key}`);
    });
});
