// Dev/test only (`__CK_DEBUG__`, lazy from `audio.ts`): `window.__CK_AUDIO__` — the offline render of the real music
// graph for `pnpm audio:render` (M7-05; AC 4–5) and the live state for the e2e specs. The render builds the same graph
// as the game — `createAudio` (buses, master fade-in, limiter) + `createMusic` (voices, reverb) — in an
// `OfflineAudioContext` (rules/audio.md: the one exception to the manager owning the live context), with every note
// buffer made up front and the notes placed where the scheduler would place them (song time + `SCHEDULER.leadMs`).
import { PLUCKED, RENDER, SCHEDULER } from './config.ts';
import type { AudioDebugHandle, LiveAudio, RenderRequest, RenderResult } from './debugTypes.ts';
import { measure } from './dsp/metrics.ts';
import { wav } from './dsp/wav.ts';
import { createAudio, type ContextLike } from './manager.ts';
import { moodOf } from './mood.ts';
import { createNoteCache } from './noteCache.ts';
import { loopSecOf, notesIn } from './scheduler.ts';
import type { Instrument } from './song.ts';
import { SONGS } from './songs/index.ts';
import { createMusic, pcmBuffer } from './voices.ts';

declare global {
  interface Window {
    __CK_AUDIO__?: AudioDebugHandle;
  }
}

const BUFFER_VOICES: ReadonlySet<Instrument> = new Set<Instrument>([
  ...(Object.keys(PLUCKED) as Instrument[]),
  'bubon',
]);
const MASK_SWEEP_MS = [0, 10, 20, 40, 60, 100] as const;

/** The offline context as the manager sees it: it never suspends or resumes (the render runs once, start to end). */
function managed(ctx: OfflineAudioContext): ContextLike<GainNode> {
  return {
    get currentTime() {
      return ctx.currentTime;
    },
    // The render plays as a running context would (the manager resumes a non-running one: nothing to resume here).
    state: 'running',
    destination: ctx.destination,
    createGain: () => ctx.createGain(),
    createDynamicsCompressor: () => ctx.createDynamicsCompressor(),
    suspend: () => Promise.resolve(),
    resume: () => Promise.resolve(),
  };
}

function base64(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(s);
}

async function render(r: RenderRequest): Promise<RenderResult> {
  if ((r.sfx?.length ?? 0) > 0 || r.ambience) throw new Error('render: SFX come in M7-10, ambience in M7-09');
  if (!(r.sec > 0)) throw new RangeError(`render: ${String(r.sec)} s`);
  const song = await SONGS[r.song]();
  const sr = RENDER.sampleRate;
  const ctx = new OfflineAudioContext({
    numberOfChannels: RENDER.channels,
    length: Math.round(r.sec * sr),
    sampleRate: sr,
  });
  // Full volume on both sliders; the manager's wait never fires (nothing suspends in a render).
  const audio = createAudio(managed(ctx), { music: 10, sfx: 10 }, () => new Promise<void>(() => undefined));
  // Every buffer and the reverb IR now: an idle slice runs at once with no budget limit.
  const idle = (slice: (budgetMs: number) => void): void => {
    slice(Number.POSITIVE_INFINITY);
  };
  const cache = createNoteCache({ wrap: pcmBuffer(ctx), idle });
  cache.prepare(song);
  const play = createMusic(ctx, audio.bus('music'), cache, {
    after: () => undefined,
    idle,
    mood: () => moodOf(song, r.variant),
  });
  const lead = SCHEDULER.leadMs / 1000;
  /** Where buffer voices start: their noise bursts are left out of the click gate (`measure`). */
  const onsets: number[] = [];
  for (const note of notesIn(song, 0, r.sec, r.variant)) {
    const buffered = BUFFER_VOICES.has(note.instrument);
    // The stem: the sustained voices alone, so the click gate sees every gain change unmasked.
    if (buffered && r.stem) continue;
    play(note, lead + note.t);
    if (buffered) onsets.push(lead + note.t);
  }
  const t0 = performance.now();
  const out = await ctx.startRendering();
  const renderMs = performance.now() - t0;
  const chans = Array.from({ length: out.numberOfChannels }, (_, i) => out.getChannelData(i));
  const loopSec = loopSecOf(song, r.variant);
  const seamSec = lead + loopSec;
  return {
    sampleRate: sr,
    channels: chans.length,
    sec: r.sec,
    loopSec,
    seamSec,
    metrics: measure(chans, sr, seamSec, onsets),
    // How the gate's value depends on the onset mask (how `CLICK.onsetMs` was chosen; report.md).
    maskSweep: MASK_SWEEP_MS.map((ms) => ({ ms, click: measure(chans, sr, seamSec, onsets, ms).click.max })),
    cacheBytes: cache.bytes(),
    renderMs,
    wav: base64(wav(chans, sr)),
  };
}

export function installAudioDebug(live: () => LiveAudio): void {
  window.__CK_AUDIO__ = { render, live };
}
