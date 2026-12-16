// M7-04: the note cache (ADR 025, SPEC §7.1 / §12.4). One Karplus–Strong buffer per (instrument, pitch bucket of
// NOTE_CACHE.bucketSemitones), played at a `playbackRate` within ±1 semitone; made as resumable work in idle slices of
// ≤ NOTE_CACHE.sliceMs on an injected clock (a buffer dearer than a slice spreads over several); a note whose buffer is
// not ready is skipped (never awaited) and its bucket jumps the queue; every buffer of both M7 themes ≤ 8 MB.
import { describe, expect, it } from 'vitest';
import { NOTE_CACHE, PLUCK, PLUCK_VARY, PLUCKED } from '../../../src/audio/config.ts';
import { pluck } from '../../../src/audio/dsp/pluck.ts';
import type { NodeLike } from '../../../src/audio/manager.ts';
import {
  bucketOf,
  createNoteCache,
  middleOf,
  pluckVoice,
  renderNote,
  residentCaches,
  type NoteCacheOptions,
} from '../../../src/audio/noteCache.ts';
import type { Plucked, TimedNote } from '../../../src/audio/song.ts';
import { KHORTYTSIA_SIZED, LUH_SIZED, TINY } from './songs.ts';

/**
 * A clock the test moves and an idle queue it drains one slice at a time (with the budget the browser would give).
 * Each buffer is `pieces` runs of work; `cost(k)` is the ms of the k-th run overall.
 */
function rig(cost: (k: number) => number = () => 0.5, budget: number = NOTE_CACHE.sliceMs, pieces = 1) {
  let now = 0;
  let runs = 0;
  const slices: ((budgetMs: number) => void)[] = [];
  const work: number[] = [];
  const made: string[] = [];
  const opts: NoteCacheOptions<Float32Array> = {
    wrap: (pcm) => pcm,
    now: () => now,
    idle: (slice) => {
      slices.push(slice);
    },
    render: (instrument, bucket) => {
      let left = pieces;
      return {
        out: new Float32Array(8),
        run: () => {
          now += cost(runs++);
          left -= 1;
          if (left === 0) made.push(`${instrument}:${String(bucket)}`);
          return left <= 0;
        },
      };
    },
  };
  const cache = createNoteCache(opts);
  /** Runs the next queued slice; returns the main-thread ms it took. */
  const slice = (): number => {
    const s = slices.shift();
    if (!s) return -1;
    const t = now;
    s(budget);
    work.push(now - t);
    return now - t;
  };
  const drain = (): void => {
    while (slices.length > 0) slice();
  };
  return { cache, slice, drain, work, made, queued: () => slices.length };
}

const flat =
  (ms: number): (() => number) =>
  () =>
    ms;

/** Drains a cache built on the real clock and renderer, whatever the slices take. */
function drainAll(pending: ((budgetMs: number) => void)[]): void {
  while (pending.length > 0) for (const s of pending.splice(0)) s(Number.POSITIVE_INFINITY);
}

describe('createNoteCache', () => {
  it('a note is not ready until its slice ran; then its bucket buffer plays it within ±1 semitone', () => {
    const r = rig();
    r.cache.prepare(TINY);
    expect(r.cache.get('bandura', 62)).toBeNull();
    r.drain();
    for (const pitch of [60, 61, 62, 63, 64, 65, 69]) {
      const hit = r.cache.get('bandura', pitch);
      expect(hit, String(pitch)).not.toBeNull();
      expect(hit?.rate).toBeCloseTo(2 ** ((pitch - middleOf(bucketOf(pitch))) / 12), 12);
      expect(Math.abs(12 * Math.log2(hit?.rate ?? 0))).toBeLessThanOrEqual(NOTE_CACHE.bucketSemitones / 2);
    }
    // Same bucket → the same buffer; the bucket's neighbour → another one.
    expect(r.cache.get('bandura', 60)?.buffer).toBe(r.cache.get('bandura', 62)?.buffer);
    expect(r.cache.get('bandura', 63)?.buffer).not.toBe(r.cache.get('bandura', 62)?.buffer);
  });

  it('a bucket middle is inside its bucket', () => {
    for (let b = 10; b < 40; b++) expect(bucketOf(middleOf(b))).toBe(b);
  });

  it('prepares only the plucked parts of a song, each bucket once, soonest first', () => {
    const r = rig();
    r.cache.prepare(TINY);
    r.cache.prepare(TINY);
    r.drain();
    // TINY's bandura plays 62, 65, 69, 67 in that order (its bar-4 note 60 is in no section).
    expect(r.made).toEqual([62, 65, 69, 67].map((p) => `bandura:${String(bucketOf(p))}`));
    expect(r.cache.pending()).toBe(0);
  });

  it('ready(song, sec): true once the buckets of the opening seconds are made, while later ones still wait', () => {
    // One bucket per slice: the estimate of the next piece (3 ms) never fits a 4-ms slice after the first.
    const r = rig(flat(3));
    r.cache.prepare(TINY);
    // TINY's bandura in its first 2 s: 62 (0 s), 65 (1.33 s); then 69 (5 s) and 67 (10.7 s).
    expect(r.cache.ready(TINY, 2)).toBe(false);
    r.slice();
    expect(r.cache.ready(TINY, 2)).toBe(false);
    r.slice();
    expect(r.cache.ready(TINY, 2)).toBe(true);
    expect(r.cache.pending()).toBe(2);
    // Asking is no request: the queue order is untouched (a `get` would move a missed bucket to the front).
    const q = rig(flat(3));
    q.cache.prepare(TINY);
    expect(q.cache.ready(TINY, 11)).toBe(false);
    q.drain();
    expect(q.made).toEqual([62, 65, 69, 67].map((p) => `bandura:${String(bucketOf(p))}`));
    expect(q.cache.ready(TINY, 11)).toBe(true);
  });

  it('ready ignores what the cache never makes (other instruments, pitches out of range)', () => {
    const r = rig();
    r.cache.prepare(TINY);
    r.drain();
    // TINY's opening also holds a drone and a bubon: live voices, no buffers.
    expect(r.cache.ready(TINY, 3)).toBe(true);
  });

  it('a note missed now jumps ahead of the prepared queue (it is the most urgent)', () => {
    const r = rig();
    r.cache.prepare(TINY);
    expect(r.cache.get('kobza', 50)).toBeNull();
    r.drain();
    expect(r.made[0]).toBe(`kobza:${String(bucketOf(50))}`);
    expect(r.made.slice(1)).toEqual([62, 65, 69, 67].map((p) => `bandura:${String(bucketOf(p))}`));
    // A miss on a bucket already queued (last) moves it to the front.
    const q = rig();
    q.cache.prepare(TINY);
    expect(q.cache.get('bandura', 67)).toBeNull();
    q.drain();
    expect(q.made).toEqual([67, 62, 65, 69].map((p) => `bandura:${String(bucketOf(p))}`));
  });

  it('a slice stops before it would pass its budget, and always makes progress', () => {
    const r = rig(flat(1.5));
    r.cache.prepare(KHORTYTSIA_SIZED);
    const total = r.cache.pending();
    expect(total).toBeGreaterThan(10);
    r.drain();
    expect(r.cache.pending()).toBe(0);
    for (const ms of r.work) expect(ms).toBeLessThanOrEqual(NOTE_CACHE.sliceMs);
    // 1.5 ms a run in a 4 ms budget: two per slice, not three (4.5 ms).
    expect(r.work.slice(0, -1).every((ms) => ms === 3)).toBe(true);
  });

  it('a buffer dearer than a slice is spread over slices, each within the budget', () => {
    // 4 runs × 1.5 ms = 6 ms a buffer, more than one 4 ms slice.
    const r = rig(flat(1.5), NOTE_CACHE.sliceMs, 4);
    r.cache.prepare(TINY);
    r.slice();
    expect(r.made).toEqual([]);
    r.slice();
    expect(r.made).toHaveLength(1);
    r.drain();
    expect(r.made).toHaveLength(4);
    for (const ms of r.work) expect(ms).toBeLessThanOrEqual(NOTE_CACHE.sliceMs);
  });

  it('honours a smaller idle budget', () => {
    const tight = rig(flat(1.5), 2);
    tight.cache.prepare(TINY);
    tight.drain();
    expect(tight.work).toEqual([1.5, 1.5, 1.5, 1.5]);
  });

  it('one dear run does not hold the slices small for ever: the cost estimate decays', () => {
    // The first run costs 3.5 ms (a cold JIT), every later one 0.25 ms.
    const r = rig((k) => (k === 0 ? 3.5 : 0.25), NOTE_CACHE.sliceMs, 100);
    r.cache.prepare(TINY);
    r.drain();
    for (const ms of r.work) expect(ms).toBeLessThanOrEqual(NOTE_CACHE.sliceMs);
    // A sticky 3.5 ms estimate would allow 2 runs (0.5 ms) a slice; once it decays the slices fill up.
    expect(Math.max(...r.work.slice(1))).toBeGreaterThanOrEqual(3);
  });

  it('skips pitches outside the instrument range and never queues them', () => {
    const r = rig();
    const { low, high } = PLUCKED.bandura;
    r.cache.prepare({
      ...TINY,
      parts: [
        {
          id: 'x',
          instrument: 'bandura',
          notes: [
            [0, low - 1, 1, 1],
            [1, high + 1, 1, 1],
            [2, low, 1, 1],
          ],
        },
      ],
    });
    expect(r.cache.pending()).toBe(1);
    r.drain();
    expect(r.made).toEqual([`bandura:${String(bucketOf(low))}`]);
    expect(r.cache.get('bandura', low)).not.toBeNull();
    expect(r.cache.get('bandura', low - 1)).toBeNull();
    expect(r.cache.get('bandura', high + 1)).toBeNull();
    expect(r.cache.pending()).toBe(0);
  });

  it('renders a bucket as the seeded pluck of its middle pitch with the instrument tone', () => {
    const b = bucketOf(62);
    const t = PLUCKED.bandura;
    const pcm = renderNote('bandura', b);
    const hz = 440 * 2 ** ((middleOf(b) - 69) / 12);
    expect(pcm).toEqual(
      pluck({ hz, decay: t.decay, bright: t.bright, sr: PLUCK.sampleRate, seed: t.seed + b, sec: t.sec }),
    );
    expect(renderNote('bandura', b)).toEqual(pcm);
    expect(renderNote('kobza', b)).not.toEqual(pcm);
  });

  it('the real renderer in small slices makes the same buffers as in one go', () => {
    const pending: ((budgetMs: number) => void)[] = [];
    const cache = createNoteCache({
      wrap: (pcm) => pcm,
      idle: (s) => {
        pending.push(s);
      },
    });
    expect(cache.get('bandura', 62)).toBeNull();
    // A zero budget: one piece of work per slice.
    let slices = 0;
    while (pending.length > 0) {
      for (const s of pending.splice(0)) s(0);
      slices += 1;
    }
    expect(slices).toBeGreaterThan(2);
    expect(cache.get('bandura', 62)?.buffer).toEqual(renderNote('bandura', bucketOf(62)));
  });

  it('holds every buffer of both M7 themes in ≤ 8 MB (range-sized stand-ins)', () => {
    const pending: ((budgetMs: number) => void)[] = [];
    const cache = createNoteCache({
      wrap: (pcm) => pcm,
      idle: (s) => {
        pending.push(s);
      },
    });
    cache.prepare(KHORTYTSIA_SIZED);
    cache.prepare(LUH_SIZED);
    drainAll(pending);
    expect(cache.pending()).toBe(0);
    let sum = 0;
    let count = 0;
    for (const instrument of Object.keys(PLUCKED) as Plucked[]) {
      const { low, high } = PLUCKED[instrument];
      for (let b = bucketOf(low); b <= bucketOf(high); b++) {
        const hit = cache.get(instrument, Math.min(high, Math.max(low, middleOf(b))));
        expect(hit, `${instrument} ${String(b)}`).not.toBeNull();
        sum += hit?.buffer.byteLength ?? 0;
        count += 1;
      }
    }
    expect(count).toBeGreaterThan(30);
    expect(cache.bytes()).toBe(sum);
    expect(cache.bytes()).toBeLessThanOrEqual(NOTE_CACHE.maxBytes);
  });
});

/** A fake context for the voice: buffers and sources record what was started, when, how fast and how loud. */
function voiceRig() {
  type FakeBuffer = { readonly data: Float32Array; copyToChannel(pcm: Float32Array): void };
  const started: { when: number; rate: number; gain: number; buffer: Float32Array }[] = [];
  const out: NodeLike = { connect: () => undefined, disconnect: () => undefined };
  /** Every gain made: a source finds its velocity by the node it was connected to. */
  const gains: { readonly gain: { value: number }; connect(to: NodeLike): unknown; disconnect(): void }[] = [];
  const ctx = {
    createBuffer: (length: number): FakeBuffer => {
      const data = new Float32Array(length);
      return {
        data,
        copyToChannel: (pcm: Float32Array) => {
          data.set(pcm);
        },
      };
    },
    createGain: () => {
      const node = { gain: { value: 1 }, connect: () => undefined, disconnect: () => undefined };
      gains.push(node);
      return node;
    },
    createBufferSource: () => {
      const src = {
        buffer: null as FakeBuffer | null,
        playbackRate: { value: 1 },
        onended: null as (() => void) | null,
        target: null as NodeLike | null,
        connect(to: NodeLike) {
          src.target = to;
          return to;
        },
        disconnect: () => undefined,
        start(when: number) {
          started.push({
            when,
            rate: src.playbackRate.value,
            gain: gains.find((g) => g === src.target)?.gain.value ?? -1,
            buffer: src.buffer?.data ?? new Float32Array(0),
          });
        },
      };
      return src;
    },
  };
  const pending: ((budgetMs: number) => void)[] = [];
  const cache = createNoteCache({
    wrap: (pcm) => {
      const b = ctx.createBuffer(pcm.length);
      b.copyToChannel(pcm);
      return b;
    },
    idle: (s) => {
      pending.push(s);
    },
  });
  return { ctx, out, started, cache, pending, play: pluckVoice(ctx, cache, out) };
}

const note = (pitch: number, vel = 0.5, t = 0): TimedNote => ({
  t,
  dur: 1,
  part: 'p',
  instrument: 'bandura',
  pitch,
  vel,
});

const cents = (rate: number): number => 1200 * Math.log2(rate);

describe('pluckVoice', () => {
  it('skips a note whose buffer is not ready, then plays it from the cache at its pitch and velocity; only plucks', () => {
    const v = voiceRig();
    v.play(note(64), 1);
    expect(v.started).toEqual([]);
    drainAll(v.pending);
    v.play(note(64, 0.6), 2);
    expect(v.started).toHaveLength(1);
    const s = v.started[0];
    expect(s?.when).toBe(2);
    // The bucket's rate, give or take the seeded detune; the velocity, give or take the seeded jitter.
    const base = 2 ** ((64 - middleOf(bucketOf(64))) / 12);
    expect(Math.abs(cents((s?.rate ?? 0) / base))).toBeLessThanOrEqual(PLUCK_VARY.detuneCents + 1e-9);
    expect(s?.gain).toBeLessThanOrEqual(0.6);
    expect(s?.gain).toBeGreaterThanOrEqual(0.6 * (1 - PLUCK_VARY.gainJitter));
    expect(s?.buffer).toEqual(renderNote('bandura', bucketOf(64)));
    // Not plucked (a live voice, M7-05+): not this voice's note, nothing queued.
    v.play({ ...note(64), instrument: 'drone' }, 3);
    expect(v.started).toHaveLength(1);
    expect(v.cache.pending()).toBe(0);
  });

  it('repeated notes of one bucket are not machine-gun copies: a seeded, reproducible variation', () => {
    const v = voiceRig();
    v.play(note(64), 0);
    drainAll(v.pending);
    for (let k = 0; k < 8; k++) v.play(note(64, 0.6, k * 0.5), k * 0.5);
    v.play(note(64, 0.6, 0), 9);
    const rates = v.started.map((s) => s.rate);
    expect(new Set(rates.slice(0, 8)).size).toBeGreaterThan(4);
    expect(new Set(v.started.slice(0, 8).map((s) => s.gain)).size).toBeGreaterThan(4);
    // The same note (same time, part, pitch) varies the same way every time.
    expect(rates[8]).toBe(rates[0]);
    expect(v.started[8]?.gain).toBe(v.started[0]?.gain);
  });
});

describe('residentCaches (M7-08)', () => {
  it('keeps the most recently used `max` caches: a land-view round trip finds its cache, a third land evicts the oldest', () => {
    const made: string[] = [];
    const caches = residentCaches<{ id: string }>(2);
    const get = (id: string) =>
      caches.get(id, () => {
        made.push(id);
        return { id };
      });
    const k = get('khortytsia');
    get('velykyi-luh');
    // Back to land 1: the same cache, nothing made again.
    expect(get('khortytsia')).toBe(k);
    expect(made).toEqual(['khortytsia', 'velykyi-luh']);
    // A third: the least recently used (land 2) goes.
    get('bazavluk');
    expect([...caches.values()].map((c) => c.id).sort()).toEqual(['bazavluk', 'khortytsia']);
    get('velykyi-luh');
    expect(made).toEqual(['khortytsia', 'velykyi-luh', 'bazavluk', 'velykyi-luh']);
    expect([...caches.values()]).toHaveLength(2);
  });

  it('three wanted themes in a row: the playing one stays resident, two at most, and a dropped cache is cancelled', () => {
    const dropped: string[] = [];
    const caches = residentCaches<{ id: string }>(2, (c) => dropped.push(c.id));
    const get = (id: string, keep?: string) => caches.get(id, () => ({ id }), keep);
    // Land 1 plays; land 2 is wanted (its cache prepared, not ready yet), then land 3.
    get('khortytsia');
    get('velykyi-luh', 'khortytsia');
    get('bazavluk', 'khortytsia');
    expect([...caches.values()].map((c) => c.id).sort()).toEqual(['bazavluk', 'khortytsia']);
    expect(dropped).toEqual(['velykyi-luh']);
    get('velykyi-luh', 'khortytsia');
    expect([...caches.values()]).toHaveLength(2);
    expect([...caches.values()].map((c) => c.id)).toContain('khortytsia');
    expect(dropped).toEqual(['velykyi-luh', 'bazavluk']);
  });
});

describe('NoteCache.cancel (M7-08)', () => {
  it('drops the queue: no slice runs after it, nothing pending, nothing more made', () => {
    const slices: ((budget: number) => void)[] = [];
    const cache = createNoteCache({
      wrap: (pcm) => pcm,
      now: () => 0,
      idle: (slice) => slices.push(slice),
    });
    cache.prepare(TINY);
    expect(cache.pending()).toBeGreaterThan(0);
    cache.cancel();
    expect(cache.pending()).toBe(0);
    for (const s of slices.splice(0)) s(NOTE_CACHE.sliceMs);
    expect(cache.bytes()).toBe(0);
    expect(slices).toEqual([]);
    // A cancelled cache asks for nothing more.
    expect(cache.get('bandura', 62)).toBeNull();
    expect(slices).toEqual([]);
  });
});
