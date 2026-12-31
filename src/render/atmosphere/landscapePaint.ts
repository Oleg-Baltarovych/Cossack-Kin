// Far landscape painter (ART-08, SPEC §6.2 layers 2–3, ART-BIBLE §8): the far planes of a land — steppe with kurgans,
// granite bluffs, grove lines — are painted on the CPU in the sky's own colour chain of the current key, `depth` steps
// darker than the horizon row. Aerial perspective is therefore built in: day hills are hazy blue, golden-hour ones
// mauve, night ones navy, always on the palette and in harmony with the sky behind them.
// Shading (art-director ART-08 review): a 1-step lit rim on sun-facing crests and slopes; bluffs with a lighter left
// scarp, a darker right face, irregular horizontal ledges and at most two cracks per span, crest trees in a few round
// clusters; groves as solid crown lumps with a lit rim and 3-px `foliage` leaf clusters on their top-left; a misty foot
// that rises in fog.
// Haze (time of day, fog) pulls every plane toward the horizon colour. Also the haze band over the ground.
// Pure: no Pixi, no DOM.
import type { FarPlane } from '../../content/villages/khortytsia.layout.ts';
import type { Weather } from '../settings.ts';
import { rampColor } from '../palette.ts';
import { FOLIAGE_LEVELS, type SkyKeyId } from './config.ts';
import type { DayCycle } from './dayCycle.ts';
import { keyLevel } from './emissive.ts';
import { bayer, fadeOf, horizonPos, pickAt, prepared, type Prepared } from './skyPaint.ts';

// --- profiles --------------------------------------------------------------------------------------

/** Integer hash → 0..1 (deterministic, no RNG state). */
function hash(n: number, seed: number): number {
  let h = Math.imul(n ^ Math.imul(seed, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 1-D value noise in 0..1 with `cell`-px cells. */
function noise1(x: number, cell: number, seed: number): number {
  const fx = x / cell;
  const i = Math.floor(fx);
  const f = fx - i;
  const s = f * f * (3 - 2 * f);
  const a = hash(i, seed);
  return a + (hash(i + 1, seed) - a) * s;
}

/** Smooth 2-D value noise in 0..1 with cells `cx` × `cy` px. */
function noise2(x: number, y: number, cx: number, cy: number, seed: number): number {
  const fx = x / cx;
  const fy = y / cy;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const sx = (fx - ix) * (fx - ix) * (3 - 2 * (fx - ix));
  const sy = (fy - iy) * (fy - iy) * (3 - 2 * (fy - iy));
  const at = (i: number, j: number): number => hash(i * 7919 + j * 104729, seed);
  const a = at(ix, iy);
  const b = at(ix + 1, iy);
  const c = at(ix, iy + 1);
  const d = at(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export interface Profile {
  /** Silhouette height above the horizon per column (whole px, ≥ 0). */
  readonly height: Int16Array;
  /** Per column: height of the bare ground/rock under any tree crown (equal to `height` where there is no tree). */
  readonly rock: Int16Array;
  /** Per column: x of the crown centre the column belongs to (groves, crest trees), or −1. */
  readonly crown: Int16Array;
}

/** Crest tree clusters of a bluff span: 2–3 clusters, ≥ 20 px of bare crest between them. */
function crestClusters(x0: number, x1: number, seed: number): { cx: number; r: number }[] {
  const crowns: { cx: number; r: number }[] = [];
  const count = x1 - x0 > 90 ? 3 : 2;
  const slot = (x1 - x0) / count;
  for (let k = 0; k < count; k++) {
    const centre = Math.round(x0 + slot * (k + 0.3 + hash(k, seed) * 0.4));
    const n = 2 + Math.floor(hash(k, seed + 1) * 2); // 2–3 low domes side by side: a clump 7–11 px wide
    for (let j = 0; j < n; j++) {
      crowns.push({ cx: centre + j * 3 - n, r: 2 + Math.floor(hash(k * 7 + j, seed + 2) * 2) });
    }
  }
  return crowns;
}

/** An isle's flanks rise 1 px per this many px (≤ 1:5 — a low floodplain mound, never a peak). */
const ISLE_SLOPE = 5;

/** Crowns at each end of a grove that taper into the line (lower, rounder). */
const GROVE_TAPER = 3;

/** Column heights of a plane over `w` px of its layer. */
export function planeProfile(plane: FarPlane, w: number): Profile {
  const height = new Int16Array(w);
  const rock = new Int16Array(w);
  const crown = new Int16Array(w).fill(-1);
  const crowns: { cx: number; r: number; base: number }[] = [];
  if (plane.kind === 'cliffs') {
    for (const [x0, x1] of plane.plateaus) {
      for (const c of crestClusters(x0, x1, plane.seed)) crowns.push({ ...c, base: 0 });
    }
  }
  if (plane.kind === 'isle') {
    // Crest woods: clusters on the upper half of each hill (its dome is `rock`, the crowns ride on it).
    for (const [x0, x1] of plane.hills) {
      const q = (x1 - x0) / 4;
      for (const c of crestClusters(Math.round(x0 + q), Math.round(x1 - q), plane.seed)) crowns.push({ ...c, base: 0 });
    }
  }
  if (plane.kind === 'reeds') {
    // A lone willow: one round crown 6–9 px across sitting on the band (its trunk hidden in the reeds).
    for (const cx of plane.willows) crowns.push({ cx, r: 3 + Math.floor(hash(cx, plane.seed) * 2), base: 3 });
  }
  if (plane.kind === 'grove') {
    for (const [x0, x1, crownH] of plane.groves) {
      const centres: number[] = [];
      for (let cx = x0; cx <= x1; cx += 6 + Math.floor(hash(cx, plane.seed) * 4)) centres.push(cx);
      centres.forEach((cx, i) => {
        // The ends taper over the outer 3 crowns into lower, rounder trees (art-director M2-01: no cut-off blocks).
        const fromEnd = Math.min(i, centres.length - 1 - i);
        const f = fromEnd >= GROVE_TAPER ? 1 : (fromEnd + 1) / (GROVE_TAPER + 1);
        const h = crownH * f;
        const r = Math.max(2, Math.round(Math.max(3 * f, h * (0.28 + hash(cx, plane.seed + 3) * 0.14))));
        crowns.push({ cx, r, base: Math.max(0, Math.round(h * (0.75 + hash(cx, plane.seed + 4) * 0.25)) - r) });
      });
    }
  }
  for (let x = 0; x < w; x++) {
    let r = 0;
    if (plane.kind === 'steppe') {
      // A continuous band 8–11 px, kurgans on top of it.
      r = 8 + 3 * noise1(x, 41, plane.seed);
      for (const [cx, hw, kh] of plane.kurgans) {
        // A low, wide, soft dome (smooth shoulders, no cone).
        const d = (x - cx) / hw;
        if (d * d < 1) r = Math.max(r, 8 + kh * (1 - d * d) * (1 - d * d));
      }
    } else if (plane.kind === 'isle') {
      for (const [x0, x1, top] of plane.hills) {
        // A low, flat-topped mound (art-director M5-11: a peak doubled by its reflection read as a kite): flanks
        // rising 1 px per ISLE_SLOPE px from the water, a flat top with a ±½ px wobble; the crest woods ride on it.
        if (x <= x0 || x >= x1) continue;
        const flank = Math.min(x - x0, x1 - x) / ISLE_SLOPE;
        r = Math.max(r, Math.min(top + noise1(x, 9, plane.seed) - 0.5, flank));
      }
    } else if (plane.kind === 'reeds') {
      for (const [x0, x1] of plane.beds) {
        if (x < x0 || x >= x1) continue;
        // A 3–4 px band with plumes: every column 0–2 px above it, the bed's ends tapering over 4 px.
        const end = Math.min(x - x0, x1 - 1 - x);
        const plume = hash(x, plane.seed + 5) < 0.4 ? 1 + Math.floor(hash(x, plane.seed + 6) * 2) : 0;
        r = Math.max(r, Math.min(3 + noise1(x, 13, plane.seed), 1 + end) + (end >= 2 ? plume : 0));
      }
    } else if (plane.kind === 'cliffs') {
      for (const [x0, x1, top] of [...plane.plateaus, ...(plane.rapids ?? [])]) {
        const crest = top + 2 * noise1(x, 11, plane.seed) - 1;
        // Steep scarp on the left (sun side), a longer talus slope on the right.
        const v = x < x0 ? crest - (x0 - x) * 1.7 : x > x1 ? crest - (x - x1) * 0.8 : crest;
        r = Math.max(r, v);
      }
    }
    let h = r;
    let owner = -1;
    for (const c of crowns) {
      const dx = x - c.cx;
      if (dx * dx > c.r * c.r) continue;
      const onRock = plane.kind === 'cliffs' || plane.kind === 'isle';
      const base = onRock ? r : c.base;
      // Crest trees are flattened domes (no "chimneys"); grove crowns and the reeds' willows are round.
      const top = base + Math.sqrt(c.r * c.r - dx * dx) * (onRock ? 0.8 : 1);
      if (top > h) {
        h = top;
        owner = c.cx;
      }
    }
    height[x] = Math.max(0, Math.round(h));
    rock[x] = Math.max(0, Math.round(plane.kind === 'grove' ? 0 : r));
    crown[x] = owner;
  }
  return { height, rock, crown };
}

// --- painting --------------------------------------------------------------------------------------

function put(out: Uint8Array, w: number, x: number, y: number, color: number): void {
  const i = (y * w + x) * 4;
  out[i] = (color >> 16) & 0xff;
  out[i + 1] = (color >> 8) & 0xff;
  out[i + 2] = color & 0xff;
  out[i + 3] = 255;
}

/**
 * The air's colours under a sky: the sky-chain colour at `steps` relative to the horizon position (≤ 0 = darker) for a
 * px, cross-faded between the two keys. Asked for every px, so the keys are resolved once.
 */
type Air = (steps: number, x: number, y: number) => number;
function airOf({ keyA, keyB, t }: DayCycle, weather: Weather): Air {
  const a = prepared(keyA, weather);
  const b = prepared(keyB, weather);
  const horizonA = horizonPos(keyA, weather);
  const horizonB = horizonPos(keyB, weather);
  const clamp = (p: number, chain: readonly number[]): number => Math.min(Math.max(0, p), chain.length - 2);
  const fade = fadeOf(a, b);
  return (steps, x, y) => {
    const threshold = bayer(x, y);
    const i = pickAt(a, clamp(horizonA + steps, a.chain), threshold);
    if (t <= 0) return a.chain[i] ?? 0;
    return fade(i, pickAt(b, clamp(horizonB + steps, b.chain), threshold), t, bayer(x + 2, y + 1));
  };
}

/**
 * One solid sky-chain colour (no dither), `steps` from the horizon position: the first key's, the colour between the two
 * where they lie far apart (`fadeOf`), the second's — each where it has the greater share of the sky.
 */
function aerialSolid({ keyA, keyB, t }: DayCycle, steps: number, weather: Weather): number {
  const at = (id: SkyKeyId): readonly [Prepared, number] => {
    const p = prepared(id, weather);
    return [p, pickAt(p, Math.min(Math.max(0, horizonPos(id, weather) + steps), p.chain.length - 2), 0.5)];
  };
  const [a, i] = at(keyA);
  const [b, j] = at(keyB);
  return fadeOf(a, b)(i, j, t, 0.5);
}

export interface PaintPlaneOptions {
  /** 0..1 air haze (time of day, fog). */
  readonly haze: number;
  /** Multiplier on the plane's depth (haze and fog thin the air's contrast). */
  readonly depthScale: number;
  /** Fog: the misty foot rises to 60 % of the plane, local colour is lost, depth is capped at `maxDepth`. */
  readonly fog: boolean;
  readonly maxDepth: number;
  /** The sky the planes take their colours from (ART-17: grey under rain, flattened in fog). */
  readonly weather: Weather;
  /** Snow on the bare tops (M6-14): their two upper px a step lighter, and no leaves on the groves. */
  readonly snow?: boolean;
}

/**
 * Paints `plane` into `out` (w × h RGBA, bottom row = the last sky row above the horizon), over what is there
 * (planes are painted back to front). Empty px are left untouched.
 */
export function paintPlane(
  out: Uint8Array,
  w: number,
  h: number,
  plane: FarPlane,
  profile: Profile,
  cycle: DayCycle,
  { haze, depthScale, fog, maxDepth, weather, snow = false }: PaintPlaneOptions,
): void {
  const depth = Math.min(plane.depth * depthScale, fog ? maxDepth : Number.POSITIVE_INFINITY);
  // One step lighter than the key's foliage level: the rim must read as light on the crowns, never as a dark trim.
  const foliage = rampColor('foliage', Math.min(3, Math.round(keyLevel(FOLIAGE_LEVELS, cycle)) + 1));
  const showFoliage = !fog && !snow && haze < 0.5;
  const aerial = airOf(cycle, weather);
  for (let x = 0; x < w; x++) {
    const top = Math.min(h, profile.height[x] ?? 0);
    const rock = profile.rock[x] ?? 0;
    const left = profile.height[x - 1] ?? top;
    const right = profile.height[x + 1] ?? top;
    const crownX = profile.crown[x] ?? -1;
    const foot = fog ? Math.max(4, Math.round(top * 0.6)) : 4;
    for (let r = 0; r < top; r++) {
      const y = h - 1 - r;
      let steps = -depth;
      const tree = crownX >= 0 && r >= rock;
      const fromTop = top - 1 - r;
      if (plane.kind === 'cliffs' && !tree) {
        // Scarps from the bare-rock profile: a crest tree's edge is not a cliff face.
        const scarpLeft = (profile.rock[x - 1] ?? rock) < rock - 1;
        const scarpRight = (profile.rock[x + 1] ?? rock) < rock - 1;
        if (scarpLeft && rock - 1 - r < 3) steps += 0.3;
        if (scarpRight) steps -= 0.3;
        // Granite strata: irregular horizontal patches from stretched 2-D noise (short dashes on a row grid read as
        // windows); one step deeper on the shaded right scarp, half a step elsewhere; washed out by haze.
        if (fromTop > 2 && noise2(x, r, 16, 2.5, plane.seed + 7) > 0.66)
          steps -= (scarpRight ? 1 : 0.5) * (1 - 0.6 * haze);
      }
      // Crest trees: half a step under the bluff. Grove crowns: their shaded right side a little deeper.
      if (tree && (plane.kind === 'cliffs' || plane.kind === 'isle')) steps -= 0.5;
      // The isle's flanks: the sun-side (left) slope a third of a step lighter, the right one darker.
      if (plane.kind === 'isle' && !tree) {
        if (left < top) steps += 0.3;
        else if (right < top) steps -= 0.3;
      }
      // Reeds: the plumes (above the 3-px band) half a step toward the sky, a willow's crown half a step deeper.
      if (plane.kind === 'reeds') steps += tree ? -0.5 : r >= 3 ? 0.4 : 0;
      // (Only within the crown's top rows: down to the ground the shaded halves read as vertical stripes.)
      if (plane.kind === 'grove' && x > crownX + 1 && right < top && fromTop < 4) steps -= 0.3;
      // Misty foot: the lowest rows sink into the air (in fog up to 60 % of the plane).
      if (r < foot) steps += (fog ? 1.2 : 0.5 * haze) * (1 - r / foot);
      // Lit rim on sun-facing crests and slopes: +1 step, after haze (it never washes out); it stays below the
      // horizon colour so it never melts into the sky behind.
      const sunFacing = fromTop === 0 && left <= top;
      if (sunFacing) steps += 1;
      // Kurgans (above the steppe band): half a step lighter, toward the horizon colour — earthen domes, not trees.
      if (plane.kind === 'steppe' && r >= 9 && top > 11) steps += 0.5;
      // Snow lies on rock and steppe, not on the reeds or the trees.
      const bare = !tree && (plane.kind === 'cliffs' || plane.kind === 'isle' || (plane.kind === 'steppe' && top > 11));
      const white = snow && bare && fromTop <= 1;
      if (white && !sunFacing) steps += 1;
      let color = aerial(Math.min(sunFacing || white ? -0.25 : 0, steps), x, y);
      // Groves: solid lumps; a 1–2 px lit rim on each crown's top-left, 0.8 step above the body (light, not a dark
      // hedge trim), the foliage colour only as leaf clusters when the air is clear.
      // (M2-01 art review: the local colour in 3-px leaf clusters on the top row only — single dots read as a dotted
      // selection outline.)
      if (plane.kind === 'grove' && x <= crownX && fromTop <= 1 && left <= top) {
        color = aerial(Math.min(-0.25, steps + 0.8), x, y);
        if (showFoliage && fromTop === 0 && hash(Math.floor((crownX - x) / 3), crownX + plane.seed) < 0.45)
          color = foliage;
      }
      put(out, w, x, y, color);
    }
  }
  if (plane.kind === 'cliffs') paintRapids(out, w, h, plane.rapids ?? [], aerial);
}

/**
 * The rapids' water (M2-01 art review): broken 1-px pale foam along the foot of each ridge (on the far bank's
 * waterline) and a lighter, dithered disturbed stretch running downstream (right) from it, fading out over 28 px.
 */
function paintRapids(
  out: Uint8Array,
  w: number,
  h: number,
  rapids: readonly (readonly [number, number, number])[],
  aerial: Air,
): void {
  const y = h - 1;
  for (const [x0, x1] of rapids) {
    for (let x = x0 - 2; x <= x1 + 2 && x < w; x++) {
      if (x < 0 || hash(x, 4421) < 0.35) continue;
      put(out, w, x, y, aerial(1.5, x, y));
    }
    for (let x = x1 + 3; x < x1 + 31 && x < w; x++) {
      const fade = 1 - (x - x1 - 3) / 28;
      if (bayer(x, y) >= 0.6 * fade) continue;
      put(out, w, x, y, aerial(0.6, x, y));
    }
  }
}

/** Opacity steps of the haze band: a few stepped layers of mist. */
export const HAZE_ALPHA_STEPS = 4;

/**
 * Haze over the ground under the horizon: one solid horizon colour (no chain dither: it showed as dotted rows) in
 * HAZE_ALPHA_STEPS equal bands of falling opacity, `cover` at the top band (one value, or per column x), 2-row dithered seams between bands. `lead` rows above the horizon
 * (fog only) let the bank overlap the bases of the far planes. Premultiplied RGBA; row 0 = the top of the band.
 */
export function paintHazeBand(
  out: Uint8Array,
  w: number,
  rows: number,
  cycle: DayCycle,
  cover: number | ArrayLike<number>,
  lead = 0,
  weather: Weather = 'clear',
): void {
  out.fill(0);
  const px = new Uint32Array(out.buffer, out.byteOffset, out.length / 4);
  const color = aerialSolid(cycle, -0.2, weather);
  const ink = (alpha: number): number =>
    ((Math.round(alpha * 255) << 24) |
      (Math.round((color & 0xff) * alpha) << 16) |
      (Math.round(((color >> 8) & 0xff) * alpha) << 8) |
      Math.round(((color >> 16) & 0xff) * alpha)) >>>
    0;
  for (let r = 0; r < lead + rows; r++) {
    // The lead rows above the horizon fade in from the top (ordered dither), so the bank has no hard upper edge
    // across what stands on the horizon (the Sich towers, ART-17).
    if (r < lead) {
      const f = (r + 1) / (lead + 1);
      for (let x = 0; x < w; x++) {
        if (bayer(x, r) >= f) continue;
        const alpha = typeof cover === 'number' ? cover : (cover[x] ?? 0);
        px[r * w + x] = ink(alpha);
      }
      continue;
    }
    // Below the horizon the opacity falls linearly to nothing over `rows`, quantized to HAZE_ALPHA_STEPS levels with
    // an ordered dither between the two neighbouring levels on every row — no straight step line anywhere across
    // the sprites (art-director ART-17: the 2-row borrow at band boundaries still read as stacked rectangles).
    const level = (1 - (r - lead) / rows) * HAZE_ALPHA_STEPS;
    const lo = Math.floor(level);
    const frac = level - lo;
    // The cover holds over long runs of columns: the row's two levels are worked out anew only where it changes.
    let last = Number.NaN;
    let high = 0;
    let low = 0;
    for (let x = 0; x < w; x++) {
      const top = typeof cover === 'number' ? cover : (cover[x] ?? 0);
      if (top !== last) {
        last = top;
        high = ink((top * Math.min(HAZE_ALPHA_STEPS, lo + 1)) / HAZE_ALPHA_STEPS);
        low = ink((top * Math.min(HAZE_ALPHA_STEPS, lo)) / HAZE_ALPHA_STEPS);
      }
      px[r * w + x] = bayer(x, r) < frac ? high : low;
    }
  }
}
