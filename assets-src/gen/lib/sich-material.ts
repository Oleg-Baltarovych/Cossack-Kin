// The Sich's materials by land (plan M5-13, Q13: land 2's Sich is a variant of the Khortytsia generators, not new
// art). A Sich generator is built from a `SichMaterial`: the land-1 material keeps every land-1 frame byte for byte
// (its hooks are no-ops and its tent roof is the board шатро); the land-2 material puts the same buildings into the
// `velykyi-luh` atlas under `luh-` ids, with weathered reed roofs, reed tent roofs, silt soil and a willow-wattle
// palisade topped with reed (art-director M5-11/M5-12: one reed material over the island). Land ramps (reed, silt)
// exist only in the land's atlas (`palettes/velykyi-luh.json`).
import { Plot } from './plot.ts';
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
 * Weathered reed (art-director M5-12: «на тон теплішою — сіро-тань, не мох»): a straw plot's shades mapped onto
 * reed and silt: the straw's body goes to the silt's grey-tan and the grey-green reed stays only in the dark
 * streaks — thatch 0 → reed 0, 1 → silt 1, 2 → reed 1, 3+ → silt 2. Two land ramps replace one master ramp.
 */
export function weatheredReed(plot: Plot): void {
  const MAP: readonly (readonly ['reed' | 'silt', number])[] = [
    ['reed', 0],
    ['silt', 1],
    ['reed', 1],
    ['silt', 2],
  ];
  for (const [key, px] of plot.px) {
    if (px.ramp !== 'thatch') continue;
    const [ramp, shade] = MAP[Math.min(px.shade, MAP.length - 1)] ?? ['reed', 2];
    plot.px.set(key, { ...px, ramp, shade });
  }
}

/**
 * A reed tent roof (land 2's шатро): reed bundles running from the eave up to the apex — the lit left face in the
 * grey-tan (silt 2, a reed 2 stroke every third), the shaded right face in silt 1 with reed 1 strokes, a ragged 1-px eave
 * of cut butts (silt 1, reed 0 on the right) — and the bundle's tops tied off above the apex in a short fan (silt 2 /
 * reed 1) instead of a finial.
 */
export function reedTent(plot: Plot, cx: number, top: number, bottom: number, w: number): void {
  const h = bottom - top;
  for (let y = top; y < bottom; y++) {
    const t = (y - top + 1) / h;
    const half = Math.max(1, Math.round((w / 2) * t));
    for (let c = cx - half; c < cx + half; c++) {
      const left = c < cx;
      // Strokes: lines converging on the apex, every ~3 px at the eave.
      const u = Math.round(((c - cx + 0.5) / Math.max(1, half)) * 7);
      const stroke = u % 3 === 0;
      let px: readonly ['reed' | 'silt', number] = left
        ? stroke
          ? ['reed', 2]
          : ['silt', 2]
        : stroke
          ? ['reed', 1]
          : ['silt', 1];
      if (c === cx - half) px = ['silt', 2];
      if (c === cx + half - 1) px = ['reed', 0];
      if (y === bottom - 1) px = left ? ['silt', 1] : ['reed', 0];
      // The butts' ragged eave: every other px hangs a row lower.
      plot.set(c, y, px[0], px[1]);
      if (y === bottom - 1 && (c & 1) === 0) plot.set(c, y + 1, px[0], 0);
    }
  }
  // The tie under the tops (1 px, dark) and the fanned tops above it.
  plot.set(cx - 1, top - 1, 'silt', 0);
  plot.set(cx, top - 1, 'silt', 0);
  for (const [dx, dy, ramp, shade] of [
    [-1, 2, 'silt', 2],
    [0, 2, 'reed', 1],
    [-2, 3, 'silt', 2],
    [1, 3, 'reed', 1],
    [-1, 3, 'reed', 2],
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
