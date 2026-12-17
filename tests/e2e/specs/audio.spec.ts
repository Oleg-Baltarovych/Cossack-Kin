// M7-13: the audio manager's behaviour through the debug hook (`window.__CK_AUDIO__.live()`), never through sound.
// Functional, on the 3 phones. `?audio=on` (the test build is silent by default, Q12); a key press is the gesture
// (it touches nothing in the game). The chunk's lazy load and the 0/0 reload are startup.spec's «ADR 025 audio chunk»
// cases — not repeated here. The hook is installed by the audio chunk itself: no hook = no chunk.
import type { Page } from '@playwright/test';
import type { AudioDebugHandle } from '../../../src/audio/debugTypes.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

declare global {
  interface Window {
    __CK_AUDIO__?: AudioDebugHandle;
  }
}

/** The farm at 13:00 with the sound on (the land on screen picks Khortytsia's theme, M7-07). */
const DAY = '/?audio=on&time=13:00&seed=1&zone=farm&quality=med';
/** Minutes of a deep night (the audio's scene is pinned to it: `pin`, as `?time=` is read at load) and of the noon. */
const NIGHT_MIN = 23 * 60 + 40;
const NOON_MIN = 13 * 60;
/** The chunk, the context, the song's opening buffers and the crossfade's bar line are real work on SwiftShader. */
const AUDIO_POLL = { timeout: 30_000 } as const;

const state = (page: Page): Promise<string | undefined> => page.evaluate(() => window.__CK_AUDIO__?.live().state);
const variant = (page: Page): Promise<string | null | undefined> =>
  page.evaluate(() => window.__CK_AUDIO__?.live().variant);
const hasHook = (page: Page): Promise<boolean> => page.evaluate(() => window.__CK_AUDIO__ !== undefined);

/** The first gesture, and the context it makes. */
async function gesture(page: Page): Promise<void> {
  await page.keyboard.press('Shift');
  await expect.poll(() => state(page), AUDIO_POLL).toBe('running');
}

test.describe('M7-13 audio manager', () => {
  test('no hook and no chunk before a gesture; the context runs after one', async ({ page }) => {
    const chunks: string[] = [];
    page.on('request', (request) => {
      const path = new URL(request.url()).pathname;
      if (/\/assets\/audio-[\w-]+\.js$/.test(path)) chunks.push(path);
    });
    await gotoReady(page, DAY);
    expect(await hasHook(page), 'the hook before a gesture').toBe(false);
    expect(chunks, 'the chunk before a gesture').toEqual([]);
    await gesture(page);
    expect(await hasHook(page)).toBe(true);
    expect(chunks).toHaveLength(1);
  });

  test('a hidden page suspends the context, a visible one resumes it', async ({ page }) => {
    // The hidden-tab pattern: a clock (the fade-out's wait is a timer) + `visibilityState` + the event.
    await page.clock.install();
    await gotoReady(page, DAY);
    await gesture(page);
    const setVisibility = (value: 'hidden' | 'visible'): Promise<void> =>
      page.evaluate((v) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
        document.dispatchEvent(new Event('visibilitychange'));
      }, value);

    await setVisibility('hidden');
    // The fade runs on the audio clock and the manager's wait on the page's: the fake clock must tick for them.
    await expect
      .poll(async () => {
        await page.clock.runFor(250);
        return state(page);
      }, AUDIO_POLL)
      .toBe('suspended');
    await setVisibility('visible');
    await expect
      .poll(async () => {
        await page.clock.runFor(250);
        return state(page);
      }, AUDIO_POLL)
      .toBe('running');
  });

  test('both sliders at 0 suspend the context, a slider up resumes it', async ({ page }) => {
    await gotoReady(page, DAY);
    await gesture(page);
    const prefs = await page.evaluate(() => {
      const p = window.__CK_GAME__?.prefs.get();
      return { music: p?.music ?? 0, sfx: p?.sfx ?? 0 };
    });
    expect(prefs.music + prefs.sfx, 'the default sliders sound').toBeGreaterThan(0);
    await page.evaluate(() => {
      window.__CK_GAME__?.prefs.set({ music: 0, sfx: 0 });
    });
    await expect.poll(() => state(page), AUDIO_POLL).toBe('suspended');
    await page.evaluate((p) => {
      window.__CK_GAME__?.prefs.set(p);
    }, prefs);
    await expect.poll(() => state(page), AUDIO_POLL).toBe('running');
  });

  test('the music follows the day and the night', async ({ page }) => {
    await gotoReady(page, DAY);
    await gesture(page);
    await expect.poll(() => page.evaluate(() => window.__CK_AUDIO__?.live().song), AUDIO_POLL).toBe('khortytsia');
    await expect.poll(() => variant(page), AUDIO_POLL).toBe('day');
    expect(await page.evaluate(() => window.__CK_AUDIO__?.live().scene?.minutes)).toBe(NOON_MIN);

    // The scene's minutes move into the night (a reload with `?time=` would restart the sound): the manager switches
    // on a bar line once the time is past the hysteresis band.
    await page.evaluate((minutes) => {
      window.__CK_AUDIO__?.pin({ minutes });
    }, NIGHT_MIN);
    await expect.poll(() => variant(page), AUDIO_POLL).toBe('night');
    expect(await state(page)).toBe('running');
    await page.evaluate((minutes) => {
      window.__CK_AUDIO__?.pin({ minutes });
    }, NOON_MIN);
    await expect.poll(() => variant(page), AUDIO_POLL).toBe('day');
  });

  test('a start at night plays the night variant at once', async ({ page }) => {
    await gotoReady(page, '/?audio=on&time=23:40&seed=1&zone=farm&quality=med');
    await gesture(page);
    await expect.poll(() => variant(page), AUDIO_POLL).toBe('night');
  });
});
