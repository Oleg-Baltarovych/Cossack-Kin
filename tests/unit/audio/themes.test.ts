// M7-05…M7-07: the land themes (SPEC §7.1: a 90–180 s loop per land; the night a quieter, slower variation of the same
// melody, Q11) are valid data, by day and by night — every note in its instrument's range and in the mode, each flute
// one breath at a time, a drone (if the theme has one) unbroken, the loop length in the window, the order list using
// the whole score, the note caches of the themes within their memory budget, each theme loaded by its own song loader.
import { describe, expect, it } from 'vitest';
import { LIVE_RANGE, MUSIC, NOTE_CACHE, PLUCK, PLUCKED, THEME } from '../../../src/audio/config.ts';
import { bucketOf } from '../../../src/audio/noteCache.ts';
import { loopSecOf, notesIn } from '../../../src/audio/scheduler.ts';
import type { Instrument, Plucked, Scale, Song, Variant } from '../../../src/audio/song.ts';
import { KHORTYTSIA } from '../../../src/audio/songs/khortytsia.ts';
import { SONGS, songOf, type SongId } from '../../../src/audio/songs/index.ts';
import { VELYKYI_LUH } from '../../../src/audio/songs/velykyi-luh.ts';

const SCALES: Record<Scale, readonly number[]> = {
  ionian: [0, 2, 4, 5, 7, 9, 11],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  aeolian: [0, 2, 3, 5, 7, 8, 10],
};

const isPlucked = (i: Instrument): i is Plucked => Object.hasOwn(PLUCKED, i);
const rangeOf = (i: Instrument): { low: number; high: number } => (isPlucked(i) ? PLUCKED[i] : LIVE_RANGE[i]);
const FLUTES: readonly Instrument[] = ['sopilka', 'reedFlute'];

const VARIANTS: readonly Variant[] = ['day', 'night'];
/** SPEC §7.1: each land's loop lasts 90–180 s. */
const LOOP_SEC = { min: 90, max: 180 } as const;

const THEMES: readonly (readonly [SongId, Song])[] = [
  ['khortytsia', KHORTYTSIA],
  ['velykyi-luh', VELYKYI_LUH],
];

/** The note-cache bytes of a song's plucked buckets over one loop of a variant, by bucket key. */
function buckets(song: Song, variant: Variant): Map<string, Plucked> {
  const out = new Map<string, Plucked>();
  for (const n of notesIn(song, 0, loopSecOf(song, variant), variant))
    if (isPlucked(n.instrument)) out.set(`${n.instrument}:${String(bucketOf(n.pitch))}`, n.instrument);
  return out;
}
const bytesOf = (b: ReadonlyMap<string, Plucked>): number =>
  [...b.values()].reduce((sum, i) => sum + Math.round(PLUCKED[i].sec * PLUCK.sampleRate) * 4, 0);

describe('Khortytsia theme', () => {
  it('is the land-1 song of SPEC §7.1: D Dorian, bandura + sopilka + drone', () => {
    expect(KHORTYTSIA.mode).toEqual({ tonic: 62, scale: 'dorian' });
    expect(new Set(KHORTYTSIA.parts.map((p) => p.instrument))).toEqual(new Set(['bandura', 'sopilka', 'drone']));
  });
});

describe('Velykyi Luh theme', () => {
  it('is the land-2 song of SPEC §7.1: tsymbaly + sopilka + reed flute, a mode and metre of its own', () => {
    expect(new Set(VELYKYI_LUH.parts.map((p) => p.instrument))).toEqual(new Set(['tsymbaly', 'sopilka', 'reedFlute']));
    // Not Khortytsia's character: another mode (or tonic) and another metre.
    expect(VELYKYI_LUH.mode).not.toEqual(KHORTYTSIA.mode);
    expect(VELYKYI_LUH.meter).not.toEqual(KHORTYTSIA.meter);
  });

  it('both flutes carry the melody somewhere in the loop', () => {
    const day = notesIn(VELYKYI_LUH, 0, loopSecOf(VELYKYI_LUH, 'day'), 'day');
    for (const flute of FLUTES) expect(day.filter((n) => n.instrument === flute).length).toBeGreaterThan(16);
  });
});

describe.each(THEMES)('%s theme', (id, song) => {
  const steps = song.bars * song.meter.steps;

  it('its lazy loader gives the same data, and the land of the same id picks it', async () => {
    expect(await SONGS[id]()).toBe(song);
    expect(songOf(id)).toBe(id);
    expect(new Set(song.parts.map((p) => p.id)).size).toBe(song.parts.length);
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

  it.each(VARIANTS)('each flute part is one breath at a time over the loop seam by %s', (variant) => {
    const loop = loopSecOf(song, variant);
    // Two loops played: a note that ran over a section end or the seam would overlap the next one.
    const all = notesIn(song, 0, 2 * loop, variant);
    const parts = song.parts.filter((p) => FLUTES.includes(p.instrument));
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) {
      const notes = all.filter((n) => n.part === part.id);
      expect(notes.length).toBeGreaterThan(0);
      notes.forEach((n, i) => {
        const next = notes[i + 1];
        if (next) expect(n.t + n.dur, `${part.id} overlap at ${n.t.toFixed(2)} s`).toBeLessThanOrEqual(next.t + 1e-9);
      });
    }
  });

  it.each(VARIANTS)('a drone is unbroken over every order-list seam and the loop seam by %s', (variant) => {
    const loop = loopSecOf(song, variant);
    const drone = notesIn(song, 0, 2 * loop, variant).filter((n) => n.instrument === 'drone');
    if (!song.parts.some((p) => p.instrument === 'drone')) {
      expect(drone).toEqual([]);
      return;
    }
    expect(drone[0]?.t).toBe(0);
    drone.forEach((n, i) => {
      const next = drone[i + 1];
      // Each note ends where the next starts: a same-pitch note extends the held voice, another one takes over.
      if (next) expect(n.t + n.dur, `gap after ${n.t.toFixed(2)} s`).toBeCloseTo(next.t, 6);
    });
  });

  it('no flute note runs over a section end (the order list cuts there)', () => {
    const ends = new Set(song.sections.map((s) => (s.at + s.bars) * song.meter.steps));
    for (const part of song.parts.filter((p) => FLUTES.includes(p.instrument)))
      for (const [step, , len] of part.notes)
        for (const end of ends)
          if (step < end) expect(step + len <= end || step >= end, `${part.id} step ${String(step)}`).toBe(true);
  });

  it('the night is the same melody, slower, quieter, with fewer voices and more reverb (Q11)', () => {
    const { night } = song;
    expect(night.tempo).toBeLessThan(1);
    expect(night.gain).toBeGreaterThan(0);
    expect(night.gain).toBeLessThan(1);
    expect(night.reverb).toBeGreaterThan(MUSIC.reverb.day);
    expect(night.reverb).toBeLessThanOrEqual(1);
    for (const m of night.mute) expect(song.parts.map((p) => p.id)).toContain(m);
    // Fewer voices, never the melody: the flutes' notes play by night as by day.
    expect(night.mute.length).toBeGreaterThan(0);
    const melody = (v: Variant) =>
      notesIn(song, 0, loopSecOf(song, v), v)
        .filter((n) => FLUTES.includes(n.instrument))
        .map((n) => `${n.part}:${String(n.pitch)}`);
    expect(melody('night')).toEqual(melody('day'));
    const count = (v: Variant) => notesIn(song, 0, loopSecOf(song, v), v).length;
    expect(count('night')).toBeLessThan(count('day'));
  });

  it.each(VARIANTS)('its note cache fits NOTE_CACHE.maxBytes by %s', (variant) => {
    const b = buckets(song, variant);
    expect(b.size).toBeGreaterThan(0);
    expect(bytesOf(b)).toBeLessThanOrEqual(NOTE_CACHE.maxBytes);
  });
});

describe('the themes together', () => {
  it('the THEME.residentSongs largest note caches resident at once (a crossfade, M7-08) fit NOTE_CACHE.maxBytes', () => {
    // Each cache is its own (two themes on the same instrument hold the buffers twice).
    const sizes = THEMES.map(([, song]) => bytesOf(buckets(song, 'day'))).sort((a, b) => b - a);
    expect(sizes.length).toBeGreaterThanOrEqual(THEME.residentSongs);
    const resident = sizes.slice(0, THEME.residentSongs).reduce((a, b) => a + b, 0);
    expect(resident).toBeLessThanOrEqual(NOTE_CACHE.maxBytes);
  });

  it('a land with no theme and no land at all pick none', () => {
    expect(songOf(undefined)).toBeUndefined();
    expect(songOf('bazavluk')).toBeUndefined();
    expect(songOf('toString')).toBeUndefined();
  });
});
