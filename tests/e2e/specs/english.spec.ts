// The English game (plan M9-07): every tab, «More» page and the news window, at normal and larger text, on the three
// phones — no word is cut or runs out of its button or off the screen, and no Ukrainian is left. Runs in the @screens
// matrix (a minute a tour). Review shots of what a player sees first →
// reports/screens/<date>/m907-<state>-<view>-<text>-<project>.png.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { moreMenu, openMorePage } from '../helpers/more.ts';
import { screensDir } from '../helpers/reports.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });
const T0 = new Date('2026-06-01T10:00:00Z');
const PAGES = ['Tasks', 'Calendar', 'Achievements', 'Shop', 'Treasury', 'Settings', 'About'];

/**
 * Words cut sideways: the rendered glyphs against the screen, the button they stand in and every ancestor that clips
 * (half a device px of tolerance, as large-text.spec). A box ≤ 1 px is a reader's twin. Plus any Cyrillic word but the
 * language's own name.
 */
const problems = (page: Page) =>
  page.evaluate(() => {
    const tol = 0.5 / devicePixelRatio;
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim() ?? '';
      const host = n.parentElement;
      // «·»: `dotList` hides a separator at a line's end on purpose.
      if (text === '' || text === '·' || !host?.checkVisibility({ visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      if (rects.length === 0) continue;
      if (/\p{Script=Cyrillic}/u.test(text) && text !== 'Українська') out.push(`uk: ${text}`);
      const left = Math.min(...rects.map((r) => r.left));
      const right = Math.max(...rects.map((r) => r.right));
      const boxes: { readonly l: number; readonly r: number; readonly what: string }[] = [
        { l: 0, r: innerWidth, what: 'screen' },
      ];
      let twin = false;
      for (let a: HTMLElement | null = host; a; a = a.parentElement) {
        const b = a.getBoundingClientRect();
        const clips = getComputedStyle(a).overflowX !== 'visible';
        if (clips && b.width <= 1) twin = true;
        if (clips || a.tagName === 'BUTTON') boxes.push({ l: b.left, r: b.right, what: a.tagName });
      }
      if (twin) continue;
      for (const b of boxes)
        if (left < b.l - tol || right > b.r + tol) {
          out.push(`${b.what}: ${text}`);
          break;
        }
    }
    return out;
  });

for (const size of ['normal', 'large'] as const)
  for (const state of ['mid', 'news', 'moved'] as const)
    test(`English @screens, ${size} text, «${state}»: no word cut, none left in Ukrainian`, async ({ page }) => {
      test.slow();
      await page.clock.setFixedTime(T0);
      await gotoReady(page, `/?time=13:00&freeze&seed=1&state=${state}&ui=1&lang=en&still&ads=ready&guests=on`);
      if (size === 'large') {
        await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
        await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
      }
      const found: string[] = [];
      const look = async (view: string): Promise<void> => {
        await expect(page.getByText('Loading…')).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready);
        for (const p of await problems(page)) found.push(`${view} — ${p}`);
        const name = `m907-${state}-${view.toLowerCase().replaceAll(' ', '-')}-${size}-${test.info().project.name}.png`;
        await page.screenshot({ path: join(screensDir(), name) });
      };
      await look('Start');
      for (const tab of ['Farm', 'Sich', 'Culture', 'Land']) {
        const button = page.getByRole('tab', { name: tab });
        if ((await button.getAttribute('aria-disabled')) === 'true') continue;
        await button.click();
        await expect(button).toHaveAttribute('aria-selected', 'true');
        await look(tab);
      }
      await page.getByRole('tab', { name: 'More' }).click();
      await expect(moreMenu(page)).toBeVisible();
      await look('More');
      for (const name of PAGES) {
        if ((await moreMenu(page).getByRole('button', { name, exact: true }).count()) === 0) {
          found.push(`no page ${name}`);
          continue;
        }
        await openMorePage(page, 'More', name);
        await look(name);
        await page.getByRole('tab', { name: 'More' }).click();
        await expect(moreMenu(page)).toBeVisible();
      }
      // The news is a window over the menu; Esc closes it.
      await moreMenu(page)
        .getByRole('button', { name: /^News of the day/ })
        .click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await look('News');
      expect(found).toEqual([]);
    });
