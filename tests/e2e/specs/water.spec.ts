// The river moves with the clock (ART-09). A live world, stepped to a moment, shows the same river as the world frozen
// at that moment: every row takes its wave of now, not one left from an earlier frame.
import type { Page } from '@playwright/test';
import { decodePng } from '../../../tools/lib/png.ts';
import { WATER } from '../../../src/render/atmosphere/config.ts';
import { horizonY } from '../../../src/render/layers/Layer.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReadyPaused, readStats, stepClock } from '../helpers/world.ts';

const T0 = new Date('2026-06-01T10:00:00Z').getTime();
/** Water rows in front of the far bank: people and boats keep to the rows below them. */
const ROWS = 14;
/** The scene time of the first frame (`gotoReadyPaused`), s. */
const FIRST = 0.017;

/** The river's rows, as one string per row of device px. */
async function river(page: Page): Promise<string[]> {
  const { logicalH, scale } = await readStats(page);
  const { data, width } = decodePng(await page.screenshot({ scale: 'device' }));
  const top = horizonY(logicalH + 1);
  return Array.from({ length: ROWS }, (_, r) => {
    const at = ((top + r) * scale + 1) * width * 4;
    return Buffer.from(data.subarray(at, at + width * 4)).toString('base64');
  });
}

test.describe('the river (ART-09)', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('a live world shows the wave of the moment, as the world frozen there does', async ({ page }) => {
    const url = '/?seed=1&zone=farm&time=13:00&noswatch';
    await page.clock.install({ time: T0 });
    await page.clock.pauseAt(T0 + 60_000);
    await gotoReadyPaused(page, url);
    const steps = [1300, 1000 / WATER.waveHz, 1000 / WATER.waveHz, 1000];
    const live: string[][] = [];
    for (const ms of steps) {
      await stepClock(page, ms);
      live.push(await river(page));
    }
    let seconds = FIRST;
    for (const [i, ms] of steps.entries()) {
      seconds += ms / 1000;
      await gotoReadyPaused(page, `${url}&freeze=${seconds.toFixed(3)}`);
      const frozen = await river(page);
      const stale = frozen.flatMap((row, r) => (row === live[i]?.[r] ? [] : [r]));
      expect(stale, `rows off at ${seconds.toFixed(3)} s`).toEqual([]);
    }
  });
});
