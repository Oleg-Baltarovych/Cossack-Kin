// Великий Луг's world (plan M5-14): a land-2 game starts land 2's world; importing a land-2 save into a land-1 game
// tears land 1's world down and brings land 2's up (data-ready again), within the draw-call and particle budgets.
import { readFileSync } from 'node:fs';
import { expect, test } from '../helpers/test.ts';
import type {} from '../../../src/ui/debug/gameDebug.ts';
import type {} from '../../../src/render/debug/index.ts';
import { closeWelcome } from '../helpers/story.ts';
import { gotoReady, readStats, waitReady } from '../helpers/world.ts';

// The export text: base64 of the save's UTF-8 bytes (core/save/serialize.ts `exportSave`).
declare global {
  interface Window {
    /** Times the page lost `data-ready` (this spec's observer). */
    __drops?: number;
  }
}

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

  test('a land change rebuilds the world both ways: data-ready drops at teardown and comes back', async ({ page }) => {
    await page.goto('/?time=13:00&seed=5&ui=1');
    await waitReady(page);
    await closeWelcome(page);
    const land1 = await page.evaluate(() => window.__CK_GAME__?.transfer.exportText() ?? '');
    // Records every time the page loses `data-ready` (the old world's teardown).
    await page.evaluate(() => {
      window.__drops = 0;
      new MutationObserver(() => {
        if (document.body.dataset.ready === undefined) window.__drops = (window.__drops ?? 0) + 1;
      }).observe(document.body, { attributes: true, attributeFilter: ['data-ready'] });
    });
    const drops = () => page.evaluate(() => window.__drops ?? 0);

    for (const [text, land, dropped] of [
      [LAND2_SAVE, 'velykyi-luh', 1],
      [land1, 'khortytsia', 2],
    ] as const) {
      const result = await page.evaluate((t) => window.__CK_GAME__?.transfer.importGame(t), text);
      expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
      await expect.poll(() => page.evaluate(() => window.__CK__?.land ?? null), { timeout: 20_000 }).toBe(land);
      await waitReady(page);
      expect(await drops()).toBeGreaterThanOrEqual(dropped);
      const s = await readStats(page);
      expect(s.drawCalls).toBeGreaterThan(0);
      expect(s.drawCalls).toBeLessThanOrEqual(30);
    }
  });
});
