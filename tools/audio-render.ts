// `pnpm audio:render [--check] [--build]` (plan M7-05, AC 4–5): renders each theme through the real audio graph in
// Chromium's `OfflineAudioContext` and measures it. Serves the `--mode test` build in `dist-test/` (`--build` makes it
// first; a build older than `src/audio/` is refused — it would render stale music) on its own port, opens it with
// `?audio=on`, gives a key press (the gesture that loads the `audio` chunk and its debug hook), and calls
// `__CK_AUDIO__.render`. Writes `reports/audio/<date>/<song>-<variant>.wav` (16-bit, for the owner's ears) and
// `report.md`: peak and RMS dBFS, DC, the worst click over the render and on the loop seam (`CLICK`). `--check` fails on
// peak > `LEVELS.maxPeakDbfs`, DC > `LEVELS.maxDc`, or a click above `CLICK.maxStep` (whole render and seam).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { CLICK, LEVELS, RENDER } from '../src/audio/config.ts';
import type { AudioDebugHandle, RenderRequest, RenderResult } from '../src/audio/debugTypes.ts';
import { loopSecOf } from '../src/audio/scheduler.ts';
import { KHORTYTSIA } from '../src/audio/songs/khortytsia.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'dist-test');
const PORT = 4318;
const BASE = `http://127.0.0.1:${String(PORT)}`;
/** As playwright.config.ts: the page needs WebGL to reach `data-ready`. */
const WEBGL_ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
/** What each render must cover: AC 5's 60 s, and one loop seam plus a tail after it. */
const MIN_SEC = 60;
const AFTER_SEAM_SEC = 8;

const render = (song: RenderRequest['song'], variant: RenderRequest['variant'], loopSec: number): RenderRequest => ({
  song,
  variant,
  sec: Math.ceil(Math.max(MIN_SEC, loopSec + AFTER_SEAM_SEC)),
});

const RENDERS: readonly RenderRequest[] = [render('khortytsia', 'day', loopSecOf(KHORTYTSIA, 'day'))];

const args = new Set(process.argv.slice(2));
const check = args.has('--check');

function newest(dir: string): number {
  let t = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    t = Math.max(t, e.isDirectory() ? newest(p) : statSync(p).mtimeMs);
  }
  return t;
}

function node(script: string, scriptArgs: readonly string[]): void {
  const r = spawnSync(process.execPath, [join(ROOT, script), ...scriptArgs], { cwd: ROOT, stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`${script} failed (${String(r.status)})`);
}

const VITE = join('node_modules', 'vite', 'bin', 'vite.js');

if (args.has('--build')) {
  node('tools/build-sprites.ts', []);
  node('tools/build-luts.ts', []);
  node(VITE, ['build', '--mode', 'test', '--outDir', 'dist-test', '--emptyOutDir']);
}
const index = join(OUT_DIR, 'index.html');
if (!existsSync(index))
  throw new Error('no dist-test/: run with --build (or `vite build --mode test --outDir dist-test`)');
if (newest(join(ROOT, 'src', 'audio')) > statSync(index).mtimeMs)
  throw new Error('dist-test/ is older than src/audio/: run with --build');

async function waitFor(url: string, ms: number): Promise<void> {
  const end = Date.now() + ms;
  for (;;) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not up yet
    }
    if (Date.now() > end) throw new Error(`${url} did not answer in ${String(ms)} ms`);
    await new Promise((done) => setTimeout(done, 250));
  }
}

/** The mask lengths of the sweep (as `debug.ts` measures them; the header only). */
const MASK_HEADER = '0 | 10 | 20 | 40 | 60 | 100';
const MASK_RULE = '---|'.repeat(6);

const fmt = (x: number, digits = 2): string => (Number.isFinite(x) ? x.toFixed(digits) : String(x));

async function main(): Promise<number> {
  let server: ChildProcess | null = null;
  const browser = await chromium.launch({ args: WEBGL_ARGS });
  try {
    server = spawn(
      process.execPath,
      [VITE, 'preview', '--outDir', 'dist-test', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
      { cwd: ROOT, stdio: 'ignore' },
    );
    await waitFor(BASE, 30_000);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/?audio=on&seed=1&freeze&ui=0`);
    // A function, not a string: the build's CSP has no 'unsafe-eval'. (No DOM types in tools/: read it structurally.)
    await page.waitForFunction(
      () =>
        (globalThis as { document?: { body: { dataset: Partial<Record<string, string>> } } }).document?.body.dataset[
          'ready'
        ] === '1',
      undefined,
      { timeout: 60_000 },
    );
    // The gesture that loads the audio chunk (and, in a test build, its debug hook).
    await page.keyboard.press('Shift');
    await page.waitForFunction(() => '__CK_AUDIO__' in globalThis, undefined, { timeout: 30_000 });

    const day = new Date().toISOString().slice(0, 10);
    const dir = join(ROOT, 'reports', 'audio', day);
    mkdirSync(dir, { recursive: true });
    const rows: string[] = [];
    const sweeps: string[] = [];
    const problems: string[] = [];
    for (const req of RENDERS) {
      const res = await page.evaluate(async (r: RenderRequest): Promise<RenderResult> => {
        const hook = (globalThis as { __CK_AUDIO__?: AudioDebugHandle }).__CK_AUDIO__;
        if (!hook) throw new Error('no __CK_AUDIO__');
        return hook.render(r);
      }, req);
      const name = `${req.song}-${req.variant}`;
      const bytes = Buffer.from(res.wav, 'base64');
      writeFileSync(join(dir, `${name}.wav`), bytes);
      const m = res.metrics;
      rows.push(
        `| ${name} | ${fmt(res.sec, 1)} | ${fmt(res.loopSec, 2)} | ${fmt(m.peakDbfs)} | ${fmt(m.rmsDbfs)} | ${m.dc.toExponential(2)} | ${m.click.max.toExponential(2)} @ ${fmt(m.click.atSec, 3)} s | ${m.seam.max.toExponential(2)} @ ${fmt(m.seam.atSec, 3)} s | ${m.raw.max.toExponential(2)} @ ${fmt(m.raw.atSec, 3)} s | ${String(Math.round(res.cacheBytes / 1024))} | ${String(Math.round(res.renderMs))} | \`${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}\` |`,
      );
      sweeps.push(`| ${name} | ${res.maskSweep.map((w) => w.click.toExponential(2)).join(' | ')} |`);
      if (m.peakDbfs > LEVELS.maxPeakDbfs)
        problems.push(`${name}: peak ${fmt(m.peakDbfs)} dBFS > ${String(LEVELS.maxPeakDbfs)}`);
      if (m.dc > LEVELS.maxDc) problems.push(`${name}: DC ${m.dc.toExponential(2)} > ${String(LEVELS.maxDc)}`);
      if (m.click.max > CLICK.maxStep)
        problems.push(
          `${name}: click ${m.click.max.toExponential(2)} at ${fmt(m.click.atSec, 3)} s > ${String(CLICK.maxStep)}`,
        );
      if (m.seam.max > CLICK.maxStep)
        problems.push(`${name}: seam click ${m.seam.max.toExponential(2)} > ${String(CLICK.maxStep)}`);
    }
    problems.push(...errors.map((e) => `page error: ${e}`));
    writeFileSync(
      join(dir, 'report.md'),
      `# Audio render — ${day}

\`pnpm audio:render\`: the real music graph (manager buses + master fade-in 3 s + limiter, voices, reverb) in
Chromium's \`OfflineAudioContext\`, ${String(RENDER.sampleRate / 1000)} kHz, ${String(RENDER.channels)} channels, from the \`dist-test/\` build. Gates (AC 4–5):
peak ≤ ${String(LEVELS.maxPeakDbfs)} dBFS, DC ≤ ${String(LEVELS.maxDc)}, click (max |Δ| after a 4th-order ${String(CLICK.hpHz)} Hz high-pass)
≤ ${String(CLICK.maxStep)} over the render and within ±${String(CLICK.seamMs)} ms of the loop seam.

| Render | s | loop s | peak dBFS | RMS dBFS | DC | click (gate) | seam click | click incl. onsets | cache KB | render ms | WAV sha256 |
|---|---|---|---|---|---|---|---|---|---|---|---|
${rows.join('\n')}

The gate leaves out the first ${String(CLICK.onsetMs)} ms after each pluck/bubon onset (its noise burst is the sound, as
steep as a click). The gate's value with other masks (ms):

| Render | ${MASK_HEADER} |
|---|${MASK_RULE}
${sweeps.join('\n')}

${problems.length > 0 ? `**Problems:**\n${problems.map((p) => `- ${p}`).join('\n')}` : 'No problems.'}
`,
    );
    console.log(rows.join('\n'));
    console.log(`→ ${join('reports', 'audio', day)}`);
    for (const p of problems) console.error(p);
    return check && problems.length > 0 ? 1 : 0;
  } finally {
    await browser.close();
    server?.kill();
  }
}

process.exitCode = await main();
