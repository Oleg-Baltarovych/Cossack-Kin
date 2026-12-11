// Code splitting (plan M2-04): the Pixi world is a lazy chunk, so the DOM UI paints before the world is ready. Every
// script except the start scripts (index.html's entry + modulepreloads) is held back; the HUD must already be on screen
// while the world cannot load, and the world must still reach `data-ready` under the strict CSP once they are released.
import { readFileSync } from 'node:fs';
import type { Route } from '@playwright/test';
import { expect, test } from '../helpers/test.ts';
import {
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
const fixture = (name: string): string => readFileSync(`tests/fixtures/saves/${name}.json`, 'utf8').trim();

test.describe('ADR 023 save chunks', () => {
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const [boot, save, expected] of [
    ['a fresh boot', null, []],
    ['a boot with a v7 save', 'v7', ['save-gate']],
    ['a boot with a v6 save', 'v6', ['save-gate', 'save-migrations']],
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
