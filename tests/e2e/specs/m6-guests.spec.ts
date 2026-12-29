// The guests one can tap (plan M6-15; SPEC §2.6, §3.9, §4.3). `@guests` (functional, every phone): a finger that misses
// the bird by 20 px still catches it, «▶ 10 хв» pays after the ad (or at once with «Без реклами»), a visitor gives his
// buff once a visit, his «▶ ×2» doubles it; the guests cost no more than two draw calls and stay out of the test
// build's other shots. `@screens`: Linux baselines `m6-guests-*` (390).
import type { Page } from '@playwright/test';
import { STORK, VISITOR_BUFFS } from '../../../src/content/meta.ts';
import { FROZEN_NOW } from '../../../src/ui/debug/gameDebug.ts';
import type { GuestKind } from '../../../src/render/guests.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { MAX_DRAW_CALLS } from '../helpers/budgets.ts';
import { gameState } from '../helpers/gameState.ts';
import { expect, test } from '../helpers/test.ts';
import { cameraSettled, gotoReady, gotoReadyPaused, readStats, stepClock, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

/** Seeds of the frozen moment: a bird just taking off; a lirnyk by the well; the wheat field is the day's deal;
 * the showcase's nearest goal is the day's deal. */
const SEED = { bird: 160, lirnyk: 241, deal: 5, both: 11 } as const;
/** Seconds into the flight: the bird over the middle of the view. */
const MID = 9;
/** Where the lirnyk of `SEED.lirnyk` stands on every phone. */
const LIRNYK_CAM = 860;

const url = (seed: number, query = '', time = '13:00'): string =>
  `/?seed=${String(seed)}&freeze=${String(MID)}&guests=on&still&noswatch&ui=1&state=daily&time=${time}${query}`;

const at = (page: Page, guest: GuestKind) =>
  page.evaluate((g) => {
    const p = window.__CK__?.guests.at(g);
    if (!p) throw new Error(`nobody to tap: ${g}`);
    return p;
  }, guest);
const now = (page: Page) => page.evaluate(() => window.__CK__?.guests.now());

/** A finger `off` px aside of the guest's middle (a 44-px target reaches 22). */
async function tapGuest(page: Page, guest: GuestKind, off = 20): Promise<void> {
  const p = await at(page, guest);
  await page.touchscreen.tap(p.x + off, p.y + off);
}
const ducats = async (page: Page): Promise<number> => (await gameState(page)).currencies.ducats.toNumber();
const chip = (page: Page) => page.locator('[data-guest-chip]');

test.describe('M6-15 guests @guests', () => {
  test('a tap beside the stork catches it once; «▶ 10 хв» pays ten times the catch after the ad', async ({ page }) => {
    await gotoReady(page, url(SEED.bird, '&ads=ready'));
    const before = await ducats(page);
    await tapGuest(page, 'bird');
    await expect(chip(page)).toContainText('Лелека на щастя: +');
    // The world reads the catch with its next frame.
    await expect.poll(async () => (await now(page))?.bird).toBeNull();
    const caught = (await ducats(page)) - before;
    expect(caught).toBeGreaterThan(0);
    expect((await gameState(page)).stats.storks).toBe(1);

    const button = chip(page).locator('[data-ad="stork"]');
    await expect(button).toHaveText('▶ 10 хв');
    const box = await button.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    await button.click();
    await expect(chip(page)).toContainText('І ще: +');
    const more = (await ducats(page)) - before - caught;
    // The 10 minutes instead of the minute: the ad adds the other nine.
    expect((more + caught) / caught).toBeCloseTo(10, 1);
    await expect(button).toHaveCount(0);
  });

  test('«Без реклами»: the same 10 minutes at once, no «▶»', async ({ page }) => {
    await gotoReady(page, url(SEED.bird, '&ads=noads'));
    await tapGuest(page, 'bird');
    await expect(chip(page).getByText(/▶/u)).toHaveCount(0);
    await chip(page).locator('[data-ad="stork"]').click();
    await expect(chip(page)).toContainText('І ще: +');
  });

  test('no ads: the chip closes by its ×, and the world is free under it', async ({ page }) => {
    await gotoReady(page, url(SEED.bird, '&ads=off'));
    await tapGuest(page, 'bird');
    await expect(chip(page).locator('[data-ad]')).toHaveCount(0);
    await chip(page).getByRole('button', { name: 'Закрити' }).click();
    await expect(chip(page)).toHaveCount(0);
  });

  test('a visitor’s buff once a visit; a second tap says the same; «▶ Вдвічі довше» doubles it', async ({ page }) => {
    await gotoReady(page, url(SEED.lirnyk, `&ads=ready&cam=${String(LIRNYK_CAM)}`));
    const full = VISITOR_BUFFS.durationSec * 1000;
    await tapGuest(page, 'visitor', 12);
    await expect(chip(page)).toContainText('Лірник грає');
    await expect.poll(async () => (await now(page))?.visitor?.tapped).toBe(true);
    expect((await gameState(page)).boosts.visitor).toMatchObject({ id: 'lirnyk', until: FROZEN_NOW + full });

    await chip(page).getByRole('button', { name: 'Закрити' }).click();
    await tapGuest(page, 'visitor', 0);
    await expect(chip(page)).toContainText('Лірник грає');
    const again = await gameState(page);
    expect(again.stats.visitorBuffs).toBe(1);
    expect(again.boosts.visitor?.until).toBe(FROZEN_NOW + full);

    await chip(page).locator('[data-ad="visitor"]').click();
    await expect(chip(page).locator('[data-ad="visitor"]')).toHaveCount(0);
    expect((await gameState(page)).boosts.visitor?.until).toBe(FROZEN_NOW + 2 * full);
  });

  test('without aiming: the bird’s own button catches it, and what it brought is read out', async ({ page }) => {
    await gotoReady(page, url(SEED.bird, '&ads=off'));
    const button = page.getByRole('button', { name: 'Зловити лелеку' });
    await button.focus();
    await expect(button).toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-guests] p[role="status"]')).toContainText('Лелека на щастя: +');
    await expect(chip(page)).toBeFocused();
    expect((await gameState(page)).stats.storks).toBe(1);
  });

  test('without the guests’ chunk a tap on a visitor is the building’s behind him; the chunk is asked for again', async ({
    page,
  }) => {
    const asked: string[] = [];
    let down = true;
    let loads = 0;
    page.on('request', (request) => {
      if (request.isNavigationRequest()) loads += 1;
    });
    await page.route(/\/assets\/Guests-[\w-]+\.js$/, (route) => {
      asked.push(route.request().url());
      return down ? route.abort('internetdisconnected') : route.continue();
    });
    await page.goto(url(SEED.lirnyk, `&ads=off&cam=${String(LIRNYK_CAM)}`));
    // A chunk that fails reloads the page once (platform/chunkReload.ts), then the game goes on without it.
    await expect.poll(() => loads).toBe(2);
    await waitReady(page);
    const before = (await gameState(page)).stats.taps;
    const row = page.locator('[aria-current="true"][data-building]');
    await tapGuest(page, 'visitor', 0);
    // Whatever is behind him hears it: a building opens its row, open ground earns.
    await expect.poll(async () => (await row.count()) + (await gameState(page)).stats.taps - before).toBeGreaterThan(0);
    expect((await gameState(page)).stats.visitorBuffs).toBe(0);
    // Asked for again meanwhile, and never reloaded for it.
    expect(asked.length).toBeGreaterThanOrEqual(2);
    expect(loads).toBe(2);

    down = false;
    const tried = asked.length;
    await page.getByRole('button', { name: 'Шторка' }).click();
    await expect.poll(() => asked.length).toBeGreaterThan(tried);
    await expect(page.locator('[data-guests]')).toBeAttached();
    // The sheet down again, off the visitor.
    await page.getByRole('button', { name: 'Шторка' }).click();
    await cameraSettled(page);
    await tapGuest(page, 'visitor', 0);
    await expect.poll(async () => (await gameState(page)).stats.visitorBuffs).toBe(1);
  });

  test('the raised sheet covers the chip, which waits under it; the guests come right after the HUD for Tab', async ({
    page,
  }) => {
    await gotoReady(page, url(SEED.bird, '&ads=ready'));
    expect(
      await page.evaluate(() =>
        document.querySelector('[data-guests]')?.previousElementSibling?.contains(document.querySelector('header')),
      ),
    ).toBe(true);
    await tapGuest(page, 'bird');
    await expect(chip(page)).toBeVisible();
    const over = await chip(page).evaluate((el) => {
      const b = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x + b.width / 2, b.bottom - 4));
    });
    expect(over, 'the chip is over whatever it meets').toBe(true);
    await page.getByRole('button', { name: 'Шторка' }).click();
    await expect(page.locator('section[data-state="full"]')).toBeVisible();
    await expect(chip(page)).toBeHidden();
    await page.getByRole('button', { name: 'Шторка' }).click();
    await expect(chip(page)).toBeVisible();
  });

  test('larger text: «Товар дня» and the shortage are two lines of one row', async ({ page }) => {
    await gotoReady(page, url(SEED.both, '&ads=off').replace('state=daily', 'state=showcase'));
    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
    const row = page.locator('[data-building]').filter({ has: page.locator('[data-deal]') });
    await row.scrollIntoViewIfNeeded();
    const deal = await row.locator('[data-deal]').boundingBox();
    const note = await row
      .getByText(/^Бракує/u)
      .first()
      .boundingBox();
    if (!deal || !note) throw new Error('both lines are shown');
    expect(Math.min(deal.y + deal.height, note.y + note.height)).toBeLessThanOrEqual(Math.max(deal.y, note.y) + 0.5);
  });

  test('a missed bird is out by the end of its flight and pays nothing', async ({ page }) => {
    await page.clock.install({ time: FROZEN_NOW - 60_000 });
    await page.clock.pauseAt(FROZEN_NOW);
    await gotoReadyPaused(page, `/?seed=${String(SEED.bird)}&guests=on&noswatch&state=daily&time=13:00`);
    await stepClock(page, 1000);
    expect((await now(page))?.bird?.kind).toBe('stork');
    const { x } = await at(page, 'bird');
    await stepClock(page, 5000);
    expect(Math.abs((await at(page, 'bird')).x - x)).toBeGreaterThan(50);
    await stepClock(page, STORK.flightSec * 1000);
    expect((await now(page))?.bird).toBeNull();
    expect((await gameState(page)).stats.storks).toBe(0);
  });

  test('the bird, the sign and the pennant: at most two draw calls; none of them in the test build by itself', async ({
    page,
  }) => {
    for (const time of ['13:00', '23:00'])
      for (const [seed, cam] of [
        [SEED.bird, 0],
        [SEED.lirnyk, LIRNYK_CAM],
        [SEED.deal, 330],
      ] as const) {
        const q = `&cam=${String(cam)}`;
        await gotoReady(page, url(seed, q, time));
        const { drawCalls: on } = await readStats(page);
        expect(on).toBeLessThanOrEqual(MAX_DRAW_CALLS);
        await gotoReady(page, url(seed, q, time).replace('&guests=on', ''));
        expect((await now(page)) ?? null).toEqual({ bird: null, visitor: null });
        await expect(page.locator('[data-deal]')).toHaveCount(0);
        expect(on - (await readStats(page)).drawCalls).toBeLessThanOrEqual(seed === SEED.deal ? 0 : 2);
      }
  });
});

test.describe('M6-15 guests @screens', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'baselines on the 390×844 project only');

  for (const [bird, season] of [
    ['stork', 'summer'],
    ['magpie', 'winter'],
  ] as const) {
    for (const time of ['13:00', '23:00'])
      test(`${bird} ${time}`, async ({ page }) => {
        await gotoReady(page, url(SEED.bird, `&cam=0&season=${season}`, time));
        expect((await now(page))?.bird?.kind).toBe(bird);
        await expectBaseline(page, `m6-guests-${bird}-${time.replace(':', '')}`);
      });

    test(`${bird} landing`, async ({ page }) => {
      await page.clock.install({ time: FROZEN_NOW - 60_000 });
      await page.clock.pauseAt(FROZEN_NOW);
      await gotoReadyPaused(
        page,
        `/?seed=${String(SEED.bird)}&guests=on&noswatch&ui=1&state=daily&time=13:00&cam=0&season=${season}`,
      );
      await stepClock(page, 9000);
      await tapGuest(page, 'bird');
      // The catch is a state change: the next frame sees it.
      await stepClock(page, 20);
      await stepClock(page, 20_000);
      await expectBaseline(page, `m6-guests-${bird}-landed`, { pausedClock: true });
    });
  }

  test('the visitor before and after the tap', async ({ page }) => {
    await gotoReady(page, url(SEED.lirnyk, `&ads=ready&cam=${String(LIRNYK_CAM)}`));
    await expectBaseline(page, 'm6-guests-visitor-ask');
    await tapGuest(page, 'visitor', 0);
    await expect(chip(page)).toBeVisible();
    await expectBaseline(page, 'm6-guests-visitor-done');
  });

  test('the bird’s chip with its «▶»', async ({ page }) => {
    await gotoReady(page, url(SEED.bird, '&ads=ready'));
    await tapGuest(page, 'bird');
    await expect(chip(page).locator('[data-ad]')).toBeVisible();
    await expectBaseline(page, 'm6-guests-chip');
  });

  test('the deal of the day: the pennant by the field and the mark in its row', async ({ page }) => {
    await gotoReady(page, url(SEED.deal, '&cam=330'));
    await expect(page.locator('[data-deal]')).toBeVisible();
    await cameraSettled(page);
    await expectBaseline(page, 'm6-guests-deal');
  });
});
