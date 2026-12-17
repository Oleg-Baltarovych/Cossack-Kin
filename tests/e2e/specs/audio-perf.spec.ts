// M7-05 gate G1 (plan M7 AC 8, ADR 025; M7-09: + the ambience, the busiest scene, main-thread ticks; M7-10: + a burst of
// SFX after it — taps, «Макс», refusals through the store, information only): the audio thread's load and the frame
// rate with and without sound, CPU ×4.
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
/** The night the switch pins (minutes), and the busiest ambience's camera (logical px) and length (M7-09). */
const NIGHT_MIN = 23 * 60 + 40;
const WORST_CAM_X = 1_090;
const WORST_SEC = 30;
/** AC 8: no main-thread audio work longer than this (ms; the timer's tick, the ambience bank's idle slices). */
const MAX_SLICE_MS = 4;
/** The unthrottled windows of the busiest scene (s each; M7-10 review: their p95 and max, several windows). */
const UNTHROTTLED_SEC = 15;
const UNTHROTTLED_WINDOWS = 5;
/**
 * M7-10: the burst phase after the gated windows (information, M7-12 reviews it): the player's actions dispatched each
 * second of the busiest scene at CPU ×1 (taps → `tap_coin`, «Макс» → `buy_max`/`ui_error`), for this many seconds. It
 * runs last: its store/React work and garbage stay out of the gated windows (as on main).
 */
const BURST_TAPS = 8;
const BURST_SEC = 20;
/** The isolation lever (M7-10 review): `AUDIO_PERF_SFX=idle` loads with `?sfx=idle` (no SFX bank, no cue plays). */
const SFX_IDLE = process.env['AUDIO_PERF_SFX'] === 'idle';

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
      await gotoReady(
        page,
        `/?audio=on&time=13:00&seed=1&zone=farm&quality=med${theme.url}${SFX_IDLE ? '&sfx=idle' : ''}`,
      );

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

      // The start's ticks (the first playback's and the ambience's nodes made), then a steady window.
      const startTick = await page.evaluate(() => window.__CK_AUDIO__?.live().tickMs);
      await page.evaluate(() => {
        window.__CK_AUDIO__?.resetTicks();
      });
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

      const dayTick = await page.evaluate(() => window.__CK_AUDIO__?.live());

      // M7-08: a day → night crossfade (two playbacks for 1.5 s). The time the sound reads is pinned by `?time=`: pin
      // the scene's minutes in the audio (M7-09, `__CK_AUDIO__.pin`) and sample the audio thread through the bar line
      // and the fade, until the old playback is released.
      await page.evaluate((minutes) => {
        window.__CK_AUDIO__?.pin({ minutes });
      }, NIGHT_MIN);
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

      // M7-09: the busiest ambience — night, rain, the camera on the suburb/Sich border (river, reeds, rain, frogs and
      // crickets, the Sich's murmur, clinks and the fire) under the night theme.
      await page.evaluate(
        (pin) => {
          window.__CK_AUDIO__?.pin(pin);
        },
        { minutes: NIGHT_MIN, weather: 'rain' as const, camX: WORST_CAM_X },
      );
      await page.evaluate(() => {
        window.__CK_AUDIO__?.resetTicks();
      });
      const worst: number[] = [];
      const worstLive: { chains: number; grains: number }[] = [];
      for (let i = 0; i < WORST_SEC; i++) {
        await frameStats(page, 1);
        const r: RealtimeData = await cdp.send('WebAudio.getRealtimeData', { contextId });
        worst.push(r.realtimeData.renderCapacity);
        const l = await page.evaluate(() => window.__CK_AUDIO__?.live().ambience);
        if (l) worstLive.push(l);
      }
      const worstTick = await page.evaluate(() => window.__CK_AUDIO__?.live());

      // The main thread without the throttle: CDP's CPU throttle pauses the renderer in slices, so a task's wall time
      // under it includes pauses (a 1-ms tick read up to 43 ms) — the ×4 maxima above are information; the jank gate
      // is the same busiest scene at rate 1. The bank's slices run once, at the start, under the throttle: their row is
      // information only — their gate is the unit test `slicer.test.ts` (a fake clock: per-sample cost + cold makers).
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      const freeTicks: { mean: number; max: number; p95: number }[] = [];
      for (let w = 0; w < UNTHROTTLED_WINDOWS; w++) {
        await page.evaluate(() => {
          window.__CK_AUDIO__?.resetTicks();
        });
        await frameStats(page, UNTHROTTLED_SEC);
        const t = await page.evaluate(() => window.__CK_AUDIO__?.live().tickMs);
        if (t) freeTicks.push(t);
      }
      const freeTick = {
        mean: mean(freeTicks.map((t) => t.mean)),
        max: Math.max(...freeTicks.map((t) => t.max)),
        p95: Math.max(...freeTicks.map((t) => t.p95)),
      };

      // M7-10: a burst of SFX through the store each second, as the player makes them (the pool holds ≤ 3 of a kind) —
      // the audio thread's load, the audio ticks and the dispatch's own main-thread ms (the store, the cues, React).
      await page.evaluate(() => {
        window.__CK_AUDIO__?.resetTicks();
      });
      const burst: number[] = [];
      const dispatchMs: number[] = [];
      for (let i = 0; i < BURST_SEC; i++) {
        dispatchMs.push(
          await page.evaluate((taps) => {
            const game = window.__CK_GAME__;
            const t0 = performance.now();
            for (let k = 0; k < taps; k++) game?.dispatch({ type: 'tap' });
            game?.dispatch({ type: 'buyBuilding', id: 'field', mode: 'max' });
            return performance.now() - t0;
          }, BURST_TAPS),
        );
        await frameStats(page, 1);
        const r: RealtimeData = await cdp.send('WebAudio.getRealtimeData', { contextId });
        burst.push(r.realtimeData.renderCapacity);
      }
      const burstLive = await page.evaluate(() => window.__CK_AUDIO__?.live());
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });

      // Both sliders 0: the context fades and suspends (ADR 025), the page is as without sound.
      await page.evaluate(() => {
        window.__CK_GAME__?.prefs.set({ music: 0, sfx: 0 });
      });
      await expect.poll(() => page.evaluate(() => window.__CK_AUDIO__?.live().state)).toBe('suspended');
      const after = await frameStats(page, QUIET_SEC);

      const used = (xs: readonly number[]): number[] => xs.slice(2); // the first windows hold the switch
      mkdirSync(DIR, { recursive: true });
      writeFileSync(
        join(DIR, SFX_IDLE ? theme.file.replace('.md', '-sfx-idle.md') : theme.file),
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

| renderCapacity busiest ambience (night, rain, river + Sich; M7-09) mean / max | — | ${mean(worst).toFixed(4)} / ${Math.max(...worst).toFixed(4)} | — |
| audio timer tick main-thread ms, mean / max (×4 wall incl. throttle pauses: start → cache full; day; busiest) | — | ${(startTick?.mean ?? 0).toFixed(3)} / ${(startTick?.max ?? 0).toFixed(2)}; ${(dayTick?.tickMs.mean ?? 0).toFixed(3)} / ${(dayTick?.tickMs.max ?? 0).toFixed(2)}; ${(worstTick?.tickMs.mean ?? 0).toFixed(3)} / ${(worstTick?.tickMs.max ?? 0).toFixed(2)} | — |
| audio timer tick main-thread ms, busiest, CPU ×1 (gate ≤ ${String(MAX_SLICE_MS)}): mean / max | — | ${freeTick.mean.toFixed(3)} / ${freeTick.max.toFixed(2)} | — |
| the same, per ${String(UNTHROTTLED_SEC)}-s window (M7-10 review): p95 / max | — | ${freeTicks.map((t) => `${t.p95.toFixed(2)} / ${t.max.toFixed(2)}`).join('; ')} | — |
| ambience bank's longest idle slice (ms, ×4 wall incl. throttle pauses; information — gate: unit slicer.test.ts) | — | ${(worstTick?.bankSliceMs ?? 0).toFixed(2)} | — |
| ambience live chains / grains (max, busiest) | — | ${String(Math.max(...worstLive.map((l) => l.chains)))} / ${String(Math.max(...worstLive.map((l) => l.grains)))} | — |
| SFX bank (M7-10${SFX_IDLE ? ', idle: none made' : ''}): KB / longest idle slice ms (×4 wall; gate: unit slicer.test.ts) | — | ${String(Math.round((burstLive?.sfx.bytes ?? 0) / 1024))} / ${(burstLive?.sfx.sliceMs ?? 0).toFixed(2)} | — |
| SFX burst after the gated windows (information; busiest scene, CPU ×1, ${String(BURST_SEC)} s of ${String(BURST_TAPS)} taps + «Макс» per s): renderCapacity mean / max; audio tick p95 / max ms; dispatch ms mean / max | — | ${mean(burst).toFixed(4)} / ${Math.max(...burst).toFixed(4)}; ${(burstLive?.tickMs.p95 ?? 0).toFixed(2)} / ${(burstLive?.tickMs.max ?? 0).toFixed(2)}; ${mean(dispatchMs).toFixed(2)} / ${Math.max(...dispatchMs).toFixed(2)} | — |

renderCapacity samples: ${capacity.map((c) => c.toFixed(3)).join(' ')}

Day → night (the audio's scene pinned to ${String(NIGHT_MIN)} min; ${String(SWITCH_SAMPLE_MS)} ms samples through the hysteresis, the bar line, the
1.5 s crossfade and the release): ${switchCapacity.map((c) => c.toFixed(3)).join(' ')}
`,
      );
      expect(Math.max(...capacity)).toBeGreaterThan(0);
      expect(mean(capacity)).toBeLessThanOrEqual(MAX_RENDER_CAPACITY);
      expect(mean(worst)).toBeLessThanOrEqual(MAX_RENDER_CAPACITY);
      expect(worstTick?.scene?.weather).toBe('rain');
      expect(burstLive?.sfx.ready).toBe(!SFX_IDLE);
      // The main thread, unthrottled: no audio tick over the slice budget (AC 8).
      expect(freeTick.max).toBeLessThanOrEqual(MAX_SLICE_MS);
    });
});
