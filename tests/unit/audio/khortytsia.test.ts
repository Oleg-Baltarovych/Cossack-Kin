// M7-05 / M7-06: the Khortytsia theme (SPEC §7.1: Dorian; bandura, sopilka, drone; a 90–180 s loop; the night a quieter,
// slower variation of the same melody, Q11) is valid data, by day and by night — every note in its instrument's range
// and in the mode, the sopilka one breath at a time, the loop length in the window, the order list using the whole
// score, the note cache of the theme within its memory budget.
import { describe, expect, it } from 'vitest';
import { LIVE_RANGE, MUSIC, NOTE_CACHE, PLUCK, PLUCKED } from '../../../src/audio/config.ts';
import { bucketOf } from '../../../src/audio/noteCache.ts';
import { loopSecOf, notesIn } from '../../../src/audio/scheduler.ts';
import type { Instrument, Plucked, Scale, Song, Variant } from '../../../src/audio/song.ts';
import { KHORTYTSIA } from '../../../src/audio/songs/khortytsia.ts';
import { SONGS } from '../../../src/audio/songs/index.ts';

const SCALES: Record<Scale, readonly number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
};

const isPlucked = (i: Instrument): i is Plucked => Object.hasOwn(PLUCKED, i);
const rangeOf = (i: Instrument): { low: number; high: number } => (isPlucked(i) ? PLUCKED[i] : LIVE_RANGE[i]);

const song: Song = KHORTYTSIA;
const steps = song.bars * song.meter.steps;
const VARIANTS: readonly Variant[] = ['day', 'night'];
/** SPEC §7.1: each land's loop lasts 90–180 s. */
const LOOP_SEC = { min: 90, max: 180 } as const;

describe('Khortytsia theme', () => {
  it('is the land-1 song of SPEC §7.1: D Dorian, bandura + sopilka + drone', async () => {
    expect(song.mode).toEqual({ tonic: 62, scale: 'dorian' });
    expect(new Set(song.parts.map((p) => p.instrument))).toEqual(new Set(['bandura', 'sopilka', 'drone']));
    expect(new Set(song.parts.map((p) => p.id)).size).toBe(song.parts.length);
    // The lazy loader gives the same data.
    expect(await SONGS.khortytsia()).toBe(KHORTYTSIA);
  });

  it.each(VARIANTS)('loops in 90–180 s by %s', (variant) => {
    const sec = loopSecOf(song, variant);
    expect(sec).toBeGreaterThanOrEqual(LOOP_SEC.min);
    expect(sec).toBeLessThanOrEqual(LOOP_SEC.max);
  });

  it('the order list plays every bar of the score, each section inside it', () => {
    const played = new Set<number>();
    for (const s of song.sections) {
      expect(s.at).toBeGreaterThanOrEqual(0);
      expect(s.bars).toBeGreaterThan(0);
      expect(s.at + s.bars).toBeLessThanOrEqual(song.bars);
      for (let b = s.at; b < s.at + s.bars; b++) played.add(b);
    }
    expect(played.size).toBe(song.bars);
  });

  it('every note sits in the score, in its instrument range and in the mode', () => {
    const pcs = SCALES[song.mode.scale].map((d) => (song.mode.tonic + d) % 12);
    for (const part of song.parts) {
      const { low, high } = rangeOf(part.instrument);
      for (const [step, pitch, len, vel] of part.notes) {
        const where = `${part.id} step ${String(step)} pitch ${String(pitch)}`;
        expect(Number.isInteger(step) && step >= 0 && step < steps, where).toBe(true);
        expect(Number.isInteger(len) && len > 0, where).toBe(true);
        expect(vel > 0 && vel <= 1, where).toBe(true);
        expect(pitch >= low && pitch <= high, `${where} outside ${String(low)}–${String(high)}`).toBe(true);
        expect(pcs, `${where} not in ${song.mode.scale}`).toContain(pitch % 12);
      }
    }
  });

  it.each(VARIANTS)('the sopilka is one breath at a time over the loop seam by %s', (variant) => {
    const loop = loopSecOf(song, variant);
    // Two loops played: a note that ran over a section end or the seam would overlap the next one.
    const notes = notesIn(song, 0, 2 * loop, variant).filter((n) => n.instrument === 'sopilka');
    expect(notes.length).toBeGreaterThan(0);
    notes.forEach((n, i) => {
      const next = notes[i + 1];
      if (next) expect(n.t + n.dur, `overlap at ${n.t.toFixed(2)} s`).toBeLessThanOrEqual(next.t + 1e-9);
    });
  });

  it.each(VARIANTS)('the drone is unbroken over every order-list seam and the loop seam by %s', (variant) => {
    const loop = loopSecOf(song, variant);
    const drone = notesIn(song, 0, 2 * loop, variant).filter((n) => n.instrument === 'drone');
    expect(drone[0]?.t).toBe(0);
    drone.forEach((n, i) => {
      const next = drone[i + 1];
      // Each note ends where the next starts: a same-pitch note extends the held voice, another one takes over.
      if (next) expect(n.t + n.dur, `gap after ${n.t.toFixed(2)} s`).toBeCloseTo(next.t, 6);
    });
  });

  it('no sopilka note runs over a section end (the order list cuts there)', () => {
    const ends = new Set(song.sections.map((s) => (s.at + s.bars) * song.meter.steps));
    for (const part of song.parts.filter((p) => p.instrument === 'sopilka'))
      for (const [step, , len] of part.notes)
        for (const end of ends)
          if (step < end) expect(step + len <= end || step >= end, `step ${String(step)}`).toBe(true);
  });

  it('the night is the same melody, slower, quieter, with fewer voices and more reverb (Q11)', () => {
    const { night } = song;
    expect(night.tempo).toBeLessThan(1);
    expect(night.gain).toBeGreaterThan(0);
    expect(night.gain).toBeLessThan(1);
    expect(night.reverb).toBeGreaterThan(MUSIC.reverb.day);
    expect(night.reverb).toBeLessThanOrEqual(1);
    for (const id of night.mute) expect(song.parts.map((p) => p.id)).toContain(id);
    // Fewer voices, never the melody: the sopilka's notes play by night as by day.
    expect(night.mute.length).toBeGreaterThan(0);
    const melody = (v: Variant) =>
      notesIn(song, 0, loopSecOf(song, v), v)
        .filter((n) => n.instrument === 'sopilka')
        .map((n) => n.pitch);
    expect(melody('night')).toEqual(melody('day'));
    const count = (v: Variant) => notesIn(song, 0, loopSecOf(song, v), v).length;
    expect(count('night')).toBeLessThan(count('day'));
  });

  it.each(VARIANTS)('its note cache fits NOTE_CACHE.maxBytes by %s', (variant) => {
    const buckets = new Map<string, Plucked>();
    for (const n of notesIn(song, 0, loopSecOf(song, variant), variant))
      if (isPlucked(n.instrument)) buckets.set(`${n.instrument}:${String(bucketOf(n.pitch))}`, n.instrument);
    const bytes = [...buckets.values()].reduce((sum, i) => sum + Math.round(PLUCKED[i].sec * PLUCK.sampleRate) * 4, 0);
    expect(buckets.size).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(NOTE_CACHE.maxBytes);
  });
});
