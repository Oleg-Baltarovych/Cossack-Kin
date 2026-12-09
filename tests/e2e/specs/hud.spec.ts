// HUD icons, compact prices and the picker on hiring (plan M2-14, SPEC §6.1/§6.8): icons come from the UI atlas and
// stand next to their words; every price fits its button on one line on all three phones in uk and en; ×10 / Max hire
// the count the button names.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page, TestInfo } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { decodePng } from '../../../tools/lib/png.ts';
import { bestSplit, crop } from '../helpers/iconBlocks.ts';
import { gotoReady } from '../helpers/world.ts';
import { pickMode } from '../helpers/mode.ts';
import { moreBack } from '../helpers/more.ts';

const today = (): string => {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${String(d.getFullYear())}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const DIR = join('reports', 'screens', today());

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  mkdirSync(DIR, { recursive: true });
  const file = `hud-${name}-${testInfo.project.name}.png`;
  const png = await page.screenshot({ path: join(DIR, file), scale: 'device' });
  await testInfo.attach(file, { body: png, contentType: 'image/png' });
}

/** Every icon in the page has its sprite (the atlas JSON arrived) and the image itself decoded. */
async function iconsLoaded(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const icons = [...document.querySelectorAll<HTMLElement>('[data-icon]')];
        return (
          icons.length > 0 &&
          icons.every((e) => /(ui|nav).png/.test(e.querySelector<HTMLElement>('span')?.style.backgroundImage ?? ''))
        );
      }),
    )
    .toBe(true);
  const src = await page.evaluate(() => {
    const css = document.querySelector<HTMLElement>('[data-icon] > span')?.style.backgroundImage ?? '';
    return new URL(/url\("(.+)"\)/.exec(css)?.[1] ?? '', document.baseURI).href;
  });
  const res = await page.request.get(src);
  expect(res.status(), src).toBe(200);
  expect(res.headers()['content-type'], src).toContain('image/png');
  await page.evaluate(async (url) => {
    const img = new Image();
    img.src = url;
    await img.decode();
  }, src);
}

/** Buttons in the open list whose price overflows the button or grows it past one tap-target line. */
const overflowing = (page: Page) =>
  page.evaluate(() => {
    const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    return [...document.querySelectorAll<HTMLButtonElement>('[role="tabpanel"] li button')]
      .filter((b) => b.scrollWidth > b.clientWidth || b.offsetHeight > tap + 1)
      .map((b) => `${b.getAttribute('aria-label') ?? ''} → ${b.textContent}`);
  });

test.describe('M2-14 HUD and prices', () => {
  test('HUD: eight icons beside their values (words for screen readers), at 16 logical px', async ({ page }) => {
    await gotoReady(page, '/?time=13:00&freeze&seed=1&state=mid&ui=1');
    await iconsLoaded(page);
    const header = page.locator('header');
    // UI-08: ducats, glory, the gear; kharch, cossacks, the wind, defence, power.
    await expect(header.locator('[data-icon]')).toHaveCount(8);
    // UI-09 review: kharch and the Cossacks it feeds are one button with one name.
    for (const word of [/^Дукати: /, /^Слава: /, /^Харч \d+, Козаки /, /^Оборона /, /^Вітер: /, /^Сила війська /])
      await expect(header.getByText(word)).toHaveCount(1);
    await expect(header.getByRole('button', { name: 'Налаштування' })).toBeVisible();
    // Each icon px is a whole number of device px (16 logical px × the integer world scale), nearest-neighbour.
    const icons = await page.evaluate(() => {
      const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'));
      return [...document.querySelectorAll<HTMLElement>('header [data-icon]')].map((e) => {
        const r = e.getBoundingClientRect();
        return {
          logical: r.width / px,
          perIconPx: (r.width * devicePixelRatio) / 16,
          rendering: getComputedStyle(e.firstElementChild ?? e).imageRendering,
        };
      });
    });
    // Chrome lays boxes out in 1/64 css px (LayoutUnit) and snaps them to device px at paint: allow that rounding.
    const SUBPX = 0.1;
    for (const i of icons) {
      expect(Math.abs(i.logical - 16)).toBeLessThan(SUBPX);
      expect(Math.abs(i.perIconPx - Math.round(i.perIconPx))).toBeLessThan(SUBPX);
      expect(Math.round(i.perIconPx)).toBeGreaterThanOrEqual(3);
      expect(i.rendering).toBe('pixelated');
    }
    // What the player sees: every icon px is a solid block of whole device px (no blur, no split columns).
    const scale = Math.round(icons[0]?.perIconPx ?? 0);
    // One shot of the HUD, cut per icon: six element shots (each waits for a stable box and a 3.5x compositor frame)
    // took 46–90 s of the test's 90 s on CI SwiftShader at 412×915@3.5.
    const box = await header.boundingBox();
    if (!box) throw new Error('no HUD box');
    // The planks' grain under an icon keeps the board's own pixel phase (UI-08 `ui-frame`), not the icon's: hide the
    // frames for this shot so a block holds only the icon over a flat fill.
    await page.evaluate(() => {
      for (const e of document.querySelectorAll<HTMLElement>('header [data-frame]')) e.style.visibility = 'hidden';
    });
    const hud = decodePng(await page.screenshot({ clip: box, scale: 'device' }));
    const dpr = await page.evaluate(() => devicePixelRatio);
    const rects = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('header [data-icon]')].map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    );
    for (const [n, r] of rects.entries()) {
      const img = crop(hud, (r.x - box.x) * dpr, (r.y - box.y) * dpr, r.w * dpr, r.h * dpr);
      expect(Math.min(img.width, img.height), `icon ${String(n)} crop`).toBeGreaterThanOrEqual(16 * scale);
      // The element crop may start a device px before or after the snapped box: accept the best phase.
      const best = bestSplit(img, scale);
      expect(best, `icon ${String(n)}`).toBe(0);
    }
  });

  for (const lang of ['uk', 'en'] as const) {
    test(`prices fit one line in every row (${lang}, farm and Sich, ×1 and Max)`, async ({ page }) => {
      await gotoReady(page, `/?time=13:00&freeze&seed=1&state=showcase&ui=1&lang=${lang}`);
      await page.evaluate(() => document.fonts.ready);
      const tabs = page.getByRole('tab');
      for (const tab of [0, 1]) {
        await tabs.nth(tab).click();
        for (const mode of ['×1', lang === 'uk' ? 'Макс' : 'Max']) {
          await pickMode(page, mode);
          expect(await overflowing(page)).toEqual([]);
        }
      }
    });
  }

  test('×10 and Max on hiring hire the count the button names', async ({ page }) => {
    // `mid` (6 of 20 the food feeds, M2-30): room for ×10 and then Max; showcase's host is at its food limit.
    await gotoReady(page, '/?time=13:00&freeze&seed=1&state=mid&ui=1');
    await page.getByRole('tab', { name: 'Січ' }).click();
    const hire = page.getByRole('button', { name: /^Найняти/ });
    const cossacks = page.locator('header li').filter({ hasText: 'Козаки' });
    const count = async (): Promise<number> => Number(/Козаки (\d+)\//.exec((await cossacks.textContent()) ?? '')?.[1]);
    for (const mode of ['×10', 'Макс']) {
      await pickMode(page, mode);
      const label = (await hire.getAttribute('aria-label')) ?? '';
      await expect(hire).toBeEnabled();
      const n = Number(/Найняти (\d+)/.exec(label)?.[1]);
      expect(n).toBeGreaterThan(0);
      const before = await count();
      await hire.click();
      await expect.poll(count).toBe(before + n);
    }
  });
});

/** The HUD's height in logical px (css / `--px`). */
const hudLogical = (page: Page) =>
  page.evaluate(() => {
    const px = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--px'));
    return (document.querySelector('header')?.getBoundingClientRect().height ?? 0) / px;
  });

/** Tap targets of the bar under the minimum or a tab label cut / out of the bar (UI-08: 5 tabs + the handle). */
const barProblems = (page: Page) =>
  page.evaluate(() => {
    const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
    const out: string[] = [];
    const bar = document.querySelector('[role="tablist"]')?.getBoundingClientRect();
    const tabs = [...document.querySelectorAll<HTMLElement>('[role="tab"]')];
    if (tabs.length !== 5) out.push(`${String(tabs.length)} tabs`);
    for (const t of tabs) {
      const r = t.getBoundingClientRect();
      const label = t.textContent;
      if (r.width < tap - 0.5 || r.height < tap - 0.5)
        out.push(`${label}: ${r.width.toFixed(1)}×${r.height.toFixed(1)}`);
      for (const e of t.querySelectorAll<HTMLElement>(':scope > span:not([data-dot]):not(:has([data-icon]))'))
        if (e.scrollWidth > e.clientWidth + 0.5) out.push(`${label}: label cut`);
      if (bar && (r.left < bar.left - 0.5 || r.right > bar.right + 0.5)) out.push(`${label}: out of the bar`);
    }
    const handle = document.querySelector<HTMLElement>('[data-handle]')?.getBoundingClientRect();
    if (!handle || handle.width < tap - 0.5 || handle.height < tap - 0.5) out.push('handle under one tap target');
    if (document.documentElement.scrollWidth > innerWidth) out.push('page scrolls sideways');
    return out;
  });

test.describe('UI-08 shell: HUD height, tab bar, gear', () => {
  test('the HUD is 96 logical px on every tab and at both text sizes (Q18: the M4 HUD height)', async ({ page }) => {
    await gotoReady(page, '/?time=13:00&freeze&seed=1&state=showcase&ui=1');
    await page.evaluate(() => document.fonts.ready);
    const heights: number[] = [];
    for (const tab of ['Хутір', 'Січ', 'Культура', 'Ще']) {
      await page.getByRole('tab', { name: tab }).click();
      heights.push(await hudLogical(page));
    }
    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
    await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
    heights.push(await hudLogical(page));
    // Layout rounds to 1/64 css px.
    for (const h of heights) expect(Math.abs(h - 96), `HUD ${h.toFixed(2)} logical px`).toBeLessThan(0.05);
  });

  for (const lang of ['uk', 'en'] as const)
    test(`five tabs and the handle fit the bar, each one tap target, normal and larger text (${lang})`, async ({
      page,
    }) => {
      await gotoReady(page, `/?time=13:00&freeze&seed=1&state=showcase&ui=1&lang=${lang}`);
      await page.evaluate(() => document.fonts.ready);
      expect(await barProblems(page)).toEqual([]);
      await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
      await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
      expect(await barProblems(page)).toEqual([]);
    });

  test('row 1 holds worst-case compact amounts and rates beside the gear at both text sizes (uk)', async ({ page }) => {
    await gotoReady(page, '/?time=13:00&freeze&seed=1&state=showcase&ui=1');
    await page.evaluate(() => document.fonts.ready);
    for (const text of ['normal', 'large'] as const) {
      await page.evaluate((t) => window.__CK_GAME__?.prefs.set({ text: t }), text);
      await expect(page.locator('html')).toHaveAttribute('data-text', text);
      // The widest compact forms (`formatPrice`, ≤ 8 glyphs; the game is frozen, nothing rewrites them).
      await page.evaluate(() => {
        const header = document.querySelector('header');
        if (!header) return;
        for (const e of header.querySelectorAll('[data-counter]')) e.textContent = '99,9тис.';
        // Row 1's rate chips only (`data-chip` = their sources field); row 2's buttons are another test's. The number
        // in the plain line and its wrapping twin; «/с» stays (UI-15: it wraps under the number when the row is short).
        for (const e of header.querySelectorAll<HTMLElement>('[data-chip$="Mult"]')) {
          const twin = e.querySelector<HTMLElement>(':scope > [data-num]');
          const line = e.querySelector(':scope > span:first-child');
          if (line) line.textContent = `+99,9тис.${twin?.dataset['unit'] ?? ''}`;
          if (twin) twin.dataset['num'] = '+99,9тис.';
        }
      });
      // The row re-measures after the next layout (`hudFit`, a ResizeObserver): poll until it holds.
      const problems = () =>
        page.evaluate(() => {
          const header = document.querySelector('header');
          if (!header) return ['no HUD'];
          const box = (e: Element | null) => e?.getBoundingClientRect() ?? new DOMRect();
          const [ducats, glory] = [...header.querySelectorAll('p')].map((p) =>
            box(p.querySelector('span:last-of-type')),
          );
          const gear = box(header.querySelector('button[aria-label]:not([data-chip])'));
          const inner = header.getBoundingClientRect();
          const out: string[] = [];
          if (!ducats || !glory) return ['no currency blocks'];
          if (ducats.right > glory.left + 0.5)
            out.push(`ducats ${ducats.right.toFixed(1)} over glory ${glory.left.toFixed(1)}`);
          if (glory.right > gear.left + 0.5)
            out.push(`glory ${glory.right.toFixed(1)} over the gear ${gear.left.toFixed(1)}`);
          if (gear.right > inner.right) out.push('gear past the HUD');
          for (const e of header.querySelectorAll<HTMLElement>('[data-counter]'))
            if (e.scrollWidth > e.clientWidth + 0.5) out.push(`cut: ${e.textContent}`);
          // A chip's visible words (its plain line, or the wrapping twin's lines) inside the chip, ½ device px.
          const tol = 0.5 / devicePixelRatio;
          for (const e of header.querySelectorAll<HTMLElement>('[data-chip$="Mult"]')) {
            const c = e.getBoundingClientRect();
            const shown = e.hasAttribute('data-wrap')
              ? [...(e.querySelector(':scope > [data-num]')?.getClientRects() ?? [])]
              : [box(e.querySelector(':scope > span:first-child'))];
            if (shown.some((r) => r.left < c.left - tol || r.right > c.right + tol)) out.push(`cut: ${e.textContent}`);
          }
          return out;
        });
      await expect.poll(problems, text).toEqual([]);
    }
  });

  test('the gear opens «Ще» › the Settings page; «Край» stays unchosen', async ({ page }) => {
    // `rich`: no church yet, so «Край» is still shut (M5-15: `showcase` has it open).
    await gotoReady(page, '/?time=13:00&freeze&seed=1&state=rich&ui=1');
    // aria-disabled: Playwright would wait for it to be enabled; the player's tap lands all the same.
    await page.getByRole('tab', { name: 'Край' }).click({ force: true });
    await expect(page.getByRole('tab', { name: 'Хутір' })).toHaveAttribute('aria-selected', 'true');
    await page.getByRole('button', { name: 'Шторка' }).click();
    await page.getByRole('button', { name: 'Шторка' }).click();
    await expect(page.getByRole('tabpanel')).toBeHidden();
    await page.locator('header').getByRole('button', { name: 'Налаштування' }).click();
    await expect(page.getByRole('tab', { name: 'Ще' })).toHaveAttribute('aria-selected', 'true');
    const settings = page.getByRole('region', { name: 'Налаштування' });
    await expect(settings).toBeFocused();
    await expect(settings).toBeInViewport();
    // A page of «Ще» (UI-11): at full height under «‹ Назад».
    await expect(page.locator('section[data-state]')).toHaveAttribute('data-state', 'full');
    await expect(moreBack(page)).toBeVisible();
  });
});

test.describe('M2-14 HUD and rows @screens', () => {
  test('HUD + farm and Sich rows (13:00)', async ({ page }, testInfo) => {
    await gotoReady(page, '/?time=13:00&freeze&seed=1&state=showcase&ui=1');
    await page.evaluate(() => document.fonts.ready);
    await iconsLoaded(page);
    await shoot(page, testInfo, 'farm-1300');
    await page.getByRole('tab', { name: 'Січ' }).click();
    await pickMode(page, '×10');
    await shoot(page, testInfo, 'sich-x10-1300');
  });

  test('HUD at night (23:00)', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== '390x844@3', 'one phone is enough');
    await gotoReady(page, '/?time=23:00&freeze&seed=1&state=showcase&ui=1');
    await page.evaluate(() => document.fonts.ready);
    await iconsLoaded(page);
    await page.getByRole('tab', { name: 'Січ' }).click();
    await shoot(page, testInfo, 'sich-2300');
  });
});
