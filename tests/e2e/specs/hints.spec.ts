// The onboarding arrow (plan M9-06, SPEC §10): a new game led by hand through tap → field → its reward, then the arrow
// over each later step from a save that stands on it. The arrow stands over the control it names and takes no tap.
// Review shots → reports/screens/<date>/m906-<step>-<project>.png.
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { QUEST_CHAIN, type ChainStepId } from '../../../src/content/quests.ts';
import { Big } from '../../../src/core/big.ts';
import { withLevels } from '../../../src/core/levels.ts';
import { encodeSave } from '../../../src/core/save/encode.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import { screensDir } from '../helpers/reports.ts';
import { closeWelcome } from '../helpers/story.ts';
import { expect, test } from '../helpers/test.ts';
import { waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'Europe/Kyiv' });

const T0 = new Date('2026-06-01T10:00:00Z').getTime();
const URL = '/?time=13:00&seed=1&ui=1&lang=uk';
/** The arrow's box (no size of its own: its words are what is seen). */
const arrow = (page: Page, step: string) => page.locator(`[data-hint="${step}"][data-on]`);
const hint = (page: Page, step: string) => arrow(page, step).locator('> span').first();

/** The arrow's tip against the middle of a control's top edge (its «Найкраще» mark's, if it has one), css px. */
async function tipOver(page: Page, step: string, control: string): Promise<void> {
  await expect(hint(page, step)).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        ([h, c]) => {
          const a = document.querySelector<HTMLElement>(`[data-hint="${h ?? ''}"]`);
          const el = document.querySelector(c ?? '');
          const b = el?.getBoundingClientRect();
          const top = (el?.parentElement?.querySelector('[data-badge]') ?? el)?.getBoundingClientRect().top ?? 0;
          if (!a || !b) return 999;
          return Math.max(
            Math.abs(parseFloat(a.style.left) - b.left - b.width / 2),
            Math.abs(parseFloat(a.style.top) - top),
          );
        },
        [step, control],
      ),
    )
    .toBeLessThan(1);
}

async function shot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(screensDir(), `m906-${name}-${test.info().project.name}.png`) });
}

async function start(page: Page, id: ChainStepId, over: (s: GameState) => GameState): Promise<void> {
  const s0 = createInitialState({ seed: 1, now: T0 });
  const s: GameState = over({
    ...s0,
    currencies: { ...s0.currencies, ducats: Big.from(5000) },
    stats: { ...s0.stats, taps: 20, purchases: 12, levelsBought: 12 },
    story: { seen: ['khortytsia.shore'] },
    quests: { ...s0.quests, chain: { kind: 'listed', index: QUEST_CHAIN.findIndex((q) => q.id === id), base: 0 } },
  });
  await page.addInitScript((text) => {
    localStorage.setItem('ck.save_a', text);
  }, encodeSave(s));
  await page.goto(URL);
  await waitReady(page);
}
const farm = (field: number, garden: number) => (s: GameState) => ({
  ...s,
  village: withLevels(s.village, { field, garden }),
});

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: T0 });
});

test('a new game: the ground, the field, its reward, then silence until the garden can be bought', async ({ page }) => {
  await page.goto(URL);
  await waitReady(page);
  await expect(page.locator('[data-hints]')).toHaveCount(0);
  await closeWelcome(page);
  await expect(hint(page, 'tap')).toBeVisible();
  await shot(page, 'tap');
  // The arrow lies over the ground it names: the tap goes through it.
  const at = await arrow(page, 'tap').evaluate((e: HTMLElement) => [parseFloat(e.style.left), parseFloat(e.style.top)]);
  await page.mouse.click(at[0] ?? 0, (at[1] ?? 0) - 4);
  await tipOver(page, 'field', '[data-target="field"] > button:not([data-show])');
  await shot(page, 'field');
  await page
    .getByRole('button', { name: /^Купити/ })
    .first()
    .click();
  await tipOver(page, 'claim', '[data-quest="chain"] [data-claim]');
  await shot(page, 'claim');
  await page.locator('[data-quest="chain"] [data-claim]').click();
  await expect(page.locator('[data-hint]')).toHaveCount(0);
});

test('the first Cossack: food first, then the «Січ» tab, then his row', async ({ page }) => {
  await start(page, 'khortytsia.hire1', farm(1, 1));
  await expect(hint(page, 'food')).toBeVisible();
  await shot(page, 'food');
  await page.evaluate(() => window.__CK_GAME__?.dispatch({ type: 'buyBuilding', id: 'garden', mode: 10 }));
  await tipOver(page, 'hire', '[role="tab"][id$="-tab-sich"]');
  await shot(page, 'hire-tab');
  await page.getByRole('tab', { name: 'Січ' }).click();
  await expect(hint(page, 'hire')).toBeVisible();
  await shot(page, 'hire');
});

test('the scouting raid: its card, and no arrow over the map', async ({ page }) => {
  await start(page, 'khortytsia.raid1', (s) => ({
    ...farm(10, 5)(s),
    army: { ...s.army, infantry: 1 },
    stats: { ...s.stats, hires: 1 },
  }));
  await page.getByRole('tab', { name: 'Січ' }).click();
  await tipOver(page, 'raid', '[data-target="raid.0"] button');
  await shot(page, 'raid');
  await page.locator('[data-target="raid.0"] button').first().click();
  await expect(page.locator('[data-hints]')).toHaveCount(0);
});

test('the apiary, the last one; the next step has no arrow', async ({ page }) => {
  await start(page, 'khortytsia.apiary1', farm(10, 5));
  await expect(hint(page, 'apiary')).toBeVisible();
  await shot(page, 'apiary');
  await page.evaluate(() => {
    window.__CK_GAME__?.dispatch({ type: 'buyBuilding', id: 'apiary', mode: 1 });
    window.__CK_GAME__?.dispatch({ type: 'claimQuest', kind: 'chain' });
  });
  await expect(page.locator('[data-hints]')).toHaveCount(0);
});
