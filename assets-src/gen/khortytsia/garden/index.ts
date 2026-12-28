// Город, tiers I–VI (plan M2-06, ART-BIBLE §6): raised beds stacked in depth that multiply and fill with the tier —
// I two beds of seedlings, II three beds (onions, cabbages, beets) with a чорнобривці border, III beans on poles (the
// first tall shape), IV pumpkins and sunflowers, V a grassed погріб (cellar) at the back, VI a gate post with a
// crimson рушник tie and a third sunflower. Footprint 56 → 140 px wide (art-director: the garden is the front-row
// subject of the farm's second screen). The low garden wattle is an add-on (`garden-tyn`) behind the beds from II.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import {
  beanPoles,
  bed,
  beet,
  cabbage,
  cellarMound,
  composeOutlined,
  gardenSunflower,
  marigolds,
  onion,
  post,
  postTie,
  pumpkin,
} from '../../lib/recipes-farm.ts';
import { seedOf } from '../../lib/noise.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 152;
const H = 64;
/** Front furrow row; the pivot is the bottom edge of this row. */
export const GARDEN_GROUND = 58;
export const GARDEN_PIVOT_X = 76;

/** `bare` = dug over, nothing on it. */
type Crop = 'seedling' | 'onion' | 'cabbage' | 'beet' | 'bare';

export interface GardenTier {
  readonly w: number;
  /** Beds back to front. */
  readonly beds: readonly Crop[];
  readonly marigolds?: boolean;
  /** Bean teepees at these offsets from the right end (left of where the cellar stands from V, so its door shows). */
  readonly beans?: readonly number[];
  /** Pumpkins at these offsets from the left end, in front of the front bed. */
  readonly pumpkins?: readonly number[];
  /** Sunflowers at these offsets from the left end (behind the beds). */
  readonly sunflowers?: readonly number[];
  readonly cellar?: boolean;
  readonly gate?: boolean;
  /** Autumn: the beans and the sunflowers stand dry, the cellar's turf is a step darker. */
  readonly dry?: true;
}

const BEDS3: readonly Crop[] = ['onion', 'cabbage', 'beet'];

export const GARDEN_TIERS: Readonly<Record<string, GardenTier>> = {
  t1: { w: 56, beds: ['seedling', 'seedling'] },
  t2: { w: 76, beds: BEDS3, marigolds: true },
  t3: { w: 92, beds: BEDS3, marigolds: true, beans: [30, 42] },
  t4: { w: 108, beds: BEDS3, marigolds: true, beans: [30, 42], pumpkins: [14, 34], sunflowers: [6, 14] },
  t5: {
    w: 124,
    beds: BEDS3,
    marigolds: true,
    beans: [30, 42],
    pumpkins: [14, 34, 54],
    sunflowers: [6, 14],
    cellar: true,
  },
  t6: {
    w: 140,
    beds: BEDS3,
    marigolds: true,
    beans: [30, 42, 51], // the left teepee clear of the wattle's pot stake
    pumpkins: [16, 36, 56],
    sunflowers: [6, 14, 22],
    cellar: true,
    gate: true,
  },
};

/** Bed rows (raised earth) and the step between bed fronts: a 1-row gap of grass shows between beds. */
const BED_ROWS = 4;
const BED_STEP = 6;

/** Dry stalks: straw for the green, brown pods for the blossom. */
function wither(plot: Plot, onto: Plot): void {
  for (const [key, { ramp, shade }] of [...plot.px.entries()].sort((a, b) => a[0] - b[0])) {
    const [x, y] = [key % 4096, Math.floor(key / 4096)];
    if (ramp === 'grass') onto.set(x, y, 'thatch', shade >= 4 ? 2 : 1);
    else if (ramp === 'crimson') onto.set(x, y, 'earth', 2);
    else onto.set(x, y, ramp, shade);
  }
}

/** A garden sunflower gone to seed: a dry stem whose neck bends over, the brown head hanging face down. */
function bowedSunflower(p: Plot, x: number, ground: number, height: number): void {
  const top = ground - height + 3;
  for (let y = top; y <= ground; y++) p.set(x, y, 'thatch', y > ground - 2 ? 1 : 2);
  for (const [dx, y] of [
    [-1, ground - 6],
    [-2, ground - 5],
    [1, ground - 10],
    [2, ground - 9],
  ] as const) {
    p.set(x + dx, y, 'thatch', 1);
  }
  for (const [dx, dy] of [
    [0, -1],
    [1, -2],
    [2, -2],
    [3, -1],
  ] as const) {
    p.set(x + dx, top + dy, 'thatch', 2);
  }
  for (let dx = 1; dx <= 5; dx++) {
    if (dx > 1 && dx < 5) p.set(x + dx, top, 'earth', dx < 3 ? 3 : 2);
    p.set(x + dx, top + 1, 'earth', dx < 3 ? 2 : 1);
    if (dx % 2 === 1) p.set(x + dx, top + 2, 'thatch', 2);
  }
}

/** The garden with its beds as `tiers` has them: the summer's, or a season's (its sheet). */
export const gardenPlot = (tiers: Readonly<Record<string, GardenTier>>): SpriteGenerator => ({
  atlas: 'khortytsia',
  id: 'garden',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(tiers),
  layers: ['shadow'],
  anchor: { x: GARDEN_PIVOT_X / W, y: (GARDEN_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const tier = tiers[variant ?? 't1'] ?? { w: 56, beds: ['seedling'] };
    const s = seedOf(`garden.${variant ?? 't1'}`);
    const x = GARDEN_PIVOT_X - tier.w / 2;
    const x1 = x + tier.w;
    const plot = new Plot();
    const n = tier.beds.length;
    const backGround = GARDEN_GROUND - 2 - (n - 1) * BED_STEP - BED_ROWS;
    // Behind everything: the cellar mound at the back right, sunflowers at the back left.
    if (tier.cellar) cellarMound(plot, x1 - 16, backGround, 28, 13);
    if (tier.dry) {
      // Only the mound is drawn yet.
      for (const [key, px] of plot.px) if (px.ramp === 'grass') plot.px.set(key, { ...px, shade: px.shade - 1 });
    }
    const sunflowerAt = tier.dry ? bowedSunflower : gardenSunflower;
    for (const off of tier.sunflowers ?? []) sunflowerAt(plot, x + off, backGround, 20 + ((off * 7) % 5));
    // Beds back to front, each a little narrower at the back (depth); the beans' teepees over the back bed's right end.
    tier.beds.forEach((crop, i) => {
      const g = GARDEN_GROUND - 2 - (n - 1 - i) * BED_STEP;
      const inset = (n - 1 - i) * 3;
      const bx = x + inset;
      const bw = tier.w - inset * 2;
      bed(plot, bx, bw, g, BED_ROWS);
      const top = g - BED_ROWS;
      const step = crop === 'cabbage' ? 7 : crop === 'onion' ? 4 : crop === 'beet' ? 5 : 4;
      for (let c = bx + 3; c < bx + bw - 3; c += step) {
        if (crop === 'cabbage') cabbage(plot, c + 1, top + 1);
        else if (crop === 'onion') onion(plot, c, top, s);
        else if (crop === 'beet') beet(plot, c, top);
        else if (crop === 'seedling') {
          plot.set(c, top, 'grass', 3);
          plot.set(c, top - 1, 'grass', 5);
          plot.set(c + 1, top - 1, 'grass', 4);
        }
      }
      if (i === 0) {
        const beans = tier.dry ? new Plot() : plot;
        for (const off of tier.beans ?? []) beanPoles(beans, x1 - off - inset, top, 22, s);
        if (tier.dry) wither(beans, plot);
      }
    });
    for (const off of tier.pumpkins ?? []) pumpkin(plot, x + off, GARDEN_GROUND - 1);
    if (tier.marigolds) marigolds(plot, x + 1, x1 - 1, GARDEN_GROUND, s);
    if (tier.gate) {
      post(plot, x - 5, GARDEN_GROUND, 18);
      postTie(plot, x - 5, GARDEN_GROUND - 15);
    }
    composeOutlined(buffer, [plot.part(1, 1)], rampSize, { drop: 1 });
    const shadow = layers.shadow;
    if (!shadow) return;
    const tall = tier.beans !== undefined;
    castShadow(shadow, {
      x0: x + Math.floor(tier.w / 2),
      x1,
      groundY: GARDEN_GROUND,
      reach: tall ? 8 : 3,
      depth: tall ? 4 : 2,
    });
  },
});

export default gardenPlot(GARDEN_TIERS);
