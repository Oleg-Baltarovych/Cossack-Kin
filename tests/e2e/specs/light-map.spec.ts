// Night light map (M4-15a, ADR 015): the grade reads the light map at the px it writes. `?lightprobe` lights two
// light-map px at the frame's bottom corners — (0, h − 2) and (w − 2, h − 2) of worldRT — and nothing else may change:
// a flipped or offset mapping (vTextureCoord · uInputSize.xy + uOutputFrame.xy) would light other px, or the sky
// (ungraded, so no change at all). Also: a frozen night frame with pools repeats (AC 5), and by day the grade reads no
// map at all (the probe changes nothing). That day frames equal main's is guarded by the day baselines of
// screens.spec (`khortytsia-*-{0700,1300,1930}-*`, Linux) — the M4-15a step-3 proof hashed all 256 shots.
// 390 and 412 (fractional dpr 3.5: the probe px land on blended device rows).
import type { Page } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import { decodePng } from '../../../tools/lib/png.ts';
import { gotoReady, readStats } from '../helpers/world.ts';

const NIGHT = '/?time=23:00&freeze=3&seed=1&zone=sich&quality=med';

async function shot(page: Page): Promise<Buffer> {
  return page.screenshot({ scale: 'device' });
}

test.describe('M4-15a light map', () => {
  test.skip(({ viewport }) => viewport?.width === 360, 'runs on the 390 and 412 projects');

  test('the grade reads the light map at its own px: a probe at the bottom corners lights only them', async ({
    page,
  }) => {
    await gotoReady(page, NIGHT);
    const plain = decodePng(await shot(page));
    const { scale, drawCalls } = await readStats(page);
    expect(drawCalls).toBeGreaterThan(0);
    await gotoReady(page, `${NIGHT}&lightprobe`);
    const probed = decodePng(await shot(page));
    expect(probed.width).toBe(plain.width);
    let left = 0;
    let right = 0;
    const stray: string[] = [];
    for (let y = 0; y < plain.height; y++) {
      for (let x = 0; x < plain.width; x++) {
        const i = (y * plain.width + x) * 4;
        const same =
          plain.data[i] === probed.data[i] &&
          plain.data[i + 1] === probed.data[i + 1] &&
          plain.data[i + 2] === probed.data[i + 2];
        if (same) continue;
        // One logical px is scale × scale device px; the camera's sub-px shift moves it by < scale.
        const bottom = y >= plain.height - 3 * scale;
        if (bottom && x < 2 * scale) left += 1;
        else if (bottom && x >= plain.width - 3 * scale) right += 1;
        else if (stray.length < 5) stray.push(`${String(x)},${String(y)}`);
      }
    }
    expect(stray, 'changed px away from the probes').toEqual([]);
    expect(left, 'the left probe lights its px').toBeGreaterThan(0);
    expect(right, 'the right probe lights its px').toBeGreaterThan(0);
  });

  test('by day the grade reads no light map: the probe changes nothing', async ({ page }) => {
    const day = '/?time=13:00&freeze=3&seed=1&zone=sich';
    await gotoReady(page, day);
    const plain = await shot(page);
    await gotoReady(page, `${day}&lightprobe`);
    expect((await shot(page)).equals(plain)).toBe(true);
  });

  test('figures by the fire are lit as a whole at night, nobody by day (stats.lit)', async ({ page }) => {
    await gotoReady(page, '/?time=23:00&freeze=3&seed=1&zone=sich&state=culture');
    expect((await readStats(page)).lit, 'night').toBeGreaterThan(0);
    await gotoReady(page, '/?time=13:00&freeze=3&seed=1&zone=sich&state=culture');
    expect((await readStats(page)).lit, 'day').toBe(0);
  });

  test('a frozen night frame with pools is the same twice', async ({ page }) => {
    await gotoReady(page, NIGHT);
    const a = await shot(page);
    await gotoReady(page, NIGHT);
    expect((await shot(page)).equals(a)).toBe(true);
  });
});
