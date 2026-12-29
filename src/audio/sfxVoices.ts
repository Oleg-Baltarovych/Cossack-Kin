// The SFX player (M7-10, SPEC §7.3, AC 3–4): the sounds (`dsp/sfx.ts`) made once in idle slices
// (`slicer.ts`) at the context's rate, played as buffers on the `sfx` bus. Each play has its own level gain and pan;
// a varied sound's pitch moves by a seeded detune (`cues.ts` `detuneOf`); at most `SFX.maxSame` identical voices sound
// at once — a newcomer past them fades the oldest out (a ramp of `SFX.stealMs` from where it is, then its source stops).
// `.value` is written only on a new node before it sounds. Serves the live page (`audio.ts`) and the offline render
// (`debug.ts`) alike.
import { MIX, SFX, SFX_IDS, SFX_LEVEL, type SfxId } from './config.ts';
import { createPool, detuneOf } from './cues.ts';
import { sfxJob, type SfxJob } from './dsp/sfx.ts';
import { createGlider } from './glide.ts';
import { idleSlice } from './noteCache.ts';
import { createSlicer } from './slicer.ts';

export interface SfxOptions {
  /** Runs a slice of the bank's making when the page is idle; the offline render runs it at once. */
  readonly idle?: (slice: (budgetMs: number) => void) => void;
  /** Main-thread clock (ms). Default `performance.now`. */
  readonly now?: () => number;
}

export interface PlayOptions {
  /** Audio time to start (s). */
  readonly when: number;
  /** −1…1. Default 0. */
  readonly pan?: number;
  /** × the sound's level (the knock's distance). Default 1. */
  readonly gain?: number;
  /** × the playback rate (a far thunder is deeper). Default 1. */
  readonly rate?: number;
}

export interface Sfx {
  /** Plays `id` (false: its buffer is not made yet — nothing plays, nothing is queued). */
  readonly play: (id: SfxId, o: PlayOptions) => boolean;
  /** Every sound is made. */
  readonly ready: () => boolean;
  /** The bank's bytes and the longest idle slice it took (ms). */
  readonly bytes: () => number;
  readonly longestSliceMs: () => number;
}

interface Voice {
  readonly src: AudioBufferSourceNode;
  readonly level: GainNode;
}

export function createSfx(ctx: BaseAudioContext, out: AudioNode, o: SfxOptions = {}): Sfx {
  const sr = ctx.sampleRate;
  // A voice gives way at a time ahead of the clock (the newcomer's start): its fade anchors there.
  let at = 0;
  const { preset, glide } = createGlider(() => at);
  const pool = createPool<Voice>();
  const bank = new Map<SfxId, AudioBuffer>();
  const queue = [...SFX_IDS];
  let job: SfxJob | null = null;
  let bytes = 0;
  const slicer = createSlicer(
    {
      next: () => queue[0] ?? null,
      run: () => {
        const id = queue[0];
        if (id === undefined) return;
        job ??= sfxJob(id, sr);
        if (!job.run()) return;
        const pcm = job.out();
        const b = ctx.createBuffer(1, pcm.length, sr);
        b.getChannelData(0).set(pcm);
        bank.set(id, b);
        bytes += pcm.length * 4;
        queue.shift();
        job = null;
      },
    },
    o.now ?? (() => performance.now()),
  );
  const slice = (budgetMs: number): void => {
    if (!slicer.slice(budgetMs)) (o.idle ?? idleSlice)(slice);
  };
  (o.idle ?? idleSlice)(slice);

  let plays = 0;
  const giveWay = (v: Voice, t: number): void => {
    at = t;
    glide(v.level.gain, 0, Math.max(SFX.stealMs, MIX.minRampMs));
    v.src.stop(t + (Math.max(SFX.stealMs, MIX.minRampMs) + SFX.stopMarginMs) / 1000);
  };

  return {
    play: (id, p) => {
      const buffer = bank.get(id);
      if (!buffer) return false;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const rate = detuneOf(id, plays++) * (p.rate ?? 1);
      src.playbackRate.value = rate;
      const level = ctx.createGain();
      preset(level.gain, SFX_LEVEL[id] * (p.gain ?? 1));
      const pan = ctx.createStereoPanner();
      pan.pan.value = p.pan ?? 0;
      src.connect(level);
      level.connect(pan);
      pan.connect(out);
      src.addEventListener('ended', () => {
        src.disconnect();
        level.disconnect();
        pan.disconnect();
      });
      src.start(p.when);
      for (const v of pool.admit(id, p.when, p.when + buffer.duration / rate, { src, level })) giveWay(v, p.when);
      return true;
    },
    ready: () => queue.length === 0,
    bytes: () => bytes,
    longestSliceMs: slicer.longest,
  };
}
