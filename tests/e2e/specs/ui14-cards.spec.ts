// TEMPORARY review shots for UI-14 (deleted after the reviews): the culture node card as an overlay — over the world
// above a half sheet, over the tree's bottom at full height — with a learnable node and a locked one (its reason on
// «Вивчити»); the heroes' cards with their whole titles; a returned raid card's «Забрати» / «Ще раз» row. uk + en, day
// + night, normal + larger text → reports/screens/<date>/ui14-<shot>-<time>-<lang>-<text>-<project>.png.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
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
  uk: { culture: 'Культура', sich: 'Січ', sheet: 'Шторка', heroes: 'Герої', close: 'Закрити картку вузла' },
  en: { culture: 'Culture', sich: 'Sich', sheet: 'Sheet', heroes: 'Heroes', close: 'Close the node card' },
} as const;

const settle = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

async function open(page: Page, state: string, lang: Lang, time: string, text: string): Promise<void> {
  await gotoReady(page, `/?time=${time}&freeze&seed=1&state=${state}&ui=1&lang=${lang}&still`);
  if (text === 'large') await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
}

async function full(page: Page, lang: Lang): Promise<void> {
  await page.getByRole('button', { name: T[lang].sheet }).click();
  await expect(page.locator('section[data-state="full"]')).toBeVisible();
  await settle(page);
}

test.describe('UI-14 review shots @screens @ui14', () => {
  for (const lang of LANGS) {
    for (const [time, key] of [
      ['13:00', 'day'],
      ['23:00', 'night'],
    ] as const) {
      for (const text of ['normal', 'large'] as const) {
        const tag = `${key}-${lang}-${text}`;
        const shot = async (page: Page, name: string): Promise<void> => {
          await page.evaluate(() => document.fonts.ready);
          await page.screenshot({ path: join(screensDir(), `ui14-${name}-${tag}-${test.info().project.name}.png`) });
        };

        test(`culture cards (${tag})`, async ({ page }) => {
          await open(page, 'culture', lang, time, text);
          await page.getByRole('tab', { name: T[lang].culture }).click();
          await expect(page.getByRole('region', { name: T[lang].heroes })).toBeVisible();
          await settle(page);
          // Half: a learnable node, then a locked one at the list's bottom edge.
          for (const [id, name] of [
            ['music.maidan', 'half-open'],
            ['music.bandura', 'half-locked'],
          ] as const) {
            const node = page.locator(`[data-node="${id}"]`);
            await node.evaluate((el) => {
              el.scrollIntoView({ block: 'end' });
            });
            await node.click();
            await expect(page.locator(`[data-card="${id}"]`)).toBeVisible();
            await shot(page, name);
          }
          await page.getByRole('button', { name: T[lang].close }).click();
          await full(page, lang);
          await page.locator('[data-scroll]').evaluate((el) => {
            el.scrollTop = 0;
          });
          await shot(page, 'heroes');
          for (const [id, name] of [
            ['customs.toloka', 'full-open'],
            ['music.great', 'full-locked'],
          ] as const) {
            const node = page.locator(`[data-node="${id}"]`);
            await node.evaluate((el) => {
              el.scrollIntoView({ block: 'end' });
            });
            await node.click();
            await expect(page.locator(`[data-card="${id}"]`)).toBeVisible();
            await shot(page, name);
          }
        });

        test(`raid card back (${tag})`, async ({ page }) => {
          await open(page, 'raids', lang, time, text);
          await page.getByRole('tab', { name: T[lang].sich }).click();
          await expect(page.locator('[data-slot="returned"]')).toBeVisible();
          await settle(page);
          await shot(page, 'raid-half');
          await full(page, lang);
          await shot(page, 'raid-full');
        });
      }
    }
  }
});
