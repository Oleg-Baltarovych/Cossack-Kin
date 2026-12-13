// «Ще» as a menu of pages (plan M4.5 UI-11, SPEC §6.1 «Оболонка M4.5», §6.7 Q14): the gear opens the Settings page;
// «Завдання» carries the red dot and «Ще» always opens its menu; the browser's Back, Esc and «‹ Назад» go page → menu
// (one layer per press), then Esc collapses the sheet and Back is the browser's. Nothing cut on the menu or a page in
// uk and en at both text sizes; no «fi» ligature anywhere (UI-11 review). Baselines «Ще» (@screens, uk, 13:00).
import type { Page } from '@playwright/test';
import { expectBaseline } from '../helpers/baseline.ts';
import { moreBack, moreMenu, openMorePage } from '../helpers/more.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import type { Action } from '../../../src/core/actions.ts';

test.use({ timezoneId: 'UTC' });

const T0 = new Date('2026-06-01T10:00:00Z').getTime();
const url = (state: string, lang = 'uk', time = '13:00') =>
  `/?time=${time}&freeze&seed=1&state=${state}&ui=1&lang=${lang}&still`;

const sheet = (page: Page) => page.locator('section[data-state]');
const moreTab = (page: Page) => page.getByRole('tab', { name: 'Ще' });

async function dispatch(page: Page, action: Action): Promise<readonly string[]> {
  return page.evaluate((a) => window.__CK_GAME__?.dispatch(a) ?? [], action);
}

/** The mid farm with its chain step «hire a Cossack» done: a claim waits (as in story-quest-ui.spec). */
async function claimWaiting(page: Page): Promise<void> {
  for (let i = 0; i < 5 && !(await dispatch(page, { type: 'hire', n: 1 })).includes('CossackHired'); i++)
    await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 10 });
  await expect(page.getByRole('region', { name: 'Завдання' }).getByRole('button', { name: /^Забрати/ })).toBeVisible();
}

/** Buttons under a tap target, text cut in its box or anything past the screen's sides, inside the sheet's body. */
const cuts = (page: Page) =>
  page.evaluate(() => {
    const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    const body = document.querySelector<HTMLElement>('[role="tabpanel"]');
    if (!body) return ['no sheet body'];
    const out: string[] = [];
    for (const b of body.querySelectorAll<HTMLElement>('button')) {
      const r = b.getBoundingClientRect();
      if (r.height < tap - 0.5 && !b.hasAttribute('data-chip')) out.push(`small: ${b.textContent}`);
      if (b.scrollWidth > b.clientWidth + 0.5) out.push(`cut: ${b.textContent}`);
    }
    // Words only (the pixel-art layers overhang on purpose, `frameFit`).
    for (const e of body.querySelectorAll<HTMLElement>('p, span, h2, h3, li')) {
      if (e.closest('[aria-hidden="true"]') || e.textContent.trim() === '') continue;
      const r = e.getBoundingClientRect();
      if (r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push(`off screen: ${e.textContent}`);
      if (e.scrollWidth > e.clientWidth + 0.5 && getComputedStyle(e).overflow !== 'visible')
        out.push(`clipped: ${e.textContent}`);
    }
    return out;
  });

test.describe('UI-11 «Ще» menu', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(T0);
  });

  test('the gear opens the Settings page; Esc goes to the menu, then collapses the sheet', async ({ page }) => {
    await gotoReady(page, url('showcase'));
    await page.locator('header').getByRole('button', { name: 'Налаштування' }).click();
    await expect(moreTab(page)).toHaveAttribute('aria-selected', 'true');
    const settings = page.getByRole('region', { name: 'Налаштування' });
    await expect(settings).toBeFocused();
    await expect(sheet(page)).toHaveAttribute('data-state', 'full');
    await expect(moreBack(page)).toBeVisible();
    await expect(settings.getByRole('radio', { name: 'English' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(moreMenu(page)).toBeVisible();
    await expect(moreMenu(page).getByRole('button', { name: 'Налаштування' })).toBeFocused();
    await expect(sheet(page)).toHaveAttribute('data-state', 'full');
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveAttribute('data-state', 'collapsed');
  });

  test('the browser Back: page → menu and the game stays; «‹ Назад» does the same', async ({ page }) => {
    // A same-origin page before the game (an atlas index: in every build, allowed by the CSP).
    await page.goto('/atlases/index.json');
    await gotoReady(page, url('showcase'));
    await openMorePage(page, 'Ще', 'Про гру');
    await page.goBack();
    await expect(moreMenu(page)).toBeVisible();
    await expect(sheet(page)).toHaveAttribute('data-state', 'full');
    await expect.poll(() => page.evaluate(() => new URL(location.href).searchParams.get('state'))).toBe('showcase');
    await openMorePage(page, 'Ще', 'Скарбниця');
    await moreBack(page).click();
    await expect(moreMenu(page)).toBeVisible();
    // The menu leaves no guard: the next Back is the browser's.
    await page.goBack();
    await expect.poll(() => page.evaluate(() => location.pathname)).toBe('/atlases/index.json');
  });

  test('«Завдання» carries the dot; «Ще» always opens its menu, also with the tab dot', async ({ page }) => {
    await gotoReady(page, url('mid'));
    await claimWaiting(page);
    const quests = () => moreMenu(page).getByRole('button', { name: 'Завдання' });
    // The sheet open: no dot on the tab (core tabMarks), the menu entry has it — and still says what the page is.
    await moreTab(page).click();
    await expect(moreTab(page).locator('[data-dot]')).toHaveCount(0);
    await expect(quests().locator('[data-dot]')).toBeVisible();
    await expect(quests()).toContainText('Нагорода чекає');
    await expect(moreMenu(page).getByRole('button', { name: 'Скарбниця' }).locator('[data-dot]')).toHaveCount(0);
    // The sheet down: the tab's dot; choosing «Ще» shows the menu, never a page.
    await page.getByRole('tab', { name: 'Хутір' }).click();
    const handle = page.getByRole('button', { name: 'Шторка' });
    while ((await sheet(page).getAttribute('data-state')) !== 'collapsed') await handle.click();
    await expect(moreTab(page).locator('[data-dot]')).toBeVisible();
    await moreTab(page).click();
    await expect(moreMenu(page)).toBeVisible();
    await expect(moreBack(page)).toHaveCount(0);
    // Claimed on the page: the dot goes from the entry too — the chain's reward and every waiting daily/weekly one
    // (M8-08: the entry's dot counts both).
    await quests().click();
    // The whole page: the story quests' region and the «Щоденні» / «Тижневі» regions beside it.
    const tasks = page.locator('[data-page="quests"]');
    await expect(tasks.getByRole('region', { name: 'Тижневі' })).toBeVisible();
    const waiting = tasks.getByRole('button', { name: /^(Забрати|Відмітити|Відкрити)/u });
    while ((await waiting.count()) > 0) await waiting.first().click();
    await moreBack(page).click();
    await expect(quests().locator('[data-dot]')).toHaveCount(0);
  });

  test('no ligatures: «Wheat field» and the buttons keep one cell per letter (en)', async ({ page }) => {
    await gotoReady(page, url('showcase', 'en'));
    const name = page.locator('li[data-building="field"]').getByText('Wheat field', { exact: true });
    await expect(name).toBeVisible();
    const styles = await name.evaluate((el) => {
      const button = el.closest('li')?.querySelector('button');
      return [getComputedStyle(el).fontVariantLigatures, button ? getComputedStyle(button).fontVariantLigatures : ''];
    });
    expect(styles).toEqual(['none', 'none']);
    // One 8-font-px cell per letter: «Wheat field» is as wide as any other 11 letters (no «fi» in half cells).
    const cells = await name.evaluate((el) => {
      const probe = document.createElement('span');
      probe.textContent = 'Wheat xxeld';
      el.after(probe);
      const same = Math.abs(probe.getBoundingClientRect().width - el.getBoundingClientRect().width) < 0.5;
      probe.remove();
      return same;
    });
    expect(cells).toBe(true);
  });

  test('leaving the tab drops the page: «Ще» again shows the menu', async ({ page }) => {
    await gotoReady(page, url('showcase'));
    await openMorePage(page, 'Ще', 'Скарбниця');
    await page.getByRole('tab', { name: 'Хутір' }).click();
    await moreTab(page).click();
    await expect(moreMenu(page)).toBeVisible();
    await expect(moreBack(page)).toHaveCount(0);
  });

  for (const lang of ['uk', 'en'] as const) {
    test(`nothing cut on the menu or a page, both text sizes (${lang})`, async ({ page }) => {
      await gotoReady(page, url('raids', lang));
      const L =
        lang === 'uk'
          ? { more: 'Ще', pages: ['Завдання', 'Скарбниця', 'Налаштування', 'Про гру'] }
          : { more: 'More', pages: ['Tasks', 'Treasury', 'Settings', 'About'] };
      for (const text of ['normal', 'large'] as const) {
        await page.evaluate((t) => window.__CK_GAME__?.prefs.set({ text: t }), text);
        await page.getByRole('tab', { name: L.more }).click();
        await expect(moreMenu(page)).toBeVisible();
        expect(await cuts(page), `menu ${text}`).toEqual([]);
        for (const p of L.pages) {
          await openMorePage(page, L.more, p);
          expect(await cuts(page), `${p} ${text}`).toEqual([]);
        }
      }
    });
  }
});

// Fixed clock, frozen world, `still`: the menu and every page on the full sheet (uk, 13:00).
test.describe('UI-11 «Ще» baselines @screens', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(T0);
  });

  test('the menu and its pages (uk)', async ({ page }) => {
    await gotoReady(page, url('raids'));
    await moreTab(page).click();
    await expect(moreMenu(page)).toBeVisible();
    await page.getByRole('button', { name: 'Шторка' }).click();
    await expect(sheet(page)).toHaveAttribute('data-state', 'full');
    await page.evaluate(() => document.fonts.ready);
    await expectBaseline(page, 'ui11-more-menu');
    for (const [entry, name] of [
      ['Завдання', 'quests'],
      ['Скарбниця', 'treasury'],
      ['Налаштування', 'settings'],
      ['Про гру', 'about'],
    ] as const) {
      await openMorePage(page, 'Ще', entry);
      // «Про гру» names the package version: masked, so a version bump moves no baseline.
      await expectBaseline(page, `ui11-more-${name}`, { mask: [page.locator('[data-version]')] });
    }
  });
});
