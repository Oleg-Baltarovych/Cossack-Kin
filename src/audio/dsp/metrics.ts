// Offline-render metrics (M7-05 `pnpm audio:render`, plan M7 AC 4–5): levels, DC, and the click metric — the largest
// |Δ| between neighbouring samples after a steep high-pass (`CLICK`), measured over the whole render and on the window
// around the loop seam. Pure: unit-tested on synthetic signals in Node, run in the browser on the float render (before
// the 16-bit WAV is written, so quantisation hides nothing).
import { CLICK } from '../config.ts';

/** Amplitude → dBFS (−∞ for silence). */
export const dbfs = (x: number): number => (x > 0 ? 20 * Math.log10(x) : Number.NEGATIVE_INFINITY);

/** The largest |sample| over all channels. */
export function peak(chans: readonly Float32Array[]): number {
  let m = 0;
  for (const c of chans) for (const v of c) m = Math.max(m, Math.abs(v));
  return m;
}

/** RMS over all channels together. */
export function rms(chans: readonly Float32Array[]): number {
  let s = 0;
  let n = 0;
  for (const c of chans) {
    for (const v of c) s += v * v;
    n += c.length;
  }
  return n > 0 ? Math.sqrt(s / n) : 0;
}

/** The largest |mean| of a channel. */
export function dcOffset(chans: readonly Float32Array[]): number {
  let m = 0;
  for (const c of chans) {
    let s = 0;
    for (const v of c) s += v;
    if (c.length > 0) m = Math.max(m, Math.abs(s / c.length));
  }
  return m;
}

/** Q of the two biquads of a 4th-order Butterworth. */
const BUTTERWORTH_Q4 = [0.5411961, 1.306563] as const;

/** `x` through a 4th-order Butterworth high-pass at `hz` (two RBJ biquads in series). */
export function highpass(x: Float32Array, sr: number, hz: number): Float32Array {
  let y = Float32Array.from(x);
  for (const q of BUTTERWORTH_Q4) {
    const w = (2 * Math.PI * hz) / sr;
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    const a0 = 1 + alpha;
    const b0 = (1 + cos) / 2 / a0;
    const b1 = -(1 + cos) / a0;
    const a1 = (-2 * cos) / a0;
    const a2 = (1 - alpha) / a0;
    const out = new Float32Array(y.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < y.length; i++) {
      const x0 = y[i] ?? 0;
      const y0 = b0 * x0 + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      out[i] = y0;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
    }
    y = out;
  }
  return y;
}

/** The largest |y[i] − y[i−1]| for i in [from, to) outside `skip` (samples marked 1), and its sample. */
export function stepMax(
  y: Float32Array,
  from = 1,
  to = y.length,
  skip?: Uint8Array,
): { readonly max: number; readonly at: number } {
  let max = 0;
  let at = -1;
  for (let i = Math.max(1, from); i < Math.min(to, y.length); i++) {
    if (skip?.[i] === 1) continue;
    const d = Math.abs((y[i] ?? 0) - (y[i - 1] ?? 0));
    if (d > max) {
      max = d;
      at = i;
    }
  }
  return { max, at };
}

export interface Click {
  readonly max: number;
  /** Where (s); −1 if nothing moved. */
  readonly atSec: number;
}

export interface Metrics {
  readonly peakDbfs: number;
  readonly rmsDbfs: number;
  readonly dc: number;
  /** Worst click over the whole render, the onsets of buffer voices left out (the gate). */
  readonly click: Click;
  /** The same within `CLICK.seamMs` of the loop seam (`seamSec`). */
  readonly seam: Click;
  /** Worst click over the whole render, onsets included (information: a pluck starts on a noise burst). */
  readonly raw: Click;
  /** The share of the render the onset mask hides from `click` (0…1). */
  readonly masked: number;
}

/**
 * The render's metrics. `seamSec`: where the loop's second pass starts (s). `onsets` (s): where buffer voices start
 * (plucks, bubon) — their first `CLICK.onsetMs` is a noise burst by design (Karplus–Strong excitation, a drum skin),
 * as steep as any click, so the gate looks around them; the sustained voices (flutes, drone) and every gain change,
 * where a click is a bug, are checked everywhere else.
 */
export function measure(
  chans: readonly Float32Array[],
  sr: number,
  seamSec: number,
  onsets: readonly number[] = [],
  onsetMs: number = CLICK.onsetMs,
): Metrics {
  const hp = chans.map((c) => highpass(c, sr, CLICK.hpHz));
  const length = chans[0]?.length ?? 0;
  const skip = new Uint8Array(length);
  const span = Math.round((onsetMs / 1000) * sr);
  for (const t of onsets) {
    const at = Math.round(t * sr);
    skip.fill(1, Math.max(0, at), Math.min(length, at + span));
  }
  const worst = (from: number, to: number, mask?: Uint8Array): Click => {
    let best = { max: 0, at: -1 };
    for (const y of hp) {
      const s = stepMax(y, from, to, mask);
      if (s.max > best.max) best = s;
    }
    return { max: best.max, atSec: best.at < 0 ? -1 : best.at / sr };
  };
  const seam = Math.round(seamSec * sr);
  const half = Math.round((CLICK.seamMs / 1000) * sr);
  return {
    peakDbfs: dbfs(peak(chans)),
    rmsDbfs: dbfs(rms(chans)),
    dc: dcOffset(chans),
    click: worst(1, length, skip),
    seam: worst(seam - half, seam + half, skip),
    raw: worst(1, length),
    masked: length > 0 ? skip.reduce((n, v) => n + v, 0) / length : 0,
  };
}
