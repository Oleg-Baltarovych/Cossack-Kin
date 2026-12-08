// Великий Луг's world (plan M5-14): a land-2 game starts land 2's world; importing a land-2 save into a land-1 game
// tears land 1's world down and brings land 2's up (data-ready again), within the draw-call and particle budgets.
import { readFileSync } from 'node:fs';
import { expect, test } from '../helpers/test.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import type {} from '../../../src/render/debug/index.ts';
import { closeWelcome } from '../helpers/story.ts';
import { gotoReady, readStats, waitReady } from '../helpers/world.ts';

// The export text: base64 of the save's UTF-8 bytes (core/save/serialize.ts `exportSave`).
const LAND2_SAVE = Buffer.from(readFileSync('tests/fixtures/saves/v6-land2.json', 'utf8').trim(), 'utf8').toString(
  'base64',
);

test.describe('M5-14 land-2 world', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('state=luh: land 2 comes up within budget, the flood included', async ({ page }) => {
    for (const water of ['mid', 'flood']) {
      await gotoReady(page, `/?state=luh&seed=1&freeze&time=19:30&water=${water}&cam=1088`);
      const s = await readStats(page);
      expect(s.drawCalls).toBeGreaterThan(0);
      expect(s.drawCalls).toBeLessThanOrEqual(30);
      expect(s.particles).toBeLessThanOrEqual(300);
    }
  });

  test('importing a land-2 save rebuilds the world for land 2 and the page is ready again', async ({ page }) => {
    await page.goto('/?time=13:00&seed=5&ui=1');
    await waitReady(page);
    await closeWelcome(page);
    expect(await page.evaluate(() => window.__CK_GAME__?.transfer.importGame(''))).toMatchObject({ ok: false });
    const result = await page.evaluate((t) => window.__CK_GAME__?.transfer.importGame(t), LAND2_SAVE);
    expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
    // The land-1 world is replaced by land 2's, which draws its first frame (data-ready again).
    await expect.poll(() => page.evaluate(() => window.__CK__?.land ?? null), { timeout: 20_000 }).toBe('velykyi-luh');
    await waitReady(page);
    const s = await readStats(page);
    expect(s.drawCalls).toBeLessThanOrEqual(30);
  });
});
