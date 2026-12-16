// M7-02: the pure DSP of the audio chunk (ADR 025), run in Node without Web Audio.
import { describe, expect, it } from 'vitest';
import { IR, MIX, PERC, PLUCK } from '../../../src/audio/config.ts';
import { noise } from '../../../src/audio/dsp/noise.ts';
import { pluck, pluckJob } from '../../../src/audio/dsp/pluck.ts';
import { ramp, rampValue } from '../../../src/audio/dsp/envelope.ts';
import { impulseResponse, irJob } from '../../../src/audio/dsp/ir.ts';
import { noiseBurst, thump } from '../../../src/audio/dsp/perc.ts';
import { wav } from '../../../src/audio/dsp/wav.ts';

const peakOf = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

const rms = (x: Float32Array, from: number, to: number): number => {
  let s = 0;
  for (let i = from; i < to; i++) s += (x[i] ?? 0) ** 2;
  return Math.sqrt(s / Math.max(1, to - from));
};

/** Normalized autocorrelation of `x[from, from + n)` at `lag`. */
function acf(x: Float32Array, from: number, n: number, lag: number): number {
  let xy = 0;
  let xx = 0;
  let yy = 0;
  for (let i = from; i < from + n; i++) {
    const a = x[i] ?? 0;
    const b = x[i + lag] ?? 0;
    xy += a * b;
    xx += a * a;
    yy += b * b;
  }
  return xy / Math.sqrt(xx * yy || 1);
}

/** The whole lag in [minLag, maxLag] with the highest autocorrelation, and the peak refined by a parabola. */
function acfPeriod(x: Float32Array, from: number, n: number, minLag: number, maxLag: number) {
  let lag = minLag;
  for (let l = minLag + 1; l <= maxLag; l++) if (acf(x, from, n, l) > acf(x, from, n, lag)) lag = l;
  const [a, b, c] = [acf(x, from, n, lag - 1), acf(x, from, n, lag), acf(x, from, n, lag + 1)];
  return { lag, fine: lag + (0.5 * (a - c)) / (a - 2 * b + c) };
}

/** RT60 by Schroeder backward integration: the −5…−25 dB slope (T20), extrapolated to −60 dB. */
function schroederRt60(x: Float32Array, sr: number): number {
  const edc = new Float64Array(x.length);
  let acc = 0;
  for (let i = x.length - 1; i >= 0; i--) {
    acc += (x[i] ?? 0) ** 2;
    edc[i] = acc;
  }
  const total = edc[0] ?? 1;
  const db = (i: number) => 10 * Math.log10((edc[i] ?? 0) / total);
  let i5 = 0;
  while (db(i5) > -5) i5++;
  let i25 = i5;
  while (db(i25) > -25) i25++;
  return (3 * (i25 - i5)) / sr;
}

describe('noise(seed, length)', () => {
  it('is the same for the same seed and different for another', () => {
    const a = noise(7, 4096);
    expect(a).toHaveLength(4096);
    expect(Array.from(noise(7, 4096))).toEqual(Array.from(a));
    const b = noise(8, 4096);
    expect(a.some((v, i) => v !== b[i])).toBe(true);
  });

  it('is white-ish noise in [-1, 1) with ~zero mean', () => {
    const x = noise(1, 48_000);
    expect(x.every((v) => v >= -1 && v < 1)).toBe(true);
    const mean = x.reduce((s, v) => s + v, 0) / x.length;
    expect(Math.abs(mean)).toBeLessThan(0.02);
    // Uniform on [-1, 1): RMS = 1/√3.
    expect(rms(x, 0, x.length)).toBeCloseTo(1 / Math.sqrt(3), 2);
    // Neighbours are uncorrelated.
    let c = 0;
    for (let i = 1; i < x.length; i++) c += (x[i] ?? 0) * (x[i - 1] ?? 0);
    expect(Math.abs(c / x.length)).toBeLessThan(0.01);
  });
});

describe('pluck (Karplus–Strong in JS, ADR 025)', () => {
  const base = { decay: 1.2, bright: 0.5, seed: 3 };

  // Low strings and the high ones a DelayNode loop cannot reach (> 375 Hz at 48 kHz, ADR 025).
  const cases: [number, number][] = [
    [98, 24_000],
    [220, 24_000],
    [440, 24_000],
    [880, 24_000],
    [1318.5, 24_000],
    [440, 48_000],
    [987.8, 48_000],
    [1760, 48_000],
  ];

  it.each(cases)('rings at sr/hz ± 1 sample (hz %d, sr %d)', (hz, sr) => {
    const x = pluck({ ...base, hz, sr });
    const period = sr / hz;
    const from = Math.round(sr * 0.05);
    const { lag, fine } = acfPeriod(x, from, Math.round(sr * 0.05), Math.floor(period * 0.6), Math.ceil(period * 1.4));
    expect(Math.abs(lag - period)).toBeLessThanOrEqual(1);
    // In tune, not just near: the fractional delay holds the period to a tenth of a sample (≤ 10 cents at 18 samples).
    expect(Math.abs(fine - period)).toBeLessThan(0.1);
  });

  it('decays monotonically window by window and stays within ±1', () => {
    for (const [hz, sr] of cases) {
      const x = pluck({ ...base, hz, sr });
      expect(peakOf(x)).toBeLessThanOrEqual(1);
      expect(peakOf(x)).toBeGreaterThan(0.5);
      const win = Math.round(sr * 0.05);
      const levels: number[] = [];
      for (let i = win; i + win <= x.length; i += win) levels.push(rms(x, i, i + win));
      for (let k = 1; k < levels.length; k++) expect(levels[k]).toBeLessThanOrEqual((levels[k - 1] ?? 0) * 1.02);
      // It really decays, and the buffer ends in silence (no click when the source stops).
      expect(levels.at(-1) ?? 1).toBeLessThan((levels[0] ?? 0) * 0.5);
      expect(Math.abs(x.at(-1) ?? 1)).toBeLessThan(1e-3);
    }
  });

  it('lasts at most PLUCK.maxSec, or `sec` when given', () => {
    expect(pluck({ ...base, hz: 220, sr: 24_000 }).length).toBeLessThanOrEqual(Math.ceil(PLUCK.maxSec * 24_000));
    expect(pluck({ ...base, hz: 220, sr: 24_000, sec: 0.5 })).toHaveLength(12_000);
  });

  it('a longer `decay` (T60) keeps more energy at the end', () => {
    const short = pluck({ ...base, decay: 0.3, hz: 330, sr: 24_000, sec: 1 });
    const long = pluck({ ...base, decay: 3, hz: 330, sr: 24_000, sec: 1 });
    const tail = (x: Float32Array) => rms(x, 18_000, 21_000) / rms(x, 1200, 4200);
    expect(tail(long)).toBeGreaterThan(tail(short) * 10);
    // T60 = 0.3 s: 0.1 s → 0.8 s is over two T60s, far more than 40 dB down.
    expect(20 * Math.log10(tail(short))).toBeLessThan(-40);
  });

  it('a brighter pluck has more high-frequency energy', () => {
    const hf = (x: Float32Array) => {
      let d = 0;
      for (let i = 1201; i < 6000; i++) d += ((x[i] ?? 0) - (x[i - 1] ?? 0)) ** 2;
      return d / rms(x, 1200, 6000) ** 2;
    };
    const dark = pluck({ ...base, bright: 0, hz: 220, sr: 24_000 });
    const bright = pluck({ ...base, bright: 1, hz: 220, sr: 24_000 });
    expect(hf(bright)).toBeGreaterThan(hf(dark) * 1.5);
  });

  it('is seeded: same seed → same buffer, another seed → another', () => {
    const a = pluck({ ...base, hz: 440, sr: 24_000 });
    expect(Array.from(pluck({ ...base, hz: 440, sr: 24_000 }))).toEqual(Array.from(a));
    const b = pluck({ ...base, seed: 4, hz: 440, sr: 24_000 });
    expect(a.some((v, i) => v !== b[i])).toBe(true);
  });

  // The fundamental rings for `decay` seconds on every string: the loop lowpass also damps the fundamental (most on
  // the short high loops), and the loop gain makes up for it. Measured on the level slope 0.3 → 1.0 s, past the
  // attack, where the fundamental dominates; the faster-dying harmonics of low strings keep it within 10 %.
  const t60Cases: [number, number, number][] = [
    [98, 24_000, 0],
    [98, 24_000, 1],
    [440, 24_000, 0.5],
    [1318.5, 24_000, 0],
    [1318.5, 24_000, 0.5],
    [1760, 48_000, 0.5],
    [1760, 48_000, 1],
  ];
  it.each(t60Cases)('really rings for `decay` (T60 within 10 percent) at hz %d, sr %d, bright %d', (hz, sr, bright) => {
    const decay = 1.2;
    const x = pluck({ ...base, decay, bright, hz, sr });
    const w = Math.round(sr * 0.05);
    const level = (t: number) => 20 * Math.log10(rms(x, Math.round(t * sr) - w / 2, Math.round(t * sr) + w / 2));
    const t60 = (60 * 0.7) / (level(0.3) - level(1));
    expect(Math.abs(t60 - decay) / decay).toBeLessThan(0.1);
  });

  it('holds the highest pitch its shortest loop allows, in tune, and refuses one above', () => {
    const sr = 24_000;
    // The loop is N + s + frac samples with N ≥ minLoopSamples, frac ≥ minFrac and the damping s in [0, maxDamping]:
    // a period of minLoopSamples + minFrac + maxDamping always fits, one under minLoopSamples + minFrac never does.
    for (const bright of [0, 1]) {
      const hz = sr / (PLUCK.minLoopSamples + PLUCK.minFrac + PLUCK.maxDamping + 0.01);
      const x = pluck({ ...base, bright, hz, sr });
      const { fine } = acfPeriod(x, Math.round(sr * 0.05), Math.round(sr * 0.05), 2, 5);
      expect(Math.abs(fine - sr / hz)).toBeLessThan(0.1);
      expect(peakOf(x)).toBeLessThanOrEqual(1);
      const tooHigh = sr / (PLUCK.minLoopSamples + PLUCK.minFrac - 0.01);
      expect(() => pluck({ ...base, bright, hz: tooHigh, sr })).toThrow(RangeError);
    }
  });

  it('refuses a pitch, decay or brightness the loop cannot hold', () => {
    expect(() => pluck({ ...base, hz: 12_000, sr: 24_000 })).toThrow(RangeError);
    expect(() => pluck({ ...base, hz: 0, sr: 24_000 })).toThrow(RangeError);
    expect(() => pluck({ ...base, hz: Number.NaN, sr: 24_000 })).toThrow(RangeError);
    // decay ≤ 0 would make the loop gain ≥ 1: a string that never stops or explodes.
    for (const decay of [0, -1, Number.NaN])
      expect(() => pluck({ ...base, decay, hz: 220, sr: 24_000 })).toThrow(RangeError);
    expect(() => pluck({ ...base, bright: Number.NaN, hz: 220, sr: 24_000 })).toThrow(RangeError);
  });
});

describe('ramp(from, to, ms)', () => {
  it('never lasts less than MIX.minRampMs', () => {
    for (const ms of [0, 1, MIX.minRampMs - 1, -50, Number.NaN]) expect(ramp(1, 0, ms).ms).toBe(MIX.minRampMs);
    expect(ramp(0, 1, MIX.minRampMs * 4).ms).toBe(MIX.minRampMs * 4);
  });

  it('goes from `from` to `to`, monotonically, and holds there', () => {
    const r = ramp(0.2, 0.8, 100);
    expect(rampValue(r, -5)).toBe(0.2);
    expect(rampValue(r, 0)).toBe(0.2);
    expect(rampValue(r, 100)).toBe(0.8);
    expect(rampValue(r, 500)).toBe(0.8);
    let prev = 0.2;
    for (let t = 0; t <= 100; t += 5) {
      const v = rampValue(r, t);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
    expect(rampValue(r, 50)).toBeCloseTo(0.5, 6);
  });
});

describe('impulseResponse (algorithmic reverb IR)', () => {
  it.each([0.6, 1.5, 2.5])('decays exponentially with RT60 %d s ± 10 %%', (rt60) => {
    const sr = 24_000;
    const chans = impulseResponse({ sr, rt60, seed: 11 });
    expect(chans).toHaveLength(IR.channels);
    for (const ch of chans) {
      expect(ch.length).toBe(Math.round(rt60 * IR.lengthPerRt60 * sr));
      expect(peakOf(ch)).toBeLessThanOrEqual(1);
      expect(Math.abs(schroederRt60(ch, sr) - rt60) / rt60).toBeLessThan(0.1);
    }
  });

  it('decorrelates the channels and is seeded', () => {
    const [l, r] = impulseResponse({ sr: 24_000, rt60: 1, seed: 5 });
    expect(l && r).toBeTruthy();
    if (!l || !r) return;
    let c = 0;
    for (let i = 0; i < l.length; i++) c += (l[i] ?? 0) * (r[i] ?? 0);
    expect(Math.abs(c) / Math.sqrt(rms(l, 0, l.length) ** 2 * rms(r, 0, r.length) ** 2) / l.length).toBeLessThan(0.05);
    const again = impulseResponse({ sr: 24_000, rt60: 1, seed: 5 })[0];
    expect(Array.from(again ?? [])).toEqual(Array.from(l));
  });

  it('as resumable work (M7-05: idle slices) it makes the same IR, done only after its last piece', () => {
    const o = { sr: 8_000, rt60: 0.5, seed: 9 };
    const whole = impulseResponse(o);
    const job = irJob(o);
    let pieces = 0;
    while (!job.run(1_000)) pieces += 1;
    // 2 channels × 4 400 samples in pieces of 1 000.
    expect(pieces).toBe(8);
    expect(job.out.map((c) => Array.from(c))).toEqual(whole.map((c) => Array.from(c)));
  });
});

describe('percussion buffers', () => {
  it('noiseBurst: seeded, a short attack (no step from silence), −30 dB at half its T60', () => {
    const sr = 24_000;
    const opts = { sr, seed: 9, ms: 400, decayMs: 300 };
    const x = noiseBurst(opts);
    expect(x).toHaveLength(Math.round((opts.ms / 1000) * sr));
    expect(Array.from(noiseBurst(opts))).toEqual(Array.from(x));
    expect(Math.abs(x[0] ?? 1)).toBe(0);
    expect(peakOf(x)).toBeLessThanOrEqual(1);
    const w = Math.round(sr * 0.005);
    const a = Math.round((PERC.attackMs / 1000) * sr);
    const head = rms(x, a, a + w);
    const half = Math.round((opts.decayMs / 2000) * sr);
    const mid = rms(x, half - w / 2, half + w / 2);
    expect(20 * Math.log10(mid / head)).toBeGreaterThan(-36);
    expect(20 * Math.log10(mid / head)).toBeLessThan(-24);
  });

  it('refuses a decay that is not a positive time', () => {
    for (const decayMs of [0, -5, Number.NaN]) {
      expect(() => noiseBurst({ sr: 24_000, seed: 1, ms: 100, decayMs })).toThrow(RangeError);
      expect(() => thump({ sr: 24_000, fromHz: 160, toHz: 60, ms: 100, decayMs })).toThrow(RangeError);
    }
  });

  it('thump: a sine whose pitch drops from fromHz towards toHz while it fades', () => {
    const sr = 24_000;
    const x = thump({ sr, fromHz: 160, toHz: 60, ms: 500, decayMs: 600 });
    expect(x).toHaveLength(12_000);
    expect(Math.abs(x[0] ?? 1)).toBe(0);
    expect(peakOf(x)).toBeLessThanOrEqual(1);
    const crossings = (from: number, to: number) => {
      let n = 0;
      for (let i = from + 1; i < to; i++) if ((x[i - 1] ?? 0) < 0 !== (x[i] ?? 0) < 0) n++;
      return n / 2 / ((to - from) / sr);
    };
    const early = crossings(0, 1200);
    const late = crossings(9600, 12_000);
    expect(early).toBeGreaterThan(110);
    expect(late).toBeLessThan(75);
    expect(late).toBeGreaterThan(50);
    expect(rms(x, 9600, 12_000)).toBeLessThan(rms(x, 0, 1200) * 0.5);
  });
});

describe('wav(pcm, sr) — 16-bit PCM RIFF/WAVE', () => {
  const text = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + 4));

  it('writes a valid mono header and the samples', () => {
    const pcm = Float32Array.from([0, 0.5, -0.5, 1, -1, 2, -2]);
    const b = wav(pcm, 24_000);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    expect(b.byteLength).toBe(44 + pcm.length * 2);
    expect(text(b, 0)).toBe('RIFF');
    expect(v.getUint32(4, true)).toBe(b.byteLength - 8);
    expect(text(b, 8)).toBe('WAVE');
    expect(text(b, 12)).toBe('fmt ');
    expect(v.getUint32(16, true)).toBe(16);
    expect(v.getUint16(20, true)).toBe(1); // PCM
    expect(v.getUint16(22, true)).toBe(1); // channels
    expect(v.getUint32(24, true)).toBe(24_000);
    expect(v.getUint32(28, true)).toBe(48_000); // byte rate
    expect(v.getUint16(32, true)).toBe(2); // block align
    expect(v.getUint16(34, true)).toBe(16);
    expect(text(b, 36)).toBe('data');
    expect(v.getUint32(40, true)).toBe(pcm.length * 2);
    const samples = Array.from({ length: pcm.length }, (_, i) => v.getInt16(44 + i * 2, true));
    expect(samples).toEqual([0, 16384, -16384, 32767, -32768, 32767, -32768]);
  });

  it('interleaves stereo', () => {
    const b = wav([Float32Array.from([0.25, 0.5]), Float32Array.from([-0.25, -0.5])], 48_000);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    expect(v.getUint16(22, true)).toBe(2);
    expect(v.getUint32(28, true)).toBe(48_000 * 4);
    expect(v.getUint16(32, true)).toBe(4);
    expect(v.getUint32(40, true)).toBe(8);
    expect([0, 1, 2, 3].map((i) => v.getInt16(44 + i * 2, true))).toEqual([8192, -8192, 16384, -16384]);
  });

  it('refuses channels of different lengths, no channels, and NaN samples', () => {
    expect(() => wav([new Float32Array(2), new Float32Array(3)], 24_000)).toThrow(RangeError);
    expect(() => wav([], 24_000)).toThrow(RangeError);
    // A NaN is a DSP bug: it must not reach the report as silence.
    expect(() => wav(Float32Array.from([0, Number.NaN]), 24_000)).toThrow(RangeError);
  });
});

describe('pluckJob (the same pluck, made in pieces across idle slices — M7-04 review)', () => {
  const o = { hz: 82.4, decay: 1.4, bright: 0.45, sr: 24_000, seed: 7, sec: 1.5 };

  it('any piece size gives the one-shot buffer sample for sample', () => {
    const whole = pluck(o);
    for (const piece of [1, 777, 2048, 100_000]) {
      const job = pluckJob(o);
      let runs = 0;
      while (!job.run(piece)) runs += 1;
      expect(job.out, `piece ${String(piece)}`).toEqual(whole);
      // Not done before the work is: a piece of 2048 samples needs many runs for 36 000 samples.
      if (piece <= 2048) expect(runs).toBeGreaterThan(Math.floor(whole.length / piece) - 1);
    }
  });

  it('stays done once done', () => {
    const job = pluckJob(o);
    expect(job.run(10)).toBe(false);
    while (!job.run(5000));
    const out = Float32Array.from(job.out);
    expect(job.run(5000)).toBe(true);
    expect(job.out).toEqual(out);
  });
});
