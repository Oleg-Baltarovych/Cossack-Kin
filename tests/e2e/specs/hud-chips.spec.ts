// HUD chips and tab states (plan M4.5 UI-09; SPEC §6.1 «Оболонка M4.5», §6.7): income, glory and power open their
// sources, kharch and defence a short explanation (a lazy body) — each one window on the back stack, so Esc and the
// browser's «Назад» close it. Every chip's tap box is one tap target tall; the full sheet's handle lands on no chip.
// «Культура» before «Музика» opens shows a lock and its condition and is still chosen; «Край» says why it is shut;
// a raid that is back keeps its dot on «Січ» with the sheet open on «Хутір».
// @screens: review shots (uk) of the chips, both explanation windows, the culture lock and the dot, day and night →
// reports/screens/<date>/ui-09-<name>-<time>-<project>.png.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { screensDir } from '../helpers/reports.ts';
import { cameraSettled, gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z'));
});

const url = (state: string, time = '13:00') => `/?time=${time}&freeze&seed=1&state=${state}&ui=1&lang=uk`;

const CHIPS = [
  { chip: /^Дохід .* — джерела$/, title: 'Дохід: джерела', row: 'Тепер' },
  { chip: /^Слава .* — джерела$/, title: 'Слава: джерела', row: 'Тепер' },
  { chip: /^Сила війська .* — джерела$/, title: 'Сила війська: джерела', row: 'Тепер' },
  { chip: /^Харч .* — пояснення$/, title: 'Харч', row: 'Вироблено' },
  { chip: /^Оборона .* — пояснення$/, title: 'Оборона', row: 'Очки оборони' },
] as const;

const hudChip = (page: Page, name: RegExp) => page.locator('header').getByRole('button', { name });

test.describe('UI-09 HUD chips', () => {
  test('each chip opens its window; Esc closes it and the focus comes back, then «Назад» closes it too', async ({
    page,
  }) => {
    await gotoReady(page, url('raids'));
    for (const c of CHIPS) {
      const chip = hudChip(page, c.chip);
      await chip.click();
      const dialog = page.getByRole('dialog', { name: c.title, exact: true });
      await expect(dialog.getByText(c.row, { exact: true })).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'Закрити' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toHaveCount(0);
      await expect(chip).toBeFocused();
      await chip.click();
      await expect(dialog.getByText(c.row, { exact: true })).toBeVisible();
      await page.goBack();
      await expect(dialog).toHaveCount(0);
      await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
    }
  });

  test('every chip is one tap target tall; the full sheet’s handle lands on no chip', async ({ page }) => {
    await gotoReady(page, url('raids'));
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('header button[data-chip]')].map((b) => ({
        chip: b.dataset.chip ?? b.textContent,
        height: parseFloat(getComputedStyle(b, '::after').height),
        tap: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap')),
      })),
    );
    expect(boxes).toHaveLength(CHIPS.length);
    for (const b of boxes) expect(b.height, b.chip).toBeGreaterThanOrEqual(b.tap - 0.5);
    const handle = page.getByRole('button', { name: 'Шторка' });
    await handle.click();
    await expect(page.locator('section[data-state="full"]')).toHaveCount(1);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    const hit = await handle.evaluate((h) => {
      const r = h.getBoundingClientRect();
      const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return e === h || h.contains(e);
    });
    expect(hit).toBe(true);
  });

  test('a raid that is back lights «Січ» with the sheet open on «Хутір»', async ({ page }) => {
    await gotoReady(page, url('raids'));
    const farm = page.getByRole('tab', { name: 'Хутір' });
    await farm.click();
    await expect(farm).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toBeVisible();
    const sich = page.getByRole('tab', { name: 'Січ' });
    await expect(sich.locator('[data-dot]')).toHaveCount(1);
    await expect(sich).toHaveAccessibleDescription('Похід повернувся');
  });

  test('«Культура» before «Музика»: a lock and its condition, still chosen; «Край» says why it is shut', async ({
    page,
  }) => {
    await gotoReady(page, url('fresh'));
    await page.keyboard.press('Escape');
    const culture = page.getByRole('tab', { name: 'Культура' });
    await expect(culture.locator('[data-lock]')).toHaveCount(1);
    await expect(culture).toHaveAccessibleDescription('Відкриється, коли в передмісті стане шинок');
    await culture.click();
    await expect(culture).toHaveAttribute('aria-selected', 'true');
    const kray = page.getByRole('tab', { name: 'Край' });
    await expect(kray).toHaveAccessibleDescription('Відкриється з Розквітом краю');
    await kray.click({ force: true });
    await expect(kray).toHaveAttribute('aria-selected', 'false');
    await expect(page.locator('[data-hint]')).toHaveText('Відкриється з Розквітом краю');
  });
});

test.describe('UI-09 HUD chips @screens', () => {
  const shot = async (page: Page, name: string): Promise<void> => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
    await page.screenshot({ path: join(screensDir(), `ui-09-${name}-${test.info().project.name}.png`) });
  };
  for (const [time, key] of [
    ['13:00', 'day'],
    ['22:30', 'night'],
  ] as const) {
    test(`chips, both explanations, the raid dot and the culture lock (${key})`, async ({ page }) => {
      await gotoReady(page, `${url('raids', time)}&still`);
      await page.getByRole('tab', { name: 'Хутір' }).click();
      await cameraSettled(page);
      await shot(page, `dot-${key}`);
      for (const [name, chip] of [
        ['kharch', /^Харч .* — пояснення$/],
        ['defence', /^Оборона .* — пояснення$/],
      ] as const) {
        await hudChip(page, chip).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.locator('[data-row]').first()).toBeVisible();
        const problems = await dialog.evaluate((d) => {
          const out: string[] = [];
          for (const e of d.querySelectorAll<HTMLElement>('li, p, h2, button'))
            if (e.scrollWidth > e.clientWidth + 1) out.push(`cut: ${e.textContent}`);
          const r = d.getBoundingClientRect();
          if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push('off screen');
          return out;
        });
        expect(problems).toEqual([]);
        await shot(page, `${name}-${key}`);
        await page.keyboard.press('Escape');
        await expect(dialog).toHaveCount(0);
      }
      await gotoReady(page, `${url('fresh', time)}&still`);
      await page.keyboard.press('Escape');
      await cameraSettled(page);
      await shot(page, `culture-lock-${key}`);
    });
  }
});
