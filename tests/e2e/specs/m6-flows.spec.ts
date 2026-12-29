// M6 flows end to end (plan M6-17; AC 3–5, 7, 8), only what the specs of the single features do not prove: the bird's
// tap and «▶ 10 хв», a buff's tap and «▶», an answer of the news and an achievement's claim are `m6-guests` and
// `m6-news`. Here: a catch kept over a reload, a visitor's buff through to its end, a news that waits and does not pile
// up, a claimed achievement kept over a reload, and a holiday's effect on its real date.
import type { Page } from '@playwright/test';
import { HOLIDAYS } from '../../../src/content/holidays.ts';
import { NEWS_REWARDS } from '../../../src/content/meta.ts';
import { VISITOR_LASTING } from '../../../src/content/meta-time.ts';
import { steadyModifiers } from '../../../src/core/modifiers.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';
import { newsWaiting } from '../../../src/core/systems/daily.ts';
import { newsItem } from '../../../src/core/systems/meta-actions.ts';
import { storkAt } from '../../../src/core/systems/stork.ts';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { dispatch, gameState, seedSaveOnce } from '../helpers/gameState.ts';
import { moreMenu, openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

const DAY = 86_400_000;
/** A save of its own (no `?state=`): a reload loads what the game wrote. */
const SAVED = '/?time=13:00&still&noswatch&seed=1&ui=1&lang=uk&ads=off&state=';
const game = (query = ''): string => `/?time=13:00&still&noswatch&ui=1&lang=uk&ads=off${query}`;

/** The return window a long absence brings: «Забрати», and it is gone. */
async function claimReturn(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'З поверненням!' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Забрати' }).click();
  await expect(dialog).toBeHidden();
}

test.describe('M6-17 flows', () => {
  test('a caught bird stays caught over a reload: one catch a slot', async ({ page }) => {
    // A bird of seed 160 takes off at FROZEN_NOW (m6-guests); 9 s on it is over the view.
    const at = FROZEN_NOW + 9000;
    const saved = presetState('daily', 160, at);
    const flight = storkAt(160, at);
    if (flight === null) throw new Error('no bird at this moment');
    await page.clock.setFixedTime(at);
    await seedSaveOnce(page, encodeSave(saved));
    const url = game('&guests=on&state=');
    await gotoReady(page, url);
    const bird = page.locator('[data-guest="bird"]');
    await bird.focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await gameState(page)).stats.storks).toBe(saved.stats.storks + 1);
    const caught = await gameState(page);
    expect(caught.stork.slot).toBe(flight.slot);

    await page.reload();
    await waitReady(page);
    await expect(page.locator('[data-guests]')).toBeAttached();
    await expect(bird).toHaveCount(0);
    expect(await dispatch(page, { type: 'catchStork', slot: flight.slot })).toEqual(['ActionRejected']);
    const after = await gameState(page);
    expect(after.stats.storks).toBe(caught.stats.storks);
    expect(after.currencies.pysanky).toBe(caught.currencies.pysanky);
    expect(after.currencies.ducats.eq(caught.currencies.ducats)).toBe(true);
  });

  test('a visitor’s buff runs out: the row leaves «— джерела» and the income goes back', async ({ page }) => {
    // Seed 118: a гончар arrives 110 s after FROZEN_NOW (visitors.spec); his buff is on income.
    await page.clock.install({ time: FROZEN_NOW + 120_000 });
    await gotoReady(page, game('&guests=on&seed=118&state=daily'));
    const greet = page.locator('[data-guest="visitor"]');
    await greet.focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await gameState(page)).boosts.visitor?.id).toBe('hanchar');
    const until = (await gameState(page)).boosts.visitor?.until ?? 0;

    // Away until half a minute before its end: it is still on.
    await page.clock.setSystemTime(until - 30_000);
    await claimReturn(page);
    const chip = page.getByRole('button', { name: /^Дохід .* — джерела$/u });
    const rate = async (): Promise<number> => {
      const label = (await chip.getAttribute('aria-label')) ?? '';
      return Number(/\+([\d,]+)/u.exec(label)?.[1]?.replace(',', '.'));
    };
    await chip.click();
    const box = page.getByRole('dialog', { name: 'Дохід: джерела' });
    const row = box.locator('[data-row="day"][data-day="visitor"]');
    await expect(row).toBeVisible();
    const during = await rate();

    // The game runs on past the end with the window open.
    await page.clock.runFor(40_000);
    await expect(row).toHaveCount(0);
    expect(during / (await rate())).toBeCloseTo(VISITOR_LASTING.hanchar.mult, 1);
    await expect(page.getByRole('dialog', { name: 'З поверненням!' })).toHaveCount(0);
  });

  test('a news waits over the days, one and the same; answered, the next comes only tomorrow', async ({ page }) => {
    await page.clock.setFixedTime(FROZEN_NOW);
    await seedSaveOnce(page, encodeSave(presetState('news', 1, FROZEN_NOW)));
    await gotoReady(page, SAVED);
    const box = page.locator('[data-news-window]');
    const open = async (): Promise<void> => {
      await page.getByRole('tab', { name: 'Ще' }).click();
      await moreMenu(page)
        .getByRole('button', { name: /^Вісті дня/u })
        .click();
      await expect(box).toBeVisible();
    };
    const first = await gameState(page);
    await open();
    const words = await box.locator('[data-news-text]').textContent();

    /** Back `days` later. */
    const back = async (days: number): Promise<void> => {
      await page.clock.setFixedTime(FROZEN_NOW + days * DAY);
      await page.reload();
      await waitReady(page);
      await claimReturn(page);
    };
    await back(3);
    const waited = await gameState(page);
    expect(waited.news).toEqual(first.news);
    expect(waited.stats.newsAnswered).toBe(first.stats.newsAnswered);
    await open();
    await expect(box.locator('[data-news-text]')).toHaveText(words ?? '');
    await box.locator('[data-news-answer="a"]').getByRole('button').click();
    await expect(box.locator('[data-news-got]')).toBeVisible();
    await page.keyboard.press('Escape');
    // Three days unanswered are not three news: one answer, and nothing more today.
    const answered = await gameState(page);
    expect(answered.news.n).toBe(first.news.n + 1);
    expect(newsWaiting(answered)).toBe(false);
    await expect(moreMenu(page).getByRole('button', { name: /^Вісті дня/u })).not.toContainText('Чекає на відповідь');
    await open();
    await expect(box.locator('[data-news-answer]')).toHaveCount(0);
    await page.keyboard.press('Escape');

    await back(4);
    await expect(moreMenu(page)).toHaveCount(0);
    await open();
    await expect(box.locator('[data-news-answer]')).toHaveCount(2);
    expect(newsItem(await gameState(page)).id).not.toBe(newsItem(first).id);
  });

  test('an achievement is claimed once: after a reload it stays claimed and pays no more', async ({ page }) => {
    await page.clock.setFixedTime(FROZEN_NOW);
    await seedSaveOnce(page, encodeSave(presetState('news', 1, FROZEN_NOW)));
    await gotoReady(page, SAVED);
    let body = await openMorePage(page, 'Ще', 'Досягнення');
    const before = await gameState(page);
    const ready = body.locator('[data-section="ready"] [data-achievement]');
    const id = await ready.first().getAttribute('data-achievement');
    await ready.first().getByRole('button').click();
    await expect.poll(async () => (await gameState(page)).achievements).toContain(id);
    const claimed = await gameState(page);
    expect(claimed.currencies.pysanky).toBeGreaterThan(before.currencies.pysanky);

    await page.reload();
    await waitReady(page);
    body = await openMorePage(page, 'Ще', 'Досягнення');
    const item = `[data-achievement="${id ?? ''}"]`;
    await expect(body.locator('[data-section="claimed"]').locator(item)).toBeAttached();
    await expect(body.locator('[data-section="ready"]').locator(item)).toHaveCount(0);
    await expect(body.locator(item).getByRole('button')).toHaveCount(0);
    const after = await gameState(page);
    expect(after.achievements).toEqual(claimed.achievements);
    expect(after.currencies.pysanky).toBe(claimed.currencies.pysanky);
  });
});

test.describe('M6-17 holidays by the real date', () => {
  const pokrova = HOLIDAYS.pokrova.effect;
  const koliada = HOLIDAYS.koliada.effect;
  if (pokrova.kind !== 'gloryMult' || koliada.kind !== 'pysankyMult')
    throw new Error('the holidays changed their kind');

  for (const [date, mult, banner] of [
    ['2026-09-30', 1, false],
    ['2026-10-01', pokrova.mult, true],
  ] as const)
    test(`${date}: glory comes ×${String(mult)}`, async ({ page }) => {
      await page.clock.install({ time: new Date(`${date}T10:00:00Z`) });
      await gotoReady(page, game('&guests=on&seed=1&state=daily'));
      await expect(page.locator('[data-guest-chip="holiday"]')).toHaveCount(banner ? 1 : 0);
      // What the game pays over some seconds of ticks, against the steady rate.
      const from = await gameState(page);
      await page.clock.runFor(4000);
      const to = await gameState(page);
      const seconds = (to.time.lastSeen - from.time.lastSeen) / 1000;
      expect(seconds).toBeGreaterThanOrEqual(3);
      const steady = gloryRate(from, steadyModifiers(from)).toNumber();
      expect(steady).toBeGreaterThan(0);
      const paid = to.currencies.glory.sub(from.currencies.glory).toNumber() / seconds;
      expect(paid / (steady * mult)).toBeCloseTo(1, 6);
      await page.locator('[data-chip="gloryMult"]').click();
      const box = page.getByRole('dialog', { name: /: джерела$/u });
      await expect(box.getByText('Тепер', { exact: true })).toBeVisible();
      await expect(box.locator('[data-row="day"][data-day="holiday"]')).toHaveCount(banner ? 1 : 0);
    });

  /** A game whose news of the day offers a pysanka in both late December days. */
  const found = ((): { readonly seed: number; readonly pick: 'a' | 'b'; readonly n: number } => {
    for (let seed = 1; seed < 500; seed++) {
      const answers = newsItem(presetState('news', seed, Date.UTC(2026, 11, 24, 11))).answers;
      const pick = answers.findIndex((a) => NEWS_REWARDS[a].kind === 'pysanky');
      const reward = pick < 0 ? undefined : NEWS_REWARDS[answers[pick === 0 ? 0 : 1]];
      if (reward?.kind === 'pysanky') return { seed, pick: pick === 0 ? 'a' : 'b', n: reward.n };
    }
    throw new Error('no news with a pysanka');
  })();

  for (const [date, mult, banner] of [
    ['2026-12-23', 1, false],
    ['2026-12-24', koliada.mult, true],
  ] as const)
    test(`${date}: a pysanka of the news comes ×${String(mult)}`, async ({ page }) => {
      await page.clock.setFixedTime(new Date(`${date}T11:00:00Z`));
      await gotoReady(page, game(`&guests=on&seed=${String(found.seed)}&state=news`));
      const chip = page.locator('[data-guest-chip="holiday"]');
      if (banner) await expect(chip).toContainText(`×${String(mult)}`);
      await page.getByRole('tab', { name: 'Ще' }).click();
      await expect(chip).toHaveCount(banner ? 1 : 0);
      await moreMenu(page)
        .getByRole('button', { name: /^Вісті дня/u })
        .click();
      const answer = page.locator(`[data-news-answer="${found.pick}"]`);
      const gets = found.n * mult;
      await expect(answer.locator('[data-gives]')).toContainText(new RegExp(`^\\+${String(gets)}\\s`, 'u'));
      const before = (await gameState(page)).currencies.pysanky;
      await answer.getByRole('button').click();
      await expect(page.locator('[data-news-got]')).toBeVisible();
      expect((await gameState(page)).currencies.pysanky).toBe(before + gets);
    });
});
