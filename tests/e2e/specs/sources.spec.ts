// «… — джерела» (plan M4-14, §0.1 П3, Q15): the HUD income and glory, the army's power and the offline limit are raised
// chips whose tap box is at least one tap target tall; a tap opens the window of their sources (lazy list), focused on
// «Закрити». @screens: review shots of the window by day and at night (uk + en) →
// reports/screens/<date>/m4-14-<field>-<time>-<lang>-<project>.png; the window by day and night is also a Linux baseline
// (`m4-sources-income-<day|night>`, M4-17).
// `state=culture`: every hero come, both branch roots learned, the otaman at level 4.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { expectBaseline } from '../helpers/baseline.ts';
import { screensDir } from '../helpers/reports.ts';
import { cameraSettled, gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z'));
});

const LANGS = ['uk', 'en'] as const;
type Lang = (typeof LANGS)[number];
const url = (lang: Lang, time = '13:00') => `/?time=${time}&freeze&seed=1&state=culture&ui=1&lang=${lang}`;
const T = {
  uk: { income: /^Дохід .* — джерела$/, title: 'Дохід: джерела', close: 'Закрити', total: 'Разом', sich: 'Січ' },
  en: { income: /^Income .* — sources$/, title: 'Income: sources', close: 'Close', total: 'Total', sich: 'Sich' },
} as const;

/** The tap box (the chip's ::after) of every number that opens its sources, in css px. */
const tapBoxes = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button[data-chip]')].map((b) => ({
      name: b.getAttribute('aria-label') ?? '',
      height: parseFloat(getComputedStyle(b, '::after').height),
      tap: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap')),
    })),
  );

test.describe('M4-14 buff sources', () => {
  test('the HUD numbers are tap targets; income opens its sources, focused on «Закрити»; Esc closes', async ({
    page,
  }) => {
    await gotoReady(page, url('uk'));
    const hud = page.locator('header').first();
    const height = await hud.evaluate((h) => h.getBoundingClientRect().height);
    const boxes = await tapBoxes(page);
    expect(boxes.length).toBeGreaterThanOrEqual(2);
    for (const b of boxes) expect(b.height, b.name).toBeGreaterThanOrEqual(b.tap - 0.5);
    const income = page.getByRole('button', { name: T.uk.income });
    await income.click();
    const dialog = page.getByRole('dialog', { name: T.uk.title });
    await expect(dialog.getByText(T.uk.total)).toBeVisible();
    await expect(dialog.getByRole('button', { name: T.uk.close })).toBeFocused();
    expect(await dialog.locator('[data-row="source"]').count()).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(income).toBeFocused();
    expect(await hud.evaluate((h) => h.getBoundingClientRect().height)).toBe(height);
  });

  test('the power chip takes no tap from the mode picker above it or a squad button below it', async ({ page }) => {
    await gotoReady(page, url('uk'));
    await page.getByRole('tab', { name: T.uk.sich }).click();
    // The «Походи» chip (the HUD has its own power chip since UI-09).
    const power = page.getByRole('tabpanel').getByRole('button', { name: /^Сила війська .* — джерела$/ });
    await expect(power).toBeVisible();
    const hits = await power.evaluate((p) => {
      const r = p.getBoundingClientRect();
      const above = document.elementFromPoint(r.left + r.width / 2, r.top - 2);
      const slot = [...document.querySelectorAll<HTMLElement>('button')].find((b) =>
        b.textContent.startsWith('Обрати похід'),
      );
      const s = slot?.getBoundingClientRect();
      // Right under the chip (or the button's nearest point to it, clear of its cut corners).
      const x = s ? Math.min(Math.max(r.left + r.width / 2, s.left + 8), s.right - 8) : 0;
      const onSlot = s ? document.elementFromPoint(x, s.top + 2) : null;
      return { above: above === p || p.contains(above), slot: slot !== undefined && slot.contains(onSlot) };
    });
    expect(hits).toEqual({ above: false, slot: true });
  });
});

// Linux baselines (M4-17): the income window over the Sich by day and at night (uk; `?still`, frozen clock and world).
test.describe('M4-17 sources window baseline @screens', () => {
  for (const [time, key] of [
    ['13:00', 'day'],
    ['22:30', 'night'],
  ] as const) {
    test(`the income window (${key})`, async ({ page }) => {
      await gotoReady(page, `${url('uk', time)}&still`);
      await page.getByRole('tab', { name: T.uk.sich }).click();
      await page.getByRole('button', { name: T.uk.income }).click();
      const dialog = page.getByRole('dialog', { name: T.uk.title });
      await expect(dialog.getByText(T.uk.total)).toBeVisible();
      await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      await expectBaseline(page, `m4-sources-income-${key}`);
    });
  }
});

test.describe('M4-14 buff sources @screens', () => {
  const shot = async (page: Page, name: string): Promise<void> => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(screensDir(), `m4-14-${name}-${test.info().project.name}.png`) });
  };
  for (const lang of LANGS) {
    for (const [time, key] of [
      ['13:00', 'day'],
      ['22:30', 'night'],
    ] as const) {
      test(`the income window and the Sich power chip (${key}, ${lang})`, async ({ page }) => {
        await gotoReady(page, url(lang, time));
        await page.getByRole('tab', { name: T[lang].sich }).click();
        await cameraSettled(page);
        await shot(page, `hud-${key}-${lang}`);
        await page.getByRole('button', { name: T[lang].income }).click();
        const dialog = page.getByRole('dialog', { name: T[lang].title });
        await expect(dialog.getByText(T[lang].total)).toBeVisible();
        // No row cut and the window inside the screen.
        const problems = await dialog.evaluate((d) => {
          const out: string[] = [];
          for (const e of d.querySelectorAll<HTMLElement>('li, p, h2, button'))
            if (e.scrollWidth > e.clientWidth + 1) out.push(`cut: ${e.textContent}`);
          const r = d.getBoundingClientRect();
          if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push('off screen');
          return out;
        });
        expect(problems).toEqual([]);
        await shot(page, `income-${key}-${lang}`);
      });
    }
  }
});
