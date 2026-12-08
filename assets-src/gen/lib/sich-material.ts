// The Sich's materials by land (plan M5-13, Q13: land 2's Sich is a variant of the Khortytsia generators, not new
// art). A Sich generator is built from a `SichMaterial`: the land-1 material keeps every land-1 frame byte for byte
// (its hooks are no-ops and its tent roof is the board шатро); the land-2 material puts the same buildings into the
// `velykyi-luh` atlas under `luh-` ids, with weathered reed roofs, reed tent roofs, silt soil and a willow-wattle
// palisade topped with reed (art-director M5-11/M5-12: one reed material over the island). Land ramps (reed, silt)
// exist only in the land's atlas (`palettes/velykyi-luh.json`).
import { Plot } from './plot.ts';
import { hashAt } from './recipes-luh.ts';
import { tentRoof } from './recipes-sich.ts';
import type { SpriteGenerator } from './types.ts';

export interface SichMaterial {
  /** The atlas the frames go to. */
  readonly atlas: 'khortytsia' | 'velykyi-luh';
  /** Prefix of the entity id ('' in land 1, so its ids and seeds stay as they were). */
  readonly prefix: '' | 'luh-';
  /** The palisade: log stakes with lashing (land 1) or willow wattle between stakes under a reed crest (land 2). */
  readonly fence: 'stakes' | 'wattle';
  /** Re-covers a straw roof (after `thatchRoof` + `softenThatch`); a no-op in land 1. */
  readonly thatch: (plot: Plot) => void;
  /** Draws a tent roof (шатро) from the apex (cx, top) to the eave row `bottom`, `w` wide at the eave. */
  readonly tent: (plot: Plot, cx: number, top: number, bottom: number, w: number) => void;
  /** Re-grounds bare earth, stone and ink to the land's soil and dark (land 2: silt); a no-op in land 1. */
  readonly soil: (plot: Plot) => void;
}

const none = (): void => undefined;

export const KHORTYTSIA_SICH: SichMaterial = {
  atlas: 'khortytsia',
  prefix: '',
  fence: 'stakes',
  thatch: none,
  tent: tentRoof,
  soil: none,
};

/**
 * Weathered reed (art-director M5-13: dried roof reed is warmer and lighter than live reed, never greener): the body
 * in the silt's grey-tan (silt 2 #8c8569) with warm sun-dried flecks (wood 4 #b37d42, the thatch 3 value without a seventh ramp) on the top-left sun side; the straw's
 * grooves broken into short 2–3 px strokes (silt 1) instead of long rain streaks; the grey-green reed only in the
 * shaded right hip's grooves and far end (reed 1, its body silt 1) and in the eave's shadow (reed 0). One material for every roof of the
 * island (Sich, boatyard, fish market). Reads the straw plot's shades: ≥ 3 body, 2 groove/lip, ≤ 1 hem and shadow.
 */
export function weatheredReed(plot: Plot): void {
  const cells: [number, number, number, number][] = [];
  const rows = new Map<number, [number, number]>();
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [key, px] of plot.px) {
    if (px.ramp !== 'thatch') continue;
    const x = key % 4096;
    const y = Math.floor(key / 4096);
    cells.push([key, x, y, px.shade]);
    const r = rows.get(y) ?? [x, x];
    rows.set(y, [Math.min(r[0], x), Math.max(r[1], x)]);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const shadeAt = (x: number, y: number): number | undefined => {
    const px = plot.get(x, y);
    return px?.ramp === 'thatch' ? px.shade : undefined;
  };
  // The shaded right hip: the trailing run of a row with no px lighter than 3 (the left and front planes have 4s).
  const hipFrom = new Map<number, number>();
  for (const [y, [x0, x1]] of rows) {
    let x = x1;
    while (x > x0 && (shadeAt(x - 1, y) ?? 9) <= 3) x--;
    hipFrom.set(y, x1 - x + 1 < (x1 - x0 + 1) * 0.4 ? x : x1 + 1);
  }
  // Vertical run of dark (≤ 2) px through (x, y): long ones are the straw's grooves, short ones its lip and roll.
  const darkRun = (x: number, y: number): number => {
    let n = 1;
    for (let k = y - 1; (shadeAt(x, k) ?? 9) <= 2; k--) n++;
    for (let k = y + 1; (shadeAt(x, k) ?? 9) <= 2; k++) n++;
    return n;
  };
  const w = Math.max(1, maxX - minX + 1);
  const h = Math.max(1, maxY - minY + 1);
  const out: [number, 'reed' | 'silt' | 'wood', number][] = [];
  for (const [key, x, y, s] of cells) {
    const hip = x >= (hipFrom.get(y) ?? Infinity);
    let px: readonly ['reed' | 'silt' | 'wood', number];
    if (hip) px = s >= 2 ? ['silt', 1] : ['reed', 1];
    else if (s >= 3) {
      const sun = x - minX < w * 0.45 && y - minY < h * 0.6;
      px = sun && hashAt(x, y, 'reed-fleck') < 0.1 ? ['wood', 4] : ['silt', 2];
    } else if (s === 2) {
      // A groove: short broken strokes, staggered per column; a short dark run (lip, roll) stays whole.
      const phase = Math.floor(hashAt(x, 0, 'reed-stroke') * 5);
      px = darkRun(x, y) <= 3 || (y + phase) % 5 < 3 ? ['silt', 1] : ['silt', 2];
    } else px = s === 1 ? ['reed', 1] : ['reed', 0];
    out.push([key, px[0], px[1]]);
  }
  for (const [key, ramp, shade] of out) {
    const px = plot.px.get(key);
    if (px) plot.px.set(key, { ...px, ramp, shade });
  }
}

/**
 * A reed tent roof (land 2's шатро; art-director M5-13): reed bundles radiating from the apex like the land-1 boards —
 * the lit left face in silt 2 with warm wood 4 flecks high on the sun side, short broken radial strokes (silt 1);
 * the shaded right face silt 1 with reed 1 strokes; a frayed eave of cut butts hanging 1 px
 * with a few lighter tips on the lit side; the bundle's tops tied off above the apex in a short fan.
 */
export function reedTent(plot: Plot, cx: number, top: number, bottom: number, w: number): void {
  const h = bottom - top;
  for (let y = top; y < bottom; y++) {
    const t = (y - top + 1) / h;
    const half = Math.max(1, Math.round((w / 2) * t));
    for (let c = cx - half; c < cx + half; c++) {
      const left = c < cx;
      const u = (c - cx + 0.5) / Math.max(1, half);
      // Radial strokes every ~3 px at the eave, converging up; broken into 2–3 px dashes along the ray.
      const ray = Math.round(u * 7);
      const first = Math.round(((c - 1 - cx + 0.5) / Math.max(1, half)) * 7) !== ray;
      const stroke = first && ray % 3 === 0 && (y + ray * 2 + 21) % 5 < 3;
      let px: readonly ['reed' | 'silt' | 'wood', number];
      if (left) {
        const fleck = u < -0.25 && t < 0.7 && hashAt(c, y, 'tent-fleck') < 0.16;
        px = stroke ? ['silt', 1] : fleck ? ['wood', 4] : ['silt', 2];
      } else px = stroke ? ['reed', 1] : ['silt', 1];
      if (c === cx - half) px = ['silt', 2];
      if (c === cx + half - 1) px = ['reed', 0];
      if (y === bottom - 1) px = left ? ['silt', 1] : ['reed', 0];
      plot.set(c, y, px[0], px[1]);
      // The frayed eave: butts hang 1 px here and there, a few lit ones on the sun side.
      if (y === bottom - 1) {
        const k = hashAt(c, y, 'tent-eave');
        if (k < 0.5) {
          const [ramp, shade] = left ? (['silt', k < 0.14 ? 2 : 1] as const) : (['reed', 0] as const);
          plot.set(c, y + 1, ramp, shade);
        }
      }
    }
  }
  // The tie under the tops (1 px, dark) and the fanned tops above it.
  plot.set(cx - 1, top - 1, 'silt', 0);
  plot.set(cx, top - 1, 'silt', 0);
  for (const [dx, dy, ramp, shade] of [
    [-1, 2, 'silt', 2],
    [0, 2, 'silt', 1],
    [-2, 3, 'silt', 2],
    [1, 3, 'reed', 1],
    [-1, 3, 'wood', 4],
  ] as const)
    plot.set(cx + dx, top - dy, ramp, shade);
}

/**
 * Land 2's palisade section (16 px, M5-13; art-director M5-11: «частокіл з очерету й верби»): a willow wattle (плетень)
 * woven of horizontal rods between three willow stakes, under a crest of cut reed bound by a rod. `ground` is the feet
 * row, `base` the section's height (the reed tops vary 0–3 px per column, never a comb). Ramps: wood, reed, silt.
 */
export function wattleSection(plot: Plot, ground: number, base: number, rng: () => number): void {
  const W = 16;
  const top = ground - base;
  const wattleTop = ground - Math.round(base * 0.55);
  // The reed crest: stalks from the wattle up to a ragged top — light tans with a grey-green stalk here and there
  // (picked per column, never a stripe pattern), the right edge of each clump in shade; 1-px tops fan left or right.
  for (let x = 0; x < W; x++) {
    const t = top + Math.floor(rng() * 4);
    const u = rng();
    const body: readonly ['reed' | 'silt', number] = u < 0.45 ? ['silt', 2] : u < 0.75 ? ['reed', 2] : ['reed', 1];
    for (let y = t; y < wattleTop; y++) plot.set(x, y, ...(y === t ? (['silt', 2] as const) : body));
    if (rng() < 0.35) plot.set(x + (x % 2 === 0 ? -1 : 1), t - 1, 'silt', 2);
  }
  // The binding rod across the reed, a third down the crest (1 px dark).
  const bind = top + Math.round((wattleTop - top) * 0.45);
  for (let x = 0; x < W; x++) plot.set(x, bind, 'wood', 1);
  // The wattle: thin willow rods, one lit row and one dark row each, woven over-under: a rod comes forward (lit
  // wood 4 → 3) in one bay and goes behind (wood 2 → 1) in the next, alternating course by course.
  const stakes = [3, 11];
  for (let y = wattleTop; y <= ground; y++) {
    const course = Math.floor((y - wattleTop) / 2);
    const row = (y - wattleTop) % 2;
    for (let x = 0; x < W; x++) {
      const bay = Math.floor((x + 1) / 4);
      const front = (bay + course) % 2 === 0;
      const shade = row === 1 ? (front ? 2 : 0) : front ? 4 : 2;
      plot.set(x, y, 'wood', ground - y < 2 ? Math.max(0, shade - 1) : shade);
    }
  }
  // The willow stakes: 1 px dark through the weave, standing 2–3 px over it into the reed with a lit tip.
  for (const sx of stakes) {
    const st = wattleTop - 2 - Math.floor(rng() * 2);
    for (let y = st; y <= ground; y++) plot.set(sx, y, 'wood', y === st ? 3 : 1);
  }
}

/**
 * Bare earth → silt (the floodplain's clay), stone specks and ink (openings, eave shadow) → silt 0 — the dark of the
 * island's buildings, so a land-2 Sich base keeps land 1's ramp budget (reed and silt replace thatch and ink).
 */
function siltSoil(plot: Plot): void {
  for (const [key, px] of plot.px) {
    if (px.ramp === 'earth')
      plot.px.set(key, { ...px, ramp: 'silt', shade: px.shade <= 1 ? 0 : px.shade <= 3 ? 1 : 2 });
    else if (px.ramp === 'stone') plot.px.set(key, { ...px, ramp: 'silt', shade: px.shade <= 2 ? 0 : 1 });
    else if (px.ramp === 'ink') plot.px.set(key, { ...px, ramp: 'silt', shade: 0 });
  }
}

export const LUH_SICH: SichMaterial = {
  atlas: 'velykyi-luh',
  prefix: 'luh-',
  fence: 'wattle',
  thatch: weatheredReed,
  tent: reedTent,
  soil: siltSoil,
};

/** A Sich generator of land 1 put into `mat`'s atlas under its prefix, drawn as it is (the church, cannons, fire…). */
export function asLand(gen: SpriteGenerator, mat: SichMaterial): SpriteGenerator {
  return { ...gen, atlas: mat.atlas, id: `${mat.prefix}${gen.id}` };
}
