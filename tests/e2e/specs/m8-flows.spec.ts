// M8 flows end to end (plan M8-18; AC 1, 3, 4, 5): every rewarded placement and every `?store=` scenario through the
// real UI, asserting what the player and the state show — pysanky, buttons, status lines — never a call.
//  - placements: memory presets (`state=daily|return2`, `?freeze`), one ad per page (the 30 s between ads stands still on
//    a frozen clock), `?ads=ready|fail|noads`;
//  - purchases: a LIVE game (no `?freeze`) booted from a save built in Node and seeded once (presets are memory-only, so a
//    reload needs a real `ck.save_a`), `?store=<scenario>`; the page is reloaded to see what the save kept.
// The web store mock's Play record lives in the page (`mockPlay()` per `storeService`): a reload forgets Play's side, so
// «Play delivers it again at the next start» is the unit suite's (`store.test.ts`); here a reload proves the SAVE half —
// a grant is in the slot exactly once, and a restart grants nothing more. `kill-before-save` is `ok` in a browser (the
// mock cannot hang `localStorage`, its own comment says so); both kill modes are asserted for what a restart shows.
import type { Locator, Page } from '@playwright/test';
import { ADS } from '../../../src/content/monetization.ts';
import { PRODUCTS } from '../../../src/content/products.ts';
import { CALENDAR, DAILY } from '../../../src/content/quests.ts';
import { dailyView } from '../../../src/core/daily-selectors.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import type { GameState } from '../../../src/core/state.ts';
import { earnPysanky } from '../../../src/core/systems/reward.ts';
import { applyShop } from '../../../src/core/systems/shop.ts';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { gameState, newestSaved, stored } from '../helpers/gameState.ts';
import { moreBack, moreMenu, openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

const memory = (state: string, ads: string) => `/?seed=1&state=${state}&ads=${ads}&freeze&ui=1&still&time=13:00`;

/** Relative closeness of two Big-ish numbers (never `toBe` on floats). */
const near = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));

const ducats = (s: GameState): number => s.currencies.ducats.toNumber();

/**
 * The return report's ×2 pays the report once more, but at most `returnDoubleCapSec` of income (Q16): the credit is more
 * than the plain one and never more than ×mult (this preset is away 9 h, so the cap bites: the exact extra is core's).
 */
function expectDoubled(gain: number, plain: number): void {
  expect(gain).toBeGreaterThan(plain * (1 + 1e-6));
  expect(gain).toBeLessThanOrEqual(ADS.placements.return.reward.mult * plain * (1 + 1e-9));
}

async function openSich(page: Page): Promise<Locator> {
  await page.getByRole('tab', { name: 'Січ' }).click();
  const sheet = page.locator('section[data-state]');
  await expect(sheet.locator('[data-slot]').first()).toBeVisible();
  return sheet;
}

// ── placements ───────────────────────────────────────────────────────────────────────────────────────────────────────

test.describe('M8-18 return window ×2 (AC 1)', () => {
  test('«▶ ×2» after the ad credits the report doubled; the plain claim credits it once', async ({ page }) => {
    await gotoReady(page, memory('return2', 'ready'));
    const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
    await expect(dialog.locator('[data-ad="return"]')).toHaveText(/▶/u);
    const before = await gameState(page);
    const report = before.returnReport;
    if (!report) throw new Error('state=return2 has no return report');
    await dialog.locator('[data-ad="return"]').click();
    await expect(dialog).toBeHidden();
    const after = await gameState(page);
    expect(after.returnReport).toBeNull();
    expectDoubled(ducats(after) - ducats(before), report.ducats.toNumber());
  });

  test('plain «Забрати» credits the report once', async ({ page }) => {
    await gotoReady(page, memory('return2', 'ready'));
    const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
    const before = await gameState(page);
    await dialog.getByRole('button', { name: 'Забрати', exact: true }).click();
    await expect(dialog).toBeHidden();
    const after = await gameState(page);
    expect(near(ducats(after) - ducats(before), before.returnReport?.ducats.toNumber() ?? NaN)).toBe(true);
  });

  test('«Без реклами»: one gold «Забрати ×2», no «▶», the same doubled credit at once', async ({ page }) => {
    await gotoReady(page, memory('return2', 'noads'));
    const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
    await expect(dialog.getByText(/▶/u)).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Забрати', exact: true })).toHaveCount(0);
    const before = await gameState(page);
    await dialog.getByRole('button', { name: 'Забрати ×2' }).click();
    await expect(dialog).toBeHidden();
    const after = await gameState(page);
    expectDoubled(ducats(after) - ducats(before), before.returnReport?.ducats.toNumber() ?? NaN);
  });
});

test.describe('M8-18 raids ×2 and hurry (AC 1)', () => {
  const slotOf = (s: GameState, kind: 'returned' | 'running'): number =>
    s.raids.slots.findIndex((x) => x.kind === kind);

  test('a returned squad: «▶ ×2» claims its ducats doubled', async ({ page }) => {
    await gotoReady(page, memory('daily', 'ready'));
    const before = await gameState(page);
    const i = slotOf(before, 'returned');
    const slot = before.raids.slots[i];
    if (slot?.kind !== 'returned') throw new Error('state=daily has no returned squad');
    const sheet = await openSich(page);
    await sheet.locator('[data-slot="returned"] [data-ad="raidDouble"]').first().click();
    await expect.poll(async () => (await gameState(page)).raids.slots[i]?.kind).not.toBe('returned');
    const after = await gameState(page);
    expect(
      near(ducats(after) - ducats(before), ADS.placements.raidDouble.reward.mult * slot.raid.loot.ducats.toNumber()),
    ).toBe(true);
  });

  test('a squad on the road: «▶ Швидше» halves what is left; the next ad waits its 30 s', async ({ page }) => {
    await gotoReady(page, memory('daily', 'ready'));
    const before = await gameState(page);
    const i = slotOf(before, 'running');
    const slot = before.raids.slots[i];
    if (slot?.kind !== 'running') throw new Error('state=daily has no squad on the road');
    const at = before.time.lastSeen;
    const sheet = await openSich(page);
    const hurry = sheet.locator('[data-slot="running"] [data-ad="raidHurry"]').first();
    await hurry.click();
    await expect
      .poll(async () => {
        const x = (await gameState(page)).raids.slots[i];
        return x?.kind === 'running' ? x.raid.hurries : -1;
      })
      .toBe(1);
    const x = (await gameState(page)).raids.slots[i];
    if (x?.kind !== 'running') throw new Error('the squad left the road');
    expect(x.raid.returnAt).toBe(at + Math.ceil((slot.raid.returnAt - at) * (1 - ADS.placements.raidHurry.reward.cut)));
    // The shared 30 s: the button stays, off, with its reason in words (never colour alone).
    await expect(hurry).toBeDisabled();
    await expect(sheet.locator('[data-slot="running"] [data-ad-note]').first()).toContainText(/\d/u);
  });
});

test.describe('M8-18 calendar and dailies (AC 3)', () => {
  test('the calendar claim pays today’s step once and only once', async ({ page }) => {
    await gotoReady(page, memory('daily', 'off'));
    const before = await gameState(page);
    const cal = await openMorePage(page, 'Ще', 'Календар');
    const claimed = cal.locator('[data-cell="claimed"]');
    const was = await claimed.count();
    await cal.getByRole('button', { name: /^Забрати нагороду дня/u }).click();
    await expect(claimed).toHaveCount(was + 1);
    await expect(cal.getByRole('button', { name: /^Забрати нагороду дня/u })).toHaveCount(0);
    const after = await gameState(page);
    expect(after.currencies.pysanky - before.currencies.pysanky).toBe(CALENDAR.pysanky[before.daily.step]);
    expect(after.daily.step).toBe((before.daily.step + 1) % CALENDAR.pysanky.length);
  });

  test('a finished daily is claimed once for its pysanky; «Взято» replaces the button', async ({ page }) => {
    await gotoReady(page, memory('daily', 'off'));
    const before = await gameState(page);
    const view = dailyView(before);
    const i = view.quests.findIndex((q) => q.done && !q.claimed);
    expect(i, 'state=daily has a finished daily').toBeGreaterThanOrEqual(0);
    await openMorePage(page, 'Ще', 'Завдання');
    const line = page.locator(`[data-set="daily.${String(i)}"]`);
    await line.getByRole('button', { name: /^Забрати нагороду/u }).click();
    await expect(line.getByText('Взято')).toBeVisible();
    await expect(line.getByRole('button')).toHaveCount(0);
    const after = await gameState(page);
    const reward = DAILY.reward[0];
    expect(after.currencies.pysanky - before.currencies.pysanky).toBe(reward.n);
    expect(after.quests.daily.claimed[i]).toBe(true);
  });
});

/** A live game with 100 more pysanky (rerolls cost some), seeded once. */
const rich = (): GameState => earnPysanky(presetState('daily', 1, FROZEN_NOW), 100);

test.describe('M8-18 reroll (AC 3)', () => {
  test('«Інше · N» swaps an unfinished daily for pysanky; the ad reroll swaps it again for none', async ({ page }) => {
    await boot(page, rich(), 'ads=ready');
    const before = await gameState(page);
    const first = dailyView(before).quests.findIndex((q) => !q.done && !q.claimed);
    expect(first, 'an unfinished daily to swap').toBeGreaterThanOrEqual(0);
    await openMorePage(page, 'Ще', 'Завдання');
    const line = page.locator(`[data-set="daily.${String(first)}"]`);

    await line.locator('[data-reroll]').click();
    await expect
      .poll(async () => (await gameState(page)).quests.daily.ids[first])
      .not.toBe(before.quests.daily.ids[first]);
    const mid = await gameState(page);
    expect(before.currencies.pysanky - mid.currencies.pysanky).toBe(dailyView(before).rerolls.price);
    expect(mid.quests.daily.rerolls.pysanky).toBe(before.quests.daily.rerolls.pysanky + 1);

    // The new one is unfinished too: the ad swaps it again, for no pysanky.
    await line.locator('[data-ad="dailyReroll"]').click();
    await expect
      .poll(async () => (await gameState(page)).quests.daily.ids[first])
      .not.toBe(mid.quests.daily.ids[first]);
    const after = await gameState(page);
    expect(after.currencies.pysanky).toBe(mid.currencies.pysanky);
    expect(after.quests.daily.rerolls.ad).toBe(mid.quests.daily.rerolls.ad + 1);
  });
});

test.describe('M8-18 ad outcomes and «Без реклами» limits (AC 1)', () => {
  test('a failed ad gives nothing — not even the claim — and says so', async ({ page }) => {
    await gotoReady(page, memory('daily', 'fail'));
    const before = await gameState(page);
    const cal = await openMorePage(page, 'Ще', 'Календар');
    await cal.locator('[data-ad="calendarDouble"]').click();
    await expect(cal.locator('[data-ad-note]')).toHaveText('Реклама недоступна, спробуй пізніше');
    await expect(cal.getByRole('status').filter({ hasText: 'Реклама недоступна' })).toHaveCount(1);
    const after = await gameState(page);
    expect(after.currencies.pysanky).toBe(before.currencies.pysanky);
    expect(after.daily.claimedDay).toBe(before.daily.claimedDay);
    expect(after.daily.doubledDay).toBe(before.daily.doubledDay);
  });

  test('«Без реклами»: the gift pays at once, then waits its cooldown like everyone', async ({ page }) => {
    await gotoReady(page, memory('daily', 'noads'));
    const before = await gameState(page);
    const shop = await openMorePage(page, 'Ще', 'Крамниця');
    const gift = shop.locator('[data-ad="gift"]');
    await expect(gift).not.toContainText('▶');
    await gift.click();
    await expect(gift).toBeDisabled();
    await expect(shop.locator('[data-gift] [data-ad-note]')).toContainText(/\d/u);
    const after = await gameState(page);
    expect(after.currencies.pysanky - before.currencies.pysanky).toBe(ADS.placements.gift.reward.pysanky);
    expect(after.ads.counts.gift).toBe(1);
  });
});

// ── purchases (live game, reload) ────────────────────────────────────────────────────────────────────────────────────

/** Seeds `ck.save_a` on this tab's first load only: a reload keeps what the game wrote since. */
async function seedOnce(page: Page, text: string): Promise<void> {
  await page.addInitScript((save) => {
    if (sessionStorage.getItem('m8.seeded') !== null) return;
    sessionStorage.setItem('m8.seeded', '1');
    localStorage.setItem('ck.save_a', save);
  }, text);
}

/** Boots the real game (no `?freeze`: it reads the slots) from `state`, its clock fixed at the save's own moment. */
async function boot(page: Page, state: GameState, query: string): Promise<void> {
  await seedOnce(page, encodeSave(state));
  await page.clock.setFixedTime(FROZEN_NOW);
  await page.goto(`/?seed=1&ui=1&still&time=13:00&lang=uk&${query}`);
  await waitReady(page);
}

const fresh = (): GameState => presetState('daily', 1, FROZEN_NOW);

/** The shop page with its Play products listed. */
async function shopWithProducts(page: Page): Promise<Locator> {
  const shop = await openMorePage(page, 'Ще', 'Крамниця');
  await expect(shop.locator('[data-product]').first()).toBeVisible();
  return shop;
}

const basket = PRODUCTS.basketS.grants[0].n;

/** What the slots hold (the game the next boot would load). */
const saved = async (page: Page): Promise<GameState | null> => newestSaved(await stored(page));

/** The page reloaded (the seed is not written twice). */
async function restart(page: Page): Promise<void> {
  await page.reload();
  await waitReady(page);
}

test.describe('M8-18 purchases, exactly once (AC 4)', () => {
  test('ok: a basket is paid out once, saved at once, and a restart pays nothing more', async ({ page }) => {
    await boot(page, fresh(), 'store=ok&ads=ready');
    const start = (await gameState(page)).currencies.pysanky;
    const shop = await shopWithProducts(page);
    await shop.locator('[data-buy="basketS"]').click();
    await expect(shop.locator('[data-said]')).toContainText('Куплено: Кошик писанок');
    const bought = await gameState(page);
    expect(bought.currencies.pysanky - start).toBe(basket);
    expect(bought.purchases.granted).toHaveLength(1);
    await expect.poll(async () => (await saved(page))?.purchases.granted.length).toBe(1);
    expect((await saved(page))?.currencies.pysanky).toBe(bought.currencies.pysanky);

    await restart(page);
    const again = await gameState(page);
    expect(again.currencies.pysanky).toBe(bought.currencies.pysanky);
    expect(again.purchases.granted).toEqual(bought.purchases.granted);
  });

  test('pending: nothing is granted until Play confirms; then once', async ({ page }) => {
    await boot(page, fresh(), 'store=pending&ads=ready');
    const start = (await gameState(page)).currencies.pysanky;
    const shop = await shopWithProducts(page);
    const card = shop.locator('[data-product="basketS"]');
    await card.locator('[data-buy]').click();
    await expect(card.getByRole('status')).toContainText('Очікує оплати');
    await expect(card.locator('[data-buy]')).toBeDisabled();
    const waiting = await gameState(page);
    expect(waiting.currencies.pysanky).toBe(start);
    expect(waiting.purchases.granted).toHaveLength(0);
    expect((await saved(page))?.purchases.granted ?? []).toHaveLength(0);

    // The mock settles it a few seconds later (PENDING → PURCHASED): then, and only then, the grant.
    await expect(shop.locator('[data-said]')).toContainText('Куплено: Кошик писанок', { timeout: 15_000 });
    const done = await gameState(page);
    expect(done.currencies.pysanky - start).toBe(basket);
    expect(done.purchases.granted).toHaveLength(1);
    await expect(card.locator('[data-buy]')).toBeEnabled();

    await restart(page);
    expect((await gameState(page)).currencies.pysanky).toBe(done.currencies.pysanky);
  });

  test('fail: the first order fails with a line and no grant; the second pays once', async ({ page }) => {
    await boot(page, fresh(), 'store=fail&ads=ready');
    const start = (await gameState(page)).currencies.pysanky;
    const shop = await shopWithProducts(page);
    const card = shop.locator('[data-product="basketS"]');
    await card.locator('[data-buy]').click();
    await expect(card.getByRole('status')).toContainText('Покупка не вдалася');
    expect((await gameState(page)).currencies.pysanky).toBe(start);
    expect((await gameState(page)).purchases.granted).toHaveLength(0);

    await card.locator('[data-buy]').click();
    await expect(shop.locator('[data-said]')).toContainText('Куплено: Кошик писанок');
    const done = await gameState(page);
    expect(done.currencies.pysanky - start).toBe(basket);
    expect(done.purchases.granted).toHaveLength(1);
    await restart(page);
    expect((await gameState(page)).currencies.pysanky).toBe(done.currencies.pysanky);
  });

  for (const mode of ['kill-before-save', 'kill-before-finish'] as const)
    test(`${mode}: the grant is in the slot once; the restart neither loses nor repeats it`, async ({ page }) => {
      await boot(page, fresh(), `store=${mode}&ads=ready`);
      const start = (await gameState(page)).currencies.pysanky;
      const shop = await shopWithProducts(page);
      await shop.locator('[data-buy="basketS"]').click();
      await expect(shop.locator('[data-said]')).toContainText('Куплено: Кошик писанок');
      const bought = await gameState(page);
      expect(bought.currencies.pysanky - start).toBe(basket);
      // The page “dies” here (the second `finish` never ran in `kill-before-finish`): what the slot holds is what counts.
      await expect.poll(async () => (await saved(page))?.purchases.granted.length).toBe(1);
      await restart(page);
      const after = await gameState(page);
      expect(after.currencies.pysanky).toBe(bought.currencies.pysanky);
      expect(after.purchases.granted).toEqual(bought.purchases.granted);
    });
});

test.describe('M8-18 rights come from Play only (AC 5)', () => {
  const withCache = (noAds: boolean): GameState =>
    applyShop(fresh(), { type: 'setEntitlements', noAds, starter: false }, FROZEN_NOW).state;

  /** The calendar's second button: «▶ ×2» (an ad) or the instant «Забрати ×2» (no ads). */
  async function calendarDouble(page: Page): Promise<Locator> {
    const cal = await openMorePage(page, 'Ще', 'Календар');
    return cal.locator('[data-ad="calendarDouble"]');
  }

  test('ok: «Без реклами» is bought, rewards turn instant under the same daily limit, restore keeps it', async ({
    page,
  }) => {
    await boot(page, fresh(), 'store=ok&ads=ready');
    const before = await gameState(page);
    const shop = await shopWithProducts(page);
    await shop.locator('[data-buy="noAds"]').click();
    await expect(shop.locator('[data-product="noAds"] [data-owned]')).toBeVisible();
    expect((await gameState(page)).purchases.cache.noAds).toBe(true);
    await expect.poll(async () => (await saved(page))?.purchases.granted.length).toBe(1);

    await moreBack(page).click();
    const double = await calendarDouble(page);
    await expect(double).toHaveText('Забрати ×2');
    await double.click();
    const after = await gameState(page);
    // The claim and its ×2 together; once a day, as with an ad.
    expect(after.currencies.pysanky - before.currencies.pysanky).toBe(
      (CALENDAR.pysanky[before.daily.step] ?? 0) * ADS.placements.calendarDouble.reward.mult,
    );
    await expect(double).toHaveCount(0);

    await moreBack(page).click();
    await moreMenu(page).getByRole('button', { name: 'Налаштування', exact: true }).click();
    const settings = page.getByRole('region', { name: 'Налаштування', exact: true });
    await settings.getByRole('button', { name: 'Відновити покупки' }).click();
    await expect(settings.getByText('Покупки звірено з Google Play.')).toBeVisible();
    expect((await gameState(page)).purchases.cache.noAds).toBe(true);
  });

  test('refund: a purchase Play took back loses its right at the next check, in the same session', async ({ page }) => {
    await boot(page, fresh(), 'store=refund&ads=ready');
    const shop = await shopWithProducts(page);
    await shop.locator('[data-buy="noAds"]').click();
    await expect(shop.locator('[data-product="noAds"] [data-owned]')).toBeVisible();
    await moreBack(page).click();
    await expect(await calendarDouble(page)).toHaveText('Забрати ×2');

    await moreBack(page).click();
    await moreMenu(page).getByRole('button', { name: 'Налаштування', exact: true }).click();
    const settings = page.getByRole('region', { name: 'Налаштування', exact: true });
    await settings.getByRole('button', { name: 'Відновити покупки' }).click();
    await expect(settings.getByText('Покупки звірено з Google Play.')).toBeVisible();
    await expect.poll(async () => (await gameState(page)).purchases.cache.noAds).toBe(false);
    await moreBack(page).click();
    await expect(await calendarDouble(page)).toHaveText(/▶/u);
  });

  test('refund at the next start: a save that remembers «Без реклами» loses it when Play does not list it', async ({
    page,
  }) => {
    await boot(page, withCache(true), 'store=refund&ads=ready');
    await expect.poll(async () => (await gameState(page)).purchases.cache.noAds).toBe(false);
    await expect.poll(async () => (await saved(page))?.purchases.cache.noAds).toBe(false);
    await expect(await calendarDouble(page)).toHaveText(/▶/u);
  });

  test('offline start (no Play answer): the saved right stays — a cache, not a grant', async ({ page }) => {
    // `?store=off`: no Play at all, so no answer to check against (the web build and an offline phone alike).
    await boot(page, withCache(true), 'ads=ready');
    await expect(await calendarDouble(page)).toHaveText('Забрати ×2');
  });

  test('importing a save drops its entitlements: rights never come from a save', async ({ page }) => {
    await boot(page, withCache(true), 'ads=ready');
    await expect(await calendarDouble(page)).toHaveText('Забрати ×2');
    await moreBack(page).click();
    // The page's own export (it still remembers the right): importing it must not bring the right back.
    const text = await page.evaluate(() => window.__CK_GAME__?.transfer.exportText() ?? '');
    const result = await page.evaluate((t) => window.__CK_GAME__?.transfer.importGame(t), text);
    expect(result).toMatchObject({ ok: true });
    expect((await gameState(page)).purchases.cache.noAds).toBe(false);
    await expect.poll(async () => (await saved(page))?.purchases.cache.noAds).toBe(false);
    await expect(await calendarDouble(page)).toHaveText(/▶/u);
  });
});
