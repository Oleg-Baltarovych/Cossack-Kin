// The «Край» tab (plan M5-15; SPEC §6.1 «Край у M5»): every control of the tab and of the resettle window one tap
// target at least, nothing cut or past the screen at normal and larger text (uk + en, every phone; 360 larger text is
// the tightest), the Bloom's bars exposed with their values; the move from the window lands the game in land 2 (the
// world rebuilt, the tab on the new land).
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { openMorePage } from '../helpers/more.ts';
import { closeBeat } from '../helpers/story.ts';
import { gotoReady, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

const LANGS = ['uk', 'en'] as const;
type Lang = (typeof LANGS)[number];
const T = {
  uk: { kray: 'Край', sheet: 'Шторка', move: 'Переселитися', land2: 'Великий Луг' },
  en: { kray: 'Land', sheet: 'Sheet', move: 'Resettle', land2: 'Great Meadow' },
} as const;

async function open(page: Page, state: string, lang: Lang, text: 'normal' | 'large'): Promise<void> {
  await gotoReady(page, `/?time=13:00&freeze&still&seed=1&state=${state}&ui=1&lang=${lang}`);
  await page.evaluate((t) => window.__CK_GAME__?.prefs.set({ text: t }), text);
  await expect(page.locator('html')).toHaveAttribute('data-text', text);
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole('tab', { name: T[lang].kray, exact: true }).click();
  await expect(page.locator('[data-kray]')).toBeVisible();
  // Full height: the whole tab scrolls in one list.
  await page.getByRole('button', { name: T[lang].sheet }).click();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

/** Controls under one tap target, text past its box or the screen, in `root`. */
const problems = (page: Page, selector: string) =>
  page.locator(selector).evaluate((root) => {
    const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    const tol = 0.5;
    const out: string[] = [];
    for (const b of root.querySelectorAll<HTMLElement>('button')) {
      const r = b.getBoundingClientRect();
      if (r.height < tap - tol || r.width < tap - tol) out.push(`small ${b.textContent}: ${String(r.height)}`);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const host = n.parentElement;
      if (!host || n.textContent?.trim() === '') continue;
      const box = host.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects())
        if (r.width > 0 && (r.right > box.right + tol || r.left < box.left - tol || r.right > innerWidth + tol))
          out.push(`cut: ${n.textContent ?? ''}`);
    }
    return out;
  });

test.describe('M5-15 «Край» tab', () => {
  for (const lang of LANGS)
    for (const text of ['normal', 'large'] as const)
      test(`targets ≥ 44 pt, nothing cut: tab and window (${lang}, ${text} text)`, async ({ page }) => {
        await open(page, 'bloom', lang, text);
        expect(await problems(page, '[data-kray]')).toEqual([]);
        const bars = page.getByRole('progressbar');
        await expect(bars).toHaveCount(3);
        for (const b of await bars.all()) await expect(b).toHaveAttribute('aria-valuenow', /^\d+$/);
        await page.locator('[data-kray]').getByRole('button', { name: T[lang].move }).click();
        const dialog = page.getByRole('alertdialog');
        await expect(dialog).toBeVisible();
        expect(await problems(page, '[role="alertdialog"]')).toEqual([]);
      });

  // M5-16: the legacy tree with regalia to spend (`moved`, the «Господар» switch learned) and the lands of the kin with
  // the tribute piled up (`luh`): every control a tap target, nothing cut.
  for (const lang of LANGS)
    for (const text of ['normal', 'large'] as const)
      test(`targets ≥ 44 pt, nothing cut: legacy tree and lands (${lang}, ${text} text)`, async ({ page }) => {
        await open(page, 'moved', lang, text);
        const steward = page.locator('[data-legacy="steward"]');
        await steward.getByRole('button').click();
        await expect(steward.getByRole('switch')).toBeVisible();
        expect(await problems(page, '[data-kray]')).toEqual([]);
        await open(page, 'luh', lang, text);
        await expect(page.locator('[data-land]')).toHaveCount(1);
        await expect(page.locator('[data-kray] [data-claim]')).toBeEnabled();
        expect(await problems(page, '[data-kray]')).toEqual([]);
      });

  test('the move from the window: the world rebuilt in land 2, the tab on the new land', async ({ page }) => {
    await open(page, 'bloom', 'uk', 'normal');
    await page.locator('[data-kray]').getByRole('button', { name: T.uk.move }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: T.uk.move }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await waitReady(page);
    await expect.poll(() => page.evaluate(() => window.__CK__?.land)).toBe('velykyi-luh');
    await expect(page.locator('[data-kray]').getByRole('heading', { name: T.uk.land2 })).toBeVisible();
    // Land 2's own strings came with the move (M5-15): no raw key in the strip, the rows or «Скарбниця».
    expect(await landKeys(page)).toEqual([]);
    // Land 2's first beat greets the move — by its title, which is land 2's own string.
    await closeBeat(page, 'Острів серед плавнів');
    await page.getByRole('tab', { name: 'Хутір', exact: true }).click();
    expect(await landKeys(page)).toEqual([]);
    await openMorePage(page, 'Ще', 'Скарбниця');
    expect(await landKeys(page)).toEqual([]);
  });

  test('a game saved in land 2 boots with its strings: the strip, the rows and «Скарбниця» read as text', async ({
    page,
  }) => {
    await gotoReady(page, '/?time=13:00&freeze&still&seed=1&state=luh&ui=1');
    await expect(page.getByRole('region', { name: 'Завдання', exact: true })).toBeVisible();
    expect(await landKeys(page)).toEqual([]);
    await openMorePage(page, 'Ще', 'Скарбниця');
    expect(await landKeys(page)).toEqual([]);
  });
});

/** A land's own key on screen or in a name (`t` shows a missing key as itself): land 2's table did not come. */
async function landKeys(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const key =
      /(?:building|quest|story|region|relic|sich|water|nets|glossary)\.velykyi-luh\.[\w.]+|relic\.(?:tulumbas|pechatka)\.[\w.]+/gu;
    const names = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') ?? '');
    return [document.body.innerText, ...names].flatMap((t) => t.match(key) ?? []);
  });
}
