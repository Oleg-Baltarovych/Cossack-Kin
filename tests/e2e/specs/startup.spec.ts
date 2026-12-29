// Code splitting (plan M2-04): the Pixi world is a lazy chunk, so the DOM UI paints before the world is ready. Every
// script except the start scripts (index.html's entry + modulepreloads) is held back; the HUD must already be on screen
// while the world cannot load, and the world must still reach `data-ready` under the strict CSP once they are released.
import { readFileSync } from 'node:fs';
import type { Route } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import {
  BOOT_CHUNKS,
  bootReach,
  checkStartShape,
  entryScripts,
  PROD_START_CEILING_BYTES,
  START_CHUNK_BUDGET_BYTES,
} from '../../../tools/lib/dist-leaks.ts';
import { waitReady } from '../helpers/world.ts';

/** In every Pixi v8 module that logs (`[PixiJS] …`, `PixiJS Error: …`); never in our own code. */
const PIXI_MARKER = 'PixiJS';
/**
 * The dev/test debug chunk (ui/debug/loader.ts: game presets + URL params) that main.tsx awaits before the first render,
 * named `__debug` in debug builds (vite.config.ts). Production has none, so it is not a start script; this test build
 * needs it to paint at all, so it is let through (and must be: a rename would otherwise go unnoticed).
 */
const DEBUG_CHUNK = /^assets\/__debug-[\w-]+\.js$/;

/**
 * M4.5 AC 7: the production start scripts stay ≤ `PROD_START_CEILING_BYTES` (check:dist holds prod to it). This serves
 * the test build, which differs from production only by the debug code the start scripts keep
 * (measured UI-16: prod 490 400 B, test 493 516 B = +3 116 B): the same ceiling plus that overhead (rounded up to
 * 3 200). A rise of the overhead itself trips this too: say so in the commit and raise it with the reason.
 */
const TEST_BUILD_START_OVERHEAD_BYTES = 3_200;

declare global {
  interface Window {
    __startupCsp?: string[];
  }
}

test.describe('M2-04 start chunk', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  test('the HUD is visible before the lazy world chunk loads and before data-ready', async ({ page }) => {
    // What paints the HUD: no Pixi in it, and the same budget as check:dist (sum of raw bytes of the start scripts).
    const html = await (await page.request.get('/')).text();
    // One start chunk and one stylesheet (M5-02, vite.config START_CHUNK): the start CSS keeps its module order.
    expect(checkStartShape(html, { debug: true })).toEqual([]);
    const start = new Set(entryScripts(html));
    expect(start.size).toBeGreaterThan(0);
    let startBytes = 0;
    for (const path of start) {
      const body = await (await page.request.get(`/${path}`)).text();
      expect(body, `${path} carries Pixi`).not.toContain(PIXI_MARKER);
      startBytes += Buffer.byteLength(body);
    }
    expect(startBytes).toBeLessThanOrEqual(START_CHUNK_BUDGET_BYTES);
    expect(startBytes, 'production start scripts: 491 000 B + the test build’s debug code').toBeLessThanOrEqual(
      PROD_START_CEILING_BYTES + TEST_BUILD_START_OVERHEAD_BYTES,
    );

    const problems: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error' || /content security policy/i.test(msg.text()))
        problems.push(`${msg.type()}: ${msg.text()}`);
    });
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    await page.addInitScript(() => {
      window.__startupCsp = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__startupCsp?.push(`${e.effectiveDirective} ${e.blockedURI}`);
      });
    });

    const held: Route[] = [];
    const debugChunks: string[] = [];
    let release = false;
    await page.route('**/*.js', async (route) => {
      const path = new URL(route.request().url()).pathname.replace(/^\/+/, '');
      // Checked and queued in one synchronous step: after `release` nothing more is held.
      if (DEBUG_CHUNK.test(path)) debugChunks.push(path);
      if (release || start.has(path) || DEBUG_CHUNK.test(path)) await route.continue();
      else held.push(route);
    });

    await page.goto('/?seed=1&freeze&time=13:00&ui=1');
    await expect(page.getByRole('banner')).toBeVisible();
    expect(debugChunks, 'the debug chunk was let through').toHaveLength(1);
    // The world's code is still held back: something lazy was requested, no canvas yet, not ready.
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(page.locator('#world canvas')).toHaveCount(0);
    await expect(page.locator('body')).not.toHaveAttribute('data-ready');

    release = true;
    while (held.length > 0) await Promise.all(held.splice(0).map((route) => route.continue()));
    await waitReady(page);
    await expect(page.locator('#world canvas')).toHaveCount(1);
    await expect(page.getByRole('banner')).toBeVisible();
    expect(await page.evaluate(() => window.__startupCsp)).toEqual([]);
    expect(problems).toEqual([]);
  });
});

/** The two lazy save chunks (ADR 023, vite.config `SAVE_GATE_CHUNK`/`SAVE_MIGRATIONS_CHUNK`) by their fixed names. */
const SAVE_CHUNK = /^assets\/(save-gate|save-migrations)-[\w-]+\.js$/;
/** What a fresh boot fetches beside BOOT_CHUNKS and what they import. */
const BOOT_ALLOWED: readonly (readonly [RegExp, why: string])[] = [
  [DEBUG_CHUNK, 'the test build alone has it'],
  [/^assets\/analytics-/, 'the mock tracker of the debug handle (ui/debug/gameDebug.ts): not in a production boot'],
  [/^assets\/(WebGLRenderer|WebGPURenderer|browserAll)-/, 'Pixi’s own import(): its code alone, none of ours in it'],
];
const fixture = (name: string): string => readFileSync(`tests/fixtures/saves/${name}.json`, 'utf8').trim();

test.describe('ADR 023 save chunks', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const [boot, save, expected] of [
    ['a fresh boot', null, []],
    ['a boot with a v9 save', 'v9', ['save-gate']],
    ['a boot with a v8 save', 'v8', ['save-gate', 'save-migrations']],
  ] as const) {
    test(`${boot} fetches ${expected.length === 0 ? 'no save chunk' : expected.join(' + ')}`, async ({ page }) => {
      const fetched: string[] = [];
      page.on('request', (request) => {
        const m = SAVE_CHUNK.exec(new URL(request.url()).pathname.replace(/^\/+/, ''));
        if (m?.[1] !== undefined) fetched.push(m[1]);
      });
      if (save !== null)
        await page.addInitScript((text) => {
          localStorage.setItem('ck.save_a', text);
        }, fixture(save));
      await page.goto('/?seed=1&ui=1&still');
      await waitReady(page);
      await expect(page.getByRole('banner')).toBeVisible();
      expect(fetched.sort()).toEqual([...expected]);
    });
  }

  test('all that a fresh boot fetches is known to check:dist (BOOT_CHUNKS), so it cannot miss a way to a save chunk', async ({
    page,
  }) => {
    const code = new Map<string, Promise<string>>();
    page.on('response', (response) => {
      const path = new URL(response.url()).pathname.replace(/^\/+/, '');
      if (path.endsWith('.js')) code.set(path, response.text());
    });
    await page.goto('/?seed=1&ui=1&still&guests=on&notify=ask&ads=ready');
    await waitReady(page);
    // The raid UI comes a while after the world (`RAID_UI_PRELOAD`): the last of the boot's own.
    const named = (name: string) => [...code.keys()].some((p) => p.startsWith(`assets/${name}-`));
    await expect.poll(() => BOOT_CHUNKS.filter((name) => !named(name))).toEqual([]);
    await page.waitForLoadState('networkidle');

    const read = new Map<string, string>();
    for (const [path, text] of code) read.set(path, await text);
    const html = await (await page.request.get('/')).text();
    const { trails } = bootReach(html, [...read.keys()], (path) => read.get(path));
    const strangers = [...read.keys()].filter((p) => !trails.has(p) && !BOOT_ALLOWED.some(([re]) => re.test(p)));
    expect(strangers, 'fetched at boot, not in BOOT_CHUNKS (tools/lib/dist-leaks.ts)').toEqual([]);
  });

  test('the gate chunk fails to load with a save in a slot: the retry screen, no game, the slot untouched', async ({
    page,
  }) => {
    const saved = fixture('v7');
    await page.addInitScript((text) => {
      // Once per tab: the reload «Спробувати ще» starts must find the slot as it was, not seed it again.
      if (sessionStorage.getItem('seeded') === null) {
        localStorage.setItem('ck.save_a', text);
        sessionStorage.setItem('seeded', '1');
      }
    }, saved);
    await page.route(/\/assets\/save-gate-[\w-]+\.js$/, (route) => route.abort('internetdisconnected'));
    await page.goto('/?seed=1&ui=1&still');
    await expect(page.getByRole('alertdialog', { name: 'Не вдалося завантажити гру' })).toBeVisible();
    await expect(page.getByRole('banner')).toHaveCount(0);
    expect(await page.evaluate(() => [localStorage.getItem('ck.save_a'), localStorage.getItem('ck.save_b')])).toEqual([
      saved,
      null,
    ]);
  });
});

/** The lazy audio chunk (ADR 025, M7-03): entry `src/audio/audio.ts`, fetched only after a gesture. */
const AUDIO_CHUNK = /^assets\/audio-[\w-]+\.js$/;
const PREFS_0_0 = JSON.stringify({ v: 1, motion: 'system', text: 'normal', vibration: true, music: 0, sfx: 0 });

test.describe('ADR 025 audio chunk', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const [name, query, prefs, expected] of [
    ['a fresh start (the test build is silent by default, Q12)', '', null, [0, 0]],
    ['?audio=on: nothing before a gesture, one chunk after', '&audio=on', null, [0, 1]],
    ['?audio=on with both sliders at 0: no chunk even after a gesture', '&audio=on', PREFS_0_0, [0, 0]],
  ] as const) {
    test(name, async ({ page }) => {
      const fetched: string[] = [];
      const problems: string[] = [];
      page.on('request', (request) => {
        const path = new URL(request.url()).pathname.replace(/^\/+/, '');
        if (AUDIO_CHUNK.test(path)) fetched.push(path);
      });
      page.on('pageerror', (error) => problems.push(error.message));
      if (prefs !== null)
        await page.addInitScript((text) => {
          localStorage.setItem('ck.prefs', text);
        }, prefs);
      await page.goto(`/?seed=1&ui=1&still${query}`);
      await waitReady(page);
      await expect(page.getByRole('banner')).toBeVisible();
      expect(fetched, 'before any gesture').toHaveLength(expected[0]);
      // A key press is a user gesture that touches nothing in the game.
      await page.keyboard.press('Shift');
      if (expected[1] > 0) await expect.poll(() => fetched.length).toBe(expected[1]);
      else
        await page.evaluate(
          () =>
            new Promise((done) =>
              requestAnimationFrame(() => {
                done(null);
              }),
            ),
        );
      expect(fetched).toHaveLength(expected[1]);
      expect(problems).toEqual([]);
    });
  }
});
