// TEMPORARY review shots for UI-13 (windows in the new skin) — the owner deletes this file after the reviews.
// Every window UI-13 touched, uk + en, 13:00 + 23:00, normal + larger text, on the 3 phones →
// reports/screens/<date>/ui13-<window>-<lang>-<hhmm>-<text>-<project>.png. Nothing here asserts pixels.
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { screensDir } from '../helpers/reports.ts';
import { gotoReady } from '../helpers/world.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';

test.use({ timezoneId: 'Europe/Kyiv' });
test.describe.configure({ timeout: 180_000 });

const T0 = new Date('2026-06-01T10:00:00Z');
const LANGS = ['uk', 'en'] as const;
const TIMES = ['13:00', '23:00'] as const;
const TEXTS = ['normal', 'large'] as const;
type Lang = (typeof LANGS)[number];

const L = {
  uk: { sich: 'Січ', all: /^Забрати все/, choose: 'Загін 1: обрати похід', collect: 'Забрати здобич загону 1' },
  en: { sich: 'Sich', all: /^Collect all/, choose: 'Squad 1: choose a raid', collect: "Collect squad 1's loot" },
} as const;

const url = (state: string, time: string, lang: Lang, still = true): string =>
  `/?time=${time}&freeze&seed=1&state=${state}&ui=1&lang=${lang}${still ? '&still' : ''}`;

async function setText(page: Page, text: (typeof TEXTS)[number]): Promise<void> {
  await page.evaluate((t) => window.__CK_GAME__?.prefs.set({ text: t }), text);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  // Settle every running animation where it stands (the tier banner fades on its own clock).
  await page.evaluate(() => {
    for (const a of document.getAnimations()) a.pause();
  });
  await page.screenshot({ path: join(screensDir(), `ui13-${name}-${test.info().project.name}.png`) });
}

async function setVisibility(page: Page, state: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

const dialog = (page: Page): Locator => page.getByRole('dialog');

test.describe('UI-13 windows review @screens @ui13', () => {
  for (const lang of LANGS)
    for (const time of TIMES) {
      const key = `${lang}-${time.replace(':', '')}`;

      test(`return window without a raid, a plain modal, the welcome beat (${key})`, async ({ page }) => {
        for (const text of TEXTS) {
          await page.clock.setFixedTime(T0);
          await gotoReady(page, url('away', time, lang));
          await setText(page, text);
          await expect(dialog(page).locator('[data-return="next"]')).toBeVisible();
          await expect(dialog(page).getByRole('button')).toHaveCount(1);
          await shot(page, `return-${key}-${text}`);
          await page.keyboard.press('Escape');
          await expect(dialog(page)).toHaveCount(0);
          // A plain window: the HUD income's sources.
          await page.locator('header [data-chip="incomeMult"]').click();
          await expect(dialog(page).locator('li').first()).toBeVisible();
          await shot(page, `sources-${key}-${text}`);
          await page.keyboard.press('Escape');
          // The welcome beat (audit 01): a fresh game's first tap.
          await gotoReady(page, url('fresh', time, lang));
          await setText(page, text);
          await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'tap' }));
          await expect(dialog(page)).toHaveCount(1);
          await shot(page, `story-welcome-${key}-${text}`);
          // A beat with a reward (audit 12): the messenger.
          await gotoReady(page, url('rich', time, lang));
          await setText(page, text);
          for (let i = 0; i < 10; i++) {
            const ev = await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'hire', n: 3 }) ?? []);
            if (ev.includes('StoryBeatReached')) break;
            await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'buyBuilding', id: 'field', mode: 10 }));
          }
          await expect(dialog(page)).toHaveCount(1);
          await shot(page, `story-messenger-${key}-${text}`);
        }
      });

      test(`return window with a raid back, the chest's relic legend, the raid map (${key})`, async ({ page }) => {
        for (const text of TEXTS) {
          await page.clock.install({ time: T0 });
          await gotoReady(page, url('raids', time, lang, true).replace('&freeze', ''));
          await setText(page, text);
          await setVisibility(page, 'hidden');
          const left = await page.evaluate(
            () => JSON.parse(window.__CK_GAME__?.state() ?? 'null') as { time: { lastSeen: number } },
          );
          await page.clock.pauseAt(left.time.lastSeen + 40 * 60_000);
          await setVisibility(page, 'visible');
          const back = dialog(page);
          await expect(back.locator('[data-return="raids"]')).toBeVisible();
          await expect(back.getByRole('button')).toHaveCount(2);
          await shot(page, `return-raid-${key}-${text}`);
          await page.clock.resume();

          await page.clock.setFixedTime(T0);
          await gotoReady(page, url('chests', time, lang));
          await setText(page, text);
          await page.getByRole('tab', { name: L[lang].sich }).click();
          await page.getByRole('button', { name: L[lang].all }).click();
          const chest = dialog(page);
          await expect(chest).toHaveAttribute('data-reveal', 'done');
          await chest.locator('[data-item="relic"]').scrollIntoViewIfNeeded();
          await shot(page, `relic-${key}-${text}`);

          await gotoReady(page, url('raids', time, lang));
          await setText(page, text);
          await page.getByRole('tab', { name: L[lang].sich }).click();
          await page.getByRole('button', { name: L[lang].collect }).click();
          await dialog(page).getByRole('button').last().click();
          await page.getByRole('button', { name: L[lang].choose }).click();
          await expect(dialog(page).locator('[data-map="ready"]')).toBeVisible();
          await shot(page, `map-${key}-${text}`);
        }
      });

      test(`the tier banner (${key})`, async ({ page }) => {
        for (const text of TEXTS) {
          await page.clock.setFixedTime(T0);
          await gotoReady(page, url('rich', time, lang));
          await setText(page, text);
          // ×10 buys until one crosses a tier (the banner names it).
          for (let i = 0; i < 3; i++) {
            const ev = await page.evaluate(
              () => window.__CK_GAME__?.dispatch({ type: 'buyBuilding', id: 'field', mode: 10 }) ?? [],
            );
            if (ev.includes('TierReached')) break;
          }
          const banner = page.locator('[role="status"][aria-live="polite"] > p');
          await expect(banner).toBeVisible();
          // Never a lone numeral (art review): the dash, «тір» and the numeral share the banner's last line.
          const lines = await banner.evaluate((p) => {
            const node = [...p.childNodes].find((n) => n.nodeType === Node.TEXT_NODE);
            const text = node?.textContent ?? '';
            const top = (i: number): number => {
              const r = document.createRange();
              r.setStart(node as Text, i);
              r.setEnd(node as Text, i + 1);
              return Math.round(r.getBoundingClientRect().top);
            };
            return { dash: top(text.lastIndexOf('—')), last: top(text.length - 1) };
          });
          expect(lines.dash).toBe(lines.last);
          await shot(page, `banner-${key}-${text}`);
        }
      });

      // The road bar's `progress` (earth 5, not gold) on a running raid's card: «Січ», half sheet (uk, 390).
      test(`the raids block with a squad on the road (${key})`, async ({ page }, info) => {
        test.skip(lang !== 'uk' || !info.project.name.startsWith('390'), 'uk on 390 only');
        await page.clock.setFixedTime(T0);
        await gotoReady(page, url('raids', time, lang));
        await page.getByRole('tab', { name: L[lang].sich }).click();
        await expect(page.locator('section[data-state="half"]')).toBeVisible();
        // The running card sits under the returned one: the full sheet shows its road bar.
        await page.getByRole('button', { name: 'Шторка' }).click();
        await expect(page.locator('section[data-state="full"]')).toBeVisible();
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
        await shot(page, `raids-road-${key}`);
      });
    }
});
