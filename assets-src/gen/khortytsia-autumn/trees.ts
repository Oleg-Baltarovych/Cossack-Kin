// Trees and near plants of the autumn sheet (index.ts).
import oakHost, { OAK_GROUND, oakTree } from '../khortytsia/oak/index.ts';
import plantHost, { PLANT_GROUND } from '../khortytsia/plant/index.ts';
import willowHost, { WILLOW_GROUND, willowTree } from '../khortytsia/willow/index.ts';
import type { IndexBuffer } from '../lib/buffer.ts';
import { rand2, seedOf } from '../lib/noise.ts';
import { compose } from '../lib/passes.ts';
import { Plot } from '../lib/plot.ts';
import { CROWN_TONES, footProfile, SWAY_SHIFTS, swayed, tallGrass, type Tone } from '../lib/recipes-plants.ts';
import { litter, remap, seasonal, type RemapTable } from '../lib/recipes-season.ts';
import type { SpriteGenerator } from '../lib/types.ts';
import { CHERRY_GROUND, CHERRY_LOOKS, cherryTree } from '../orchard/cherry/index.ts';

const ATLAS = 'khortytsia-autumn';
const LITTER: readonly Tone[] = [
  ['thatch', 3],
  ['gold', 1],
  ['wood', 3],
];
const pivot = (host: SpriteGenerator): number => Math.round((host.anchor?.x ?? 0.5) * host.size.w);

export const oak = seasonal(oakTree(CROWN_TONES.oakAutumn), ATLAS, ({ buffer }) => {
  litter(buffer, { cx: pivot(oakHost), ground: OAK_GROUND - 2, rx: 22, ry: 4 }, LITTER, 'oak');
});
export const willow = seasonal(
  willowTree({
    crown: CROWN_TONES.willowAutumn,
    strands: { lit: ['thatch', 3], shaded: ['thatch', 2], gap: ['grass', 2] },
  }),
  ATLAS,
  ({ buffer }) => {
    litter(buffer, { cx: pivot(willowHost), ground: WILLOW_GROUND - 2, rx: 22, ry: 4 }, LITTER, 'willow');
  },
);
export const cherry = seasonal(cherryTree(CHERRY_LOOKS.autumn), ATLAS, ({ buffer }) => {
  const own: readonly Tone[] = [
    ['crimson', 2],
    ['wood', 3],
  ];
  litter(buffer, { cx: 20, ground: CHERRY_GROUND - 1, rx: 14, ry: 2 }, own, 'cherry');
});

// ── by the camera ────────────────────────────────────────────────────────────────────────────────────────────

const DRY: RemapTable = {
  grass: [
    ['thatch', 1],
    ['thatch', 1],
    ['thatch', 1],
    ['thatch', 2],
    ['thatch', 3],
    ['thatch', 3],
  ],
};

/** A sunflower gone to seed: the dry stalk bends over at the top, the heavy head hangs face down, leaves in rags. */
function drySunflower(p: Plot, x: number, ground: number, height: number, side: 1 | -1): void {
  const bend = 9;
  for (let k = 0; k < height - bend; k++) {
    p.set(x, ground - k, 'thatch', 2);
    p.set(x + 1, ground - k, 'thatch', 1);
  }
  const top = ground - height + bend;
  // The neck: up and over to the side the head pulls.
  const neck = [
    [0, 0],
    [1, -2],
    [2, -4],
    [4, -5],
    [6, -4],
    [7, -2],
    [8, 0],
  ] as const;
  neck.forEach(([dx, dy], i) => {
    for (let t = 0; t < 2; t++) {
      p.set(x + side * dx + t, top + dy, 'thatch', t === 0 ? 2 : 1);
      if (i > 0) p.set(x + side * dx + t, top + dy + 1, 'thatch', 1);
    }
  });
  // The head from its back: a brown cup, the seed face a dark rim below, dry petals hanging from it.
  const cx = x + side * 9;
  const half = [2, 4, 5, 6, 6, 5];
  half.forEach((w, r) => {
    for (let dx = -w; dx <= w; dx++) {
      const lit = dx < -w / 3 && r < 4;
      p.set(cx + dx, top + 1 + r, 'earth', r >= 4 ? 1 : lit ? 3 : 2);
    }
  });
  for (let dx = -6; dx <= 6; dx += 2) {
    p.set(cx + dx, top + 7, 'thatch', dx < 0 ? 3 : 2);
    if (dx % 4 === 0) p.set(cx + dx, top + 8, 'thatch', 2);
  }
  // Leaves: limp, hanging along the stalk.
  for (let k = 14, d: 1 | -1 = side; k < height - 16; k += 13, d = d === 1 ? -1 : 1) {
    for (let i = 1; i <= 5; i++) {
      const lx = x + (d === 1 ? 1 : 0) + d * Math.min(i, 3);
      p.set(lx, ground - k + i, 'thatch', i < 3 ? 2 : 1);
      if (i > 1 && i < 5) p.set(lx + d, ground - k + i, 'thatch', 1);
    }
  }
}

const bowed: SpriteGenerator = {
  ...plantHost,
  generate(_rng, { frame, buffer, rampSize }) {
    const g = PLANT_GROUND;
    const p = new Plot();
    drySunflower(p, 14, g, 74, 1);
    drySunflower(p, 40, g, 90, 1);
    drySunflower(p, 58, g, 60, -1);
    tallGrass(p, 34, g, 22, 'fg-sun', 9);
    const out = swayed(p, SWAY_SHIFTS[frame] ?? 0, footProfile(g, 96));
    compose(buffer, [out.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};
const sunflowers = seasonal(bowed, ATLAS, ({ buffer }) => {
  remap(buffer, DRY);
});
/** The reed goes to straw whole; a clump of grass only from its tips down, or it stands on the sward as a yellow slab. */
const grasses = seasonal(plantHost, ATLAS, ({ buffer, params, stem }) => {
  if (params.variant === 'grass') dryTips(buffer, stem);
  else remap(buffer, DRY);
});
/** Rows of a clump that are straw, from the top of each 2-px column; past them it is green. */
const DRY_TIP = { from: 5, spread: 12 } as const;
function dryTips(buf: IndexBuffer, key: string): void {
  const s = seedOf(`${key}:tips`);
  for (let x = 0; x < buf.width; x++) {
    let left = DRY_TIP.from + Math.floor(rand2(x >> 1, 0, s) * DRY_TIP.spread);
    for (let y = 0; y < buf.height && left > 0; y++) {
      const px = buf.get(x, y);
      if (px.ramp !== 'grass') continue;
      buf.set(x, y, { ...px, ramp: 'thatch', shade: px.shade >= 4 ? 3 : px.shade >= 3 ? 2 : 1 });
      left--;
    }
  }
}
/** One generator per id (generator-ids.test): the near plants by variant; the mallows are hidden. */
export const plant: SpriteGenerator = {
  ...grasses,
  variants: ['grass', 'reeds', 'sunflowers'],
  generate(rng, params) {
    (params.variant === 'sunflowers' ? sunflowers : grasses).generate(rng, params);
  },
};
