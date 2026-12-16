// M7-05 gate G1 (plan M7 AC 8, ADR 025): the audio thread's load and the frame rate with and without sound, CPU ×4.
// Opt-in, not in CI: `PERF=1 pnpm e2e --grep @audio-perf --workers=1` → reports/perf/<date>/audio.md.
// `renderCapacity` comes from the CDP WebAudio domain (`WebAudio.getRealtimeData`, sampled each second for 60 s; a
// fraction of the render quantum's time budget — DevTools shows it ×100 as %). The CPU throttle slows the page's main
// thread (the scheduler, the note-cache slices, the frames), not the audio render thread: renderCapacity is the audio
// thread's own load on this machine. fps: the world's overlay stats, sound off → on (the land's theme, note cache
// filled) → off again (both sliders 0: the context suspends). One test per theme (M7-07: the land on screen picks it —
// `--grep "@audio-perf.*Velykyi"` runs one). Headless Chromium renders with SwiftShader: compare the
// rows of one run, and confirm on the phone.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import type { AudioDebugHandle } from '../../../src/audio/debugTypes.ts';
import type { SongId } from '../../../src/audio/songs/index.ts';
import { expect, test } from '../helpers/test.ts';
import { gotoReady } from '../helpers/world.ts';

declare global {
  interface Window {
    __CK_AUDIO__?: AudioDebugHandle;
  }
}

const day = new Date().toISOString().slice(0, 10);
const DIR = join('reports', 'perf', day);

/** Each theme on its land's farm at 13:00 (land 2: just moved there); its report file. */
const THEMES: readonly { name: string; song: SongId; url: string; file: string }[] = [
  { name: 'Khortytsia', song: 'khortytsia', url: '', file: 'audio.md' },
  { name: 'Velykyi Luh', song: 'velykyi-luh', url: '&state=moved', file: 'audio-velykyi-luh.md' },
];
const SOUND_SEC = 60;
const QUIET_SEC = 15;
/** G1: the audio thread's MEAN load at most this (plan M7 AC 8); the max is reported, not gated (pending the owner). */
const MAX_RENDER_CAPACITY = 0.15;
/** The day → night crossfade window (M7-08): sample step, the longest wait for the switch, the samples after it. */
const SWITCH_SAMPLE_MS = 250;
const SWITCH_TIMEOUT_MS = 30_000;
const SWITCH_AFTER_MS = 5_000;

interface RealtimeData {
  readonly realtimeData: {
    readonly currentTime: number;
    readonly renderCapacity: number;
    readonly callbackIntervalMean: number;
    readonly callbackIntervalVariance: number;
  };
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

/** One overlay stats window per second (they publish once a second). */
async function frameStats(page: Page, seconds: number): Promise<{ fps: number[]; frameMs: number[] }> {
  const fps: number[] = [];
  const frameMs: number[] = [];
  for (let i = 0; i < seconds; i++) {
    // Deliberate wall-clock sampling in an opt-in perf spec (as perf.spec): a stats window is one real second.
    await page.waitForTimeout(1000);
    const s = await page.evaluate(() => ({
      fps: window.__CK__?.stats.fps ?? 0,
      ms: window.__CK__?.stats.frameMs ?? 0,
    }));
    fps.push(s.fps);
    frameMs.push(s.ms);
  }
  return { fps, frameMs };
}

test.describe('M7-05 audio CPU @audio-perf', () => {
  test.skip(process.env['PERF'] !== '1', 'opt-in: PERF=1');
  test.skip(({ viewport }) => viewport?.width !== 390, 'runs on the 390×844 project only');

  for (const theme of THEMES)
    test(`renderCapacity and fps with and without sound (${theme.name} theme, day, CPU ×4)`, async ({ page }) => {
      test.setTimeout(300_000);
      const cdp = await page.context().newCDPSession(page);
      const contexts: string[] = [];
      cdp.on('WebAudio.contextCreated', (e: { context: { contextId: string; contextType: string } }) => {
        if (e.context.contextType === 'realtime') contexts.push(e.context.contextId);
      });
      await cdp.send('WebAudio.enable');
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await gotoReady(page, `/?audio=on&time=13:00&seed=1&zone=farm&quality=med${theme.url}`);

      const before = await frameStats(page, QUIET_SEC);
      // The gesture: chunk, context, song, note cache, scheduler.
      const gesture = Date.now();
      await page.keyboard.press('Shift');
      await expect.poll(() => contexts.length, { timeout: 30_000 }).toBe(1);
      const contextId = contexts[0] ?? '';
      // Gesture → chunk, song and the opening's note buffers: the song starts then (M7-06 review). Poll step 50 ms.
      await expect
        .poll(() => page.evaluate(() => window.__CK_AUDIO__?.live().playing ?? false), {
          timeout: 60_000,
          intervals: [50],
        })
        .toBe(true);
      const startMs = Date.now() - gesture;
      // …and every other buffer, made meanwhile in order of first use.
      await expect
        .poll(() => page.evaluate(() => window.__CK_AUDIO__?.live().pending ?? -1), {
          timeout: 60_000,
          intervals: [50],
        })
        .toBe(0);
      const fillMs = Date.now() - gesture;
      const live = await page.evaluate(() => window.__CK_AUDIO__?.live());
      expect(live?.state).toBe('running');
      // The land on screen picked the theme.
      expect(live?.song).toBe(theme.song);

      const capacity: number[] = [];
      const interval: number[] = [];
      const fps: number[] = [];
      const frameMs: number[] = [];
      for (let i = 0; i < SOUND_SEC; i++) {
        const frames = await frameStats(page, 1);
        fps.push(...frames.fps);
        frameMs.push(...frames.frameMs);
        const r: RealtimeData = await cdp.send('WebAudio.getRealtimeData', { contextId });
        capacity.push(r.realtimeData.renderCapacity);
        interval.push(r.realtimeData.callbackIntervalMean);
      }

      // M7-08: a day → night crossfade (two playbacks for 1.5 s). The phase the music reads is pinned by `?time=`: set
      // it on <html> (the temporary DOM source) and sample the audio thread through the night hysteresis, the bar line
      // and the fade, until the old playback is released.
      await page.evaluate(() => {
        document.documentElement.dataset['phase'] = 'night';
      });
      const switchCapacity: number[] = [];
      const sample = async (): Promise<void> => {
        const r: RealtimeData = await cdp.send('WebAudio.getRealtimeData', { contextId });
        switchCapacity.push(r.realtimeData.renderCapacity);
        // Deliberate wall-clock sampling in an opt-in perf spec: the audio thread's load over real time.
        await page.waitForTimeout(SWITCH_SAMPLE_MS);
      };
      const switchStart = Date.now();
      while ((await page.evaluate(() => window.__CK_AUDIO__?.live().variant)) !== 'night') {
        if (Date.now() - switchStart > SWITCH_TIMEOUT_MS) throw new Error('no switch to the night variant');
        await sample();
      }
      for (let i = 0; i < SWITCH_AFTER_MS / SWITCH_SAMPLE_MS; i++) await sample();

      // Both sliders 0: the context fades and suspends (ADR 025), the page is as without sound.
      await page.evaluate(() => {
        window.__CK_GAME__?.prefs.set({ music: 0, sfx: 0 });
      });
      await expect.poll(() => page.evaluate(() => window.__CK_AUDIO__?.live().state)).toBe('suspended');
      const after = await frameStats(page, QUIET_SEC);

      const used = (xs: readonly number[]): number[] => xs.slice(2); // the first windows hold the switch
      mkdirSync(DIR, { recursive: true });
      writeFileSync(
        join(DIR, theme.file),
        `# M7-05 audio CPU (${theme.name}) — ${day}

390×844 @3, headless Chromium (SwiftShader), CPU ×4 throttle (main thread), farm 13:00, quality med; the ${theme.name}
theme (day) on the music bus at full slider, note cache filled (${String(Math.round((live?.bytes ?? 0) / 1024))} KB of
note buffers; gesture → music starts ${String(startMs)} ms (the opening's buffers made), → cache full ${String(fillMs)} ms). \`renderCapacity\`: CDP
\`WebAudio.getRealtimeData\` each second for ${String(SOUND_SEC)} s (a fraction; G1: mean ≤ ${String(MAX_RENDER_CAPACITY)}; max for
information).

| Measure | sound off (before) | sound on | sound off (sliders 0, suspended) |
|---|---|---|---|
| fps (mean) | ${mean(used(before.fps)).toFixed(1)} | ${mean(used(fps)).toFixed(1)} | ${mean(used(after.fps)).toFixed(1)} |
| CPU ms/frame (mean) | ${mean(used(before.frameMs)).toFixed(2)} | ${mean(used(frameMs)).toFixed(2)} | ${mean(used(after.frameMs)).toFixed(2)} |
| renderCapacity mean / max | — | ${mean(capacity).toFixed(4)} / ${Math.max(...capacity).toFixed(4)} | — |
| callback interval mean (ms) | — | ${(mean(interval) * 1000).toFixed(2)} | — |
| renderCapacity day → night (M7-08) mean / max | — | ${mean(switchCapacity).toFixed(4)} / ${Math.max(...switchCapacity).toFixed(4)} | — |

renderCapacity samples: ${capacity.map((c) => c.toFixed(3)).join(' ')}

Day → night (\`<html data-phase>\` set to night; ${String(SWITCH_SAMPLE_MS)} ms samples through the hysteresis, the bar line, the
1.5 s crossfade and the release): ${switchCapacity.map((c) => c.toFixed(3)).join(' ')}
`,
      );
      expect(Math.max(...capacity)).toBeGreaterThan(0);
      expect(mean(capacity)).toBeLessThanOrEqual(MAX_RENDER_CAPACITY);
    });
});
