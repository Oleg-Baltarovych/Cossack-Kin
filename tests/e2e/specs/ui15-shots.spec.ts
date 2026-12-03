// TEMPORARY review shots for UI-15 (deleted after the reviews): the larger-text pass — the HUD (and its worst-case
// row 2), the farm and Sich rows, the quest strip with «Забрати», the tab bar, a culture row, the Settings page. uk +
// en, day, normal + larger text (the real pref) → reports/screens/<date>/ui15-<shot>-<lang>-<text>-<project>.png.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { Action } from '../../../src/core/actions.ts';
import { expect, test } from '../helpers/test.ts';
import { screensDir } from '../helpers/reports.ts';
import { gotoReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-01T10:00:00Z'));
});

const LANGS = ['uk', 'en'] as const;
type Lang = (typeof LANGS)[number];
const T = {
  uk: { farm: 'Хутір', sich: 'Січ', culture: 'Культура', sheet: 'Шторка', tasks: 'Завдання', claim: /^Забрати/ },
  en: { farm: 'Farm', sich: 'Sich', culture: 'Culture', sheet: 'Sheet', tasks: 'Tasks', claim: /^Claim/ },
} as const;

const settle = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

async function dispatch(page: Page, action: Action): Promise<readonly string[]> {
  return page.evaluate((a) => window.__CK_GAME__?.dispatch(a) ?? [], action);
}

async function open(page: Page, state: string, lang: Lang, text: string): Promise<void> {
  await gotoReady(page, `/?time=13:00&freeze&seed=1&state=${state}&ui=1&lang=${lang}&still`);
  if (text === 'large') {
    await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
    await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
  }
}

async function full(page: Page, lang: Lang): Promise<void> {
  await page.getByRole('button', { name: T[lang].sheet }).click();
  await expect(page.locator('section[data-state="full"]')).toBeVisible();
  await settle(page);
}

test.describe('UI-15 review shots @screens @ui15', () => {
  for (const lang of LANGS) {
    for (const text of ['normal', 'large'] as const) {
      const tag = `${lang}-${text}`;
      const shot = async (page: Page, name: string): Promise<void> => {
        await page.evaluate(() => document.fonts.ready);
        await settle(page);
        await page.screenshot({ path: join(screensDir(), `ui15-${name}-${tag}-${test.info().project.name}.png`) });
      };

      test(`HUD, quest strip, rows, tabs (${tag})`, async ({ page }) => {
        await open(page, 'mid', lang, text);
        // The mid farm stands on «hire a Cossack»: one more makes it done (as in story-quest-ui.spec).
        for (let i = 0; i < 5 && !(await dispatch(page, { type: 'hire', n: 1 })).includes('CossackHired'); i++)
          await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 10 });
        const strip = page.getByRole('region', { name: T[lang].tasks });
        await expect(strip.getByRole('button', { name: T[lang].claim })).toBeVisible();
        await page.getByRole('tab', { name: T[lang].farm }).click();
        await shot(page, 'farm-half');
        await full(page, lang);
        await shot(page, 'farm-full');
        await page.getByRole('tab', { name: T[lang].sich }).click();
        await shot(page, 'sich-full');
        // The HUD with worst-case compact numbers (the game is frozen: nothing rewrites them).
        await page.evaluate(() => {
          const header = document.querySelector('header');
          if (!header) return;
          for (const e of header.querySelectorAll('[data-counter]')) e.textContent = '99,9тис.';
          const faces = (chip: string) => [
            ...header.querySelectorAll<HTMLElement>(`[data-chip="${chip}"] > span:not(:last-child) > span:last-child`),
          ];
          const [kharch, cossacks] = faces('kharch');
          if (kharch) kharch.textContent = '99,9тис.';
          if (cossacks) cossacks.textContent = '999/999';
          for (const e of faces('defence')) e.textContent = `+100${String.fromCharCode(0xa0)}%`;
          for (const e of faces('power')) e.textContent = '99,9тис.';
        });
        await shot(page, 'hud-worst');
        // Worst rates (row 1) on a fresh page: their «/с» wraps under the number where the row is short.
        await open(page, 'mid', lang, text);
        await page.evaluate(() => {
          for (const e of document.querySelectorAll('header [data-counter]')) e.textContent = '99,9тис.';
          const zwsp = String.fromCharCode(0x200b);
          for (const e of document.querySelectorAll('header [data-chip$="Mult"]'))
            e.textContent = `+99,9тис.${zwsp}${e.textContent.split(zwsp)[1] ?? ''}`;
        });
        await shot(page, 'hud-rates');
        // Both worst at once on the showcase host (row 2 stacks): larger text grows the HUD; the full sheet under it.
        await open(page, 'showcase', lang, text);
        await page.evaluate(() => {
          const header = document.querySelector('header');
          if (!header) return;
          const zwsp = String.fromCharCode(0x200b);
          for (const e of header.querySelectorAll('[data-counter]')) e.textContent = '99,9тис.';
          for (const e of header.querySelectorAll('[data-chip$="Mult"]'))
            e.textContent = `+99,9тис.${zwsp}${e.textContent.split(zwsp)[1] ?? ''}`;
          const faces = (chip: string) => [
            ...header.querySelectorAll<HTMLElement>(`[data-chip="${chip}"] > span:not(:last-child) > span:last-child`),
          ];
          const [kharch, cossacks] = faces('kharch');
          if (kharch) kharch.textContent = '99,9тис.';
          if (cossacks) cossacks.textContent = '999/999';
          for (const e of faces('defence')) e.textContent = `+100${String.fromCharCode(0xa0)}%`;
          for (const e of faces('power')) e.textContent = '99,9тис.';
        });
        await full(page, lang);
        await shot(page, 'hud-both');
      });

      test(`culture rows and the Settings page (${tag})`, async ({ page }) => {
        await open(page, 'culture', lang, text);
        await full(page, lang);
        await page.getByRole('tab', { name: T[lang].culture }).click();
        await expect(page.locator('[data-culture]')).toBeVisible();
        await shot(page, 'culture-full');
        await page
          .locator('header')
          .getByRole('button', { name: lang === 'uk' ? 'Налаштування' : 'Settings' })
          .click();
        await expect(page.locator('[data-page]')).toBeVisible();
        await shot(page, 'settings');
      });
    }
  }
});
