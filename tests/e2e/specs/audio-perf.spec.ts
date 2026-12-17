// M7-05 gate G1 (plan M7 AC 8, ADR 025; M7-09: + the ambience, the busiest scene, main-thread ticks; M7-10: + a burst of
// SFX after it — taps, «Макс», refusals through the store, information only; M7-12: the gates are robust statistics —
// see below — and the report is the plan's table): the audio thread's load and the frame rate with and without sound.
// Opt-in, not in CI: `PERF=1 pnpm e2e --grep @audio-perf --workers=1` → reports/perf/<date>/audio.md (+ the other land's
// file, and `audio-worst.md`: the worst scene of M7-12).
//
// Gates (M7-12, the owner's decision — a single outlier of a laptop must not decide): the audio timer's tick at CPU ×1,
// p95 of each of 5 windows ≤ 4 ms (the max is information: on main a 5–30 ms stall inside the tick itself shows in about
// half of the runs, see the plan's M7-12 result); `renderCapacity` MEDIAN ≤ 0.15 (mean and max are information).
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
/** G1: the audio thread's MEDIAN load at most this (plan M7 AC 8, M7-12); the mean and max are reported, not gated. */
const MAX_RENDER_CAPACITY = 0.15;
/** The day → night crossfade window (M7-08): sample step, the longest wait for the switch, the samples after it. */
const SWITCH_SAMPLE_MS = 250;
const SWITCH_TIMEOUT_MS = 30_000;
const SWITCH_AFTER_MS = 5_000;
/** The night the switch pins (minutes), and the busiest ambience's camera (logical px) and length (M7-09). */
const NIGHT_MIN = 23 * 60 + 40;
const WORST_CAM_X = 1_090;
const WORST_SEC = 30;
/** The worst scene (M7-12): the camera on the Sich (as `tools/audio-render.ts`), its length and the raid's jump. */
const SICH_CAM_X = 1_500;
const WORST_BURST_SEC = 30;
const RAID_BACK_MS = 20 * 60_000;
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
/** M7-12: fps and frame CPU with the sound on and off interleaved (the machine's drift hits both alike). */
const INTERLEAVE_ROUNDS = 3;
const INTERLEAVE_SEC = 8;
const INTERLEAVE_SETTLE_SEC = 2;
/** The isolation lever (M7-10 review): `AUDIO_PERF_SFX=idle` loads with `?sfx=idle` (no SFX bank, no cue plays). */
const SFX_IDLE = process.env['AUDIO_PERF_SFX'] === 'idle';

declare global {
  interface Window {
    /** M7-12: moves the page's `Date.now` forward (an init script): a raid comes back without the wait. */
    __ckSkewMs?: (ms: number) => void;
  }
}

interface RealtimeData {
  readonly realtimeData: {
    readonly currentTime: number;
    readonly renderCapacity: number;
    readonly callbackIntervalMean: number;
    readonly callbackIntervalVariance: number;
  };
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const kb = (bytes: number | undefined): string => String(Math.round((bytes ?? 0) / 1024));
const median = (xs: readonly number[]): number => {
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
};
/** renderCapacity as «median / mean / max». */
const capRow = (xs: readonly number[]): string =>
  `${median(xs).toFixed(4)} / ${mean(xs).toFixed(4)} / ${Math.max(...xs).toFixed(4)}`;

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

      // M7-12: sound on and off interleaved (the sliders: 0/0 fades and suspends the context, ADR 025; back up → it
      // resumes), in the busiest scene — the machine's drift over the minutes hits both alike.
      const sliders = await page.evaluate(() => {
        const p = window.__CK_GAME__?.prefs.get();
        return { music: p?.music ?? 1, sfx: p?.sfx ?? 1 };
      });
      const on = { fps: [] as number[], frameMs: [] as number[] };
      const off = { fps: [] as number[], frameMs: [] as number[] };
      for (let round = 0; round < INTERLEAVE_ROUNDS; round++) {
        for (const [mix, into, state] of [
          [sliders, on, 'running'],
          [{ music: 0, sfx: 0 }, off, 'suspended'],
        ] as const) {
          await page.evaluate((m) => {
            window.__CK_GAME__?.prefs.set(m);
          }, mix);
          await expect.poll(() => page.evaluate(() => window.__CK_AUDIO__?.live().state)).toBe(state);
          await frameStats(page, INTERLEAVE_SETTLE_SEC);
          const w = await frameStats(page, INTERLEAVE_SEC);
          into.fps.push(...w.fps);
          into.frameMs.push(...w.frameMs);
        }
      }
      // The page is as without sound.
      const after = await frameStats(page, QUIET_SEC);

      const used = (xs: readonly number[]): number[] => xs.slice(2); // the first windows hold the switch
      mkdirSync(DIR, { recursive: true });
      writeFileSync(
        join(DIR, SFX_IDLE ? theme.file.replace('.md', '-sfx-idle.md') : theme.file),
        `# M7-05 audio CPU (${theme.name}) — ${day}

390×844 @3, headless Chromium (SwiftShader), CPU ×4 throttle (main thread), farm 13:00, quality med; the ${theme.name}
theme (day) on the music bus at full slider, note cache filled (${String(Math.round((live?.bytes ?? 0) / 1024))} KB of
note buffers; gesture → music starts ${String(startMs)} ms (the opening's buffers made), → cache full ${String(fillMs)} ms). \`renderCapacity\`: CDP
\`WebAudio.getRealtimeData\` each second for ${String(SOUND_SEC)} s (a fraction; G1: median ≤ ${String(MAX_RENDER_CAPACITY)}; mean and max for
information).

| Measure | sound off (before) | sound on | sound off (sliders 0, suspended) |
|---|---|---|---|
| fps (mean), sequential: before the gesture / steady day / after | ${mean(used(before.fps)).toFixed(1)} | ${mean(used(fps)).toFixed(1)} | ${mean(used(after.fps)).toFixed(1)} |
| CPU ms/frame (mean), sequential | ${mean(used(before.frameMs)).toFixed(2)} | ${mean(used(frameMs)).toFixed(2)} | ${mean(used(after.frameMs)).toFixed(2)} |
| fps (mean), interleaved ${String(INTERLEAVE_ROUNDS)} × ${String(INTERLEAVE_SEC)} s, busiest scene | — | ${mean(on.fps).toFixed(1)} | ${mean(off.fps).toFixed(1)} |
| CPU ms/frame (mean), interleaved, busiest scene | — | ${mean(on.frameMs).toFixed(2)} | ${mean(off.frameMs).toFixed(2)} |
| renderCapacity median / mean / max (G1: median ≤ ${String(MAX_RENDER_CAPACITY)}), steady day, ${String(SOUND_SEC)} s | — | ${capRow(capacity)} | — |
| renderCapacity day → night crossfade (M7-08), median / mean / max | — | ${capRow(switchCapacity)} | — |
| renderCapacity busiest ambience (night, rain, river + Sich; M7-09), median / mean / max (gated: median) | — | ${capRow(worst)} | — |
| renderCapacity SFX burst after the gated windows (information; CPU ×1, ${String(BURST_SEC)} s of ${String(BURST_TAPS)} taps + «Макс» per s) median / mean / max | — | ${capRow(burst)} | — |
| callback interval mean (ms) | — | ${(mean(interval) * 1000).toFixed(2)} | — |
| audio timer tick main-thread ms, CPU ×1, busiest scene (G1: p95 of each window ≤ ${String(MAX_SLICE_MS)}): p95 (worst window) / max / mean | — | ${freeTick.p95.toFixed(2)} / ${freeTick.max.toFixed(2)} / ${freeTick.mean.toFixed(3)} | — |
| the same, per ${String(UNTHROTTLED_SEC)}-s window: p95 / max | — | ${freeTicks.map((t) => `${t.p95.toFixed(2)} / ${t.max.toFixed(2)}`).join('; ')} | — |
| audio tick, ×4 wall incl. throttle pauses (information; start → cache full; day; busiest): mean / max | — | ${(startTick?.mean ?? 0).toFixed(3)} / ${(startTick?.max ?? 0).toFixed(2)}; ${(dayTick?.tickMs.mean ?? 0).toFixed(3)} / ${(dayTick?.tickMs.max ?? 0).toFixed(2)}; ${(worstTick?.tickMs.mean ?? 0).toFixed(3)} / ${(worstTick?.tickMs.max ?? 0).toFixed(2)} | — |
| generation (information; gate: unit slicer.test.ts): gesture → music ms / → note cache full ms (×4) | — | ${String(startMs)} / ${String(fillMs)} | — |
| generation: longest idle slice, ambience bank / SFX bank (ms, ×4 wall incl. throttle pauses) | — | ${(worstTick?.bankSliceMs ?? 0).toFixed(2)} / ${(burstLive?.sfx.sliceMs ?? 0).toFixed(2)}${SFX_IDLE ? ' (SFX idle: none made)' : ''} | — |
| buffer memory (KB): note cache / ambience / SFX bank / total | — | ${kb(burstLive?.bytes)} / ${kb(burstLive?.ambience.bytes)} / ${kb(burstLive?.sfx.bytes)} / ${kb((burstLive?.bytes ?? 0) + (burstLive?.ambience.bytes ?? 0) + (burstLive?.sfx.bytes ?? 0))} | — |
| ambience live chains / grains (max, busiest) | — | ${String(Math.max(...worstLive.map((l) => l.chains)))} / ${String(Math.max(...worstLive.map((l) => l.grains)))} | — |
| SFX burst: audio tick p95 / max ms; dispatch ms mean / max | — | ${(burstLive?.tickMs.p95 ?? 0).toFixed(2)} / ${(burstLive?.tickMs.max ?? 0).toFixed(2)}; ${mean(dispatchMs).toFixed(2)} / ${Math.max(...dispatchMs).toFixed(2)} | — |

renderCapacity samples: ${capacity.map((c) => c.toFixed(3)).join(' ')}

Day → night (the audio's scene pinned to ${String(NIGHT_MIN)} min; ${String(SWITCH_SAMPLE_MS)} ms samples through the hysteresis, the bar line, the
1.5 s crossfade and the release): ${switchCapacity.map((c) => c.toFixed(3)).join(' ')}
`,
      );
      expect(Math.max(...capacity)).toBeGreaterThan(0);
      expect(median(capacity)).toBeLessThanOrEqual(MAX_RENDER_CAPACITY);
      expect(median(worst)).toBeLessThanOrEqual(MAX_RENDER_CAPACITY);
      expect(worstTick?.scene?.weather).toBe('rain');
      expect(burstLive?.sfx.ready).toBe(!SFX_IDLE);
      // The main thread, unthrottled: the tick's p95 in every window within the slice budget (AC 8; the max is information).
      expect(freeTick.p95).toBeLessThanOrEqual(MAX_SLICE_MS);
    });

  // M7-12: the plan's worst scene — Sich, night, rain, the SFX burst, a raid coming back and «Макс» — at CPU ×1 (the audio
  // thread's load is the machine's own; ×1 keeps the page's work honest). The jump of the page's clock brings squad 2
  // back live (`RaidReturned` → `raid_return`), the claim opens squad 1's chest (`chest_open`, `glory_gain`).
  test('worst scene: Sich, night, rain, raid return and «Макс» (CPU ×1)', async ({ page }) => {
    test.setTimeout(240_000);
    await page.addInitScript(() => {
      const real = Date.now.bind(Date);
      let skew = 0;
      Date.now = () => real() + skew;
      window.__ckSkewMs = (ms) => {
        skew += ms;
      };
    });
    const cdp = await page.context().newCDPSession(page);
    const contexts: string[] = [];
    cdp.on('WebAudio.contextCreated', (e: { context: { contextId: string; contextType: string } }) => {
      if (e.context.contextType === 'realtime') contexts.push(e.context.contextId);
    });
    await cdp.send('WebAudio.enable');
    await gotoReady(page, '/?audio=on&time=13:00&seed=1&state=raids&quality=med');
    await page.keyboard.press('Shift');
    await expect.poll(() => contexts.length, { timeout: 30_000 }).toBe(1);
    const contextId = contexts[0] ?? '';
    await expect
      .poll(() => page.evaluate(() => window.__CK_AUDIO__?.live().pending ?? -1), { timeout: 60_000, intervals: [50] })
      .toBe(0);
    await page.evaluate(
      (pin) => {
        window.__CK_AUDIO__?.pin(pin);
      },
      { minutes: NIGHT_MIN, weather: 'rain' as const, camX: SICH_CAM_X },
    );
    const switchStart = Date.now();
    while ((await page.evaluate(() => window.__CK_AUDIO__?.live().variant)) !== 'night') {
      if (Date.now() - switchStart > SWITCH_TIMEOUT_MS) throw new Error('no switch to the night variant');
      await page.waitForTimeout(SWITCH_SAMPLE_MS);
    }
    // The night variant is in, the bank is made: settle, then the window.
    await frameStats(page, 5);
    const slotKinds = (): Promise<string[]> =>
      page.evaluate(() => {
        // The save JSON, read for the slots only (the page cannot import the core's type: a structural view).
        const text = window.__CK_GAME__?.state() ?? '{"raids":{"slots":[]}}';
        const saved = JSON.parse(text) as { raids: { slots: { kind: string }[] } };
        return saved.raids.slots.map((x) => x.kind);
      });
    const kindsBefore = await slotKinds();
    await page.evaluate(() => {
      window.__CK_AUDIO__?.resetTicks();
    });
    const capacity: number[] = [];
    const dispatchMs: number[] = [];
    for (let i = 0; i < WORST_BURST_SEC; i++) {
      dispatchMs.push(
        await page.evaluate(
          ({ taps, step, backMs }) => {
            const game = window.__CK_GAME__;
            const t0 = performance.now();
            for (let k = 0; k < taps; k++) game?.dispatch({ type: 'tap' });
            game?.dispatch({ type: 'buyBuilding', id: 'field', mode: 'max' });
            if (step === 5) game?.dispatch({ type: 'claimRaid', slot: 0 });
            if (step === 10) window.__ckSkewMs?.(backMs);
            return performance.now() - t0;
          },
          { taps: BURST_TAPS, step: i, backMs: RAID_BACK_MS },
        ),
      );
      await frameStats(page, 1);
      const r: RealtimeData = await cdp.send('WebAudio.getRealtimeData', { contextId });
      capacity.push(r.realtimeData.renderCapacity);
    }
    const kindsAfter = await slotKinds();
    const live = await page.evaluate(() => window.__CK_AUDIO__?.live());
    mkdirSync(DIR, { recursive: true });
    writeFileSync(
      join(DIR, 'audio-worst.md'),
      `# M7-12 worst scene — ${day}

Khortytsia, \`?state=raids\`, night + rain pinned in the audio, camera on the Sich (x ${String(SICH_CAM_X)}), CPU ×1, ${String(WORST_BURST_SEC)} s: each
second ${String(BURST_TAPS)} taps + «Макс»; at second 5 squad 1's chest is claimed, at second 10 the page's clock jumps ${String(RAID_BACK_MS / 60_000)} min
(squad 2 back). Raid slots before: ${kindsBefore.join(', ')}; after: ${kindsAfter.join(', ')}.

| Measure | value |
|---|---|
| renderCapacity median / mean / max (gate: median ≤ ${String(MAX_RENDER_CAPACITY)}) | ${capRow(capacity)} |
| audio tick ms: p95 / max (information) | ${(live?.tickMs.p95 ?? 0).toFixed(2)} / ${(live?.tickMs.max ?? 0).toFixed(2)} |
| dispatch ms: mean / max | ${mean(dispatchMs).toFixed(2)} / ${Math.max(...dispatchMs).toFixed(2)} |
| ambience chains / grains / KB | ${String(live?.ambience.chains ?? 0)} / ${String(live?.ambience.grains ?? 0)} / ${kb(live?.ambience.bytes)} |
| SFX bank KB | ${kb(live?.sfx.bytes)} |

renderCapacity samples: ${capacity.map((c) => c.toFixed(3)).join(' ')}
`,
    );
    expect(live?.scene?.weather).toBe('rain');
    expect(kindsBefore[1]).toBe('running');
    expect(kindsAfter[1]).toBe('returned');
    expect(median(capacity)).toBeLessThanOrEqual(MAX_RENDER_CAPACITY);
  });
});
