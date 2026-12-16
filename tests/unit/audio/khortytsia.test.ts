// M7-05: the Khortytsia theme sketch (SPEC §7.1: Dorian; bandura, sopilka, drone) is valid data — every note in its
// instrument's range and in the mode, the sopilka one breath at a time, the order list 16–32 bars, the note cache of
// the theme within its memory budget.
import { describe, expect, it } from 'vitest';
import { LIVE_RANGE, NOTE_CACHE, PLUCK, PLUCKED } from '../../../src/audio/config.ts';
import { bucketOf } from '../../../src/audio/noteCache.ts';
import { loopSecOf, notesIn } from '../../../src/audio/scheduler.ts';
import type { Instrument, Scale, Song } from '../../../src/audio/song.ts';
import { KHORTYTSIA } from '../../../src/audio/songs/khortytsia.ts';
import { SONGS } from '../../../src/audio/songs/index.ts';

const SCALES: Record<Scale, readonly number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
};

const rangeOf = (i: Instrument): { low: number; high: number } =>
  Object.hasOwn(PLUCKED, i) ? PLUCKED[i as keyof typeof PLUCKED] : LIVE_RANGE[i as keyof typeof LIVE_RANGE];

const song: Song = KHORTYTSIA;
const steps = song.bars * song.meter.steps;

describe('Khortytsia theme sketch', () => {
  it('is the land-1 song of SPEC §7.1: D Dorian, bandura + sopilka + drone', async () => {
    expect(song.mode.scale).toBe('dorian');
    expect(new Set(song.parts.map((p) => p.instrument))).toEqual(new Set(['bandura', 'sopilka', 'drone']));
    expect(new Set(song.parts.map((p) => p.id)).size).toBe(song.parts.length);
    // The lazy loader gives the same data.
    expect(await SONGS.khortytsia()).toBe(KHORTYTSIA);
  });

  it('plays 16–32 bars per loop, every section inside the score', () => {
    const bars = song.sections.reduce((n, s) => n + s.bars, 0);
    expect(bars).toBeGreaterThanOrEqual(16);
    expect(bars).toBeLessThanOrEqual(32);
    for (const s of song.sections) {
      expect(s.at).toBeGreaterThanOrEqual(0);
      expect(s.at + s.bars).toBeLessThanOrEqual(song.bars);
    }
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

  it('the sopilka is one breath at a time, and no sopilka note runs over a section end (the order list cuts there)', () => {
    const ends = new Set(song.sections.map((s) => (s.at + s.bars) * song.meter.steps));
    for (const part of song.parts.filter((p) => p.instrument === 'sopilka')) {
      const notes = [...part.notes].sort((a, b) => a[0] - b[0]);
      notes.forEach(([step, , len], i) => {
        const next = notes[i + 1];
        if (next) expect(step + len, `overlap at ${String(step)}`).toBeLessThanOrEqual(next[0]);
        for (const end of ends) if (step < end) expect(step + len <= end || step >= end).toBe(true);
      });
    }
  });

  it('the night variant mutes only parts the song has', () => {
    for (const id of song.night.mute) expect(song.parts.map((p) => p.id)).toContain(id);
  });

  it('its note cache fits NOTE_CACHE.maxBytes', () => {
    const buckets = new Set<string>();
    for (const n of notesIn(song, 0, loopSecOf(song, 'day'), 'day'))
      if (Object.hasOwn(PLUCKED, n.instrument)) buckets.add(`${n.instrument}:${String(bucketOf(n.pitch))}`);
    const bytes = [...buckets].reduce((sum, key) => {
      const tone = PLUCKED[key.split(':')[0] as keyof typeof PLUCKED];
      return sum + Math.round(tone.sec * PLUCK.sampleRate) * 4;
    }, 0);
    expect(buckets.size).toBeGreaterThan(0);
    expect(bytes).toBeLessThanOrEqual(NOTE_CACHE.maxBytes);
  });
});
