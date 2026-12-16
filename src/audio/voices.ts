// The music's voices (ADR 025, SPEC §7.1, plan M7-05): one `play(note, when)` for the scheduler (live) and the offline
// render (debug hook) alike, so both sound the same graph. Each instrument has a channel (level × pan, `MUSIC`) into
// the music input, which feeds the music bus dry and through the reverb send. Plucked strings play note-cache buffers
// (`pluckVoice`); sopilka / reed flute, drone and bubon are cheap live nodes. Every gain change on a sounding node is a
// ramp ≥ `MIX.minRampMs` (`noteEnvelope`, AC 4); nodes stop only once their gain is back at 0. One `Music` per playback
// (M7-08: a theme or variant switch crossfades two of them); the reverb is the shared `Room`, its IR made once. The envelopes inside
// PCM buffers — a pluck's excitation burst, the bubon's `PERC.attackMs` attack — are the instruments' sound, not gain
// changes: the render's click gate masks them (`CLICK.onsetMs`) and checks a stem without them (`pnpm audio:render`).
import { BREATH, BUBON, DRONE, FLUTE, LIVE_RANGE, MIX, MUSIC, NOTE_CACHE, PLUCK, type FluteTone } from './config.ts';
import { applyEnvelope, noteEnvelope, type EnvPoint } from './dsp/envelope.ts';
import { irJob } from './dsp/ir.ts';
import { noise } from './dsp/noise.ts';
import { noiseBurst, thump } from './dsp/perc.ts';
import { DAY_MOOD, moodControl, type Mood } from './mood.ts';
import { hzOf, idleSlice, pluckVoice, type NoteCache } from './noteCache.ts';
import type { Instrument, Live, TimedNote } from './song.ts';

export type Play = (note: TimedNote, when: number) => void;

/** One playback's graph: a note for its scheduler, its level's crossfade, and the release of its nodes. */
export interface Music {
  readonly play: Play;
  /** The playback's level over a crossfade (`crossfadePlan` points, from the level it holds then). */
  readonly fade: (points: readonly EnvPoint[]) => void;
  /** Releases its nodes at `t` (audio s; silent by then): the held drone stops, the input leaves the bus. */
  readonly release: (t: number) => void;
}

/** The music's reverb, shared by the playbacks: a convolver into the bus, its IR made once in idle slices. */
export interface Room {
  readonly input: AudioNode;
  /** Runs `then` once the IR is in the convolver (at once if it is). */
  readonly whenReady: (then: () => void) => void;
}

/**
 * Mono PCM → an `AudioBuffer` at `sr` (the note cache's `wrap`, the perc and breath buffers). `getChannelData().set`,
 * not `copyToChannel`: the same copy, but it takes the DSP's `Float32Array<ArrayBufferLike>` without a cast.
 */
export const pcmBuffer =
  (ctx: BaseAudioContext, sr: number = PLUCK.sampleRate) =>
  (pcm: Float32Array): AudioBuffer => {
    const b = ctx.createBuffer(1, pcm.length, sr);
    b.getChannelData(0).set(pcm);
    return b;
  };

export interface MusicOptions {
  /**
   * Runs `then` once the audio clock has passed `t` (s): stops a released drone. Live: a timer; the offline render
   * passes a no-op (its graph ends with the render).
   */
  readonly after?: (t: number, then: () => void) => void;
  /** Runs a slice of the reverb IR when the page is idle (as the note cache's); the offline render runs it at once. */
  readonly idle?: (slice: (budgetMs: number) => void) => void;
  /** Main-thread clock (ms). Default `performance.now`. */
  readonly now?: () => number;
  /** The music's level and reverb send (day or night, `moodOf`). Default: the day's. */
  readonly mood?: Mood;
  /** The level the playback starts at (a crossfade's new playback: the old one's). Default: its mood's. */
  readonly level?: number;
}

const defaultAfter =
  (ctx: BaseAudioContext) =>
  (t: number, then: () => void): void => {
    const check = (): void => {
      const left = t - ctx.currentTime;
      if (left > 0) setTimeout(check, left * 1000 + DRONE.stopMarginMs);
      else then();
    };
    check();
  };

/** The shared reverb on `out` (the music bus). */
export function createRoom(ctx: BaseAudioContext, out: AudioNode, o: Pick<MusicOptions, 'idle' | 'now'> = {}): Room {
  const reverb = ctx.createConvolver();
  reverb.connect(out);
  let ready = false;
  const waiting: (() => void)[] = [];
  // The IR (≈ 250 k samples at 48 kHz: 3–6 ms in Node, ×4 on a slow phone) is made in idle slices like the note
  // buffers; the music plays dry until it is done, then the sends fade in (a convolver switched on mid-signal would
  // start its tail at once).
  const ir = irJob({ sr: ctx.sampleRate, rt60: MUSIC.reverb.rt60, seed: MUSIC.reverb.seed });
  const now = o.now ?? (() => performance.now());
  const slice = (budgetMs: number): void => {
    const start = now();
    let done = false;
    do done = ir.run(NOTE_CACHE.pieceSamples);
    while (!done && now() - start < budgetMs);
    if (!done) {
      (o.idle ?? idleSlice)(slice);
      return;
    }
    const buffer = ctx.createBuffer(ir.out.length, ir.out[0]?.length ?? 1, ctx.sampleRate);
    ir.out.forEach((ch, i) => {
      buffer.getChannelData(i).set(ch);
    });
    reverb.buffer = buffer;
    ready = true;
    for (const then of waiting.splice(0)) then();
  };
  (o.idle ?? idleSlice)(slice);
  return {
    input: reverb,
    whenReady: (then) => {
      if (ready) then();
      else waiting.push(then);
    },
  };
}

const inRange = (i: Live, pitch: number): boolean => pitch >= LIVE_RANGE[i].low && pitch <= LIVE_RANGE[i].high;

/** One playback's graph on `out` (the music bus), sending to the shared `room`. */
export function createMusic(
  ctx: BaseAudioContext,
  out: AudioNode,
  room: Pick<Room, 'input' | 'whenReady'>,
  cache: NoteCache<AudioBuffer>,
  o: MusicOptions = {},
): Music {
  const after = o.after ?? defaultAfter(ctx);
  // New nodes, set before anything sounds through them (rules/audio.md: `.value` only then): the mood presets the
  // input's level and a dry send, then only glides them.
  const input = ctx.createGain();
  input.connect(out);
  const send = ctx.createGain();
  const mood = o.mood ?? DAY_MOOD;
  const moods = moodControl(() => ctx.currentTime, input.gain, send.gain, mood, o.level ?? mood.gain);
  input.connect(send);
  send.connect(room.input);
  room.whenReady(moods.reverbReady);

  const channels = new Map<Instrument, AudioNode>();
  const channel = (i: Instrument): AudioNode => {
    const known = channels.get(i);
    if (known) return known;
    const g = ctx.createGain();
    g.gain.value = MUSIC.level[i];
    const pan = ctx.createStereoPanner();
    pan.pan.value = MUSIC.pan[i];
    g.connect(pan);
    pan.connect(input);
    channels.set(i, g);
    return g;
  };

  const plucks = new Map<Instrument, Play>();
  const pluck = (i: Instrument): Play => {
    let v = plucks.get(i);
    if (!v) {
      v = pluckVoice(ctx, cache, channel(i));
      plucks.set(i, v);
    }
    return v;
  };
  const drone = droneVoice(ctx, () => channel('drone'), after);
  const voices: Record<Live, Play> = {
    sopilka: fluteVoice(ctx, FLUTE.sopilka, () => channel('sopilka')),
    reedFlute: fluteVoice(ctx, FLUTE.reedFlute, () => channel('reedFlute')),
    drone: drone.play,
    bubon: bubonVoice(ctx, () => channel('bubon')),
  };

  return {
    play: (note, when) => {
      const i = note.instrument;
      if (i === 'sopilka' || i === 'reedFlute' || i === 'drone' || i === 'bubon') {
        if (inRange(i, note.pitch)) voices[i](note, when);
      } else pluck(i)(note, when);
    },
    fade: moods.fade,
    release: (t) => {
      // Flutes and plucks stop on their own (their notes have ended); the drone may hold on: it stops here.
      drone.cut(t);
      after(t, () => {
        input.disconnect();
        send.disconnect();
      });
    },
  };
}

/** A blown voice: a few harmonics + delayed vibrato on `detune` + band-passed breath (with a chiff at the attack). */
function fluteVoice(ctx: BaseAudioContext, tone: FluteTone, out: () => AudioNode): Play {
  let wave: PeriodicWave | null = null;
  let breath: AudioBuffer | null = null;
  return (note, when) => {
    const real = new Float32Array(tone.harmonics.length + 1);
    wave ??= ctx.createPeriodicWave(real, Float32Array.from([0, ...tone.harmonics]));
    breath ??= pcmBuffer(ctx, ctx.sampleRate)(noise(tone.seed, Math.round(BREATH.loopSec * ctx.sampleRate)));
    const hz = hzOf(note.pitch);
    const env = noteEnvelope({
      when,
      dur: note.dur,
      level: note.vel,
      attackMs: tone.attackMs,
      releaseMs: tone.releaseMs,
    });
    const stop = env.end + MIX.minRampMs / 1000;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    applyEnvelope(gain.gain, env.points);
    gain.connect(out());

    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.value = hz;
    osc.connect(gain);

    // Vibrato: an LFO on the pitch (cents), faded in after the attack — a pitch move, not a gain change.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = tone.vibratoHz;
    const depth = ctx.createGain();
    depth.gain.value = 0;
    const v0 = when + tone.vibratoDelayMs / 1000;
    depth.gain.setValueAtTime(0, v0);
    depth.gain.linearRampToValueAtTime(tone.vibratoCents, v0 + tone.vibratoRiseMs / 1000);
    lfo.connect(depth);
    depth.connect(osc.detune);

    // Breath: seeded noise around a multiple of the pitch, a chiff falling to the held breath (behind the envelope).
    const air = ctx.createBufferSource();
    air.buffer = breath;
    air.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = Math.min(hz * tone.breathAt, ctx.sampleRate / 2 - 1);
    band.Q.value = tone.breathQ;
    const airGain = ctx.createGain();
    airGain.gain.value = tone.chiff;
    airGain.gain.setValueAtTime(tone.chiff, when);
    airGain.gain.linearRampToValueAtTime(tone.breath, when + Math.max(tone.chiffMs, MIX.minRampMs) / 1000);
    air.connect(band);
    band.connect(airGain);
    airGain.connect(gain);

    osc.start(when);
    lfo.start(when);
    air.start(when, (note.t * BREATH.offsetPerSec) % BREATH.loopSec);
    osc.stop(stop);
    lfo.stop(stop);
    air.stop(stop);
    osc.onended = () => {
      for (const n of [osc, lfo, depth, air, band, airGain, gain]) n.disconnect();
    };
  };
}

interface Held {
  readonly pitch: number;
  readonly gain: GainNode;
  readonly oscs: readonly OscillatorNode[];
  /** Where its level holds until (s) and that level. */
  end: number;
  level: number;
  /** The last ramp toward the held level ends here: an extension anchors no earlier (a cut ramp would jump). */
  settled: number;
  gen: number;
  /** Its oscillators were stopped (a source's `stop()` works once). */
  stopped: boolean;
}

/**
 * The drone: root + fifth saws through a lowpass. A note of the same pitch that starts by the time the held one would
 * fall extends it (its release is cancelled before it begins; the level glides to the new velocity), so a drone written
 * as one note per phrase sounds unbroken — across the loop seam too. Another pitch, or a gap: a new voice; the old one
 * falls and stops once silent.
 */
function droneVoice(
  ctx: BaseAudioContext,
  out: () => AudioNode,
  after: NonNullable<MusicOptions['after']>,
): { readonly play: Play; readonly cut: (t: number) => void } {
  let held: Held | null = null;
  const stop = (h: Held): void => {
    if (h.stopped) return;
    h.stopped = true;
    for (const osc of h.oscs) osc.stop();
  };
  const release = (h: Held): void => {
    const g = h.gain.gain;
    const end = h.end + Math.max(DRONE.releaseMs, MIX.minRampMs) / 1000;
    g.setValueAtTime(h.level, h.end);
    g.linearRampToValueAtTime(0, end);
    const gen = h.gen;
    after(end, () => {
      if (h.gen === gen) stop(h);
    });
  };
  const play: Play = (note, when) => {
    const end = when + note.dur;
    if (held && held.pitch === note.pitch && when <= held.end + DRONE.joinSec) {
      const h = held;
      const at = Math.max(when, h.settled);
      // Drops the release (and anything after `at`); the level is h.level there.
      h.gain.gain.cancelScheduledValues(at);
      h.gain.gain.setValueAtTime(h.level, at);
      h.settled = at + Math.max(DRONE.glideMs, MIX.minRampMs) / 1000;
      h.gain.gain.linearRampToValueAtTime(note.vel, h.settled);
      h.level = note.vel;
      h.end = Math.max(end, h.settled);
      h.gen += 1;
      release(h);
      return;
    }
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = DRONE.cutoffHz;
    lp.Q.value = DRONE.q;
    lp.connect(gain);
    gain.connect(out());
    const oscs = DRONE.intervals.map((semi, k) => {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = hzOf(note.pitch + semi);
      osc.detune.value = DRONE.detuneCents[k] ?? 0;
      osc.connect(lp);
      osc.start(when);
      return osc;
    });
    const [first] = oscs;
    if (first)
      first.onended = () => {
        for (const n of [...oscs, lp, gain]) n.disconnect();
      };
    const settled = when + Math.max(DRONE.attackMs, MIX.minRampMs) / 1000;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(note.vel, settled);
    held = {
      pitch: note.pitch,
      gain,
      oscs,
      end: Math.max(end, settled),
      level: note.vel,
      settled,
      gen: 0,
      stopped: false,
    };
    release(held);
  };
  return {
    play,
    // The playback is released (silent under its faded level): a held drone stops at `t`, not at its written end.
    cut: (t) => {
      const h = held;
      if (!h) return;
      h.gen += 1;
      after(t, () => {
        stop(h);
      });
    },
  };
}

/** The bubon: a skin burst + a body thump per hit, buffers made once per pitch (their envelopes are in the PCM). */
function bubonVoice(ctx: BaseAudioContext, out: () => AudioNode): Play {
  const made = new Map<number, readonly [AudioBuffer, AudioBuffer]>();
  const wrap = pcmBuffer(ctx);
  const sr = PLUCK.sampleRate;
  const buffers = (pitch: number): readonly [AudioBuffer, AudioBuffer] => {
    let b = made.get(pitch);
    if (!b) {
      const hz = hzOf(pitch);
      b = [
        wrap(noiseBurst({ sr, seed: BUBON.seed + pitch, ms: BUBON.skinMs, decayMs: BUBON.skinDecayMs })),
        wrap(thump({ sr, fromHz: hz * BUBON.dropFrom, toHz: hz, ms: BUBON.bodyMs, decayMs: BUBON.bodyDecayMs })),
      ];
      made.set(pitch, b);
    }
    return b;
  };
  return (note, when) => {
    const [skin, body] = buffers(note.pitch);
    for (const [buffer, level] of [
      [skin, BUBON.skin],
      [body, BUBON.body],
    ] as const) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const g = ctx.createGain();
      g.gain.value = level * note.vel;
      src.connect(g);
      g.connect(out());
      src.onended = () => {
        src.disconnect();
        g.disconnect();
      };
      src.start(when);
    }
  };
}
