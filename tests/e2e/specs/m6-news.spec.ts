// «Вісті дня», «Досягнення», the holiday's banner and the day's bonuses in «— джерела» (plan M6-15; SPEC §2.6, §3.9,
// §4.3). `@news` (functional, every phone): the answer pays what it says, «▶ ×2» answers with the doubled reward only
// after the ad, an ad not shown leaves the news waiting, nothing is cut or under a tap target in uk/en at both text
// sizes, a failed chunk is asked for again. `@screens`: Linux baselines `m6-news-*` (390 day and night, 360 large text).
import type { Locator, Page } from '@playwright/test';
import { FROZEN_NOW } from '../../../src/ui/debug/gameDebug.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { gameState } from '../helpers/gameState.ts';
import { moreMenu, openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, gotoReadyPaused, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

/** Seeds of `?state=news` by the news of the day: pysanka/ducats (day 5: clear and the deal); the longest
 * Ukrainian text; the longest English one; «lirnyk»; rain, the deal and the potter's income buff. */
const SEED = { plain: 1, longUk: 45, longEn: 21, lirnyk: 17, bonuses: 3 } as const;

const url = (seed: number, query = '', time = '13:00'): string =>
  `/?seed=${String(seed)}&freeze&still&ui=1&state=news&time=${time}${query}`;

const newsWindow = (page: Page): Locator => page.locator('[data-news-window]');
const answer = (page: Page, pick: 'a' | 'b'): Locator => page.locator(`[data-news-answer="${pick}"]`);
const newsEntry = (page: Page): Locator =>
  moreMenu(page).getByRole('button', { name: /^(Вісті дня|News of the day)/u });
const moreTab = (page: Page): Locator => page.getByRole('tab', { name: /^(Ще|More)/u });

async function openNews(page: Page): Promise<Locator> {
  await moreTab(page).click();
  await newsEntry(page).click();
  await expect(newsWindow(page)).toBeVisible();
  return newsWindow(page);
}
const largeText = (page: Page): Promise<void> =>
  page.evaluate(() => {
    window.__CK_GAME__?.prefs.set({ text: 'large' });
  });

/** Buttons under a tap target, words cut or past the screen's sides, an amount apart from its unit, inside `root`. */
const cuts = (root: Locator): Promise<string[]> =>
  root.evaluate((box) => {
    const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    const out: string[] = [];
    for (const b of box.querySelectorAll<HTMLElement>('button, summary')) {
      if (b.offsetHeight < tap - 0.5) out.push(`small: ${b.textContent}`);
      if (b.scrollWidth > b.clientWidth + 1) out.push(`cut: ${b.textContent}`);
    }
    for (const e of box.querySelectorAll<HTMLElement>('p, span, h2, h3, dt, dd, li')) {
      if (e.closest('[aria-hidden="true"]') || e.textContent.trim() === '') continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push(`off screen: ${e.textContent}`);
    }
    return out;
  });

test.describe('M6-15 news @news', () => {
  test('the dot leads to it; the answer pays exactly what it says, the news is then heard; the focus comes back', async ({
    page,
  }) => {
    await gotoReady(page, url(SEED.plain, '&ads=off'));
    // It never opens by itself.
    await expect(newsWindow(page)).toHaveCount(0);
    const handle = page.getByRole('button', { name: 'Шторка' });
    while ((await page.locator('section[data-state]').getAttribute('data-state')) !== 'collapsed') await handle.click();
    await expect(moreTab(page).locator('[data-dot]')).toBeVisible();
    await moreTab(page).click();
    await expect(newsEntry(page)).toContainText('Чекає на відповідь');
    await newsEntry(page).click();
    const box = newsWindow(page);
    await expect(box).toBeFocused();
    await expect(box.locator('[data-ad]')).toHaveCount(0);
    await expect(answer(page, 'a').locator('[data-gives]')).toHaveText('+1 писанка');
    const before = (await gameState(page)).currencies.pysanky;
    await answer(page, 'a').getByRole('button').click();
    await expect(box.locator('[data-news-got]')).toContainText('+1 писанка');
    const after = await gameState(page);
    expect(after.currencies.pysanky).toBe(before + 1);
    expect(after.stats.newsAnswered).toBe(1);
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    await expect(newsEntry(page)).toBeFocused();
    await expect(newsEntry(page).locator('[data-dot]')).toHaveCount(0);
  });

  test('«▶ ×2»: the ad answers with the doubled reward', async ({ page }) => {
    await gotoReady(page, url(SEED.plain, '&ads=ready'));
    const before = (await gameState(page)).currencies.pysanky;
    const box = await openNews(page);
    await expect(box.locator('[data-ad-disclosure]')).toContainText('перегляд реклами');
    await expect(answer(page, 'a').locator('[data-ad]')).toContainText('+2 писанки');
    await answer(page, 'a').locator('[data-ad]').click();
    await expect(box.locator('[data-news-got]')).toContainText('+2 писанки');
    expect((await gameState(page)).currencies.pysanky).toBe(before + 2);
  });

  test('an ad that was not shown gives nothing: the news still waits, a plain answer is there', async ({ page }) => {
    await gotoReady(page, url(SEED.plain, '&ads=fail'));
    const before = (await gameState(page)).currencies.pysanky;
    const box = await openNews(page);
    await answer(page, 'a').locator('[data-ad]').click();
    await expect(box.locator('p[role="status"]').last()).toHaveText('Вість досі чекає на відповідь.');
    expect(await gameState(page)).toMatchObject({ currencies: { pysanky: before }, stats: { newsAnswered: 0 } });
    await answer(page, 'a').getByRole('button').first().click();
    await expect(box.locator('[data-news-got]')).toContainText('+1 писанка');
  });

  test('an ad closed early: said so, and the keyboard goes on from the button pressed, never from the page', async ({
    page,
  }) => {
    await gotoReady(page, url(SEED.plain, '&ads=dismiss'));
    const box = await openNews(page);
    const ad = answer(page, 'b').locator('[data-ad]');
    await ad.focus();
    await page.keyboard.press('Enter');
    await expect(ad).toBeDisabled();
    // The ad is on: the browser took the focus from the button; the window has it.
    await expect(box).toBeFocused();
    await expect(box.locator('p[role="status"]').last()).toContainText('Рекламу закрито завчасно');
    await expect(ad).toBeFocused();
    expect((await gameState(page)).stats.newsAnswered).toBe(0);
  });

  test('«▶ ×2» is second to its answer: narrower, close under it, far from the next one', async ({ page }) => {
    await gotoReady(page, url(SEED.plain, '&ads=ready'));
    const box = await openNews(page);
    for (const text of ['normal', 'large'] as const) {
      if (text === 'large') await largeText(page);
      const boxOf = async (l: Locator) => {
        const b = await l.boundingBox();
        if (!b) throw new Error('not shown');
        return b;
      };
      const a = await boxOf(answer(page, 'a').getByRole('button').first());
      const ad = await boxOf(answer(page, 'a').locator('[data-ad]'));
      const next = await boxOf(answer(page, 'b').getByRole('button').first());
      expect(ad.width).toBeLessThan(a.width);
      expect(ad.x + ad.width).toBeCloseTo(a.x + a.width, 0);
      expect(next.y - (ad.y + ad.height)).toBeGreaterThan(3 * (ad.y - (a.y + a.height)));
      expect(await cuts(box)).toEqual([]);
    }
  });

  test('«Без реклами»: the answer itself is doubled, at once, no «▶»', async ({ page }) => {
    await gotoReady(page, url(SEED.plain, '&ads=noads'));
    const box = await openNews(page);
    await expect(box.getByText(/▶/u)).toHaveCount(0);
    await answer(page, 'a').getByRole('button').click();
    await expect(box.locator('[data-news-got]')).toContainText('+2 писанки');
  });

  for (const lang of ['uk', 'en'] as const)
    for (const text of ['normal', 'large'] as const)
      test(`the longest news: nothing cut, every button a tap target, all of it reachable (${lang}, ${text})`, async ({
        page,
      }) => {
        await gotoReady(page, url(lang === 'uk' ? SEED.longUk : SEED.longEn, `&ads=ready&lang=${lang}`));
        if (text === 'large') await largeText(page);
        const box = await openNews(page);
        expect(await cuts(box)).toEqual([]);
        // The window is on the screen whole; what does not fit scrolls inside the card, «Закрити» always in view.
        const r = await box.boundingBox();
        const size = page.viewportSize();
        if (!r || !size) throw new Error('no window');
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.y + r.height).toBeLessThanOrEqual(size.height + 0.5);
        await expect(box.getByRole('button').last()).toBeInViewport({ ratio: 1 });
        await answer(page, 'b').locator('[data-ad]').scrollIntoViewIfNeeded();
        await expect(answer(page, 'b').locator('[data-ad]')).toBeInViewport({ ratio: 1 });
      });

  test('en: the word of old village life opens its meaning by the keyboard', async ({ page }) => {
    await gotoReady(page, url(SEED.lirnyk, '&lang=en'));
    const box = await openNews(page);
    const term = box.locator('details[data-glossary]');
    await expect(term.getByText('A wandering singer')).toBeHidden();
    await term.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(term.getByText('A wandering singer')).toBeVisible();
    expect(await cuts(box)).toEqual([]);
  });

  test('the window’s chunk fails: the retry is in its place and brings it', async ({ page }) => {
    let down = true;
    let loads = 0;
    page.on('request', (request) => {
      if (request.isNavigationRequest()) loads += 1;
    });
    await page.route(/\/assets\/NewsWindow-[\w-]+\.js$/, (route) =>
      down ? route.abort('internetdisconnected') : route.continue(),
    );
    await gotoReady(page, url(SEED.plain));
    await moreTab(page).click();
    await newsEntry(page).click();
    // A chunk that fails reloads the page once (platform/chunkReload.ts); then its slot says so.
    await expect.poll(() => loads).toBe(2);
    await waitReady(page);
    await moreTab(page).click();
    await newsEntry(page).click();
    const retry = page.getByRole('button', { name: 'Спробувати ще' });
    await expect(retry).toBeVisible();
    down = false;
    await retry.click();
    await expect(newsWindow(page)).toBeVisible();
  });
});

test.describe('M6-15 achievements @news', () => {
  for (const text of ['normal', 'large'] as const)
    test(`all 52 in place, nothing cut; «Забрати» pays and hands the focus on (${text})`, async ({ page }) => {
      await gotoReady(page, url(SEED.plain));
      if (text === 'large') await largeText(page);
      const body = await openMorePage(page, 'Ще', 'Досягнення');
      await expect(body.locator('[data-achievement]')).toHaveCount(52);
      expect(await cuts(body)).toEqual([]);
      const ready = body.locator('[data-section="ready"] [data-achievement]');
      const count = await ready.count();
      expect(count).toBeGreaterThan(1);
      const before = (await gameState(page)).currencies.pysanky;
      const first = await ready.first().getAttribute('data-achievement');
      await ready.first().getByRole('button').click();
      await expect(ready).toHaveCount(count - 1);
      await expect(ready.first().getByRole('button')).toBeFocused();
      await expect(
        body.locator('[data-section="claimed"]').locator(`[data-achievement="${first ?? ''}"]`),
      ).toBeAttached();
      expect((await gameState(page)).currencies.pysanky).toBeGreaterThan(before);
      expect((await gameState(page)).achievements).toContain(first);
    });
});

test.describe('M6-15 holiday banner @news', () => {
  const chip = (page: Page): Locator => page.locator('[data-guest-chip="holiday"]');
  const game = '/?seed=1&ui=1&still&state=daily&guests=on&time=13:00';

  test('Pokrova: its number and its time left, under the HUD; closed, it does not come back', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-10-01T10:00:00Z'));
    await gotoReady(page, game);
    await expect(chip(page)).toContainText('Слава: ×2');
    await expect(chip(page)).toContainText('Ще 14 годин');
    const hud = await page.locator('header').first().boundingBox();
    const box = await chip(page).boundingBox();
    if (!hud || !box) throw new Error('the HUD and the banner are shown');
    expect(box.y).toBeGreaterThanOrEqual(hud.y + hud.height - 0.5);
    const close = chip(page).getByRole('button', { name: 'Закрити' });
    expect((await close.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    await close.click();
    await expect(chip(page)).toHaveCount(0);
    await moreTab(page).click();
    await page.getByRole('tab', { name: 'Хутір' }).click();
    await expect(chip(page)).toHaveCount(0);
  });

  test('Koliada comes; larger text fits; an ordinary day has none', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-29T11:00:00Z'));
    await gotoReady(page, game);
    await largeText(page);
    await expect(chip(page)).toContainText('×2');
    expect(await cuts(chip(page))).toEqual([]);
    await page.clock.setFixedTime(FROZEN_NOW);
    await gotoReady(page, game);
    await expect(page.locator('[data-guests]')).toBeAttached();
    await expect(chip(page)).toHaveCount(0);
  });
});

test.describe('M6-15 the day’s bonuses in «— джерела» @news', () => {
  for (const text of ['normal', 'large'] as const)
    test(`weather, the deal, the fair and a guest: a row each, «Тепер» is the HUD’s number (${text})`, async ({
      page,
    }) => {
      await gotoReady(page, url(SEED.bonuses, '&ads=ready'));
      if (text === 'large') await largeText(page);
      await openNews(page);
      await answer(page, 'a').getByRole('button').first().click();
      await page.keyboard.press('Escape');
      await page.getByRole('tab', { name: 'Хутір' }).click();
      await page.locator('[data-fair] [data-ad]').click();
      const chip = page.getByRole('button', { name: /^Дохід .* — джерела$/ });
      await chip.click();
      const box = page.getByRole('dialog', { name: 'Дохід: джерела' });
      await expect(box.locator('[data-row="day"]')).toHaveCount(4);
      expect(await box.locator('[data-row="day"]').evaluateAll((rows) => rows.map((r) => r.dataset.day))).toEqual([
        'weather',
        'deal',
        'fair',
        'visitor',
      ]);
      expect(await cuts(box)).toEqual([]);
      const said = /^Дохід (.*) — джерела$/u.exec((await chip.getAttribute('aria-label')) ?? '')?.[1] ?? 'no number';
      const total = (await box.getByText('Тепер', { exact: true }).locator('..').textContent()) ?? '';
      const digits = (s: string): string => /[\d,]+/u.exec(s)?.[0] ?? '';
      expect(digits(total)).toBe(digits(said));
    });
});

test.describe('M6-15 news and achievements @screens', () => {
  const only = (width: number): void => {
    test.skip(({ viewport }) => viewport?.width !== width, `baselines on the ${String(width)} project only`);
  };

  test.describe('390', () => {
    only(390);
    for (const [time, key] of [
      ['13:00', 'day'],
      ['23:00', 'night'],
    ] as const) {
      test(`the news and the achievements (${key})`, async ({ page }) => {
        await gotoReady(page, url(SEED.plain, '&ads=ready', time));
        await openNews(page);
        await expectBaseline(page, `m6-news-window-${key}`);
        await page.keyboard.press('Escape');
        await expect(newsWindow(page)).toHaveCount(0);
        await openMorePage(page, 'Ще', 'Досягнення');
        await expectBaseline(page, `m6-news-achievements-${key}`);
      });

      test(`the holiday’s banner (${key})`, async ({ page }) => {
        await page.clock.install({ time: new Date('2026-10-01T09:59:00Z') });
        await page.clock.pauseAt(new Date('2026-10-01T10:00:00Z'));
        await gotoReadyPaused(page, `/?seed=1&ui=1&still&state=daily&guests=on&cam=0&time=${time}`);
        await expect(page.locator('[data-guest-chip="holiday"]')).toBeVisible();
        await expectBaseline(page, `m6-news-holiday-${key}`, { pausedClock: true });
      });
    }
  });

  test.describe('360, larger text', () => {
    only(360);
    test('the longest news and the achievements', async ({ page }) => {
      await gotoReady(page, url(SEED.longUk, '&ads=ready'));
      await largeText(page);
      await openNews(page);
      await expectBaseline(page, 'm6-news-window-large');
      await page.keyboard.press('Escape');
      await expect(newsWindow(page)).toHaveCount(0);
      await openMorePage(page, 'Ще', 'Досягнення');
      await expectBaseline(page, 'm6-news-achievements-large');
    });
  });
});
