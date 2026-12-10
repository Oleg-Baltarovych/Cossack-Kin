// Optional UI audit set (@audit, opt-in like @perf; not in CI, not a baseline): a tour of the DOM UI by day and night for
// the visual + usability review → reports/screens/<date>/ui-audit/<NN>-<state>-<time>.png. Nothing here asserts pixels:
// look at the frames. Run: AUDIT=1 pnpm e2e --grep @audit --project "390x844@3" --workers=1
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { screensDir } from '../helpers/reports.ts';
import { closeWelcome } from '../helpers/story.ts';
import { cameraSettled, gotoReady } from '../helpers/world.ts';
import type { Action } from '../../../src/core/actions.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { pickMode } from '../helpers/mode.ts';
import { moreMenu, openMorePage } from '../helpers/more.ts';

test.use({ timezoneId: 'Europe/Kyiv' });
test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390x844 project only');
test.skip(process.env['AUDIT'] !== '1', 'opt-in: AUDIT=1');

const T0 = new Date('2026-06-01T10:00:00Z');
const TIMES = [
  ['day', '13:00'],
  ['night', '21:00'],
] as const;
type Lang = 'uk' | 'en';

const url = (state: string, time: string, lang: Lang = 'uk') =>
  `/?time=${time}&freeze&seed=1&state=${state}&ui=1&lang=${lang}&still`;

const L = {
  uk: {
    farm: 'Хутір',
    sich: 'Січ',
    more: 'Ще',
    culture: 'Культура',
    full: 'Шторка',
    choose: 'Загін 1: обрати похід',
    collect: 'Забрати здобич загону 1',
    all: /^Забрати все · 2/,
    map: /^Мапа походів/,
    back: 'З поверненням!',
    flags: 'Походи дня',
    branches: 'Гілки культури',
  },
  en: {
    farm: 'Farm',
    sich: 'Sich',
    more: 'More',
    culture: 'Culture',
    full: 'Sheet',
    choose: 'Squad 1: choose a raid',
    collect: "Collect squad 1's loot",
    all: /^Collect all · 2/,
    map: /^Raid map/,
    back: 'Welcome back!',
    flags: 'Today’s raids',
    branches: 'Culture branches',
  },
} as const;

async function shot(page: Page, name: string): Promise<void> {
  const dir = join(screensDir(), 'ui-audit');
  mkdirSync(dir, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(dir, `${name}.png`) });
}

async function dispatch(page: Page, action: Action): Promise<readonly string[]> {
  return page.evaluate((a) => window.__CK_GAME__?.dispatch(a) ?? [], action);
}

async function openFull(page: Page, lang: Lang = 'uk'): Promise<void> {
  await page.getByRole('button', { name: L[lang].full }).click();
  await expect(page.locator('section[data-state="full"]')).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

async function tab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name }).click();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

/**
 * Opens «Культура» and waits for its lazy chunk by role (UI-19: a shot right after the tap caught «Loading…» — a fixed
 * clock holds React's Suspense commit, testing.md), then for the sheet to stand still.
 */
async function culture(page: Page, lang: Lang = 'uk'): Promise<void> {
  await tab(page, L[lang].culture);
  await expect(page.getByRole('region', { name: L[lang].branches })).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

/** «Більший текст» through the real pref (ADR 016, UI-15): whole device px per font px, never a multiplier. */
async function bigText(page: Page): Promise<void> {
  await page.evaluate(() => window.__CK_GAME__?.prefs.set({ text: 'large' }));
  await expect(page.locator('html')).toHaveAttribute('data-text', 'large');
}

async function setVisibility(page: Page, state: 'visible' | 'hidden'): Promise<void> {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);
}

test.describe('ui-audit @audit', () => {
  for (const [key, time] of TIMES) {
    test(`01 fresh game (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('fresh', time));
      expect(await dispatch(page, { type: 'tap' })).toContain('StoryBeatReached');
      await expect(page.getByRole('dialog', { name: 'Берег Дніпра' })).toBeVisible();
      await shot(page, `01-fresh-welcome-modal-${key}`);
      await closeWelcome(page);
      await shot(page, `01-fresh-after-close-half-${key}`);
      // half → full → collapsed (the bar only).
      for (let i = 0; i < 2; i++) {
        await page.getByRole('button', { name: 'Шторка' }).click();
        await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
      }
      await expect(page.locator('section[data-state]')).toHaveAttribute('data-state', 'collapsed');
      await shot(page, `01-fresh-collapsed-${key}`);
    });

    test(`02 farm tab half and full (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('mid', time));
      await cameraSettled(page);
      await shot(page, `02-farm-mid-half-${key}`);
      await openFull(page);
      await shot(page, `02-farm-mid-full-${key}`);
      await page.locator('[role="tabpanel"] li[data-building]').last().scrollIntoViewIfNeeded();
      await shot(page, `02-farm-mid-full-bottom-${key}`);
    });

    test(`02b farm rich (many affordable) (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('rich', time));
      await shot(page, `02-farm-rich-half-${key}`);
      await openFull(page);
      await shot(page, `02-farm-rich-full-${key}`);
    });

    test(`03 quests with a claim (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('mid', time));
      for (let i = 0; i < 5 && !(await dispatch(page, { type: 'hire', n: 1 })).includes('CossackHired'); i++)
        await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 10 });
      await expect(
        page.getByRole('region', { name: 'Завдання' }).getByRole('button', { name: /^Забрати/ }),
      ).toBeVisible();
      await shot(page, `03-quest-strip-claim-${key}`);
      // «Ще» is a menu since UI-11: the menu at half, then the «Завдання» page (full).
      await tab(page, L.uk.more);
      await shot(page, `03-quest-more-half-${key}`);
      await openMorePage(page, L.uk.more, 'Завдання');
      await shot(page, `03-quest-more-full-${key}`);
    });

    test(`05 sich idle (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('mid', time));
      await tab(page, L.uk.sich);
      await shot(page, `05-sich-idle-half-${key}`);
      await openFull(page);
      await shot(page, `05-sich-idle-full-${key}`);
      await pickMode(page, '×10');
      await shot(page, `05-sich-idle-full-x10-${key}`);
      await page.locator('[role="tabpanel"] li[data-building]').last().scrollIntoViewIfNeeded();
      await shot(page, `05-sich-idle-full-bottom-${key}`);
    });

    test(`05b sich running raid and back (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('raids', time));
      await tab(page, L.uk.sich);
      await shot(page, `05-sich-raids-half-${key}`);
      await openFull(page);
      await shot(page, `05-sich-raids-full-${key}`);
    });

    test(`06 raid map (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('raids', time));
      await tab(page, L.uk.sich);
      await page.getByRole('button', { name: L.uk.collect }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Забрати' }).click();
      await page.getByRole('button', { name: L.uk.choose }).click();
      const map = page.getByRole('dialog', { name: L.uk.map });
      await expect(map.locator('[data-map="ready"]')).toBeVisible();
      await shot(page, `06-raid-map-${key}`);
      await map.getByRole('group', { name: L.uk.flags }).getByRole('button').nth(4).click();
      await shot(page, `06-raid-map-far-card-${key}`);
    });

    test(`07 return window after away (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, `/?seed=1&state=away&freeze&ui=1&time=${time}&lang=uk&still`);
      await expect(page.getByRole('dialog')).toContainText('ліміт досягнуто');
      await shot(page, `07-return-away-${key}`);
    });

    test(`07b return with raids and raid chest (${key})`, async ({ page }) => {
      await page.clock.install({ time: T0 });
      await gotoReady(page, `/?seed=1&state=raids&ui=1&time=${time}&lang=uk&still`);
      await setVisibility(page, 'hidden');
      const left = await page.evaluate(
        () => JSON.parse(window.__CK_GAME__?.state() ?? 'null') as { time: { lastSeen: number } },
      );
      await page.clock.pauseAt(left.time.lastSeen + 40 * 60_000);
      await setVisibility(page, 'visible');
      const back = page.getByRole('dialog', { name: L.uk.back });
      await expect(back).toBeVisible();
      await shot(page, `07-return-raids-${key}`);
      await back.getByRole('button', { name: 'Забрати' }).click();
      await tab(page, L.uk.sich);
      await page.getByRole('button', { name: L.uk.all }).click();
      const chest = page.getByRole('dialog', { name: 'Здобич 2 походів' });
      await expect(chest).toBeVisible();
      await chest.getByRole('heading').click();
      await expect(chest).toHaveAttribute('data-reveal', 'done');
      await shot(page, `07-raid-chest-${key}`);
      await page.clock.resume();
    });

    test(`08 culture tab, heroes, picker, tree (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('culture', time));
      await culture(page);
      await cameraSettled(page);
      await shot(page, `08-culture-half-${key}`);
      await openFull(page);
      await shot(page, `08-culture-full-heroes-${key}`);
      await pickMode(page, '×10');
      await shot(page, `08-culture-picker-x10-${key}`);
      await pickMode(page, '×25');
      await shot(page, `08-culture-picker-x25-${key}`);
      await pickMode(page, '×1');
      await page.locator('[data-node="music.bandura"]').click();
      await page.locator('[data-branch="music"]').evaluate((el) => {
        el.scrollIntoView({ block: 'start' });
      });
      await shot(page, `08-culture-tree-card-${key}`);
      await page.locator('[data-node="music.maidan"]').click();
      await page.locator('[data-branch="customs"]').evaluate((el) => {
        el.scrollIntoView({ block: 'start' });
      });
      await shot(page, `08-culture-tree-customs-${key}`);
    });

    test(`09 more: the menu and its pages (${key})`, async ({ page }) => {
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('raids', time));
      await tab(page, L.uk.more);
      // The menu is a lazy chunk: shoot it, not its «Завантаження…» line (UI-17).
      await expect(moreMenu(page).getByRole('button', { name: 'Налаштування', exact: true })).toBeVisible();
      await shot(page, `09-more-half-${key}`);
      await openFull(page);
      await shot(page, `09-more-full-top-${key}`);
      for (const [entry, name] of [
        ['Завдання', 'quests'],
        ['Скарбниця', 'treasury'],
        ['Налаштування', 'settings'],
        ['Про гру', 'about'],
      ] as const) {
        await openMorePage(page, L.uk.more, entry);
        await shot(page, `09-more-${name}-${key}`);
      }
    });

    test(`12 story beat modal (${key})`, async ({ page }) => {
      // Hero beats need a tavern at 10 / 15 won raids (no preset keeps them unseen): the messenger beat stands in.
      await page.clock.setFixedTime(T0);
      await gotoReady(page, url('rich', time));
      for (let i = 0; i < 10 && !(await dispatch(page, { type: 'hire', n: 3 })).includes('StoryBeatReached'); i++)
        await dispatch(page, { type: 'buyBuilding', id: 'field', mode: 10 });
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await shot(page, `12-story-beat-messenger-${key}`);
    });
  }

  test('10 larger text: farm full and culture full (day)', async ({ page }) => {
    await page.clock.setFixedTime(T0);
    await gotoReady(page, url('culture', '13:00'));
    await bigText(page);
    await openFull(page);
    await shot(page, '10-large-text-farm-full-day');
    await culture(page);
    await shot(page, '10-large-text-culture-full-day');
    await page.locator('[data-node="music.bandura"]').click();
    await page.locator('[data-branch="music"]').evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
    });
    await shot(page, '10-large-text-culture-tree-day');
  });

  test('11 english: farm full and culture full (day)', async ({ page }) => {
    await page.clock.setFixedTime(T0);
    await gotoReady(page, url('culture', '13:00', 'en'));
    await openFull(page, 'en');
    await shot(page, '11-en-farm-full-day');
    await culture(page, 'en');
    await shot(page, '11-en-culture-full-day');
    await page.locator('[data-node="music.bandura"]').click();
    await page.locator('[data-branch="music"]').evaluate((el) => {
      el.scrollIntoView({ block: 'start' });
    });
    await shot(page, '11-en-culture-tree-day');
  });
});
