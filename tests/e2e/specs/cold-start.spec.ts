// Cold start with a save (plan M8-04 «Рішення по бюджету» step 7, ADR 023; @perf, not part of CI): the time from
// navigation to the first render of the UI (`#root` gets its first child — after the save is read, decoded and
// validated) and to `data-ready` (the world's first frame), CPU ×4 through CDP, each run in a new browser context (no
// HTTP cache). Fresh game / a save of this version (v8) / v7 save (the migration chain; v6 before M8-06b). Opt-in:
//   PERF=1 pnpm e2e --grep "cold start" --project "390x844@3" --workers=1
// Appends to reports/perf/<date>/cold-start.md (label from COLD_LABEL, e.g. «before ADR 023»). Headless Chromium on a
// laptop: compare rows of one machine with each other, never with a phone.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '../helpers/test.ts';

const RUNS = 7;
const day = new Date().toISOString().slice(0, 10);
const DIR = join('reports', 'perf', day);
const FILE = join(DIR, 'cold-start.md');
const LABEL = process.env['COLD_LABEL'] ?? 'run';

const SAVES = [
  ['fresh (no save)', null],
  ['v8 save', 'tests/fixtures/saves/v8.json'],
  ['v7 save (migrations)', 'tests/fixtures/saves/v7.json'],
] as const;

declare global {
  interface Window {
    __cold?: { root?: number; ready?: number };
  }
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? Number.NaN;
};

test.describe('ADR 023 cold start @perf', () => {
  test.skip(process.env['PERF'] !== '1', 'opt-in: PERF=1');
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');
  test.describe.configure({ mode: 'serial' });

  for (const [label, fixture] of SAVES) {
    test(`cold start: ${label}`, async ({ browser, baseURL }) => {
      test.setTimeout(RUNS * 60_000);
      const save = fixture === null ? null : readFileSync(fixture, 'utf8').trim();
      const roots: number[] = [];
      const readies: number[] = [];
      for (let i = 0; i < RUNS; i++) {
        const context = await browser.newContext({
          ...(baseURL === undefined ? {} : { baseURL }),
          viewport: { width: 390, height: 844 },
          deviceScaleFactor: 3,
        });
        const page = await context.newPage();
        await page.addInitScript((text) => {
          if (text !== null) localStorage.setItem('ck.save_a', text);
          const cold: { root?: number; ready?: number } = {};
          window.__cold = cold;
          new MutationObserver((_, obs) => {
            const root = document.getElementById('root');
            if (cold.root === undefined && root !== null && root.childElementCount > 0) cold.root = performance.now();
            // `body` is null until the parser reaches it (the observer starts at document start).
            if (cold.ready === undefined && (document.body as HTMLElement | null)?.dataset['ready'] === '1')
              cold.ready = performance.now();
            if (cold.root !== undefined && cold.ready !== undefined) obs.disconnect();
          }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-ready'] });
        }, save);
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
        await page.goto('/?seed=1&ui=1&still');
        await page.waitForFunction(() => window.__cold?.ready !== undefined, undefined, { timeout: 60_000 });
        const cold = await page.evaluate(() => window.__cold);
        roots.push(cold?.root ?? Number.NaN);
        readies.push(cold?.ready ?? Number.NaN);
        await context.close();
      }
      if (!existsSync(FILE)) {
        mkdirSync(DIR, { recursive: true });
        writeFileSync(
          FILE,
          `# Cold start (ADR 023) — ${day}\n\n390×844 @3, headless Chromium, CPU ×4, a new context per run (no cache), ` +
            `median of ${String(RUNS)} runs (ms from navigation).\n\n| Build | Boot | UI first render | data-ready |\n|---|---|---|---|\n`,
        );
      }
      appendFileSync(FILE, `| ${LABEL} | ${label} | ${median(roots).toFixed(0)} | ${median(readies).toFixed(0)} |\n`);
      expect(readies.every(Number.isFinite)).toBe(true);
    });
  }
});
