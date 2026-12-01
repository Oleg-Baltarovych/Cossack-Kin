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

  test('a tap at the centre, top and bottom edge of each HUD control opens that control’s window', async ({ page }) => {
    await gotoReady(page, url('raids'));
    const controls = [
      ...CHIPS.map((c) => ({
        button: hudChip(page, c.chip),
        open: page.getByRole('dialog', { name: c.title, exact: true }),
      })),
      { button: page.locator('header').getByRole('button', { name: 'Налаштування' }), open: null },
    ];
    for (const c of controls) {
      const box = await c.button.boundingBox();
      if (!box) throw new Error('no control box');
      const x = box.x + box.width / 2;
      for (const y of [box.y + box.height / 2, box.y + 1, box.y + box.height - 1]) {
        await page.mouse.click(x, y);
        if (c.open) {
          await expect(c.open).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(c.open).toHaveCount(0);
        } else {
          // The gear leads to «Ще» › the Settings page (UI-11) and opens no window.
          await expect(page.getByRole('tab', { name: 'Ще' })).toHaveAttribute('aria-selected', 'true');
          await expect(page.getByRole('dialog')).toHaveCount(0);
          await page.getByRole('tab', { name: 'Хутір' }).click();
        }
      }
    }
  });

  test('no two HUD tap boxes meet; each row’s boxes are its band, row 2’s a full tap target tall', async ({ page }) => {
    await gotoReady(page, url('raids'));
    const out = await page.evaluate(() => {
      const tap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tap'));
      const header = document.querySelector('header');
      if (!header) return { problems: ['no HUD'], boxes: [] };
      const controls = [...header.querySelectorAll<HTMLElement>('button')];
      // A control's tap box: its ::after in its containing block, cut by the row that clips it.
      const boxes = controls.map((b) => {
        const cb = getComputedStyle(b).position === 'static' ? (b.offsetParent as HTMLElement | null) : b;
        const after = getComputedStyle(b, '::after');
        const r = (cb ?? b).getBoundingClientRect();
        const own = {
          left: r.left + parseFloat(after.left),
          top: r.top + parseFloat(after.top),
          right: r.right - parseFloat(after.right),
          bottom: r.bottom - parseFloat(after.bottom),
        };
        let a: HTMLElement | null = b.parentElement;
        while (a && a !== header && !getComputedStyle(a).overflow.includes('clip')) a = a.parentElement;
        const clip = (a ?? header).getBoundingClientRect();
        return {
          name: b.dataset.chip ?? b.getAttribute('aria-label') ?? '',
          left: Math.max(own.left, clip.left),
          top: Math.max(own.top, clip.top),
          right: Math.min(own.right, clip.right),
          bottom: Math.min(own.bottom, clip.bottom),
        };
      });
      const problems: string[] = [];
      for (const [i, p] of boxes.entries())
        for (const q of boxes.slice(i + 1)) {
          const w = Math.min(p.right, q.right) - Math.max(p.left, q.left);
          const h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
          if (w > 0.5 && h > 0.5) problems.push(`${p.name} meets ${q.name} (${w.toFixed(1)}×${h.toFixed(1)})`);
        }
      // Every box is a tap target tall (row 1: 52 logical px, row 2: 44 — the gear is narrower, ui.md).
      for (const b of boxes)
        if (b.bottom - b.top < tap - 0.5) problems.push(`${b.name} only ${(b.bottom - b.top).toFixed(1)} px tall`);
      return { problems, boxes: boxes.map((b) => b.name) };
    });
    expect(out.boxes).toHaveLength(CHIPS.length + 1);
    expect(out.problems).toEqual([]);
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
    // The read-out and the hint clear after SHEET.hintMs: on a fake clock, paused once the game is up, they stay.
    await page.clock.install({ time: new Date('2026-06-01T10:00:00Z') });
    await gotoReady(page, url('fresh'));
    await page.clock.pauseAt(new Date('2026-06-01T10:10:00Z'));
    await page.keyboard.press('Escape');
    // The sheet's own read-out (its direct child; the culture tab has a live region of its own).
    const said = page.locator('section[data-state] > [role="status"]');
    const hint = page.locator('[data-hint]');
    const culture = page.getByRole('tab', { name: 'Культура' });
    await expect(culture.locator('[data-lock]')).toHaveCount(1);
    await expect(culture).toHaveAccessibleDescription('Відкриється, коли в передмісті стане шинок');
    await culture.click();
    await expect(culture).toHaveAttribute('aria-selected', 'true');
    // The tap says the condition: read out by the sheet's own live region and shown over the world.
    await expect(said).toHaveText('Відкриється, коли в передмісті стане шинок');
    await expect(hint).toHaveText('Відкриється, коли в передмісті стане шинок');
    const kray = page.getByRole('tab', { name: 'Край' });
    await expect(kray).toHaveAccessibleDescription('Відкриється з Розквітом краю');
    // The culture tap opened the sheet: tap «Край» only once the bar stands still (a forced tap mid-slide hit its old
    // place and said nothing).
    let last = '';
    await expect
      .poll(async () => {
        const b = await kray.boundingBox();
        const now = JSON.stringify(b);
        const still = now === last;
        last = now;
        return still;
      })
      .toBe(true);
    await kray.click({ force: true });
    await expect(kray).toHaveAttribute('aria-selected', 'false');
    await expect(said).toHaveText('Відкриється з Розквітом краю');
    await expect(hint).toHaveText('Відкриється з Розквітом краю');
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
