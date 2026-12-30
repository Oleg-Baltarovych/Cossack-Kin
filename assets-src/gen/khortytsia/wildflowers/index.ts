// Різнотрав'я — a patch of the flowering meadow at the bottom of the world (ADR 031, 032): `poppies` маки with blue
// волошки, `daisies` ромашки with yellow пижмо, `sage` lilac шавлія, `grass` plain high grass. One soft clump about as
// wide as a khata, thinning out to its edge (`grassPatch`), the flowers gathered in its middle: a few of them with open
// sward between make a meadow, where many small tufts made noise. Five baked sway frames, no outline, a broken
// shadow along the curve of the foot, never a straight line. Pivot at the front of the foot.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { footProfile, grassPatch, SWAY_SHIFTS, swayed, type BladeTip } from '../../lib/recipes-plants.ts';
import { seededRng } from '../../lib/rng.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 80;
const H = 42;
const GROUND = 40;
const CX = 40;
/** The foot of the clump: half width, rows deep. */
const RX = 34;
const DEPTH = 16;
const VARIANTS = ['poppies', 'daisies', 'sage', 'grass'] as const;
type Variant = (typeof VARIANTS)[number];
type Head = 'poppy' | 'cornflower' | 'daisy' | 'tansy' | 'sage';

/** Per variant: the main flower, the one among it, how many heads, and the px kept between two. */
const FLOWERS: Readonly<Record<Variant, { main: Head; among: Head; count: number; apart: number } | null>> = {
  poppies: { main: 'poppy', among: 'cornflower', count: 22, apart: 5 },
  daisies: { main: 'daisy', among: 'tansy', count: 22, apart: 5 },
  sage: { main: 'sage', among: 'sage', count: 17, apart: 5 },
  grass: null,
};
/** The share of the second flower. */
const AMONG = 0.22;

/** A head on the tip at (x, y). */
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
        p.set(x, y + 2 - k, 'sky', k % 2 === 0 ? 2 : 3);
        if (k > 0 && k < 5 && k % 2 === 1) p.set(x - 1, y + 2 - k, 'sky', 2);
        if (k > 0 && k < 4 && k % 2 === 0) p.set(x + 1, y + 2 - k, 'sky', 1);
      }
  }
}

/** The tips that flower: the middle of the patch first, none closer than `apart` to another. */
function flowering(tips: readonly BladeTip[], count: number, apart: number, rng: () => number): BladeTip[] {
  const out: BladeTip[] = [];
  const order = tips
    .map((tip) => ({ tip, at: Math.abs(tip.x - CX) / 30 + rng() }))
    .sort((a, b) => a.at - b.at)
    .map(({ tip }) => tip);
  for (const tip of order) {
    if (out.length === count) break;
    if (out.every((o) => Math.abs(o.x - tip.x) + Math.abs(o.y - tip.y) >= apart)) out.push(tip);
  }
  // Nearer heads over farther ones.
  return out.sort((a, b) => a.depth - b.depth || a.x - b.x);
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
    const tips = grassPatch(p, { cx: CX, ground: GROUND, rx: RX, depth: DEPTH, height: v === 'grass' ? 17 : 13 }, v);
    const flowers = FLOWERS[v];
    if (flowers) {
      const rng = seededRng(`wildflowers:${v}`);
      for (const { x, y } of flowering(tips, flowers.count, flowers.apart, rng))
        head(p, x, y, rng() < AMONG ? flowers.among : flowers.main);
    }
    const out = swayed(p, SWAY_SHIFTS[frame] ?? 0, footProfile(GROUND, 34));
    compose(buffer, [out.part(1, 1)], rampSize, { light: false, occlusion: false });
    const shadow = layers.shadow;
    if (shadow)
      for (let dx = 12 - RX; dx <= RX - 8; dx += 2) {
        const y = Math.round(GROUND - DEPTH / 2 + (DEPTH / 2) * Math.sqrt(1 - (dx * dx) / (RX * RX)));
        if ((dx * 7 + y) % 3 !== 0) shadow.set(CX + dx, y, { ramp: 'ink', shade: 1 });
      }
  },
};

export default wildflowers;
