// M5-20 flows through the real UI (plan M5-20; SPEC §3.6, §3.7): the Bloom → the move's preview → «Переселитися» → land 2
// → a reload that keeps land 2; the legacy tree's rank shows up as a source in the income window; the resettle window's
// keyboard behaviour (focus, Tab trap, Esc) and the world budgets of land 2 in every zone and in the flood.
// Fixed clock (`setFixedTime`): the state is deterministic, so the window's numbers are compared with the core's own
// `resettlePreview` of the very save the page loaded. Presets are memory-only (testing.md): the Bloom is built in Node
// with the preset's builder and seeded into `ck.save_a` once (a reload must not seed again).
import type { Page } from '@playwright/test';
import { LEGACY_NODES } from '../../../src/content/legacy-tree.ts';
import { encodeSave } from '../../../src/core/save/serialize.ts';
import { resettlePreview } from '../../../src/core/systems/prestige.ts';
import { FROZEN_NOW, presetState } from '../../../src/ui/debug/gameDebug.ts';
import { gameState } from '../helpers/gameState.ts';
import { closeBeat } from '../helpers/story.ts';
import { PARTICLE_BUDGET, SPEC_MAX_DRAW_CALLS } from '../helpers/budgets.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, readStats, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

const KRAY = 'Край';
const MOVE = 'Переселитися';

/** Seeds `ck.save_a` on the first load of this tab only: a reload keeps what the game wrote since. */
async function seedOnce(page: Page, text: string): Promise<void> {
  await page.addInitScript((save) => {
    if (sessionStorage.getItem('m5.seeded') !== null) return;
    sessionStorage.setItem('m5.seeded', '1');
    localStorage.setItem('ck.save_a', save);
  }, text);
}

const land = (page: Page) => page.evaluate(() => window.__CK__?.land ?? null);

async function openKray(page: Page): Promise<void> {
  await page.getByRole('tab', { name: KRAY, exact: true }).click();
  await expect(page.locator('[data-kray]')).toBeVisible();
  await page.getByRole('button', { name: 'Шторка' }).click();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
}

/** The whole number in the «+N клейнодів зараз» line (card) or «Рід отримає N клейнодів» (window) of `root`. */
async function regaliaShown(root: ReturnType<Page['locator']>): Promise<number> {
  const line = root.getByText(/^(?:\+|Рід отримає )\d+\s+клейнод/u);
  await expect(line).toHaveCount(1);
  const m = /\d+/.exec((await line.textContent()) ?? '');
  return Number(m?.[0]);
}

test.describe('M5-20 the move, end to end', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('Bloom → preview → resettle → land 2 → reload: land 2 and its regalia survive', async ({ page }) => {
    const bloom = presetState('bloom', 1, FROZEN_NOW);
    const preview = resettlePreview(bloom);
    if (!preview.ok) throw new Error(`the Bloom preset cannot move: ${preview.reason}`);
    expect(preview.regalia).toBeGreaterThan(0);
    await seedOnce(page, encodeSave(bloom));
    // Not `?freeze`: a frozen game starts fresh and never reads the slots. A fixed `Date.now` stands the game's time
    // still (the save's own moment) while its loop and the autosave run.
    await page.clock.setFixedTime(FROZEN_NOW);
    await page.goto('/?time=13:00&still&seed=1&ui=1&lang=uk');
    await waitReady(page);
    expect(await land(page)).toBe('khortytsia');
    await openKray(page);

    // The card and the window show the same gain, the core's own number for this very save.
    expect(await regaliaShown(page.locator('[data-kray]'))).toBe(preview.regalia);
    await page.locator('[data-kray]').getByRole('button', { name: MOVE }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Переселитися?' });
    await expect(dialog).toBeVisible();
    expect(await regaliaShown(dialog)).toBe(preview.regalia);
    // Nothing moved yet.
    expect((await gameState(page)).village.id).toBe('khortytsia');

    await dialog.getByRole('button', { name: MOVE }).click();
    await expect(dialog).toHaveCount(0);
    await waitReady(page);
    await expect.poll(() => land(page), { timeout: 20_000 }).toBe('velykyi-luh');
    await closeBeat(page, 'Острів серед плавнів');
    const moved = await gameState(page);
    expect(moved.village.id).toBe('velykyi-luh');
    expect(moved.currencies.regalia).toBe(preview.regalia);
    expect(moved.completedVillages.map((v) => v.id)).toEqual(['khortytsia']);
    expect(moved.stats.resettles).toBe(1);

    await page.reload();
    await waitReady(page);
    await expect.poll(() => land(page), { timeout: 20_000 }).toBe('velykyi-luh');
    const back = await gameState(page);
    expect(back.village.id).toBe('velykyi-luh');
    expect(back.currencies.regalia).toBe(preview.regalia);
    expect(back.completedVillages.map((v) => v.id)).toEqual(['khortytsia']);
    expect(back.stats.resettles).toBe(1);
    expect(back.currencies.ducats.eq(moved.currencies.ducats)).toBe(true);
    await openKray(page);
    await expect(page.locator('[data-kray]').getByRole('heading', { name: 'Великий Луг' })).toBeVisible();
    await expect(page.locator('[data-land="khortytsia"]')).toHaveCount(1);
  });

  test('a rank of «Слава роду» is a source in the income window; the lands of the kin too', async ({ page }) => {
    await gotoReady(page, '/?time=13:00&freeze&still&seed=1&state=moved&ui=1&lang=uk');
    const node = LEGACY_NODES.find((n) => n.id === 'glory');
    if (node?.effect.kind !== 'income') throw new Error('«Слава роду» is no income node');
    const share = new RegExp(`\\+?${String(Math.round(node.effect.perRank * 100))}\\s?%`, 'u');
    const sources = page.getByRole('dialog', { name: 'Дохід: джерела' });
    const rows = sources.locator('[data-row="source"]');
    const income = page.getByRole('button', { name: /^Дохід .* — джерела$/ });

    await income.click();
    await expect(sources.getByText('Разом')).toBeVisible();
    await expect(rows.filter({ hasText: 'Землі роду' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Родове дерево' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(sources).toHaveCount(0);

    await openKray(page);
    await page.getByRole('button', { name: /^Вивчити «Слава роду», ранг 1/u }).click();
    await expect(page.locator('[data-legacy="glory"]')).toContainText('1');
    expect((await gameState(page)).legacyTree['glory']).toBe(1);

    await income.click();
    await expect(sources.getByText('Разом')).toBeVisible();
    const row = rows.filter({ hasText: 'Родове дерево' });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(share);
    // The lands of the kin stay in the window beside it.
    await expect(rows.filter({ hasText: 'Землі роду' })).toHaveCount(1);
  });

  test('the resettle window: «Скасувати» first, Tab stays inside, Esc cancels and returns the focus', async ({
    page,
  }) => {
    await gotoReady(page, '/?time=13:00&freeze&still&seed=1&state=bloom&ui=1&lang=uk');
    await openKray(page);
    const opener = page.locator('[data-kray]').getByRole('button', { name: MOVE });
    await opener.click();
    const dialog = page.getByRole('alertdialog', { name: 'Переселитися?' });
    await expect(dialog.getByRole('button', { name: 'Скасувати' })).toBeFocused();
    const inside = () => page.evaluate(() => document.activeElement?.closest('[role="alertdialog"]') != null);
    for (const key of ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      expect(await inside(), key).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    // Cancelled: still in land 1, the world untouched.
    expect((await gameState(page)).village.id).toBe('khortytsia');
    expect(await land(page)).toBe('khortytsia');
  });
});

test.describe('M5-20 land 2 world budgets', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const zone of ['farm', 'suburb', 'sich'] as const)
    for (const [time, water] of [
      ['13:00', 'mid'],
      ['23:00', 'high'],
      ['19:30', 'flood'],
    ] as const)
      test(`${zone} at ${time}, ${water} water: draw calls and particles inside the budget`, async ({ page }) => {
        await gotoReady(page, `/?time=${time}&freeze=1.3&seed=1&state=luh&zone=${zone}&water=${water}`);
        const s = await readStats(page);
        expect(s.drawCalls).toBeGreaterThan(0);
        expect(s.drawCalls).toBeLessThanOrEqual(SPEC_MAX_DRAW_CALLS);
        expect(s.particles).toBeLessThanOrEqual(PARTICLE_BUDGET);
        expect(await land(page)).toBe('velykyi-luh');
      });
});
