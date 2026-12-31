// Onboarding (plan M4-16, §0.1 П7, UX audit M7/M9): a hero beat's «До героя» closes the window and opens «Культура» on
// his card, lit, with the focus on it; the quest step «Вивчи Кобзарські думи» opens the tab on its node with the card
// open, the node above the card; a node the player taps scrolls in above its card too; a fresh game lights its first
// purchase's row after the welcome scene. @screens (review shots, not baselines) → reports/screens/<date>/
// m4-16-{hero,first-buy}-{day,night}-<project>.png.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import type { Action } from '../../../src/core/actions.ts';
import { Big } from '../../../src/core/big.ts';
import { QUEST_CHAIN } from '../../../src/content/quests.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { screensDir } from '../helpers/reports.ts';
import { closeWelcome } from '../helpers/story.ts';
import { gotoReady, waitReady } from '../helpers/world.ts';
import { withLevels } from '../../../src/core/levels.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

const T0 = new Date('2026-06-01T10:00:00Z').getTime();
const url = (state: string, time = '13:00') => `/?time=${time}&freeze&seed=1&state=${state}&ui=1&lang=uk`;

async function dispatch(page: Page, action: Action): Promise<readonly string[]> {
  return page.evaluate((a) => window.__CK_GAME__?.dispatch(a) ?? [], action);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(screensDir(), `m4-16-${name}-${test.info().project.name}.png`) });
}

/** Stops the page's fake clock a moment from now (timers stay pending: a lit rim stays lit). */
async function holdClock(page: Page): Promise<void> {
  // The fake clock runs while we read it: on a slow runner «now + 50» can already be past when `pauseAt` arrives
  // («Cannot fast-forward to the past»). Any moment serves, so take a fresh one; any other error still fails the test.
  for (let attempt = 1; ; attempt++) {
    try {
      await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 50);
      return;
    } catch (error) {
      if (attempt === 5 || !String(error).includes('fast-forward to the past')) throw error;
    }
  }
}

/**
 * Moves a held clock in short steps until `check` passes, and leaves it held there: a lit rim lasts SHEET.highlightMs of
 * the page's time, which a slow machine used to spend between two checks.
 */
async function stepUntil(page: Page, check: () => Promise<void>): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(50);
    await check();
  }).toPass({ intervals: [50] });
}
const SOON = { timeout: 100 };

const settled = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));

/** Where a node stands against its open card and its list: ≥ 0 both — wholly in view above the card. */
const nodePlace = (page: Page, id: string) =>
  page.evaluate((nodeId) => {
    const n = document.querySelector(`[data-node="${nodeId}"]`)?.getBoundingClientRect();
    const c = document.querySelector('[data-card]')?.getBoundingClientRect();
    const s = document.querySelector('[data-scroll]')?.getBoundingClientRect();
    if (!n || !c || !s) return null;
    return { aboveCard: c.top - n.bottom, belowTop: n.top - s.top };
  }, id);

/**
 * A save one maidan level short of «Рада на майдані» (it brings the otaman; no preset reaches it unseen), the field
 * feeding the Sich; the maidan's next level fires the beat.
 */
async function council(page: Page, time: string): Promise<void> {
  const s0 = createInitialState({ seed: 1, now: T0 });
  const state: GameState = {
    ...s0,
    village: {
      ...withLevels(s0.village, { field: 30 }),
      sichLevels: { ...s0.village.sichLevels, maidan: 9 },
    },
    currencies: { ...s0.currencies, ducats: Big.from(1e9), glory: Big.from(1e6) },
    stats: { ...s0.stats, purchases: 2, levelsBought: 39 },
    story: { seen: ['khortytsia.shore'] },
  };
  await page.addInitScript((text) => {
    localStorage.setItem('ck.save_a', text);
  }, encodeSave(state));
  await page.goto(`/?time=${time}&seed=1&ui=1&lang=uk&still`);
  await waitReady(page);
  expect(await dispatch(page, { type: 'buySich', id: 'maidan', mode: 1 })).toContain('HeroJoined');
  await expect(page.getByRole('dialog', { name: 'Рада на майдані' })).toBeVisible();
}

async function toHero(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Рада на майдані' });
  await holdClock(page);
  await dialog.getByRole('button', { name: 'До героя' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('tab', { name: 'Культура' })).toHaveAttribute('aria-selected', 'true');
  const card = page.locator('[data-target="hero.otaman"]');
  await stepUntil(page, () => expect(card).toBeFocused(SOON));
  await expect(card).toHaveAttribute('data-lit', '');
}

/** A fresh game after its welcome scene: the first chain step's row lit. */
async function firstBuy(page: Page, time: string): Promise<void> {
  await gotoReady(page, url('fresh', time));
  expect(await dispatch(page, { type: 'tap' })).toContain('StoryBeatReached');
  await closeWelcome(page);
  await expect(page.locator('li[data-target="field"]')).toHaveClass(/lit/);
}

test.describe('M4-16 onboarding', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: T0 });
  });

  test('«До героя»: the window closes, «Культура» on the hero’s card, lit and focused, in view', async ({ page }) => {
    await council(page, '13:00');
    await toHero(page);
    // The card's top on the list's top, and nothing in the list cut by its top edge (the ×k picker scrolled wholly out).
    const cut = () =>
      page.evaluate(() => {
        const s = document.querySelector('[data-scroll]')?.getBoundingClientRect();
        const card = document.querySelector('[data-target="hero.otaman"]')?.getBoundingClientRect();
        if (!s || !card) return ['no list or card'];
        const out: string[] = [];
        if (Math.abs(card.top - s.top) > 0.5) out.push(`card top ${String(card.top - s.top)}`);
        for (const el of document.querySelectorAll('[data-scroll] h2, [data-scroll] button, [data-scroll] li')) {
          const r = el.getBoundingClientRect();
          if (r.top < s.top - 0.5 && r.bottom > s.top + 0.5) out.push(`cut: ${el.textContent}`);
        }
        return out;
      });
    await expect.poll(cut).toEqual([]);
    await expect(page.locator('section[data-state="half"]')).toBeVisible();
  });

  test('a fresh game lights the first purchase’s row (not current) after the welcome scene', async ({ page }) => {
    await firstBuy(page, '13:00');
    await expect(page.locator('li[data-target="field"]')).not.toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('tab', { name: 'Хутір' })).toHaveAttribute('aria-selected', 'true');
  });

  test('a node tapped low in the list scrolls in above its card', async ({ page }) => {
    await gotoReady(page, url('culture'));
    await page.getByRole('tab', { name: 'Культура' }).click();
    await page.getByRole('button', { name: 'Шторка' }).click();
    await expect(page.locator('section[data-state="full"]')).toBeVisible();
    await settled(page);
    // The node's bottom on the list's bottom edge: the card that opens would cover it.
    const id = 'customs.toloka';
    await page.locator(`[data-node="${id}"]`).evaluate((el) => {
      const scroll = el.closest('[data-scroll]');
      if (!scroll) return;
      scroll.scrollTop += el.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom + 1;
    });
    await page.locator(`[data-node="${id}"]`).click();
    await expect(page.locator(`[data-card="${id}"]`)).toBeVisible();
    const place = await nodePlace(page, id);
    expect(place?.aboveCard).toBeGreaterThanOrEqual(-0.5);
    expect(place?.belowTop).toBeGreaterThanOrEqual(-0.5);
  });
});

test.describe('M4-16 the culture1 step leads to its node', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: T0 });
  });

  test('the strip opens «Культура» on «Кобзарські думи», its card open, the node above it', async ({ page }) => {
    const s0 = createInitialState({ seed: 1, now: T0 });
    const state: GameState = {
      ...s0,
      village: withLevels(s0.village, { field: 25, tavern: 1 }),
      currencies: { ...s0.currencies, glory: Big.from(1e6) },
      stats: { ...s0.stats, purchases: 2, levelsBought: 26 },
      story: { seen: ['khortytsia.shore'] },
      quests: {
        ...s0.quests,
        chain: { kind: 'listed', index: QUEST_CHAIN.findIndex((q) => q.id === 'khortytsia.culture1'), base: 0 },
      },
    };
    await page.addInitScript((text) => {
      localStorage.setItem('ck.save_a', text);
    }, encodeSave(state));
    await page.goto('/?time=13:00&seed=1&ui=1&lang=uk');
    await waitReady(page);
    const strip = page.getByRole('region', { name: 'Завдання' });
    await holdClock(page);
    await strip.getByRole('button', { name: /показати ціль$/ }).click();
    const says = page.locator('section[data-state] > p[role="status"]');
    await stepUntil(page, () => expect(says).toHaveText('Ціль — на вкладці «Культура», рядок підсвічено.', SOON));
    await expect(page.locator('[data-node="music.dumy"]')).toHaveAttribute('data-lit', '');
    await expect(page.getByRole('tab', { name: 'Культура' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('[data-card="music.dumy"]')).toBeVisible();
    await expect(page.locator('[data-node="music.dumy"]')).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => (await nodePlace(page, 'music.dumy'))?.aboveCard ?? -1).toBeGreaterThanOrEqual(-0.5);
    expect((await nodePlace(page, 'music.dumy'))?.belowTop).toBeGreaterThanOrEqual(-0.5);
  });
});

test.describe('M4-16 onboarding @screens', () => {
  test.beforeEach(async ({ page }) => {
    // A running fake clock, held from the press on: the shot never races SHEET.highlightMs.
    await page.clock.install({ time: T0 });
  });

  for (const [time, key] of [
    ['13:00', 'day'],
    ['23:00', 'night'],
  ] as const) {
    test(`«До героя» → the hero’s card lit (${key})`, async ({ page }) => {
      await council(page, time);
      await shot(page, `council-${key}`);
      await toHero(page);
      await shot(page, `hero-${key}`);
      // Shot inside SHEET.highlightMs: the rim is in the picture.
      await expect(page.locator('[data-target="hero.otaman"]')).toHaveAttribute('data-lit', '');
    });

    test(`the first purchase lit (${key})`, async ({ page }) => {
      // The first-buy rim stays until the first purchase (no timer): no need to stop the clock for the shot.
      await firstBuy(page, time);
      await shot(page, `first-buy-${key}`);
      await expect(page.locator('li[data-target="field"]')).toHaveClass(/lit/);
    });
  }
});
