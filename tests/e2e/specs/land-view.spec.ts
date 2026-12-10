// The view of a land of the kin (plan M5-19, SPEC §3.6, Q8): from land 2 (`state=moved`) «Подивитися» on land 1's
// row tears land 2's world down and brings land 1's up as it stood at its Bloom — the HUD muted, the sheet hidden,
// «Повернутися» focused, taps on the world earn nothing; «Повернутися» (and Esc) bring land 2 back, the focus on
// «Подивитися». Twice round, nothing is left behind: the same atlases held, one canvas, the same frame.
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import type {} from '../../../src/render/debug/index.ts';
import { gotoReady, readStats, waitReady } from '../helpers/world.ts';

test.use({ timezoneId: 'UTC' });

const VIEW = 'Подивитися на землю: Хортиця · Край 1';

/** What a world leaves behind: the atlases held, the canvases in the world's host, the frame's draw calls. */
async function footprint(page: Page) {
  const s = await readStats(page);
  return page.evaluate((drawCalls) => {
    const atlases = [...(window.__CK__?.atlases() ?? [])].sort();
    return { atlases, canvases: document.querySelectorAll('#world canvas').length, drawCalls };
  }, s.drawCalls);
}

const land = (page: Page) => page.evaluate(() => window.__CK__?.land ?? null);
const state = (page: Page) => page.evaluate(() => window.__CK_GAME__?.state() ?? '');

/** A point on open ground of the world above the half sheet (a tap there earns, it opens no row). */
async function openGround(page: Page): Promise<{ x: number; y: number }> {
  const point = await page.evaluate(() => {
    for (let y = 300; y < 420; y += 10)
      for (let x = 30; x < 360; x += 15) if (window.__CK__?.plotAt(x, y) === null) return { x, y };
    return null;
  });
  if (!point) throw new Error('no open ground found');
  return point;
}

/** Opens the view by a click, or from the keyboard (focus «Подивитися», Enter). */
async function openView(page: Page, by: 'click' | 'key'): Promise<void> {
  await page.getByRole('tab', { name: 'Край', exact: true }).click();
  await expect(page.locator('[data-kray]')).toBeVisible();
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const view = page.getByRole('button', { name: VIEW });
  await view.scrollIntoViewIfNeeded();
  if (by === 'click') await view.click();
  else {
    await view.focus();
    await page.keyboard.press('Enter');
  }
  const back = page.getByRole('button', { name: 'Повернутися' });
  await expect(back).toBeFocused();
  // From the keyboard the focus ring shows on «Повернутися» (M5-19 review); after a tap it does not (ADR 014 windows).
  const ring = await back.evaluate((b) => ({
    visible: b.matches(':focus-visible'),
    outline: getComputedStyle(b).outlineStyle,
  }));
  expect(ring).toEqual(by === 'key' ? { visible: true, outline: 'solid' } : { visible: false, outline: 'none' });
  await expect.poll(() => land(page), { timeout: 20_000 }).toBe('khortytsia');
  await waitReady(page);
}

test.describe('M5-19 land view', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('view land 1 from land 2 and back, twice: read-only, focus kept, nothing left behind', async ({ page }) => {
    await gotoReady(page, '/?time=13:00&freeze&still&seed=1&state=moved&ui=1');
    expect(await land(page)).toBe('velykyi-luh');
    const before = await footprint(page);
    expect(before.canvases).toBe(1);
    expect(before.atlases.some((a) => a.includes('velykyi-luh'))).toBe(true);
    // A tap on open ground earns in the played land (the probe the view must not pass).
    const ground = await openGround(page);
    const played = await state(page);
    await page.mouse.click(ground.x, ground.y);
    await expect.poll(() => state(page)).not.toBe(played);

    for (const close of ['button', 'Escape'] as const) {
      await openView(page, close === 'button' ? 'click' : 'key');
      // The board names the land; the HUD is muted, the sheet out of sight and inert.
      await expect(page.getByRole('region', { name: 'Хортиця · Край 1' })).toBeVisible();
      const layer = page.locator('[data-view]');
      await expect(layer).toHaveAttribute('inert', '');
      expect(await layer.evaluate((l) => getComputedStyle(l.firstElementChild ?? l).filter)).not.toBe('none');
      await expect(page.getByRole('tab', { name: 'Край', exact: true })).toBeHidden();
      const s = await readStats(page);
      expect(s.drawCalls).toBeGreaterThan(0);
      expect(s.drawCalls).toBeLessThanOrEqual(30);
      expect(s.particles).toBeLessThanOrEqual(300);
      // Land 2's own atlas went with its world; one canvas.
      const viewed = await footprint(page);
      expect(viewed.canvases).toBe(1);
      expect(viewed.atlases.some((a) => a.includes('velykyi-luh'))).toBe(false);
      // Only looking: taps on the viewed world change nothing of the game.
      const game = await state(page);
      const point = await openGround(page);
      await page.mouse.click(point.x, point.y);
      await page.mouse.click(point.x + 5, point.y);
      expect(await state(page)).toBe(game);

      if (close === 'button') await page.getByRole('button', { name: 'Повернутися' }).click();
      else await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Повернутися' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: VIEW })).toBeFocused();
      await expect.poll(() => land(page), { timeout: 20_000 }).toBe('velykyi-luh');
      await waitReady(page);
      expect(await footprint(page)).toEqual(before);
    }
  });
});
