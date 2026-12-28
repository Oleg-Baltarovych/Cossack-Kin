// Сінокіс, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): the floodplain meadow mown for hay — the
// Великий Луг fed the Sich's horses and the zymivnyky's cattle. A strip of meadow that widens with the tier: the uncut
// sward (grass with the land's grey-green reed blades) on the right, the mown stubble on the left with windrows
// (покоси) of drying hay. I one haycock (копиця); II windrows and two; III a стіг on its pole (стожар) with weight
// poles; IV a wattle fence (оборіг) round the stack's foot, a rake; V a second stack; VI a wreath of field flowers
// with a crimson ribbon and a gilt sun on the big stack's pole (the gold accent). No window: the field has no
// `@emissive` (the land-1 field has none either). Ramps: grass, reed, thatch, wood, crimson, gold. 128×60, pivot at
// the base.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { composeOutlined } from '../../lib/recipes-farm.ts';
import { hashAt } from '../../lib/recipes-luh.ts';
import { haycock, haystack } from '../../lib/recipes-luh-yard.ts';
import { wattle } from '../../lib/recipes.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 128;
const H = 60;
export const HAYFIELD_GROUND = 56;
export const HAYFIELD_PIVOT_X = 64;

export interface HayTier {
  /** Meadow width and depth (rows). */
  readonly w: number;
  readonly depth: number;
  /** Share of the strip already mown (from the left). */
  readonly mown: number;
  /** Haycocks: offset from the pivot, width, height. */
  readonly cocks: readonly (readonly [number, number, number])[];
  /** Stacks: offset, width, height. */
  readonly stacks?: readonly (readonly [number, number, number])[];
  readonly fence?: boolean;
  readonly rake?: number;
  readonly wreath?: boolean;
}

export const HAYFIELD_TIERS: Readonly<Record<string, HayTier>> = {
  t1: { w: 44, depth: 6, mown: 0.35, cocks: [[-12, 11, 9]] },
  t2: {
    w: 58,
    depth: 7,
    mown: 0.5,
    cocks: [
      [-20, 11, 9],
      [-4, 13, 11],
    ],
  },
  t3: {
    w: 74,
    depth: 8,
    mown: 0.55,
    cocks: [
      [-28, 11, 9],
      [8, 11, 9],
    ],
    stacks: [[-10, 17, 22]],
  },
  t4: {
    w: 90,
    depth: 9,
    mown: 0.6,
    cocks: [
      [-36, 11, 9],
      [14, 11, 9],
    ],
    stacks: [[-14, 19, 25]],
    fence: true,
    rake: 26,
  },
  t5: {
    w: 106,
    depth: 10,
    mown: 0.65,
    cocks: [
      [-44, 11, 9],
      [28, 11, 9],
    ],
    stacks: [
      [-18, 19, 26],
      [8, 17, 21],
    ],
    fence: true,
    rake: 40,
  },
  t6: {
    w: 120,
    depth: 10,
    mown: 0.7,
    cocks: [
      [-50, 11, 9],
      [-34, 9, 7],
      [34, 11, 9],
    ],
    stacks: [
      [-16, 21, 28],
      [10, 17, 22],
    ],
    fence: true,
    rake: 46,
    wreath: true,
  },
};

/** The meadow strip: mown stubble with windrows on the left, the uncut sward (with reed blades) on the right. */
function meadow(p: Plot, cx: number, t: HayTier, key: string): void {
  const x0 = cx - t.w / 2;
  const cut = x0 + Math.round(t.w * t.mown);
  for (let r = 0; r < t.depth; r++) {
    const y = HAYFIELD_GROUND - r;
    // Ragged ends: the strip's ends wander 0–3 px per row.
    const a = x0 + Math.floor(hashAt(r, 0, `${key}:end`) * 4);
    const b = x0 + t.w - Math.floor(hashAt(r, 1, `${key}:end`) * 4);
    for (let x = a; x < b; x++) {
      if (x < cut) {
        // Stubble: grass 4 (paler than the sward) with thatch 3 straw flecks; windrows every third row — a thatch 3
        // strip over its thatch 2 shade, broken by a gap now and then.
        const windrow = r % 3 === 2 && hashAt(x >> 2, r, `${key}:row`) > 0.15;
        const under = r % 3 === 1 && hashAt(x >> 2, r + 1, `${key}:row`) > 0.15;
        const fleck = hashAt(x, y, `${key}:stubble`) < 0.15;
        if (windrow) p.set(x, y, 'thatch', 3);
        else if (under) p.set(x, y, 'thatch', 2);
        else p.set(x, y, fleck ? 'thatch' : 'grass', fleck ? 3 : 4);
      } else {
        p.set(x, y, 'grass', r === 0 ? 2 : 3);
      }
    }
  }
  // The uncut sward: blades 4–7 px over the back of the strip, grass 4/5 lit, reed 1/2 (the floodplain's grey-green).
  for (let x = cut; x < x0 + t.w - 2; x++) {
    const h = 4 + Math.floor(hashAt(x, 0, `${key}:blade`) * 4);
    const base = HAYFIELD_GROUND - t.depth + 2 + Math.floor(hashAt(x, 1, `${key}:blade`) * (t.depth - 2));
    const reedy = hashAt(x, 2, `${key}:blade`) < 0.3;
    for (let k = 0; k < h; k++) {
      const lit = k > h / 2;
      p.set(x, base - k, reedy ? 'reed' : 'grass', reedy ? (lit ? 2 : 1) : lit ? 5 : 4);
    }
  }
  // The edge of the cut: a fallen swath (thatch 3/4 over grass 4) where the scythe stopped.
  if (t.mown <= 0 || t.mown >= 1) return;
  for (let r = 0; r < t.depth; r++) p.set(cut, HAYFIELD_GROUND - r, 'thatch', r % 2 === 0 ? 4 : 3);
}

/** Граблі: a hay rake stuck in the stubble, leaning left — a long handle (wood 4/3) and a toothed head (wood 2). */
function rake(p: Plot, x: number): void {
  for (let k = 0; k < 18; k++) p.set(x - Math.floor(k / 4), HAYFIELD_GROUND - 1 - k, 'wood', k > 14 ? 3 : 4);
  const hx = x - 4;
  const hy = HAYFIELD_GROUND - 19;
  for (let c = -3; c <= 3; c++) p.set(hx + c, hy, 'wood', 2);
  for (let c = -3; c <= 3; c += 2) p.set(hx + c, hy - 1, 'wood', 3);
}

/** Вінок on the stack's pole: field flowers (crimson 4/3, plaster) in a ring of green, a ribbon, a gilt sun disc. */
function wreath(p: Plot, x: number, top: number): void {
  const ring: readonly (readonly [number, number])[] = [
    [-2, 0],
    [-1, -1],
    [0, -1],
    [1, -1],
    [2, 0],
    [-2, 1],
    [2, 1],
    [-1, 2],
    [0, 2],
    [1, 2],
  ];
  ring.forEach(([dx, dy], i) => {
    p.set(x + dx, top + dy, i % 3 === 0 ? 'crimson' : 'grass', i % 3 === 0 ? 4 : dx < 0 ? 5 : 4);
  });
  for (let k = 1; k <= 4; k++) p.set(x + 2, top + 2 + k, 'crimson', k % 2 === 0 ? 3 : 4);
  p.set(x, top - 3, 'gold', 4);
  p.set(x - 1, top - 2, 'gold', 4);
  p.set(x + 1, top - 2, 'gold', 3);
  p.set(x, top - 2, 'gold', 5);
}

/** The meadow as `tiers` has it: the summer's, or a season's (its sheet). */
export const hayMeadow = (tiers: Readonly<Record<string, HayTier>>): SpriteGenerator => ({
  atlas: 'velykyi-luh',
  id: 'hayfield',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(tiers),
  layers: ['shadow'],
  anchor: { x: HAYFIELD_PIVOT_X / W, y: (HAYFIELD_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const v = variant ?? 't1';
    const t = tiers[v] ?? { w: 44, depth: 6, mown: 0.35, cocks: [] };
    const key = `hayfield.${v}`;
    const cx = HAYFIELD_PIVOT_X;
    const ground = new Plot();
    meadow(ground, cx, t, key);
    const hay = new Plot();
    const back = HAYFIELD_GROUND - Math.floor(t.depth / 2);
    // The fence (оборіг) stands behind the big stack: drawn first, the stack over it.
    const big = t.stacks?.[0];
    if (t.fence === true && big) {
      const [dx, w] = big;
      wattle(hay, { seed: key, x: cx + dx - w / 2 - 7, w: w + 14, ground: back + 1, top: back - 7, courses: 2 });
    }
    for (const [dx, w, h] of t.stacks ?? []) haystack(hay, cx + dx, back, w, h, `${key}:stack:${String(dx)}`);
    if (t.wreath === true && big) wreath(hay, cx + big[0], back - big[2] - 6);
    for (const [dx, w, h] of t.cocks) haycock(hay, cx + dx, HAYFIELD_GROUND - 2, w, h, `${key}:cock:${String(dx)}`);
    if (t.rake !== undefined) rake(hay, cx + t.rake);
    composeOutlined(buffer, [ground.part(1, 1), hay.part(2, 2)], rampSize, { drop: 1, outlineParts: [2] });
    if (!layers.shadow) return;
    for (const [dx, w] of t.stacks ?? []) {
      castShadow(layers.shadow, { x0: cx + dx, x1: cx + dx + Math.ceil(w / 2) + 1, groundY: back, reach: 8, depth: 4 });
    }
    for (const [dx, w] of t.cocks) {
      castShadow(layers.shadow, {
        x0: cx + dx,
        x1: cx + dx + Math.ceil(w / 2) + 1,
        groundY: HAYFIELD_GROUND - 2,
        reach: 5,
        depth: 3,
      });
    }
  },
});

export default hayMeadow(HAYFIELD_TIERS);
