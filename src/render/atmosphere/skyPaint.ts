// Sky painter (ART-04, ART-BIBLE §8): paints the sky band into an RGBA buffer at logical resolution, in
// "chain space" like the sprite generators — each pixel gets a continuous position along a dark → light
// list of palette colors (gradient + horizon glow + sun/moon halos), and Bayer 4×4 picks one of the two
// neighbouring colors. Two keys cross-fade by a second, offset Bayer threshold. Every output pixel is a
// palette color. Pure (no Pixi, no DOM): App/Sky.ts own the texture.
import { rampColor, rampSize } from '../palette.ts';
import type { Weather } from '../settings.ts';
import {
  FOG_LOOKS,
  FOG_SKY,
  MOON,
  OVERCAST_LOOKS,
  SKY_BAND_EDGES,
  SKY_LOOKS,
  STARS,
  type ColorRef,
  type HaloLook,
  type SkyKeyId,
  type SkyLook,
} from './config.ts';
import type { DayCycle } from './dayCycle.ts';

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Ordered-dither threshold in (0, 1) for pixel (x, y). */
export function bayer(x: number, y: number): number {
  return ((BAYER4[(y & 3) * 4 + (x & 3)] ?? 0) + 0.5) / 16;
}

const rgb = ([ramp, index]: ColorRef): number => rampColor(ramp, index);

export interface Prepared {
  readonly look: SkyLook;
  readonly chain: readonly number[];
}

const NO_HALO: HaloLook = { strength: 0, radius: 1, spread: 1 };

/**
 * The sky look of a key under a weather (ART-17): clear = SKY_LOOKS; rain = the overcast grey chain, no sun, moon,
 * halos or stars; fog = a light, nearly flat grey chain (FOG_LOOKS), no halos, stars or moon, a pale sun.
 */
export function weatherLook(id: SkyKeyId, weather: Weather): SkyLook {
  const clear = SKY_LOOKS[id];
  if (weather === 'rain') {
    return { ...OVERCAST_LOOKS[id], sunHalo: NO_HALO, moonHalo: NO_HALO, sun: { ...clear.sun, radius: 0 } };
  }
  if (weather === 'fog') {
    return {
      ...FOG_LOOKS[id],
      streaks: FOG_SKY.streaks,
      sunHalo: NO_HALO,
      moonHalo: NO_HALO,
      sun: { core: clear.sun.rim, rim: clear.sun.rim, radius: Math.min(clear.sun.radius, FOG_SKY.sunRadius) },
    };
  }
  return clear;
}

const PREPARED = new Map<string, Prepared>();
export function prepared(id: SkyKeyId, weather: Weather = 'clear'): Prepared {
  const key = `${id}:${weather}`;
  let p = PREPARED.get(key);
  if (!p) {
    const look = weatherLook(id, weather);
    p = { look, chain: look.chain.map(rgb) };
    PREPARED.set(key, p);
  }
  return p;
}

/** Chain position of the sky's bottom row (gradient + horizon glow, capped like the painter; no halos). */
export function horizonPos(id: SkyKeyId, weather: Weather = 'clear'): number {
  const { look } = prepared(id, weather);
  return Math.min(look.baseMax, look.horizon + look.glow);
}

/** Pixel position of a sky point in a w×h band (h − 1 = the horizon row). */
export function skyPixel(point: { x: number; y: number }, w: number, h: number): { x: number; y: number } {
  return { x: Math.round(point.x * (w - 1)), y: Math.round((h - 1) * (1 - point.y)) };
}

function halo(look: HaloLook, cx: number, cy: number, x: number, y: number): number {
  if (look.strength <= 0) return 0;
  const dx = (x - cx) / look.spread;
  const dy = y - cy;
  const d2 = dx * dx + dy * dy;
  const r2 = look.radius * look.radius;
  if (d2 >= r2) return 0;
  const f = 1 - Math.sqrt(d2) / look.radius;
  return look.strength * f * f;
}

/** What of a w×h sky no key, hour or weather changes: the gradient's row and the streaks' noise per px. */
interface Grid {
  readonly w: number;
  readonly h: number;
  readonly row: Int16Array;
  readonly streak: Float64Array;
}
/** The last size asked for (a world paints one): two noises a px were most of a repaint (M6-13). */
let grid: Grid | null = null;
function gridOf(w: number, h: number): Grid {
  if (grid?.w === w && grid.h === h) return grid;
  const row = new Int16Array(w * h);
  const streak = new Float64Array(w * h);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      // Band edges stepped (ART-BIBLE §8.2 «шви дизеру»): the gradient's row shifts by whole px over runs of columns.
      row[i] = Math.min(h - 1, Math.max(0, y + bandShift(x, y)));
      streak[i] = streakNoise(x, y);
    }
  grid = { w, h, row, streak };
  return grid;
}

/** A key's gradient with its horizon glow, per row. */
function gradient(look: SkyLook, h: number): Float64Array {
  return Float64Array.from({ length: h }, (_, y) => {
    const v = h > 1 ? y / (h - 1) : 1;
    const base = look.top + (look.horizon - look.top) * Math.pow(v, look.curve);
    const fromHorizon = (1 - v) / look.glowHeight;
    const glow = fromHorizon < 1 ? look.glow * (1 - fromHorizon) * (1 - fromHorizon) : 0;
    // Gradient + glow stop at baseMax (the horizon stays a step below whitewash); halos may go above it.
    return Math.min(look.baseMax, base + glow);
  });
}

/** Continuous chain position of pixel (x, y) for one key, over its gradient's `base` there. */
function chainPos(p: Prepared, base: number, noise: number, x: number, y: number, sun: Pt, moon: Pt | null): number {
  const { look } = p;
  // Halos are round lifts over the clean gradient, combined by max: added on top of the streaks they would
  // inherit the streak contours and drip into "keyhole" shapes.
  const lift = Math.max(halo(look.sunHalo, sun.x, sun.y, x, y), moon ? halo(look.moonHalo, moon.x, moon.y, x, y) : 0);
  // Soft air streaks, stretched 4:1 along the horizon: band edges wander instead of running ruler-straight.
  // They fade out inside a halo so its rings stay round.
  const streaks = look.streaks > 0 ? look.streaks * noise * Math.max(0, 1 - lift) : 0;
  const pos = Math.max(base + streaks, base + lift);
  // The lightest chain color is reserved for the sun/moon disc, so the disc never melts into its own halo.
  const max = Math.max(0, p.chain.length - 2);
  return pos < 0 ? 0 : pos > max ? max : pos;
}

/** Integer hash → 0..1 (deterministic, no RNG state). */
function hash2(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/**
 * Whole-row shift of the sky gradient at (x, y) (SKY_BAND_EDGES): along a row the columns fall into runs of `runMin`–
 * `runMax`, each held at one shift of up to ±`depthMax` px that drifts from run to run as smoothed noise — the edge
 * climbs and drops in stairs of 1–3 px rather than a comb of equal teeth (A3: a tooth/line comb read as a dashed rule,
 * alternating teeth as battlements). The run grid moves on by `phaseStep` ± jitter in every `cellRows` band of rows, so
 * the steps of bands at different heights never stack into columns. Edges between the 25 / 50 / 75 % bands and solid
 * colour step irregularly instead of running ruler-straight (ART-BIBLE §8.2). Deterministic.
 */
export function bandShift(x: number, y: number): number {
  const { runMin, runMax, cellRows, depthMax, phaseStep, phaseJitter } = SKY_BAND_EDGES;
  const cell = Math.floor(y / cellRows);
  // The band's phase: `phaseStep` on from the band above, ± a hashed jitter — neighbours never share a grid.
  const phase = cell * phaseStep + Math.floor(hash2(cell, 104729) * phaseJitter);
  // Runs: walk the columns (shifted by the phase) in blocks of runMax; each block is split once at a hashed point
  // into two runs (runMin…runMax − runMin columns each).
  const px = x + phase;
  const block = Math.floor(px / runMax);
  const split = runMin + Math.floor(hash2(block, cell + 7919) * (runMax - 2 * runMin + 1));
  const run = block * 2 + (px - block * runMax >= split ? 1 : 0);
  // A staircase, not a comb: the shift drifts from run to run as smoothed noise over the run index (period ~3 runs).
  const t = run / 3;
  const i = Math.floor(t);
  const f = t - i;
  const a = hash2(i, cell) * 2 - 1;
  const b = hash2(i + 1, cell) * 2 - 1;
  const v = a + (b - a) * f * f * (3 - 2 * f);
  return Math.round(v * (depthMax + 0.49));
}

/** Smoothly interpolated value noise in −1..1. */
function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy) * 2 - 1;
}

/** Two-octave fbm, cells 4× wider than tall (−1..1). */
export function streakNoise(x: number, y: number): number {
  return (valueNoise(x / 144, y / 36) * 2 + valueNoise(x / 64 + 17.3, y / 16 + 5.1)) / 3;
}

interface Pt {
  readonly x: number;
  readonly y: number;
}

/**
 * Color for a chain position. The fraction is quantized to quarters, so dithering uses only the regular 25 / 50 /
 * 75 % Bayer patterns — no rows of isolated 1/16 dots where a band begins.
 */
export function pick(p: Prepared, pos: number, threshold: number): number {
  return p.chain[pickAt(p, pos, threshold)] ?? 0;
}
/** The chain index `pick` takes. */
export function pickAt(p: Prepared, pos: number, threshold: number): number {
  const i = Math.floor(pos);
  const f = Math.round((pos - i) * 4) / 4;
  return f > threshold && i + 1 < p.chain.length ? i + 1 : i;
}

/** The ramps the air may pass through between two keys: no leaf, wood or skin in the sky. */
const AIR_RAMPS = ['sky', 'water', 'cloth', 'plaster', 'stone', 'gold'] as const;
const channels = (c: number): readonly [number, number, number] => [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
const apart = (a: number, b: number): number => {
  const [p, q] = [channels(a), channels(b)];
  return (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
};
/** The palette's colour nearest to the middle of `a` and `b`; −1 when that is one of them (they already lie close). */
function between(a: number, b: number): number {
  const [p, q] = [channels(a), channels(b)];
  const mean = ([0, 1, 2] as const).reduce<number>((c, k) => (c << 8) | Math.round((p[k] + q[k]) / 2), 0);
  let best = a;
  for (const ramp of AIR_RAMPS)
    for (let i = 0; i < rampSize(ramp); i++) {
      const c = rampColor(ramp, i);
      if (apart(c, mean) < apart(best, mean)) best = c;
    }
  return best === a || apart(b, mean) <= apart(best, mean) ? -1 : best;
}

/** `fade(i, j, t, threshold)`: the colour between index `i` of one chain and `j` of the other. */
export type Fade = (i: number, j: number, t: number, threshold: number) => number;
const FADES = new WeakMap<Prepared, WeakMap<Prepared, Fade>>();
/**
 * The cross-fade of two keys (M9-11). The day's blue and the evening's red lie opposite: dithered straight into each
 * other they read as red dots and stripes on a blue sky, and the river under it as brown. Such a pair goes through the
 * colour between them — first half `a` → middle, second half middle → `b`; close pairs dither straight.
 */
export function fadeOf(a: Prepared, b: Prepared): Fade {
  let from = FADES.get(a);
  if (!from) FADES.set(a, (from = new WeakMap()));
  let fade = from.get(b);
  if (!fade) {
    const n = b.chain.length;
    const middle = a.chain.flatMap((p) => b.chain.map((q) => between(p, q)));
    fade = (i, j, t, threshold) => {
      const m = middle[i * n + j] ?? -1;
      if (m < 0) return (t > threshold ? b.chain[j] : a.chain[i]) ?? 0;
      return (t < 0.5 ? (2 * t > threshold ? m : a.chain[i]) : 2 * t - 1 > threshold ? b.chain[j] : m) ?? 0;
    };
    from.set(b, fade);
  }
  return fade;
}

function put(out: Uint8Array, w: number, x: number, y: number, color: number): void {
  const i = (y * w + x) * 4;
  out[i] = (color >> 16) & 0xff;
  out[i + 1] = (color >> 8) & 0xff;
  out[i + 2] = color & 0xff;
  out[i + 3] = 255;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Whether the moon is drawn for this blend (and lights its halo). */
export function moonShown(cycle: DayCycle, weather: Weather = 'clear'): boolean {
  const a = weatherLook(cycle.keyA, weather).moon;
  const b = weatherLook(cycle.keyB, weather).moon;
  return lerp(a, b, cycle.t) > 0.5 && cycle.moon.y > -0.02;
}

/**
 * Paints gradient, halos, sun and moon (everything but the stars) into `out` (w·h·4 bytes) and writes the
 * chain share (0..1, dominant key) per pixel into `light`, which the star pass uses to fade stars out of light sky.
 */
export function paintSkyBase(
  out: Uint8Array,
  light: Float32Array,
  w: number,
  h: number,
  cycle: DayCycle,
  weather: Weather = 'clear',
): void {
  const a = prepared(cycle.keyA, weather);
  const b = prepared(cycle.keyB, weather);
  const { t } = cycle;
  const fade = fadeOf(a, b);
  const sun = skyPixel(cycle.sun, w, h);
  const moon = moonShown(cycle, weather) ? skyPixel(cycle.moon, w, h) : null;
  const dominant = t < 0.5 ? a : b;
  const domMax = dominant.chain.length - 1 || 1;

  const { row, streak } = gridOf(w, h);
  const baseA = gradient(a.look, h);
  const baseB = gradient(b.look, h);

  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      const threshold = bayer(x, y);
      const gy = row[i] ?? 0;
      const noise = streak[i] ?? 0;
      const posA = chainPos(a, baseA[gy] ?? 0, noise, x, y, sun, moon);
      const at = pickAt(a, posA, threshold);
      let color = a.chain[at] ?? 0;
      let posDom = posA;
      if (t > 0) {
        const posB = chainPos(b, baseB[gy] ?? 0, noise, x, y, sun, moon);
        // Second threshold shifted by (2, 1): the cross-fade pattern does not line up with the gradient dither.
        color = fade(at, pickAt(b, posB, threshold), t, bayer(x + 2, y + 1));
        if (dominant === b) posDom = posB;
      }
      put(out, w, x, y, color);
      light[i] = posDom / domMax;
    }
  }

  const look = dominant.look;
  const sunRadius = lerp(a.look.sun.radius, b.look.sun.radius, t);
  const core = rgb(look.sun.core);
  const rim = rgb(look.sun.rim);
  // Filled disc; the rim shows only on the lower edge (the side away from the light). No disc under rain clouds.
  if (sunRadius > 0)
    disc(
      out,
      w,
      h,
      sun.x,
      sun.y,
      sunRadius,
      () => core,
      (_dx, dy) => (dy > 0 ? rim : core),
    );
  if (moon) paintMoon(out, w, h, moon.x, moon.y);
}

/** Filled pixel circle with a 1-px rim; `core(dx, dy)` / `rim(dx, dy)` color the inside and the edge. */
function disc(
  out: Uint8Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  radius: number,
  core: (dx: number, dy: number) => number,
  rim: (dx: number, dy: number) => number,
): void {
  const r = Math.max(1, radius);
  const outer = (r + 0.5) * (r + 0.5);
  const inner = (r - 0.5) * (r - 0.5);
  const R = Math.ceil(r + 1);
  for (let dy = -R; dy <= R; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= h) continue;
    for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx;
      if (x < 0 || x >= w) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 > outer) continue;
      put(out, w, x, y, d2 > inner ? rim(dx, dy) : core(dx, dy));
    }
  }
}

/** Near-full moon: body, lit upper-left limb, a few maria. */
const MARIA: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, 1],
  [2, 0],
  [-2, 1],
  [0, 2],
];
function paintMoon(out: Uint8Array, w: number, h: number, cx: number, cy: number): void {
  const lit = rgb(MOON.lit);
  const body = rgb(MOON.body);
  const maria = rgb(MOON.maria);
  const isMare = (dx: number, dy: number): boolean => MARIA.some(([mx, my]) => mx === dx && my === dy);
  disc(
    out,
    w,
    h,
    cx,
    cy,
    MOON.radius,
    (dx, dy) => (isMare(dx, dy) ? maria : dx + dy < -2 ? lit : body),
    () => body,
  );
}

// --- Stars -----------------------------------------------------------------------------------------
export interface Star {
  readonly x: number;
  readonly y: number;
  /** 0 bright, 1 mid, 2 dim. */
  readonly magnitude: number;
  /** 0..1: shown when below the current star density. */
  readonly rank: number;
  readonly phase: number;
  readonly speed: number;
}

/** Star field for a w×h band, from a seeded RNG (positions favour the upper sky). */
export function makeStars(w: number, h: number, rng: () => number): Star[] {
  const stars: Star[] = [];
  for (let i = 0; i < STARS.count; i++) {
    const x = Math.floor(rng() * w);
    const y = Math.floor(Math.pow(rng(), 1.6) * h * 0.85);
    const m = rng();
    stars.push({
      x,
      y,
      magnitude: m < 0.12 ? 0 : m < 0.45 ? 1 : 2,
      rank: rng(),
      phase: rng() * Math.PI * 2,
      speed: 0.6 + rng() * 1.8,
    });
  }
  return stars;
}

/** Star density for the blend (0..1). */
export function starDensity(cycle: DayCycle, weather: Weather = 'clear'): number {
  return lerp(weatherLook(cycle.keyA, weather).stars, weatherLook(cycle.keyB, weather).stars, cycle.t);
}

/** Draws twinkling stars over a painted base. `seconds` is quantized to STARS.hz steps. */
export function paintStars(
  out: Uint8Array,
  light: Float32Array,
  w: number,
  h: number,
  stars: readonly Star[],
  density: number,
  seconds: number,
): void {
  if (density <= 0) return;
  const colors = [rgb(STARS.colors.bright), rgb(STARS.colors.mid), rgb(STARS.colors.dim)];
  const step = Math.floor(seconds * STARS.hz) / STARS.hz;
  for (const s of stars) {
    if (s.x >= w || s.y >= h) continue;
    const v = s.y / h;
    if (s.rank >= density * (1 - 0.6 * v)) continue;
    const sky = light[s.y * w + s.x] ?? 1;
    if (sky > STARS.maxSkyLight) continue;
    const wave = Math.sin(step * s.speed + s.phase);
    const level = s.magnitude + (wave > 0.75 ? -1 : wave < -0.8 ? 1 : 0);
    if (level > 2) continue; // twinkled out for this step
    const color = colors[Math.max(0, level)] ?? 0;
    put(out, w, s.x, s.y, color);
    // The brightest stars flare into a small cross at their peak.
    if (level < 0 || (s.magnitude === 0 && wave > 0.3)) {
      const arm = colors[2] ?? 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const x = s.x + dx;
        const y = s.y + dy;
        if (x >= 0 && x < w && y >= 0 && y < h) put(out, w, x, y, arm);
      }
    }
  }
}
