// M7-04: the note cache (ADR 025, SPEC §7.1 / §12.4). One Karplus–Strong buffer per (instrument, pitch bucket of 3
// semitones), played at a `playbackRate` within ±1 semitone; made in idle slices of ≤ NOTE_CACHE.sliceMs on an injected
// clock; a note whose buffer is not ready is skipped (never awaited); every buffer of both M7 themes ≤ 8 MB.
import { describe, expect, it } from 'vitest';
import { NOTE_CACHE, PLUCK, PLUCKED } from '../../../src/audio/config.ts';
import { pluck } from '../../../src/audio/dsp/pluck.ts';
import type { NodeLike } from '../../../src/audio/manager.ts';
import { createNoteCache, pluckVoice, renderNote, type NoteCacheOptions } from '../../../src/audio/noteCache.ts';
import type { Plucked, TimedNote } from '../../../src/audio/song.ts';
import { KHORTYTSIA_SIZED, LUH_SIZED, TINY } from './songs.ts';

/** A clock the test moves and an idle queue it drains one slice at a time (with the budget the browser would give). */
function rig(costMs = 0.5, budget: number = NOTE_CACHE.sliceMs) {
  let now = 0;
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
      now += costMs;
      made.push(`${instrument}:${String(bucket)}`);
      return new Float32Array(8);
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

const bucket = (pitch: number): number => Math.floor(pitch / NOTE_CACHE.bucketSemitones);

describe('createNoteCache', () => {
  it('a note is not ready until its slice ran; then its bucket buffer plays it within ±1 semitone', () => {
    const r = rig();
    r.cache.prepare(TINY);
    expect(r.cache.get('bandura', 62)).toBeNull();
    r.drain();
    for (const pitch of [60, 61, 62, 63, 64, 65, 69]) {
      const hit = r.cache.get('bandura', pitch);
      expect(hit, String(pitch)).not.toBeNull();
      const center = bucket(pitch) * NOTE_CACHE.bucketSemitones + 1;
      expect(hit?.rate).toBeCloseTo(2 ** ((pitch - center) / 12), 12);
      expect(Math.abs(12 * Math.log2(hit?.rate ?? 0))).toBeLessThanOrEqual(1 + 1e-9);
    }
    // Same bucket → the same buffer; the bucket's neighbour → another one.
    expect(r.cache.get('bandura', 60)?.buffer).toBe(r.cache.get('bandura', 62)?.buffer);
    expect(r.cache.get('bandura', 63)?.buffer).not.toBe(r.cache.get('bandura', 62)?.buffer);
  });

  it('prepares only the plucked parts of a song, each bucket once, soonest first', () => {
    const r = rig();
    r.cache.prepare(TINY);
    r.cache.prepare(TINY);
    r.drain();
    // TINY's bandura plays 62, 65, 69, 67 in that order (its bar-4 note 60 is in no section): buckets 20, 21, 23, 22.
    expect(r.made).toEqual(['bandura:20', 'bandura:21', 'bandura:23', 'bandura:22']);
    expect(r.cache.pending()).toBe(0);
  });

  it('a slice stops before it would pass its budget, and always makes progress', () => {
    const r = rig(1.5);
    r.cache.prepare(KHORTYTSIA_SIZED);
    const total = r.cache.pending();
    expect(total).toBeGreaterThan(10);
    r.drain();
    expect(r.cache.pending()).toBe(0);
    for (const ms of r.work) expect(ms).toBeLessThanOrEqual(NOTE_CACHE.sliceMs);
    // 1.5 ms a buffer in a 4 ms budget: two per slice, not three (4.5 ms).
    expect(r.work.slice(0, -1).every((ms) => ms === 3)).toBe(true);
  });

  it('honours a smaller idle budget, and a buffer dearer than a slice still gets made, one per slice', () => {
    const tight = rig(1.5, 2);
    tight.cache.prepare(TINY);
    tight.drain();
    expect(tight.work).toEqual([1.5, 1.5, 1.5, 1.5]);
    const dear = rig(6);
    dear.cache.prepare(TINY);
    dear.drain();
    expect(dear.work).toEqual([6, 6, 6, 6]);
    expect(dear.cache.pending()).toBe(0);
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
    expect(r.made).toEqual([`bandura:${String(bucket(low))}`]);
    expect(r.cache.get('bandura', low)).not.toBeNull();
    expect(r.cache.get('bandura', low - 1)).toBeNull();
    expect(r.cache.get('bandura', high + 1)).toBeNull();
    expect(r.cache.pending()).toBe(0);
  });

  it('a note asked for before any prepare queues its bucket and is skipped now', () => {
    const r = rig();
    expect(r.cache.get('kobza', 50)).toBeNull();
    expect(r.cache.pending()).toBe(1);
    r.drain();
    expect(r.cache.get('kobza', 50)).not.toBeNull();
  });

  it('renders a bucket as the seeded pluck of its middle pitch with the instrument tone', () => {
    const b = bucket(62);
    const t = PLUCKED.bandura;
    const pcm = renderNote('bandura', b);
    const hz = 440 * 2 ** ((b * NOTE_CACHE.bucketSemitones + 1 - 69) / 12);
    expect(pcm).toEqual(
      pluck({ hz, decay: t.decay, bright: t.bright, sr: PLUCK.sampleRate, seed: t.seed + b, sec: t.sec }),
    );
    expect(renderNote('bandura', b)).toEqual(pcm);
    expect(renderNote('kobza', b)).not.toEqual(pcm);
  });

  it('holds every buffer of both M7 themes in ≤ 8 MB (range-sized stand-ins)', () => {
    let pending: ((budgetMs: number) => void)[] = [];
    const cache = createNoteCache({
      wrap: (pcm) => pcm,
      idle: (s) => {
        pending.push(s);
      },
    });
    cache.prepare(KHORTYTSIA_SIZED);
    cache.prepare(LUH_SIZED);
    while (pending.length > 0) {
      const run = pending;
      pending = [];
      for (const s of run) s(Number.POSITIVE_INFINITY);
    }
    expect(cache.pending()).toBe(0);
    let sum = 0;
    let count = 0;
    for (const instrument of Object.keys(PLUCKED) as Plucked[]) {
      const { low, high } = PLUCKED[instrument];
      for (let b = bucket(low); b <= bucket(high); b++) {
        const hit = cache.get(instrument, Math.min(high, Math.max(low, b * NOTE_CACHE.bucketSemitones + 1)));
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
  return { ctx, out, started };
}

const note = (pitch: number, vel = 0.5): TimedNote => ({ t: 0, dur: 1, part: 'p', instrument: 'bandura', pitch, vel });

describe('pluckVoice', () => {
  it('skips a note whose buffer is not ready, then plays it from the cache at its rate and velocity; only plucks', () => {
    const v = voiceRig();
    const pending: ((budgetMs: number) => void)[] = [];
    const cache = createNoteCache({
      wrap: (pcm) => {
        const b = v.ctx.createBuffer(pcm.length);
        b.copyToChannel(pcm);
        return b;
      },
      idle: (s) => {
        pending.push(s);
      },
    });
    const play = pluckVoice(v.ctx, cache, v.out);
    play(note(64), 1);
    expect(v.started).toEqual([]);
    for (const s of pending.splice(0)) s(NOTE_CACHE.sliceMs);
    play(note(64, 0.6), 2);
    expect(v.started).toHaveLength(1);
    const s = v.started[0];
    expect(s?.when).toBe(2);
    expect(s?.rate).toBeCloseTo(2 ** ((64 - (bucket(64) * 3 + 1)) / 12), 12);
    expect(s?.gain).toBe(0.6);
    expect(s?.buffer).toEqual(renderNote('bandura', bucket(64)));
    // Not plucked (a live voice, M7-05+): not this voice's note, nothing queued.
    play({ ...note(64), instrument: 'drone' }, 3);
    expect(v.started).toHaveLength(1);
    expect(cache.pending()).toBe(0);
  });
});
