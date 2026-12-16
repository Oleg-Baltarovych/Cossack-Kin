// M7-08: which theme plays (SPEC §7.1/§7.2: the land whose world is on screen — a land on view too, Q7 — by day or by
// night), the night boundary's hysteresis (a phase flickering around the key does not switch the music), and the
// crossfade's plan (on a bar line, 1.5 s, every level change a ramp — AC 1, AC 4).
import { describe, expect, it } from 'vitest';
import { MIX, THEME } from '../../../src/audio/config.ts';
import { crossfadePlan, nightGate, sameTheme, themeOf } from '../../../src/audio/theme.ts';

describe('themeOf', () => {
  it('the land on screen picks the song; night plays the night variant, dusk and day the day one', () => {
    expect(themeOf('khortytsia', 'day')).toEqual({ song: 'khortytsia', variant: 'day' });
    expect(themeOf('khortytsia', 'dusk')).toEqual({ song: 'khortytsia', variant: 'day' });
    expect(themeOf('velykyi-luh', 'night')).toEqual({ song: 'velykyi-luh', variant: 'night' });
  });

  it('no phase yet (the UI has not written one): none — the music waits, never a day that the hysteresis would latch', () => {
    expect(themeOf('velykyi-luh', undefined)).toBeUndefined();
  });

  it('no world on screen, or a land with no theme yet: none (the music playing goes on)', () => {
    expect(themeOf(undefined, 'night')).toBeUndefined();
    expect(themeOf('bazavluk', 'day')).toBeUndefined();
  });

  it('sameTheme compares song and variant', () => {
    expect(sameTheme({ song: 'khortytsia', variant: 'day' }, { song: 'khortytsia', variant: 'day' })).toBe(true);
    expect(sameTheme({ song: 'khortytsia', variant: 'day' }, { song: 'khortytsia', variant: 'night' })).toBe(false);
    expect(sameTheme({ song: 'khortytsia', variant: 'day' }, { song: 'velykyi-luh', variant: 'day' })).toBe(false);
  });
});

describe('nightGate (the night boundary’s hysteresis)', () => {
  const HOLD = THEME.nightHoldSec;

  it('the first phase seen holds at once', () => {
    expect(nightGate('night')('night', 0)).toBe('night');
    expect(nightGate('day')('day', 100)).toBe('day');
  });

  it('a phase that flickers around the key never switches the variant', () => {
    const gate = nightGate('day');
    // Night and day by turns, each shorter than the hold, for ten holds' time.
    let t = 0;
    for (let i = 0; i < 40; i++) {
      t += HOLD / 4;
      expect(gate(i % 2 === 0 ? 'night' : 'day', t), `at ${String(t)} s`).toBe('day');
    }
    // Night held a little under the hold, then a day sample: still day, and the hold starts over.
    expect(gate('night', t + 1)).toBe('day');
    expect(gate('night', t + 1 + HOLD - 0.01)).toBe('day');
    expect(gate('day', t + 1 + HOLD)).toBe('day');
    expect(gate('night', t + 2 + HOLD)).toBe('day');
    expect(gate('night', t + 2 + 2 * HOLD - 0.01)).toBe('day');
  });

  it(`a phase held for THEME.nightHoldSec (${String(HOLD)} s) switches, both ways`, () => {
    const gate = nightGate('day');
    expect(gate('night', 10)).toBe('day');
    expect(gate('night', 10 + HOLD / 2)).toBe('day');
    expect(gate('night', 10 + HOLD)).toBe('night');
    expect(gate('night', 10 + 5 * HOLD)).toBe('night');
    expect(gate('day', 200)).toBe('night');
    expect(gate('day', 200 + HOLD)).toBe('day');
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
