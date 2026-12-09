// The «Сіті» block on «Хутір» of land 2 (plan M5-17; SPEC §3.7): a free net opens its тоні and sets one (the card then
// counts down), a full net is hauled with «Витягти» — through the real UI on `state=moved` (step 1, a free net) and
// `state=luh` (step 2, one net full, one in the water); every control one tap target at least, nothing cut at normal
// and larger text (uk + en). The flow and the numbers are unit-tested (nets-block.test); this is the page's layout.
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

const T = {
  uk: {
    nets: 'Сіті',
    choose: 'Сіть 1: обрати тоню',
    set: /^Поставити сіть 1: Тоня на 1 год/u,
    haul: /^Витягти сіть 1/u,
  },
  en: { nets: 'Nets', choose: 'Net 1: choose a haul', set: /^Set net 1: 1-h haul/u, haul: /^Haul net 1/u },
} as const;
type Lang = keyof typeof T;

async function open(page: Page, state: string, lang: Lang, text: 'normal' | 'large'): Promise<void> {
  await gotoReady(page, `/?time=13:00&freeze&still&seed=1&state=${state}&ui=1&lang=${lang}`);
  await page.evaluate((t) => window.__CK_GAME__?.prefs.set({ text: t }), text);
  await expect(page.locator('html')).toHaveAttribute('data-text', text);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole('region', { name: T[lang].nets })).toBeVisible();
}

/** Controls under one tap target and text past its box or the screen, in the block. */
const problems = (page: Page) =>
  page.locator('[data-nets]').evaluate((root) => {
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
      if (!host || n.textContent?.trim() === '' || host.closest('[role="status"]')) continue;
      const box = host.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const r of range.getClientRects())
        if (r.width > 0 && (r.right > box.right + tol || r.left < box.left - tol || r.right > innerWidth + tol))
          out.push(`cut: ${n.textContent ?? ''}`);
    }
    return out;
  });

test.describe('M5-17 «Сіті» block', () => {
  for (const lang of ['uk', 'en'] as const)
    for (const text of ['normal', 'large'] as const)
      test(`free → тоні → set, then a full net hauled; targets ≥ 44 pt, nothing cut (${lang}, ${text})`, async ({
        page,
      }) => {
        await open(page, 'moved', lang, text);
        const block = page.locator('[data-nets]');
        await block.getByRole('button', { name: T[lang].choose }).click();
        await expect(block.locator('[data-tone]')).toHaveCount(3);
        expect(await problems(page)).toEqual([]);
        await block.getByRole('button', { name: T[lang].set }).click();
        await expect(block.locator('[data-target="net.0"]')).toHaveAttribute('data-net', 'set');
        expect(await problems(page)).toEqual([]);

        await open(page, 'luh', lang, text);
        await expect(block.locator('[data-target="net.0"]')).toHaveAttribute('data-net', 'ready');
        expect(await problems(page)).toEqual([]);
        await block.getByRole('button', { name: T[lang].haul }).click();
        await expect(block.locator('[data-target="net.0"]')).toHaveAttribute('data-net', 'idle');
      });
});
