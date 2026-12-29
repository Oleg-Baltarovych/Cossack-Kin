// Dev/test only (`__CK_DEBUG__`, lazy from `audio.ts`): `window.__CK_AUDIO__` — the offline render of the real music
// graph for `pnpm audio:render` (M7-05; AC 4–5) and the live state for the e2e specs. The render builds the same graph
// as the game — `createAudio` (buses, master fade-in, limiter) + `createRoom`/`createMusic` (reverb, voices) — in an
// `OfflineAudioContext` (rules/audio.md: the one exception to the manager owning the live context), with every note
// buffer made up front and the notes placed by the live director ticked on the render's own clock (M7-08: a theme or
// variant switch crossfades exactly as in the game), the ambience's live voices (M7-09) and the SFX player (M7-10) on
// the same clock.
import { PLUCKED, RENDER, SCHEDULER } from './config.ts';
import type { AudioDebugHandle, LiveAudio, RenderRequest, RenderResult } from './debugTypes.ts';
import { measure } from './dsp/metrics.ts';
import { wav } from './dsp/wav.ts';
import { createAudio, type ContextLike } from './manager.ts';
import { moodOf } from './mood.ts';
import { createDirector } from './director.ts';
import { ambienceMix, ambienceSilence } from './ambience.ts';
import { createAmbience } from './ambienceVoices.ts';
import { createNoteCache, type NoteCache } from './noteCache.ts';
import { loopSecOf } from './scheduler.ts';
import type { Instrument, Song } from './song.ts';
import { SONGS, type SongId } from './songs/index.ts';
import { createMusic, createRoom, pcmBuffer } from './voices.ts';
import { createSfx } from './sfxVoices.ts';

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
  const music = r.music !== false;
  if (!(r.sec > 0)) throw new RangeError(`render: ${String(r.sec)} s`);
  const first = await SONGS[r.song]();
  const songs = new Map<SongId, Song>([[r.song, first]]);
  if (r.to) songs.set(r.to.song, await SONGS[r.to.song]());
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
  const bus = audio.bus('music');
  const room = createRoom(ctx, bus, { idle });
  const caches = new Map<SongId, NoteCache<AudioBuffer>>();
  for (const [id, song] of songs) {
    const cache = createNoteCache({ wrap: pcmBuffer(ctx), idle });
    cache.prepare(song);
    caches.set(id, cache);
  }
  /** Where buffer voices start: their noise bursts are left out of the click gate (`measure`). */
  const onsets: number[] = [];
  // The live director on a clock the render moves itself, tick by tick: the notes go where the scheduler would put
  // them, and a switch crossfades on the bar line the game would choose.
  const clock = { currentTime: 0, state: 'running' };
  const from = { song: r.song, variant: r.variant };
  const director = createDirector({
    clock,
    active: () => true,
    want: () => (r.to && clock.currentTime >= r.to.atSec ? { song: r.to.song, variant: r.to.variant } : from),
    load: (id) => songs.get(id),
    ready: () => true,
    start: (song, id, variant, level) => {
      const cache = caches.get(id);
      if (!cache) throw new Error(`render: no cache for ${id}`);
      const music = createMusic(ctx, bus, room, cache, { after: () => undefined, mood: moodOf(song, variant), level });
      return {
        ...music,
        play: (note, when) => {
          const buffered = BUFFER_VOICES.has(note.instrument);
          // The stem: the sustained voices alone, so the click gate sees every gain change unmasked.
          if (buffered && r.stem) return;
          music.play(note, when);
          if (buffered) onsets.push(when);
        },
      };
    },
  });
  // The ambience (M7-09): the live voices on the render's clock, the scene's mix (or one layer of it) from the start.
  const amb = r.ambience
    ? createAmbience(ctx, audio.bus('ambience'), {
        clock,
        idle,
        grains: !r.stem,
        onGrain: (when) => onsets.push(when),
      })
    : null;
  if (r.ambience && amb) {
    const { scene, layer } = r.ambience;
    const mix = ambienceMix(scene);
    const gains = layer ? { ...ambienceSilence(), [layer]: mix[layer] } : mix;
    if (layer && !(mix[layer] > 0)) throw new Error(`render: ${layer} is silent in this scene`);
    amb.set(gains, scene);
  }
  // The SFX (M7-10): each fired by the tick before its time, as the live page places a cue ahead of the clock.
  const sfx = createSfx(ctx, audio.bus('sfx'), { idle });
  const cues = [...(r.sfx ?? [])].sort((a, b) => a.at - b.at);
  const most = { chains: 0, grains: 0 };
  const step = SCHEDULER.intervalMs / 1000;
  for (let k = 0; k * step < r.sec; k++) {
    clock.currentTime = k * step;
    while (cues[0] && cues[0].at < clock.currentTime + step) {
      const c = cues.shift();
      if (c && !sfx.play(c.id, { when: c.at, pan: c.pan ?? 0, gain: c.gain ?? 1, rate: c.rate ?? 1 }))
        throw new Error(`render: no ${c.id} buffer`);
    }
    if (music) director.tick();
    if (amb) {
      amb.tick();
      const l = amb.live();
      most.chains = Math.max(most.chains, l.chains);
      most.grains = Math.max(most.grains, l.grains);
    }
  }
  const t0 = performance.now();
  const out = await ctx.startRendering();
  const renderMs = performance.now() - t0;
  const chans = Array.from({ length: out.numberOfChannels }, (_, i) => out.getChannelData(i));
  const loopSec = music ? loopSecOf(first, r.variant) : 0;
  const fade = director.state().crossfade;
  // No music: no seam — the window looks at the middle of the render.
  const seamSec = fade ? fade.at : music ? SCHEDULER.leadMs / 1000 + loopSec : r.sec / 2;
  return {
    sampleRate: sr,
    channels: chans.length,
    sec: r.sec,
    loopSec,
    seamSec,
    crossfade: fade ? { at: fade.at, end: fade.end } : null,
    metrics: measure(chans, sr, seamSec, onsets),
    // How the gate's value depends on the onset mask (how `CLICK.onsetMs` was chosen; report.md).
    maskSweep: MASK_SWEEP_MS.map((ms) => ({ ms, click: measure(chans, sr, seamSec, onsets, ms).click.max })),
    ambienceLive: amb ? most : null,
    cacheBytes: [...caches.values()].reduce((sum, c) => sum + c.bytes(), 0),
    renderMs,
    wav: base64(wav(chans, sr)),
  };
}

export function installAudioDebug(
  live: () => LiveAudio,
  pin: AudioDebugHandle['pin'],
  resetTicks: AudioDebugHandle['resetTicks'],
): void {
  window.__CK_AUDIO__ = { render, live, pin, resetTicks };
}
