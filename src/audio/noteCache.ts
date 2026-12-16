// The note cache (ADR 025, SPEC §7.1, plan M7-04): one seeded Karplus–Strong buffer per (plucked instrument, pitch
// bucket of `NOTE_CACHE.bucketSemitones`), rendered at the bucket's middle pitch and played at a `playbackRate` within
// ±1 semitone. Buffers are made in idle slices of at most `NOTE_CACHE.sliceMs` of main-thread work, soonest-needed
// first; a note whose buffer is not made yet is skipped by its voice — never awaited. Instrument ranges bound the
// memory (≤ `NOTE_CACHE.maxBytes` for every bucket of every plucked instrument). Clock, idle scheduler and renderer are
// injected, so the slicing is tested on a fake clock.
import { NOTE_CACHE, PLUCK, PLUCKED } from './config.ts';
import { pluck } from './dsp/pluck.ts';
import type { NodeLike } from './manager.ts';
import type { Instrument, Plucked, Song, TimedNote } from './song.ts';
import { loopSecOf, notesIn } from './scheduler.ts';

const isPlucked = (i: Instrument): i is Plucked => i in PLUCKED;

const bucketOf = (pitch: number): number => Math.floor(pitch / NOTE_CACHE.bucketSemitones);
const middleOf = (bucket: number): number => bucket * NOTE_CACHE.bucketSemitones + 1;
const hzOf = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

/** A bucket's buffer: the seeded pluck of its middle pitch with the instrument's tone. */
export function renderNote(instrument: Plucked, bucket: number): Float32Array {
  const t = PLUCKED[instrument];
  return pluck({
    hz: hzOf(middleOf(bucket)),
    decay: t.decay,
    bright: t.bright,
    sr: PLUCK.sampleRate,
    seed: t.seed + bucket,
    sec: t.sec,
  });
}

export interface NoteCacheOptions<B> {
  /** Turns a rendered buffer into what a voice plays (an `AudioBuffer` in the browser). */
  readonly wrap: (pcm: Float32Array) => B;
  /** Main-thread clock (ms). Default `performance.now`. */
  readonly now?: () => number;
  /** Runs `slice` when the page is idle, with the ms it may take. Default `requestIdleCallback`, else `setTimeout`. */
  readonly idle?: (slice: (budgetMs: number) => void) => void;
  /** Default `renderNote`. */
  readonly render?: (instrument: Plucked, bucket: number) => Float32Array;
}

export interface NoteCache<B> {
  /** Queues every bucket the song's plucked parts play (day and night), in order of first use. */
  prepare(song: Song): void;
  /** The note's buffer and rate, or null — not made yet (queued now) or outside the instrument's range: skip it. */
  get(instrument: Plucked, pitch: number): { readonly buffer: B; readonly rate: number } | null;
  /** Bytes of PCM made so far. */
  bytes(): number;
  /** Buckets queued, not made yet. */
  pending(): number;
}

const idleDefault = (slice: (budgetMs: number) => void): void => {
  if (typeof requestIdleCallback === 'function')
    requestIdleCallback(
      (d) => {
        slice(Math.min(NOTE_CACHE.sliceMs, d.timeRemaining()));
      },
      { timeout: NOTE_CACHE.idleTimeoutMs },
    );
  else
    setTimeout(() => {
      slice(NOTE_CACHE.sliceMs);
    }, 0);
};

export function createNoteCache<B>(o: NoteCacheOptions<B>): NoteCache<B> {
  const now = o.now ?? (() => performance.now());
  const idle = o.idle ?? idleDefault;
  const render = o.render ?? renderNote;
  const made = new Map<string, B>();
  const queue: { readonly instrument: Plucked; readonly bucket: number; readonly key: string }[] = [];
  const queued = new Set<string>();
  let bytes = 0;
  let scheduled = false;
  /** The dearest buffer so far (ms): a slice starts another only if that much is left of its budget. */
  let dearest = 0;

  const slice = (budgetMs: number): void => {
    scheduled = false;
    const start = now();
    // At least one buffer per slice (progress), then only while the next one fits the budget.
    do {
      const job = queue.shift();
      if (!job) break;
      const t = now();
      const pcm = render(job.instrument, job.bucket);
      dearest = Math.max(dearest, now() - t);
      made.set(job.key, o.wrap(pcm));
      queued.delete(job.key);
      bytes += pcm.byteLength;
    } while (queue.length > 0 && now() - start + dearest <= budgetMs);
    if (queue.length > 0) kick();
  };

  function kick(): void {
    if (scheduled) return;
    scheduled = true;
    idle(slice);
  }

  const inRange = (instrument: Plucked, pitch: number): boolean =>
    pitch >= PLUCKED[instrument].low && pitch <= PLUCKED[instrument].high;

  const want = (instrument: Plucked, pitch: number): void => {
    const bucket = bucketOf(pitch);
    const key = `${instrument}:${String(bucket)}`;
    if (made.has(key) || queued.has(key)) return;
    queued.add(key);
    queue.push({ instrument, bucket, key });
    kick();
  };

  return {
    prepare: (song) => {
      // One day loop holds every note (the night plays a subset of the same notes).
      for (const n of notesIn(song, 0, loopSecOf(song, 'day'), 'day'))
        if (isPlucked(n.instrument) && inRange(n.instrument, n.pitch)) want(n.instrument, n.pitch);
    },
    get: (instrument, pitch) => {
      if (!inRange(instrument, pitch)) return null;
      const buffer = made.get(`${instrument}:${String(bucketOf(pitch))}`);
      if (buffer === undefined) {
        want(instrument, pitch);
        return null;
      }
      return { buffer, rate: 2 ** ((pitch - middleOf(bucketOf(pitch))) / 12) };
    },
    bytes: () => bytes,
    pending: () => queue.length,
  };
}

/** What the plucked voice needs of a context: a source per note and a gain for its velocity. */
export interface VoiceContext<B> {
  createBufferSource(): {
    buffer: B | null;
    readonly playbackRate: { value: number };
    onended: (() => void) | null;
    connect(to: NodeLike): unknown;
    disconnect(): void;
    start(when: number): void;
  };
  createGain(): { readonly gain: { value: number } } & NodeLike;
}

/**
 * The plucked strings' voice: a note plays its bucket's buffer at `when` (the buffer rings out and fades itself), at
 * its velocity; a note whose buffer is not ready is skipped (the cache makes it for the next one). Other instruments
 * are not this voice's.
 */
export function pluckVoice<B>(
  ctx: VoiceContext<B>,
  cache: NoteCache<B>,
  out: NodeLike,
): (note: TimedNote, when: number) => void {
  return (note, when) => {
    if (!isPlucked(note.instrument)) return;
    const hit = cache.get(note.instrument, note.pitch);
    if (!hit) return;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = hit.buffer;
    src.playbackRate.value = hit.rate;
    // A new node before it sounds: `.value` is safe here (rules/audio.md).
    gain.gain.value = note.vel;
    src.connect(gain);
    gain.connect(out);
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
    };
    src.start(when);
  };
}
