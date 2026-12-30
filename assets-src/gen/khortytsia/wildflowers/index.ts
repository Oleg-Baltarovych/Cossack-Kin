// Різнотрав'я — a tall clump of the flowering steppe by the camera (ADR 031, owner 2026-12-30: the bare straw band at
// the bottom of the world read as unfinished): `poppies` маки with blue волошки, `daisies` ромашки with yellow пижмо,
// `sage` lilac шавлія, `grass` plain high grass that ties the others together. Light from the top-left: blades lit on
// the left, the heads' lower right a step down. Five baked sway frames, no outline, 1-row broken contact shadow. 34×30, pivot
// at the root centre.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { footProfile, SWAY_SHIFTS, swayed } from '../../lib/recipes-plants.ts';
import { seededRng } from '../../lib/rng.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 34;
const H = 30;
const GROUND = 28;
const CX = 16;
const VARIANTS = ['poppies', 'daisies', 'sage', 'grass'] as const;
type Variant = (typeof VARIANTS)[number];
type Head = 'poppy' | 'cornflower' | 'daisy' | 'tansy' | 'sage';

/** [x from the centre, stem height, head]. */
const HEADS: Readonly<Record<Variant, readonly (readonly [number, number, Head])[]>> = {
  poppies: [
    [-11, 10, 'poppy'],
    [-8, 15, 'poppy'],
    [-5, 11, 'cornflower'],
    [-3, 19, 'poppy'],
    [0, 14, 'poppy'],
    [2, 22, 'poppy'],
    [5, 12, 'cornflower'],
    [6, 17, 'poppy'],
    [9, 13, 'poppy'],
    [12, 8, 'cornflower'],
  ],
  daisies: [
    [-12, 9, 'daisy'],
    [-9, 14, 'daisy'],
    [-6, 19, 'tansy'],
    [-4, 12, 'daisy'],
    [-1, 17, 'daisy'],
    [2, 22, 'daisy'],
    [4, 13, 'tansy'],
    [7, 18, 'daisy'],
    [10, 12, 'daisy'],
    [13, 8, 'tansy'],
  ],
  sage: [
    [-11, 13, 'sage'],
    [-8, 18, 'sage'],
    [-5, 22, 'sage'],
    [-2, 17, 'sage'],
    [1, 24, 'sage'],
    [4, 19, 'sage'],
    [7, 22, 'sage'],
    [10, 15, 'sage'],
  ],
  grass: [],
};

/** A head whose stem ends at (x, y). */
function head(p: Plot, x: number, y: number, kind: Head): void {
  switch (kind) {
    case 'poppy':
      p.set(x - 1, y - 1, 'crimson', 4);
      p.set(x, y - 1, 'crimson', 4);
      p.set(x + 1, y - 1, 'crimson', 3);
      p.set(x - 1, y, 'crimson', 3);
      p.set(x, y, 'crimson', 0);
      p.set(x + 1, y, 'crimson', 2);
      return;
    case 'cornflower':
      p.set(x - 1, y - 1, 'cloth', 4);
      p.set(x + 1, y - 1, 'cloth', 3);
      p.set(x, y, 'cloth', 3);
      return;
    case 'daisy':
      p.set(x, y - 2, 'plaster', 4);
      p.set(x - 1, y - 1, 'plaster', 4);
      p.set(x, y - 1, 'thatch', 3);
      p.set(x + 1, y - 1, 'plaster', 3);
      p.set(x, y, 'plaster', 3);
      return;
    case 'tansy':
      for (let dx = -1; dx <= 1; dx++) p.set(x + dx, y - 1, 'thatch', 3);
      p.set(x, y - 2, 'thatch', 3);
      p.set(x + 1, y, 'thatch', 2);
      return;
    case 'sage':
      for (let k = 0; k < 6; k++) {
        p.set(x, y - k, 'sky', k % 2 === 0 ? 2 : 3);
        if (k > 0 && k < 5 && k % 2 === 1) p.set(x - 1, y - k, 'sky', 2);
        if (k > 0 && k < 4 && k % 2 === 0) p.set(x + 1, y - k, 'sky', 1);
      }
  }
}

/** Loose upright blades of uneven height, their tops bent to either side: high grass, never a smooth mound. */
function blades(p: Plot, variant: Variant): void {
  const rng = seededRng(`wildflowers:${variant}`);
  const [low, high] = variant === 'grass' ? [8, 22] : [4, 13];
  for (let dx = -14; dx <= 14; dx++) {
    const edge = Math.abs(dx) > 10;
    if (rng() < (edge ? 0.45 : 0.15)) continue;
    p.set(CX + dx, GROUND, 'grass', 1);
    const h = Math.round((low + rng() * (high - low)) * (edge ? 0.5 : 1));
    const side = rng() < 0.5 ? -1 : 1;
    const lit = rng() < 0.6;
    for (let k = 1; k <= h; k++) {
      const bend = k > h - 2 ? side : 0;
      const shade = k < h * 0.35 ? 2 : k === h ? (lit ? 5 : 4) : lit ? 4 : 3;
      p.set(CX + dx + bend, GROUND - k, 'grass', shade);
    }
  }
}

const wildflowers: SpriteGenerator = {
  atlas: 'khortytsia',
  id: 'wildflowers',
  size: { w: W, h: H },
  frames: { idle: SWAY_SHIFTS.length },
  variants: VARIANTS,
  layers: ['shadow'],
  anchor: { x: CX / W, y: (GROUND + 1) / H },
  generate(_rng, { frame, variant, buffer, layers, rampSize }) {
    const v = VARIANTS.find((x) => x === variant) ?? 'grass';
    const p = new Plot();
    blades(p, v);
    for (const [dx, h, kind] of HEADS[v]) {
      for (let k = 1; k < h; k++) p.set(CX + dx, GROUND - k, 'grass', 3);
      // A sage spike is 6 rows tall: its stem ends lower.
      head(p, CX + dx, GROUND - h + (kind === 'sage' ? 5 : 0), kind);
    }
    const out = swayed(p, SWAY_SHIFTS[frame] ?? 0, footProfile(GROUND, 24));
    compose(buffer, [out.part(1, 1)], rampSize, { light: false, occlusion: false });
    const shadow = layers.shadow;
    if (shadow) for (let x = CX - 8; x <= CX + 11; x += 2) shadow.set(x, GROUND + 1, { ramp: 'ink', shade: 1 });
  },
};

export default wildflowers;
