// The note cache (ADR 025, SPEC §7.1, plan M7-04): one seeded Karplus–Strong buffer per (plucked instrument, pitch
// bucket of `NOTE_CACHE.bucketSemitones`), rendered at the bucket's middle pitch and played at a `playbackRate` within
// half a bucket. A buffer is resumable work (`pluckJob`): idle slices run pieces of it while the next piece fits their
// budget (≤ `NOTE_CACHE.sliceMs`, SPEC §12.4 AC 8), so even a cold 1.5 s buffer never takes one long slice. Prepared
// buckets queue in order of first use; a note missed now jumps the queue (it is the most urgent) and is skipped by its
// voice — never awaited. Instrument ranges bound the memory (≤ `NOTE_CACHE.maxBytes` for every bucket of every plucked
// instrument). Clock, idle scheduler and renderer are injected, so the slicing is tested on a fake clock.
import { hash32, hashUnit } from '../core/rng.ts';
import { NOTE_CACHE, PLUCK, PLUCK_VARY, PLUCKED } from './config.ts';
import { pluckJob, type PluckJob } from './dsp/pluck.ts';
import type { NodeLike } from './manager.ts';
import type { Instrument, Plucked, Song, TimedNote } from './song.ts';
import { loopSecOf, notesIn } from './scheduler.ts';

const isPlucked = (i: Instrument): i is Plucked => Object.hasOwn(PLUCKED, i);

export const bucketOf = (pitch: number): number => Math.floor(pitch / NOTE_CACHE.bucketSemitones);
/** The pitch a bucket's buffer is rendered at: its middle, so the rate stays within half a bucket either way. */
export const middleOf = (bucket: number): number =>
  bucket * NOTE_CACHE.bucketSemitones + Math.floor(NOTE_CACHE.bucketSemitones / 2);
/** A MIDI pitch's frequency (A4 = 440 Hz). */
export const hzOf = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12);

/** A bucket's buffer as resumable work: the seeded pluck of its middle pitch with the instrument's tone. */
export function noteJob(instrument: Plucked, bucket: number): PluckJob {
  const t = PLUCKED[instrument];
  return pluckJob({
    hz: hzOf(middleOf(bucket)),
    decay: t.decay,
    bright: t.bright,
    sr: PLUCK.sampleRate,
    seed: t.seed + bucket,
    sec: t.sec,
  });
}

/** A bucket's buffer in one go (tests, offline renders). */
export function renderNote(instrument: Plucked, bucket: number): Float32Array {
  const job = noteJob(instrument, bucket);
  job.run(Number.POSITIVE_INFINITY);
  return job.out;
}

export interface NoteCacheOptions<B> {
  /** Turns a made buffer into what a voice plays (an `AudioBuffer` in the browser). */
  readonly wrap: (pcm: Float32Array) => B;
  /** Main-thread clock (ms). Default `performance.now`. */
  readonly now?: () => number;
  /** Runs `slice` when the page is idle, with the ms it may take. Default `requestIdleCallback`, else `setTimeout`. */
  readonly idle?: (slice: (budgetMs: number) => void) => void;
  /** Default `noteJob`. */
  readonly render?: (instrument: Plucked, bucket: number) => PluckJob;
}

export interface NoteCache<B> {
  /** Queues every bucket the song's plucked parts play (day and night), in order of first use. */
  prepare(song: Song): void;
  /** The note's buffer and rate, or null — not made yet (queued first now) or outside the instrument's range: skip. */
  get(instrument: Plucked, pitch: number): { readonly buffer: B; readonly rate: number } | null;
  /** Bytes of PCM made so far. */
  bytes(): number;
  /** Buckets queued, not made yet. */
  pending(): number;
  /**
   * Every bucket the song's plucks need in its first `sec` (day timeline) is made — the song may start while the rest
   * is still made, in order of first use. Asks for nothing (unlike `get`); once true, stays true for that song.
   */
  ready(song: Song, sec: number): boolean;
  /** Dropped (M7-08, `residentCaches`): the queue is cleared, a slice already asked for does nothing, no more asks. */
  cancel(): void;
}

/** Runs `slice` when the page is idle (`requestIdleCallback`, else `setTimeout`), with the ms it may take. */
export const idleSlice = (slice: (budgetMs: number) => void): void => {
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

interface Job {
  readonly instrument: Plucked;
  readonly bucket: number;
  readonly key: string;
  /** Made on its first piece. */
  work: PluckJob | null;
}

export function createNoteCache<B>(o: NoteCacheOptions<B>): NoteCache<B> {
  const now = o.now ?? (() => performance.now());
  const idle = o.idle ?? idleSlice;
  const render = o.render ?? noteJob;
  const made = new Map<string, B>();
  const queue: Job[] = [];
  const queued = new Set<string>();
  let bytes = 0;
  let scheduled = false;
  /** The opening asked about: its keys listed once, and whether they were all made (a latch). */
  let opening: { readonly song: Song; readonly sec: number; readonly keys: readonly string[]; done: boolean } | null =
    null;
  /** The next piece's cost estimate (ms): the dearest recent piece, decaying by `NOTE_CACHE.costDecay` per piece. */
  let estimate = 0;
  let cancelled = false;

  const slice = (budgetMs: number): void => {
    scheduled = false;
    const start = now();
    // At least one piece per slice (progress), then only while the next one fits the budget.
    let first = true;
    for (let job = queue[0]; job; job = queue[0]) {
      if (!first && now() - start + estimate > budgetMs) break;
      first = false;
      const t = now();
      job.work ??= render(job.instrument, job.bucket);
      const done = job.work.run(NOTE_CACHE.pieceSamples);
      estimate = Math.max(now() - t, estimate * NOTE_CACHE.costDecay);
      if (!done) continue;
      queue.splice(queue.indexOf(job), 1);
      queued.delete(job.key);
      made.set(job.key, o.wrap(job.work.out));
      bytes += job.work.out.byteLength;
    }
    if (queue.length > 0) kick();
  };

  function kick(): void {
    if (scheduled) return;
    scheduled = true;
    idle(slice);
  }

  const inRange = (instrument: Plucked, pitch: number): boolean =>
    pitch >= PLUCKED[instrument].low && pitch <= PLUCKED[instrument].high;

  const want = (instrument: Plucked, pitch: number, urgent: boolean): void => {
    const bucket = bucketOf(pitch);
    const key = `${instrument}:${String(bucket)}`;
    if (cancelled || made.has(key)) return;
    if (queued.has(key)) {
      if (!urgent) return;
      const at = queue.findIndex((j) => j.key === key);
      const [job] = queue.splice(at, 1);
      if (job) queue.unshift(job);
      return;
    }
    queued.add(key);
    const job: Job = { instrument, bucket, key, work: null };
    if (urgent) queue.unshift(job);
    else queue.push(job);
    kick();
  };

  return {
    prepare: (song) => {
      // One day loop holds every note (the night plays a subset of the same notes).
      for (const n of notesIn(song, 0, loopSecOf(song, 'day'), 'day'))
        if (isPlucked(n.instrument) && inRange(n.instrument, n.pitch)) want(n.instrument, n.pitch, false);
    },
    get: (instrument, pitch) => {
      if (!inRange(instrument, pitch)) return null;
      const buffer = made.get(`${instrument}:${String(bucketOf(pitch))}`);
      if (buffer === undefined) {
        want(instrument, pitch, true);
        return null;
      }
      return { buffer, rate: 2 ** ((pitch - middleOf(bucketOf(pitch))) / 12) };
    },
    bytes: () => bytes,
    pending: () => queue.length,
    cancel: () => {
      cancelled = true;
      queue.length = 0;
      queued.clear();
    },
    ready: (song, sec) => {
      if (opening?.song !== song || opening.sec !== sec) {
        const keys = new Set<string>();
        for (const n of notesIn(song, 0, sec, 'day'))
          if (isPlucked(n.instrument) && inRange(n.instrument, n.pitch))
            keys.add(`${n.instrument}:${String(bucketOf(n.pitch))}`);
        opening = { song, sec, keys: [...keys], done: false };
      }
      opening.done ||= opening.keys.every((k) => made.has(k));
      return opening.done;
    },
  };
}

/**
 * Note caches by song (M7-08): the `max` most recently used are kept (`THEME.residentSongs`: the playing theme and
 * the one before — a land-view round trip does not remake its buffers). `keep` (the song playing) is never dropped,
 * however long ago it was asked for: wanting land 2, then land 3 while land 1 still plays drops land 2's. A dropped
 * cache goes to `drop` (`NoteCache.cancel`: its idle jobs stop), so at most `max` caches hold or make buffers.
 */
export function residentCaches<C>(
  max: number,
  drop: (cache: C) => void = () => undefined,
): { get(key: string, make: () => C, keep?: string): C; values(): IterableIterator<C> } {
  const kept = new Map<string, C>();
  return {
    get: (key, make, keep) => {
      const c = kept.get(key) ?? make();
      // Re-inserted: a Map iterates in insertion order, so the first key is the least recently used.
      kept.delete(key);
      kept.set(key, c);
      for (const [old, cache] of kept) {
        if (kept.size <= max) break;
        if (old === keep || old === key) continue;
        kept.delete(old);
        drop(cache);
      }
      return c;
    },
    values: () => kept.values(),
  };
}

/** What the plucked voice needs of a context: a source per note and a gain for its velocity. */
export interface VoiceContext<B> {
  createBufferSource(): {
    buffer: B | null;
    readonly playbackRate: { value: number };
    onended: ((ev: Event) => void) | null;
    connect(to: NodeLike): unknown;
    disconnect(): void;
    start(when: number): void;
  };
  createGain(): { readonly gain: { value: number } } & NodeLike;
}

/**
 * The plucked strings' voice: a note plays its bucket's buffer at `when`, at its velocity, with a seeded detune and
 * velocity jitter (`PLUCK_VARY`: the same note varies the same way in every render). A plucked string rings on after
 * its note's length, so `note.dur` is not used: the buffer rings out and fades itself (`PLUCK.tailMs`) — overlapping
 * strikes stack, which the M7-05 offline render checks against the limiter (peak, AC 5). A note whose buffer is not
 * ready is skipped (the cache makes it first). Other instruments are not this voice's.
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
    const h = hash32(hash32(PLUCK_VARY.seed, Math.round(note.t * 1000)), note.pitch);
    const detune = (hashUnit(h, 0) * 2 - 1) * PLUCK_VARY.detuneCents;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = hit.buffer;
    // New nodes before they sound: `.value` is safe here (rules/audio.md).
    src.playbackRate.value = hit.rate * 2 ** (detune / 1200);
    gain.gain.value = note.vel * (1 - hashUnit(h, 1) * PLUCK_VARY.gainJitter);
    src.connect(gain);
    gain.connect(out);
    src.onended = () => {
      src.disconnect();
      gain.disconnect();
    };
    src.start(when);
  };
}
