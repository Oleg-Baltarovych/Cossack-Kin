// M7-08/09: which theme plays (SPEC §7.1/§7.2: the land whose world is on screen — a land on view too, Q7 — by day or
// by night), the night band's hysteresis (a time wobbling around the key does not switch the music), and the
// crossfade's plan (on a bar line, 1.5 s, every level change a ramp — AC 1, AC 4).
import { describe, expect, it } from 'vitest';
import { MIX, THEME } from '../../../src/audio/config.ts';
import { crossfadePlan, isNight, sameTheme, themeOf, variantAt } from '../../../src/audio/theme.ts';

/** The sky's keys as the render gives them (`SoundScene.sky`, from render/atmosphere/skyKeys.ts). */
const SKY = { dusk: 21 * 60, night: 23 * 60, dawn: 5 * 60 + 30 };
const BAND = THEME.nightBandMin;

describe('themeOf', () => {
  it('the land on screen picks the song, in the variant given', () => {
    expect(themeOf('khortytsia', 'day')).toEqual({ song: 'khortytsia', variant: 'day' });
    expect(themeOf('velykyi-luh', 'night')).toEqual({ song: 'velykyi-luh', variant: 'night' });
  });

  it('no world on screen, a land with no theme yet, or no variant: none (the music playing goes on)', () => {
    expect(themeOf(undefined, 'night')).toBeUndefined();
    expect(themeOf('bazavluk', 'day')).toBeUndefined();
    expect(themeOf('khortytsia', undefined)).toBeUndefined();
  });

  it('sameTheme compares song and variant', () => {
    expect(sameTheme({ song: 'khortytsia', variant: 'day' }, { song: 'khortytsia', variant: 'day' })).toBe(true);
    expect(sameTheme({ song: 'khortytsia', variant: 'day' }, { song: 'khortytsia', variant: 'night' })).toBe(false);
    expect(sameTheme({ song: 'khortytsia', variant: 'day' }, { song: 'velykyi-luh', variant: 'day' })).toBe(false);
  });
});

describe('isNight: the sky’s night, from its night key to its dawn key (around midnight)', () => {
  it.each([
    [13 * 60, false],
    [22 * 60, false],
    [23 * 60, true],
    [0, true],
    [5 * 60 + 29, true],
    [5 * 60 + 30, false],
  ])('%d min → %s', (m, night) => {
    expect(isNight(m, SKY)).toBe(night);
  });
});

describe('variantAt (the night band’s hysteresis, M7-09)', () => {
  it('the first read takes the sky’s side at once: a night start plays the night, dusk plays the day', () => {
    expect(variantAt(23 * 60, SKY, undefined)).toBe('night');
    expect(variantAt(2 * 60, SKY, undefined)).toBe('night');
    expect(variantAt(21 * 60 + 30, SKY, undefined)).toBe('day');
    expect(variantAt(13 * 60, SKY, undefined)).toBe('day');
  });

  it('a time wobbling around the night key never switches the variant, either way', () => {
    let held: 'day' | 'night' = 'day';
    for (let i = 0; i < 40; i++) {
      held = variantAt(SKY.night + (i % 2 === 0 ? 1 : -1) * (BAND - 0.5) * ((i % 5) / 4), SKY, held);
      expect(held, `step ${String(i)}`).toBe('day');
    }
    let night: 'day' | 'night' = 'night';
    for (let i = 0; i < 40; i++) {
      night = variantAt(SKY.dawn + (i % 2 === 0 ? 1 : -1) * (BAND - 0.5), SKY, night);
      expect(night, `step ${String(i)}`).toBe('night');
    }
  });

  it(`switches once the time is THEME.nightBandMin (${String(BAND)}) past an edge: into the night, back at dawn`, () => {
    expect(variantAt(SKY.night + BAND - 0.1, SKY, 'day')).toBe('day');
    expect(variantAt(SKY.night + BAND, SKY, 'day')).toBe('night');
    expect(variantAt(SKY.dawn + BAND - 0.1, SKY, 'night')).toBe('night');
    expect(variantAt(SKY.dawn + BAND, SKY, 'night')).toBe('day');
    // Deep in the other side (a `?time=` jump): at once.
    expect(variantAt(13 * 60, SKY, 'night')).toBe('day');
    expect(variantAt(1 * 60, SKY, 'day')).toBe('night');
  });

  it('within the band on the side already held: kept (no switch back from just past the edge)', () => {
    expect(variantAt(SKY.night - 1, SKY, 'night')).toBe('night');
    expect(variantAt(SKY.dawn - 1, SKY, 'day')).toBe('day');
  });
});

describe('crossfadePlan', () => {
  const SEC = THEME.crossfadeMs / 1000;

  it('starts on the bar line given, lasts THEME.crossfadeMs; the old level falls to 0, the new one goes from the old level to its own', () => {
    const p = crossfadePlan(10, 12.5, { from: 1, to: 0.7 });
    expect(p.at).toBe(12.5);
    expect(p.end).toBeCloseTo(12.5 + SEC, 12);
    expect(p.out).toEqual([
      ['set', 1, 12.5],
      ['ramp', 0, p.end],
    ]);
    expect(p.in).toEqual([
      ['set', 1, 12.5],
      ['ramp', 0.7, p.end],
    ]);
    // The old one's nodes go once it is silent.
    expect(p.release).toBeGreaterThan(p.end);
    expect(p.release - p.end).toBeCloseTo(THEME.releaseMarginMs / 1000, 12);
  });

  it('every ramp lasts at least MIX.minRampMs and starts where its anchor is (no jump)', () => {
    for (const [from, to] of [
      [1, 0.7],
      [0.7, 1],
      [0.7, 0.7],
    ] as const) {
      const p = crossfadePlan(0, 3, { from, to });
      for (const pts of [p.out, p.in]) {
        const [set, ramp] = pts;
        expect(set?.[0]).toBe('set');
        expect(ramp?.[0]).toBe('ramp');
        expect((ramp?.[2] ?? 0) - (set?.[2] ?? 0)).toBeGreaterThanOrEqual(MIX.minRampMs / 1000);
        expect(set?.[1]).toBe(from);
      }
    }
  });

  it('a bar line in the past is a bug, not a crossfade that jumps', () => {
    expect(() => crossfadePlan(10, 9.99, { from: 1, to: 1 })).toThrow(RangeError);
  });
});
