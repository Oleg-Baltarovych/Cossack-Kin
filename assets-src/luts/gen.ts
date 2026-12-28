// Grading LUT generator (plan ART-04): one 16³ LUT per time-of-day key, laid out as a 256×16 strip
// (x = b·16 + r, y = g) — the pixi-filters `ColorMapFilter` format. Every tint comes from the master palette
// (`GRADE_LOOKS` in src/render/atmosphere/config.ts) and each entry is pulled toward its nearest palette color
// by `snap`. Deterministic: only + − × ÷ and Math.round (no engine-dependent Math functions), fixed order.
import {
  FIRE_GRADE,
  GRADE_LOOKS,
  LUT_SIZE,
  RAIN_GRADE_LOOKS,
  SKY_KEY_IDS,
  WINTER,
  type ColorRef,
  type GradeLook,
  type HueKeep,
  type SkyKeyId,
} from '../../src/render/atmosphere/config.ts';

export type Rgb = readonly [number, number, number];

export interface PaletteColors {
  readonly ramps: Readonly<Record<string, readonly Rgb[]>>;
  /** Every palette color (for snapping). */
  readonly all: readonly Rgb[];
}

export const LUT_WIDTH = LUT_SIZE * LUT_SIZE;
export const LUT_HEIGHT = LUT_SIZE;

export function paletteColors(master: { ramps: Record<string, readonly string[]> }): PaletteColors {
  const ramps: Record<string, Rgb[]> = {};
  for (const [name, colors] of Object.entries(master.ramps)) {
    ramps[name] = colors.map((hex) => {
      if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`palette: bad color ${hex} in ramp ${name}`);
      return [
        Number.parseInt(hex.slice(1, 3), 16),
        Number.parseInt(hex.slice(3, 5), 16),
        Number.parseInt(hex.slice(5, 7), 16),
      ] as const;
    });
  }
  return { ramps, all: Object.values(ramps).flat() };
}

function resolve(palette: PaletteColors, [ramp, index]: ColorRef): Rgb {
  const color = palette.ramps[ramp]?.[index];
  if (!color) throw new Error(`LUT: palette has no ${ramp}[${String(index)}]`);
  return color;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const luma = (r: number, g: number, b: number): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Grades one color (channels 0..1). */
function grade(look: GradeLook, palette: PaletteColors, input: Rgb): [number, number, number] {
  let [r, g, b] = input;
  // Saturation and contrast around mid grey, then exposure.
  const y0 = luma(r, g, b);
  r = clamp01(((y0 + (r - y0) * look.saturation - 0.5) * look.contrast + 0.5) * look.exposure);
  g = clamp01(((y0 + (g - y0) * look.saturation - 0.5) * look.contrast + 0.5) * look.exposure);
  b = clamp01(((y0 + (b - y0) * look.saturation - 0.5) * look.contrast + 0.5) * look.exposure);

  // Tone curve: luminance remapped through the key's points (hue kept). The scotopic input weights model
  // night vision (greens and blues stay brighter than reds), which keeps equally bright green and brown apart.
  if (look.curve) {
    const yIn = look.scotopic ? 0.05 * r + 0.55 * g + 0.4 * b : luma(r, g, b);
    let yOut = curveAt(look.curve, yIn);
    // Spared hues get part of what the curve took back (M2-29 A4).
    if (look.hueKeep) yOut += (luma(r, g, b) - yOut) * keepWeight(look.hueKeep, r, g, b);
    const yNow = luma(r, g, b);
    if (yNow > 0) {
      const k = yOut / yNow;
      r = clamp01(r * k);
      g = clamp01(g * k);
      b = clamp01(b * k);
    } else {
      r = g = b = yOut;
    }
  }

  // Split toning: shadows / mids / lights take the tint's hue at the pixel's own luminance.
  const y = luma(r, g, b);
  const tone = (tint: ColorRef, amount: number): void => {
    const weight = amount > 1 ? 1 : amount;
    if (weight <= 0) return;
    const [tr, tg, tb] = resolve(palette, tint);
    const ty = luma(tr, tg, tb) / 255;
    const k = ty > 0 ? y / ty / 255 : 0;
    r = clamp01(r + (tr * k - r) * weight);
    g = clamp01(g + (tg * k - g) * weight);
    b = clamp01(b + (tb * k - b) * weight);
  };
  tone(look.shadowTint, (1 - y) * (1 - y) * look.shadowAmount);
  if (look.midTint) tone(look.midTint, 4 * y * (1 - y) * (look.midAmount ?? 0));
  tone(look.lightTint, y * look.lightAmount);

  // Lift: black becomes lift · amount, white stays white.
  if (look.liftAmount > 0) {
    const [lr, lg, lb] = resolve(palette, look.lift);
    const a = look.liftAmount / 255;
    r = lr * a + (1 - lr * a) * r;
    g = lg * a + (1 - lg * a) * g;
    b = lb * a + (1 - lb * a) * b;
  }

  if (look.snap > 0) {
    const [pr, pg, pb] = nearest(palette, r * 255, g * 255, b * 255);
    r += (pr / 255 - r) * look.snap;
    g += (pg / 255 - g) * look.snap;
    b += (pb / 255 - b) * look.snap;
  }
  return [r, g, b];
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = clamp01(e1 > e0 ? (x - e0) / (e1 - e0) : x >= e1 ? 1 : 0);
  return t * t * (3 - 2 * t);
};

/** Strongest `keep` of the hue bands `r, g, b` (0..1) falls in, by HSV hue (feathered) and saturation. */
function keepWeight(bands: readonly HueKeep[], r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d <= 0 || max <= 0) return 0;
  const h6 = max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const hue = (h6 * 60 + 360) % 360;
  const sat = d / max;
  let best = 0;
  for (const band of bands) {
    const width = (band.to - band.from + 360) % 360;
    const into = (hue - band.from + 360) % 360;
    // Degrees outside the band (0 inside), toward the nearer edge.
    const out = into <= width ? 0 : Math.min(into - width, 360 - into);
    const inHue = band.feather > 0 ? 1 - smooth(0, band.feather, out) : out === 0 ? 1 : 0;
    best = Math.max(best, band.keep * inHue * smooth(band.sat[0], band.sat[1], sat));
  }
  return best;
}

/** Piecewise-linear curve through `[in, out]` points sorted by `in` (clamped at both ends). */
function curveAt(points: readonly (readonly [number, number])[], x: number): number {
  const first = points[0];
  if (!first) return x;
  if (x <= first[0]) return first[1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i] ?? first;
    const [x0, y0] = points[i - 1] ?? first;
    if (x <= x1) return x1 > x0 ? y0 + ((y1 - y0) * (x - x0)) / (x1 - x0) : y1;
  }
  return points[points.length - 1]?.[1] ?? x;
}

/** Nearest palette color by luma-weighted RGB distance (first wins on ties: palette order is fixed). */
function nearest(palette: PaletteColors, r: number, g: number, b: number): Rgb {
  let best: Rgb = [0, 0, 0];
  let bestD = Infinity;
  for (const c of palette.all) {
    const dr = c[0] - r;
    const dg = c[1] - g;
    const db = c[2] - b;
    const d = 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** RGBA bytes of the 256×16 LUT strip for one key. */
export function buildLut(look: GradeLook, palette: PaletteColors): Uint8Array {
  const n = LUT_SIZE;
  const out = new Uint8Array(LUT_WIDTH * LUT_HEIGHT * 4);
  for (let g = 0; g < n; g++) {
    for (let b = 0; b < n; b++) {
      for (let r = 0; r < n; r++) {
        const [or, og, ob] = grade(look, palette, [r / (n - 1), g / (n - 1), b / (n - 1)]);
        const i = (g * LUT_WIDTH + b * n + r) * 4;
        out[i] = Math.round(or * 255);
        out[i + 1] = Math.round(og * 255);
        out[i + 2] = Math.round(ob * 255);
        out[i + 3] = 255;
      }
    }
  }
  return out;
}

/**
 * The golden hour's snow (M6-14, ADR 028): the golden LUT turns snow to sand, so winter wears a copy of it in which only
 * the cool greys differ: they take their own ramp by luma, violet in the shade to a warm white in the light. By lattice
 * steps, not by hue: straw, skin, wood, earth and whitewash have more red than green and keep the golden LUT's px.
 */
const GOLDEN_SNOW = {
  /** Weight by b − r in lattice steps, where r ≤ g ≤ b; any other step: 0. */
  cool: [0, 1, 1, 0.5],
  /** Luma where it starts, and over how much it comes in whole. */
  from: 0.3,
  fade: 0.13,
  ramp: [
    [0.3, [0x4a, 0x3f, 0x5c]],
    [0.52, [0x85, 0x7a, 0x96]],
    [0.66, [0xb3, 0xa0, 0xb0]],
    [0.79, [0xec, 0xca, 0xb0]],
    [1, [0xff, 0xf0, 0xd8]],
  ],
} as const;

/** Winter's golden LUT, from the bytes of the summer one. */
export function snowLut(golden: Uint8Array): Uint8Array {
  const n = LUT_SIZE;
  const out = golden.slice();
  for (let g = 0; g < n; g++) {
    for (let b = g; b < n; b++) {
      for (let r = 0; r <= g; r++) {
        const y = luma(r, g, b) / (n - 1);
        const weight = (GOLDEN_SNOW.cool[b - r] ?? 0) * clamp01((y - GOLDEN_SNOW.from) / GOLDEN_SNOW.fade);
        if (weight <= 0) continue;
        const i = (g * LUT_WIDTH + b * n + r) * 4;
        for (let c = 0; c < 3; c++) {
          const to = curveAt(
            GOLDEN_SNOW.ramp.map(([at, color]) => [at, color[c] ?? 0]),
            y,
          );
          const from = golden[i + c] ?? 0;
          out[i + c] = Math.round(from + (to - from) * weight);
        }
      }
    }
  }
  return out;
}

export type LutSetBytes = Record<SkyKeyId, Uint8Array>;

function buildSet(looks: Readonly<Record<SkyKeyId, GradeLook>>, palette: PaletteColors): LutSetBytes {
  const set: Partial<LutSetBytes> = {};
  for (const id of SKY_KEY_IDS) set[id] = buildLut(looks[id], palette);
  return set as LutSetBytes; // every key was set by the loop over SKY_KEY_IDS
}

/** Both weather sets: `clear` (also fog) and `rain` (M2-29 A4), winter's own keys of the clear one (M6-14), and the «under
 * fire» LUT (M4-15a, every key). */
export function buildAllLuts(palette: PaletteColors): {
  readonly clear: LutSetBytes;
  readonly rain: LutSetBytes;
  readonly winter: Readonly<Record<keyof typeof WINTER.luts, Uint8Array>>;
  readonly fire: Uint8Array;
} {
  const clear = buildSet(GRADE_LOOKS, palette);
  return {
    clear,
    rain: buildSet(RAIN_GRADE_LOOKS, palette),
    winter: { golden: snowLut(clear.golden) },
    fire: buildLut(FIRE_GRADE, palette),
  };
}

/** Trilinear lookup of a 0..255 color, like the shader does (for tests and tools). */
export function lutLookup(lut: Uint8Array, [r, g, b]: Rgb): [number, number, number] {
  const n = LUT_SIZE;
  const f = (v: number): [number, number, number] => {
    const p = (v / 255) * (n - 1);
    const i0 = Math.min(n - 1, Math.floor(p));
    return [i0, Math.min(n - 1, i0 + 1), p - i0];
  };
  const [r0, r1, rt] = f(r);
  const [g0, g1, gt] = f(g);
  const [b0, b1, bt] = f(b);
  const at = (ri: number, gi: number, bi: number, c: number): number =>
    lut[(gi * LUT_WIDTH + bi * n + ri) * 4 + c] ?? 0;
  const out: [number, number, number] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const l = (x0: number, x1: number, t: number): number => x0 + (x1 - x0) * t;
    const c00 = l(at(r0, g0, b0, c), at(r1, g0, b0, c), rt);
    const c10 = l(at(r0, g1, b0, c), at(r1, g1, b0, c), rt);
    const c01 = l(at(r0, g0, b1, c), at(r1, g0, b1, c), rt);
    const c11 = l(at(r0, g1, b1, c), at(r1, g1, b1, c), rt);
    out[c] = Math.round(l(l(c00, c10, gt), l(c01, c11, gt), bt));
  }
  return out;
}
