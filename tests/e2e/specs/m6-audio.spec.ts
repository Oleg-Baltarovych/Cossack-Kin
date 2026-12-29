// M6-16: the sounds of the world and the meta, through the audio's debug hook (`__CK_AUDIO__.live().sfx.played`), never
// through sound. A live world: the bird cries as it comes into view (the stork's cry, in winter the magpie's) and its
// catch pays like a tap; thunder follows a strike; a frozen world is silent.
import type { Page } from '@playwright/test';
import { storkFlight, storkSlot } from '../../../src/core/systems/stork.ts';
import { flashAt, skyScene } from '../../../src/render/atmosphere/weather.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady, readStats } from '../helpers/world.ts';

declare global {
  interface Window {
    /** Moves the page's clocks forward (an init script); its timers stay real: under a fake clock the bank is never made. */
    __ckForward?: (ms: number) => void;
  }
}

/** The bank is made in idle slices after the song's opening: real work on SwiftShader. */
const AUDIO_POLL = { timeout: 45_000 } as const;
const STORM = 'zone=farm&time=23:00&weather=rain&wind=storm&noswatch';

const played = (page: Page) => page.evaluate(() => window.__CK_AUDIO__?.live().sfx.played ?? []);

/** Opens `query` with the sound on, makes the gesture and waits till every sound is made. */
async function sounding(page: Page, query: string): Promise<void> {
  await page.addInitScript(() => {
    let skew = 0;
    const date = Date.now.bind(Date);
    const tick = performance.now.bind(performance);
    Date.now = () => date() + skew;
    performance.now = () => tick() + skew;
    window.__ckForward = (ms) => {
      skew += ms;
    };
  });
  await gotoReady(page, `/?audio=on&seed=1&${query}`);
  await page.keyboard.press('Shift');
  await expect.poll(() => page.evaluate(() => window.__CK_AUDIO__?.live().sfx.ready), AUDIO_POLL).toBe(true);
}

const forward = (page: Page, ms: number): Promise<void> =>
  page.evaluate((by) => window.__ckForward?.(by), Math.floor(ms));

/** When the strikes of the pinned storm fall (s of the animation clock). */
const STRIKES = (() => {
  const { draw } = skyScene({ weather: 'rain', season: 'summer', fixedWind: 'storm' }, { wind: 1 });
  const out: number[] = [];
  for (let i = 0; i < 30_000; i++)
    if (flashAt(draw, i / 100) >= 0.9 && i / 100 - (out.at(-1) ?? -9) > 2) out.push(i / 100);
  return out;
})();

test.describe('M6-16 sounds of the world', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');
  test.slow();

  for (const [season, cry, other] of [
    ['summer', 'stork_call', 'magpie_call'],
    ['winter', 'magpie_call', 'stork_call'],
  ] as const)
    test(`the bird of ${season} gives ${cry} once as it comes, its catch sounds like a tap`, async ({ page }) => {
      await sounding(page, `season=${season}&guests=on&state=daily&zone=farm&time=13:00&noswatch`);
      const now = await page.evaluate(() => Date.now());
      const flight = storkFlight(1, storkSlot(now) + 1);
      expect(await played(page)).not.toContain(cry);
      await forward(page, flight.start - 500 - now);
      await expect.poll(() => played(page), AUDIO_POLL).toContain(cry);
      // The return window is up (the clock went forward past an absence): the catch goes straight to the game.
      await page.evaluate((slot) => window.__CK_GAME__?.dispatch({ type: 'catchStork', slot }), flight.slot);
      await expect.poll(() => played(page), AUDIO_POLL).toContain('tap_coin');
      // The absence itself brought raids back in silence.
      const all = await played(page);
      expect(all.filter((id) => id === cry)).toHaveLength(1);
      expect(all).not.toContain(other);
      expect(all).not.toContain('raid_return');
    });

  test('thunder follows a strike', async ({ page }) => {
    await sounding(page, STORM);
    // To a few seconds before the next strike (the world opened a little after the page did).
    const s = (await page.evaluate(() => performance.now())) / 1000;
    const next = STRIKES.find((t) => t > s + 6);
    if (next === undefined) throw new Error('no strike ahead');
    expect(await played(page)).not.toContain('thunder');
    await forward(page, (next - s - 4) * 1000);
    await expect.poll(() => played(page), AUDIO_POLL).toContain('thunder');
  });

  test('a world frozen in the light of a strike is silent', async ({ page }) => {
    await sounding(page, `${STORM}&freeze=${String(STRIKES[0])}`);
    expect((await readStats(page)).sky.flash).toBeGreaterThan(0.8);
    await forward(page, 5_000);
    await page.waitForTimeout(4_000);
    expect((await readStats(page)).sky.flash).toBeGreaterThan(0.8);
    expect(await played(page)).not.toContain('thunder');
  });
});
