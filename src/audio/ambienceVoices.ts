// The ambience's voices (M7-09, SPEC §7.2, AC 2/4/8): seven layers on the ambience bus, each a persistent level gain
// that glides to the scene's mix (`ambience.ts` `ambienceMix`). Cheap by construction:
// - ONE seeded white-noise buffer, made in idle slices, shared by every noise chain (each plays it at its own offset
//   and rate): water (bandpass swept by a slow LFO, a swell), reeds (highpass → lowpass, seeded gusts by the wind), rain
//   (a hiss), the Sich's murmur under the hubbub. A chain runs only while its layer is audible: it starts on a fade
//   from 0 and stops after a fade to 0 — at most one live and one fading chain per layer.
// - Grains — short seeded PCM buffers (`dsp/grains.ts`: bird phrases, frogs, crickets, clinks, crackles) — placed on the
//   audio clock ahead of time like the music's notes, at seeded intervals (birds denser at the dawn chorus), with a
//   bound on live grains per layer and over all: a grain past the bound is skipped, never queued.
// Every level change is a ramp of at least `MIX.minRampMs` from where the level is (the glider); `.value` is written only
// on a new node before it sounds. Serves the live page (`audio.ts`) and the offline render (`debug.ts`) alike.
import { AMBIENCE, AMBIENCE_VOICE, NOTE_CACHE, SCHEDULER } from './config.ts';
import type { LayerGains, Layer } from './ambience.ts';
import { LAYERS } from './ambience.ts';
import { grainJob, type GrainJob, type GrainKind } from './dsp/grains.ts';
import { createGlider } from './glide.ts';
import { hashUnit } from '../core/rng.ts';
import { idleSlice } from './noteCache.ts';
import { minutesTo } from './theme.ts';
import type { SoundSky } from '../render/scene.ts';

type GrainLayer = 'birds' | 'night' | 'hubbub' | 'fire';
type ChainLayer = 'water' | 'reeds' | 'rain' | 'hubbub';

const GRAIN_LAYERS: readonly GrainLayer[] = ['birds', 'night', 'hubbub', 'fire'];
const CHAIN_LAYERS: readonly ChainLayer[] = ['water', 'reeds', 'rain', 'hubbub'];
const KINDS: readonly GrainKind[] = ['bird', 'frog', 'cricket', 'clink', 'crackle'];

export interface AmbienceOptions {
  /** The clock grains and gusts are placed on (the offline render moves its own). Default: the context. */
  readonly clock?: { readonly currentTime: number };
  readonly seed?: number;
  /** Runs a slice of the bank's making when the page is idle; the offline render runs it at once. */
  readonly idle?: (slice: (budgetMs: number) => void) => void;
  /** Main-thread clock (ms). Default `performance.now`. */
  readonly now?: () => number;
  /** Each grain's start (the render's click gate leaves out a grain's first `CLICK.onsetMs`: it is the sound). */
  readonly onGrain?: (when: number) => void;
  /** Live grains at most over all layers. Default `AMBIENCE.maxGrainsAll` (the tests tighten it to see it hold). */
  readonly maxGrains?: number;
  /** False: no grains at all (the render's stem: the noise chains alone, nothing masked). Default true. */
  readonly grains?: boolean;
}

/** What the voices read of the scene besides the gains: the wind (gusts), the time of day (the dawn chorus). */
export interface AmbienceDrive {
  readonly wind: number;
  readonly minutes: number;
  readonly sky: SoundSky;
}

export interface Ambience {
  /** The scene's mix: each layer glides to its gain (all 0: silence, chains stop, no grains). */
  readonly set: (gains: LayerGains, drive: AmbienceDrive) => void;
  /** One timer tick: grains ahead of the clock, the reeds' gusts. */
  readonly tick: () => void;
  /** The noise and grain buffers are made. */
  readonly ready: () => boolean;
  /** Live noise chains and grains now (the CPU bound's test) and the buffers' bytes. */
  readonly live: () => { readonly chains: number; readonly grains: number; readonly bytes: number };
  /** The longest idle slice the bank took so far (ms). */
  readonly longestSliceMs: () => number;
}

interface Chain {
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly fade: GainNode;
  readonly gust: GainNode | null;
  /** Audio time it is silent and stopped by; null while it plays. */
  end: number | null;
}

const SALT: Readonly<Record<GrainLayer | 'gust', number>> = {
  birds: 0x62697264,
  night: 0x6e696768,
  hubbub: 0x68756262,
  fire: 0x66697265,
  gust: 0x67757374,
};

export function createAmbience(ctx: BaseAudioContext, out: AudioNode, o: AmbienceOptions = {}): Ambience {
  const clock = o.clock ?? ctx;
  const seed = o.seed ?? AMBIENCE_VOICE.seed;
  const now = o.now ?? (() => performance.now());
  const { preset, glide } = createGlider(() => clock.currentTime);
  const sr = ctx.sampleRate;

  // Layer levels: persistent, silent until the first mix.
  const level = new Map<Layer, GainNode>();
  const target = new Map<Layer, number>();
  for (const l of LAYERS) {
    const g = ctx.createGain();
    preset(g.gain, 0);
    g.connect(out);
    level.set(l, g);
    target.set(l, 0);
  }
  const levelOf = (l: Layer): GainNode => {
    const g = level.get(l);
    if (!g) throw new Error(`ambience: no layer ${l}`);
    return g;
  };

  // The bank: the shared noise, then every grain variant — made in idle slices (each piece ≪ NOTE_CACHE.sliceMs).
  const noiseLen = Math.round(AMBIENCE_VOICE.noiseSec * sr);
  // Filled in place piece by piece (no 4-s copy at the end); played only once full.
  const noiseBuffer = ctx.createBuffer(1, noiseLen, sr);
  const noisePcm = noiseBuffer.getChannelData(0);
  let noiseAt = 0;
  let noise: AudioBuffer | null = null;
  const grains = new Map<GrainKind, AudioBuffer[]>();
  const grainJobs: { kind: GrainKind; v: number; work: GrainJob | null }[] = KINDS.flatMap((kind) =>
    Array.from({ length: AMBIENCE_VOICE.variants }, (_, v) => ({ kind, v, work: null })),
  );
  let bytes = noiseLen * 4;
  const wrap = (pcm: Float32Array): AudioBuffer => {
    const b = ctx.createBuffer(1, pcm.length, sr);
    b.getChannelData(0).set(pcm);
    return b;
  };
  const piece = (): boolean => {
    if (noiseAt < noiseLen) {
      const end = Math.min(noiseLen, noiseAt + AMBIENCE_VOICE.pieceSamples);
      for (let i = noiseAt; i < end; i++) noisePcm[i] = hashUnit(AMBIENCE_VOICE.noiseSeed, i) * 2 - 1;
      noiseAt = end;
      if (noiseAt === noiseLen) noise = noiseBuffer;
      return false;
    }
    const job = grainJobs[0];
    if (!job) return true;
    job.work ??= grainJob(job.kind, sr, seed, job.v);
    if (!job.work.run()) return false;
    grainJobs.shift();
    const pcm = job.work.out();
    bytes += pcm.length * 4;
    const list = grains.get(job.kind) ?? [];
    list.push(wrap(pcm));
    grains.set(job.kind, list);
    return grainJobs.length === 0;
  };
  let made = false;
  let longest = 0;
  /** The next piece's cost estimate (ms): the dearest recent one, decaying (as the note cache's). */
  let estimate = 0;
  const slice = (budgetMs: number): void => {
    const start = now();
    // At least one piece per slice (progress), then only while the next one fits the budget.
    do {
      const t = now();
      made = piece();
      estimate = Math.max(now() - t, estimate * NOTE_CACHE.costDecay);
    } while (!made && now() - start + estimate <= budgetMs);
    longest = Math.max(longest, now() - start);
    if (!made) (o.idle ?? idleSlice)(slice);
  };
  (o.idle ?? idleSlice)(slice);

  // Noise chains.
  const chains = new Map<ChainLayer, Chain[]>(CHAIN_LAYERS.map((l) => [l, []]));
  const source = (rate: number, offset: number): AudioBufferSourceNode => {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.playbackRate.value = rate;
    s.start(clock.currentTime, offset % AMBIENCE_VOICE.noiseSec);
    return s;
  };
  const filter = (type: BiquadFilterType, hz: number, q?: number): BiquadFilterNode => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    if (q !== undefined) f.Q.value = q;
    return f;
  };
  /**
   * Two lowpasses in series (24 dB/oct) for the bright noise chains (reeds, rain): one leaves enough hiss above
   * `CLICK.hpHz` to read as clicks in the render's gate (measured: 0.011–0.018 > 0.01); two put it ≈ 17 dB lower.
   */
  const lowpass4 = (hz: number): { in: BiquadFilterNode; out: BiquadFilterNode } => {
    const a = filter('lowpass', hz);
    const b = filter('lowpass', hz);
    a.connect(b);
    return { in: a, out: b };
  };
  /** An LFO onto `param` (± depth around its value): a slow move of a filter or a level, never a step. */
  const lfo = (hz: number, depth: number, param: AudioParam): OscillatorNode => {
    const osc = ctx.createOscillator();
    osc.frequency.value = hz;
    const d = ctx.createGain();
    d.gain.value = depth;
    osc.connect(d);
    d.connect(param);
    osc.start(clock.currentTime);
    return osc;
  };
  let chainSerial = 0;
  const startChain = (l: ChainLayer): Chain => {
    const fade = ctx.createGain();
    preset(fade.gain, 0);
    fade.connect(levelOf(l));
    const offset = hashUnit(seed, 0x6f6666 + chainSerial++) * AMBIENCE_VOICE.noiseSec;
    const sources: AudioScheduledSourceNode[] = [];
    let gust: GainNode | null = null;
    const v = AMBIENCE_VOICE;
    if (l === 'water') {
      const s = source(v.water.rate, offset);
      const band = filter('bandpass', v.water.hz, v.water.q);
      const low = filter('lowpass', v.water.lowpassHz);
      const swell = ctx.createGain();
      swell.gain.value = 1 - v.water.swell;
      s.connect(band);
      band.connect(low);
      low.connect(swell);
      swell.connect(fade);
      sources.push(
        s,
        lfo(v.water.sweepHz, v.water.sweepDepthHz, band.frequency),
        lfo(v.water.swellHz, v.water.swell, swell.gain),
      );
    } else if (l === 'reeds') {
      const s = source(v.reeds.rate, offset);
      const high = filter('highpass', v.reeds.highpassHz);
      const low = lowpass4(v.reeds.lowpassHz);
      gust = ctx.createGain();
      preset(gust.gain, 1);
      s.connect(high);
      high.connect(low.in);
      low.out.connect(gust);
      gust.connect(fade);
      sources.push(s);
    } else if (l === 'rain') {
      const s = source(v.rain.rate, offset);
      const high = filter('highpass', v.rain.highpassHz);
      const low = lowpass4(v.rain.lowpassHz);
      s.connect(high);
      high.connect(low.in);
      low.out.connect(fade);
      sources.push(s);
    } else {
      const s = source(v.murmur.rate, offset);
      const band = filter('bandpass', v.murmur.hz, v.murmur.q);
      const low = filter('lowpass', v.murmur.lowpassHz);
      const swell = ctx.createGain();
      swell.gain.value = v.murmur.level * (1 - v.murmur.swell);
      s.connect(band);
      band.connect(low);
      low.connect(swell);
      swell.connect(fade);
      sources.push(s, lfo(v.murmur.swellHz, v.murmur.level * v.murmur.swell, swell.gain));
    }
    sources[0]?.addEventListener('ended', () => {
      fade.disconnect();
    });
    glide(fade.gain, 1, AMBIENCE_VOICE.chainFadeMs);
    return { sources, fade, gust, end: null };
  };
  const stopChain = (c: Chain): void => {
    glide(c.fade.gain, 0, AMBIENCE_VOICE.chainFadeMs);
    const end = clock.currentTime + (AMBIENCE_VOICE.chainFadeMs + AMBIENCE_VOICE.stopMarginMs) / 1000;
    for (const s of c.sources) s.stop(end);
    c.end = end;
  };
  /** Keeps a chain playing while its layer is audible: at most one playing and one fading per layer. */
  const keepChains = (): void => {
    const t = clock.currentTime;
    for (const l of CHAIN_LAYERS) {
      const list = chains.get(l) ?? [];
      const kept = list.filter((c) => c.end === null || c.end > t);
      const playing = kept.find((c) => c.end === null);
      const on = (target.get(l) ?? 0) >= AMBIENCE.minGain;
      if (on && !playing && noise && kept.length < 2) kept.push(startChain(l));
      if (!on && playing) stopChain(playing);
      chains.set(l, kept);
    }
  };

  // Grains.
  const nextAt = new Map<GrainLayer, number | null>(GRAIN_LAYERS.map((l) => [l, null]));
  const count = new Map<GrainLayer, number>(GRAIN_LAYERS.map((l) => [l, 0]));
  const ends = new Map<GrainLayer, number[]>(GRAIN_LAYERS.map((l) => [l, []]));
  let drive: AmbienceDrive | null = null;

  const kindOf = (l: GrainLayer, n: number): GrainKind => {
    if (l === 'birds') return 'bird';
    if (l === 'hubbub') return 'clink';
    if (l === 'fire') return 'crackle';
    return hashUnit(seed ^ SALT.night, 0x100000 + n) < AMBIENCE_VOICE.frogShare ? 'frog' : 'cricket';
  };
  /** Grains per second: the layer's rate; birds × `chorus` within `chorusMin` of the sky's dawn key. */
  const rateOf = (l: GrainLayer): number => {
    const base = AMBIENCE_VOICE.rate[l];
    if (l !== 'birds' || !drive) return base;
    const d = minutesTo(drive.sky.dawn, drive.minutes);
    return d < AMBIENCE_VOICE.chorusMin ? base * AMBIENCE_VOICE.chorus : base;
  };
  /** The seeded gap before grain n (s): exponential, so grains come at random-looking but fixed times. */
  const gapOf = (l: GrainLayer, n: number): number =>
    -Math.log(1 - Math.min(0.999, hashUnit(seed ^ SALT[l], n))) / rateOf(l);
  const liveGrains = (t: number): number =>
    GRAIN_LAYERS.reduce((sum, l) => {
      const e = (ends.get(l) ?? []).filter((x) => x > t);
      ends.set(l, e);
      return sum + e.length;
    }, 0);

  const place = (l: GrainLayer, n: number, when: number): void => {
    if (o.grains === false) return;
    const kind = kindOf(l, n);
    const bank = grains.get(kind);
    const buffer = bank?.[Math.floor(hashUnit(seed ^ SALT[l], 0x200000 + n) * bank.length)];
    if (!buffer) return;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const cents = (hashUnit(seed ^ SALT[l], 0x300000 + n) * 2 - 1) * AMBIENCE_VOICE.detuneCents[l];
    src.playbackRate.value = 2 ** (cents / 1200);
    const vel = ctx.createGain();
    vel.gain.value = 1 - AMBIENCE_VOICE.velSpread * hashUnit(seed ^ SALT[l], 0x400000 + n);
    const pan = ctx.createStereoPanner();
    pan.pan.value = (hashUnit(seed ^ SALT[l], 0x500000 + n) * 2 - 1) * AMBIENCE_VOICE.pan[l];
    src.connect(vel);
    vel.connect(pan);
    pan.connect(levelOf(l));
    src.addEventListener('ended', () => {
      src.disconnect();
      vel.disconnect();
      pan.disconnect();
    });
    src.start(when);
    ends.get(l)?.push(when + buffer.duration / src.playbackRate.value);
    o.onGrain?.(when);
  };

  const placeGrains = (): void => {
    const t = clock.currentTime;
    const lead = t + SCHEDULER.leadMs / 1000;
    const horizon = t + SCHEDULER.lookaheadMs / 1000;
    let all = liveGrains(t);
    for (const l of GRAIN_LAYERS) {
      if ((target.get(l) ?? 0) < AMBIENCE.minGain || grains.size < KINDS.length) {
        nextAt.set(l, null);
        continue;
      }
      let n = count.get(l) ?? 0;
      let at = nextAt.get(l) ?? lead + gapOf(l, n);
      for (; at < horizon; n++, at += gapOf(l, n)) {
        // Behind the clock (a late timer, a resume): placed at the lead, never a burst of the missed ones.
        const when = Math.max(at, lead);
        const mine = (ends.get(l) ?? []).length;
        if (mine < AMBIENCE.maxGrains[l] && all < (o.maxGrains ?? AMBIENCE.maxGrainsAll)) {
          place(l, n, when);
          all += 1;
        }
        at = when;
      }
      count.set(l, n);
      nextAt.set(l, at);
    }
  };

  let gustSlot = -1;
  const gusts = (): void => {
    if (!drive) return;
    const slot = Math.floor(clock.currentTime / AMBIENCE_VOICE.reeds.gustSec);
    if (slot === gustSlot) return;
    gustSlot = slot;
    // Gusts deepen with the wind: calm air barely moves the reeds.
    const depth = AMBIENCE_VOICE.reeds.gustDepth * Math.max(0, Math.min(1, drive.wind));
    const to = 1 - depth * hashUnit(seed ^ SALT.gust, slot);
    for (const c of chains.get('reeds') ?? [])
      if (c.gust && c.end === null) glide(c.gust.gain, to, AMBIENCE_VOICE.reeds.gustRampSec * 1000);
  };

  return {
    set: (gains, d) => {
      drive = d;
      for (const l of LAYERS) {
        const g = gains[l];
        if (Math.abs(g - (target.get(l) ?? 0)) < 1e-4) continue;
        target.set(l, g);
        glide(levelOf(l).gain, g * AMBIENCE.level[l], AMBIENCE.glideMs);
      }
      keepChains();
    },
    tick: () => {
      keepChains();
      placeGrains();
      gusts();
    },
    ready: () => made,
    longestSliceMs: () => longest,
    live: () => ({
      chains: CHAIN_LAYERS.reduce(
        (n, l) => n + (chains.get(l) ?? []).filter((c) => c.end === null || c.end > clock.currentTime).length,
        0,
      ),
      grains: liveGrains(clock.currentTime),
      bytes,
    }),
  };
}
