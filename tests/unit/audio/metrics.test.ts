// M7-05: the offline-render metrics (`pnpm audio:render`, AC 4–5) on synthetic signals with known answers.
import { describe, expect, it } from 'vitest';
import { CLICK, MIX } from '../../../src/audio/config.ts';
import { dbfs, dcOffset, highpass, measure, peak, rms, stepMax } from '../../../src/audio/dsp/metrics.ts';

const SR = 48_000;

const sine = (hz: number, amp: number, sec: number, offset = 0): Float32Array =>
  Float32Array.from({ length: Math.round(sec * SR) }, (_, i) => offset + amp * Math.sin((2 * Math.PI * hz * i) / SR));

/** `x` with its gain changed at sample `at` from 1 to `to`: at once (`ms` 0) or by a linear ramp of `ms`. */
function gainChange(x: Float32Array, at: number, to: number, ms: number): Float32Array {
  const n = Math.round((ms / 1000) * SR);
  return x.map((v, i) => v * (i < at ? 1 : i >= at + n ? to : 1 + ((to - 1) * (i - at)) / n));
}

describe('level metrics', () => {
  it('peak and RMS of a sine in dBFS', () => {
    const x = sine(441, 0.5, 1);
    expect(dbfs(peak([x]))).toBeCloseTo(-6.02, 1);
    expect(dbfs(rms([x]))).toBeCloseTo(-9.03, 1);
    expect(dbfs(peak([new Float32Array(100)]))).toBe(Number.NEGATIVE_INFINITY);
  });

  it('peak and DC take the worst channel', () => {
    const quiet = sine(441, 0.1, 1);
    const loud = sine(441, 0.9, 1, 0.004);
    expect(peak([quiet, loud])).toBeCloseTo(0.904, 3);
    // Whole periods (441 Hz at 48 kHz: 100 periods in 1 s): the sine averages out, the offset stays.
    expect(dcOffset([quiet, loud])).toBeCloseTo(0.004, 5);
    expect(dcOffset([quiet])).toBeLessThan(1e-6);
  });
});

describe('click metric (max |Δ sample| after the high-pass)', () => {
  it('the high-pass removes DC and the low, musical band', () => {
    const y = highpass(sine(220, 0.8, 0.5, 0.3), SR, CLICK.hpHz);
    // After the filter settles (first 10 ms), what is left of a 220 Hz tone with an offset is far under any click.
    expect(peak([y.subarray(480)])).toBeLessThan(1e-3);
  });

  it('a gain jump on a sounding tone is a click; the same change as a MIX.minRampMs ramp is not', () => {
    const tone = sine(330, 0.4, 1);
    // A quarter period after a zero crossing: the tone is at its crest when the gain changes.
    const at = 24_036;
    const jump = stepMax(highpass(gainChange(tone, at, 0, 0), SR, CLICK.hpHz), 480);
    const ramped = stepMax(highpass(gainChange(tone, at, 0, MIX.minRampMs), SR, CLICK.hpHz), 480);
    // Past the first 10 ms: a tone starting from silence has a kink of its own there.
    const clean = stepMax(highpass(tone, SR, CLICK.hpHz), 480);
    expect(jump.max).toBeGreaterThan(CLICK.maxStep);
    expect(Math.abs(jump.at - at)).toBeLessThan(48);
    expect(ramped.max).toBeLessThan(CLICK.maxStep / 4);
    expect(clean.max).toBeLessThan(CLICK.maxStep / 4);
  });

  it('a window sees only its own clicks', () => {
    const x = gainChange(sine(330, 0.4, 1), 12_036, 0.5, 0);
    const y = highpass(x, SR, CLICK.hpHz);
    expect(stepMax(y, 480, 6_000).max).toBeLessThan(CLICK.maxStep / 4);
    expect(stepMax(y, 6_000, 18_000).max).toBeGreaterThan(CLICK.maxStep);
  });
});

describe('measure', () => {
  it('reports the levels, the worst click and the seam window of a stereo render', () => {
    const left = gainChange(sine(441, 0.5, 2), 30_000, 0.2, 0);
    const right = sine(441, 0.25, 2);
    const m = measure([left, right], SR, 1.5);
    expect(m.peakDbfs).toBeCloseTo(-6.02, 1);
    expect(m.dc).toBeLessThan(1e-3);
    expect(m.click.max).toBeGreaterThan(CLICK.maxStep);
    expect(m.click.atSec).toBeCloseTo(30_000 / SR, 2);
    // The seam window (1.5 s ± CLICK.seamMs) does not hold the click at 0.625 s.
    expect(m.seam.max).toBeLessThan(CLICK.maxStep / 4);
    expect(m.raw.max).toBe(m.click.max);
  });

  it('skips the intended onsets of buffer voices (a pluck starts on a noise burst) but not a click beside them', () => {
    const onsetAt = 0.5;
    const pluckOnset = Float32Array.from({ length: SR }, (_, i) =>
      i >= onsetAt * SR ? 0.3 * Math.exp(-(i - onsetAt * SR) / 400) * (i % 2 === 0 ? 1 : -1) : 0,
    );
    const m = measure([pluckOnset], SR, 0.9, [onsetAt]);
    expect(m.raw.max).toBeGreaterThan(CLICK.maxStep);
    expect(m.click.max).toBeLessThan(CLICK.maxStep / 4);

    // The share of the render the mask hides: one onset of CLICK.onsetMs in 1 s.
    expect(m.masked).toBeCloseTo(CLICK.onsetMs / 1000, 3);

    const clicked = gainChange(sine(330, 0.4, 1), 36_036, 0, 0);
    const both = clicked.map((v, i) => v + (pluckOnset[i] ?? 0));
    expect(measure([both], SR, 0.9, [onsetAt]).click.atSec).toBeCloseTo(36_036 / SR, 2);
  });

  it('a click in a sustained voice 20 ms after a pluck onset hides in the mask, and the stem render (no buffer voices, nothing masked) catches it', () => {
    const onsetAt = 0.5;
    // 0.52 s from the start is a crest of 330 Hz (171.6 periods + ¼): the tone steps to 0 there.
    const at = Math.round((onsetAt + 0.02) * SR) + 36;
    const sustained = gainChange(sine(330, 0.4, 1), at, 0, 0);
    const pluck = Float32Array.from({ length: SR }, (_, i) =>
      i >= onsetAt * SR ? 0.3 * Math.exp(-(i - onsetAt * SR) / 400) * (i % 2 === 0 ? 1 : -1) : 0,
    );
    const full = sustained.map((v, i) => v + (pluck[i] ?? 0));
    expect(measure([full], SR, 0.9, [onsetAt]).click.max).toBeLessThan(CLICK.maxStep);
    const stem = measure([sustained], SR, 0.9);
    expect(stem.click.max).toBeGreaterThan(CLICK.maxStep);
    expect(stem.click.atSec).toBeCloseTo(at / SR, 2);
    expect(stem.masked).toBe(0);
  });
});
