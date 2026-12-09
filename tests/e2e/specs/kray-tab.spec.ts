// The «Край» tab (plan M5-15; SPEC §6.1 «Край у M5»): every control of the tab and of the resettle window one tap
// target at least, nothing cut or past the screen at normal and larger text (uk + en, every phone; 360 larger text is
// the tightest), the Bloom's bars exposed with their values; the move from the window lands the game in land 2 (the
// world rebuilt, the tab on the new land).
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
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
      if (r.height < tap - tol || r.width < tap - tol) out.push(`small ${b.textContent ?? ''}: ${String(r.height)}`);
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

  test('the move from the window: the world rebuilt in land 2, the tab on the new land', async ({ page }) => {
    await open(page, 'bloom', 'uk', 'normal');
    await page.locator('[data-kray]').getByRole('button', { name: T.uk.move }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: T.uk.move }).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await waitReady(page);
    await expect.poll(() => page.evaluate(() => window.__CK__?.land)).toBe('velykyi-luh');
    await expect(page.locator('[data-kray]').getByRole('heading', { name: T.uk.land2 })).toBeVisible();
  });
});
