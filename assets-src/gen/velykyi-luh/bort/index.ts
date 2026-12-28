// Борті, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): forest beekeeping (бортництво) in the oak
// groves of the Великий Луг — wild bees kept in hollows cut in old oaks, each hollow closed by a plank (должея) with
// a slit for the bees. The trees: gnarled oak trunks with root flares and limbs into a rounded crown of «cloud»
// puffs (land 1's `oak` tones: foliage 1–3, grass 3–5), the board at about two thirds of the trunk — a vertical 3×6
// plank one wood step lighter than the bark, a 1-px dark frame, one dark entrance slit near its foot (art-director
// M5-12: no marks that read as a face). I one oak with its bort; II a second oak and a ladder (драбина); III the
// bortnyk's reed shelter (курінь) and a honey tub; IV a third oak and a bench; V a fourth oak and a wattle fence round
// the shelter; VI a log hive hung in a crown and a gilt cross on a post (the gold accent). The bees are the
// `bort-bees` add-on at each board (`bortBoards`). No window: no `@emissive`. Ramps: wood, foliage, grass, thatch,
// ink (+ gold at VI). 148×92, pivot at the grove's centre.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { composeOutlined, logHive, shelter } from '../../lib/recipes-farm.ts';
import { hashAt } from '../../lib/recipes-luh.ts';
import { crown, CROWN_TONES, type CrownTone } from '../../lib/recipes-plants.ts';
import { bareLimbs } from '../../lib/recipes-season.ts';
import { seededRng } from '../../lib/rng.ts';
import { barrel } from '../../lib/recipes-suburb.ts';
import { wattle } from '../../lib/recipes.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 148;
const H = 92;
export const BORT_GROUND = 88;
export const BORT_PIVOT_X = 74;

/** A bort oak: offset from the pivot, trunk height (ground to the crown's foot), trunk width, crown radius. */
type Tree = readonly [dx: number, h: number, w: number, r: number];

interface Tier {
  readonly trees: readonly Tree[];
  readonly ladder?: boolean;
  readonly shelter?: number;
  readonly tub?: number;
  readonly bench?: number;
  readonly fence?: boolean;
  /** VI: a log hive hung in the first crown, a gilt cross on a post (offset). */
  readonly cross?: number;
}

export const BORT_TIERS: Readonly<Record<string, Tier>> = {
  t1: { trees: [[0, 30, 9, 13]] },
  t2: {
    trees: [
      [-12, 31, 9, 13],
      [16, 26, 8, 11],
    ],
    ladder: true,
  },
  t3: {
    trees: [
      [-10, 31, 9, 13],
      [18, 26, 8, 11],
    ],
    ladder: true,
    shelter: -40,
    tub: 36,
  },
  t4: {
    trees: [
      [-24, 29, 9, 12],
      [0, 33, 10, 14],
      [26, 26, 8, 11],
    ],
    ladder: true,
    shelter: -52,
    tub: 44,
    bench: 38,
  },
  t5: {
    trees: [
      [-34, 29, 9, 12],
      [-10, 34, 10, 15],
      [14, 27, 8, 11],
      [36, 31, 9, 13],
    ],
    ladder: true,
    shelter: -58,
    tub: 54,
    bench: 48,
    fence: true,
  },
  t6: {
    trees: [
      [-34, 29, 9, 12],
      [-10, 35, 10, 16],
      [14, 27, 8, 11],
      [36, 31, 9, 13],
    ],
    ladder: true,
    shelter: -58,
    tub: 54,
    bench: 48,
    fence: true,
    cross: 64,
  },
};

const fallback: Tier = { trees: [] };

/** Board height on a trunk: two thirds up (rows above the ground of its slit). */
const boardLift = (h: number): number => Math.round((h * 2) / 3);

/** A tree's lean: x offset of row `y` (one px over the trunk, left or right by the tree's seed). */
function leaner(key: string, ground: number, h: number): (y: number) => number {
  const tilt = hashAt(0, 0, `${key}:tilt`) < 0.5 ? -1 : 1;
  return (y) => Math.round(((ground - y) * tilt) / h);
}

/** The board's top-left (inside its frame) for a tree at `cx`. */
function boardAt(cx: number, ground: number, [, h, w]: Tree, key: string): { x: number; y: number } {
  const y = ground - boardLift(h) - 5;
  return { x: cx - Math.floor(w / 2) + leaner(key, ground, h)(y) + Math.floor((w - 5) / 2) + 1, y };
}

/**
 * The boards' entrance slits (offset of the slit's middle px from the pivot, rows above the pivot): a `bort-bees`
 * swarm at each.
 */
export function bortBoards(variant: string): readonly { readonly dx: number; readonly lift: number }[] {
  const t = BORT_TIERS[variant] ?? fallback;
  return t.trees.map((tree, i) => {
    const b = boardAt(BORT_PIVOT_X + tree[0], BORT_GROUND, tree, `bort.${variant}:${String(i)}`);
    return { dx: b.x + 1 - BORT_PIVOT_X, lift: BORT_GROUND + 1 - (b.y + 4) };
  });
}

/**
 * A bort oak: a gnarled trunk `w` wide (bark wood 1/2, furrows wood 0, a lit wood 3 left edge) swelling and leaning
 * a px, root flares at the foot, two limbs into the crown, the crown's puffs (`crown`, oak tones) over it; the board
 * on the trunk's front: a 3×6 plank (wood 4) in a 1-px dark frame (wood 0), the slit (ink 1) on its second row from
 * the bottom.
 */
function oak(
  trunks: Plot,
  leaves: Plot,
  cx: number,
  ground: number,
  tree: Tree,
  key: string,
  tone: CrownTone | null,
): void {
  const [, h, w, r] = tree;
  const top = ground - h;
  const leanAt = leaner(key, ground, h);
  for (let y = top - 4; y <= ground; y++) {
    const flare = y >= ground - 1 ? 3 : y >= ground - 3 ? 2 : y >= ground - 6 ? 1 : 0;
    const knotL = hashAt(0, y >> 2, `${key}:knot`) < 0.25 ? 1 : 0;
    const knotR = hashAt(1, y >> 2, `${key}:knot`) < 0.25 ? 1 : 0;
    const l = -flare - knotL;
    const rr = w + flare + knotR;
    for (let c = l; c < rr; c++) {
      const furrow = hashAt(c, y >> 1, `${key}:bark`) < 0.16;
      const shade = c <= l ? 3 : c >= rr - 1 ? 0 : furrow ? 0 : c < w / 2 ? 2 : 1;
      trunks.set(cx - Math.floor(w / 2) + leanAt(y) + c, y, 'wood', shade);
    }
  }
  // Two limbs out of the trunk's top into the crown, up-left and up-right.
  const tx = cx + leanAt(top);
  for (let k = 0; k < 7; k++) {
    for (let t = 0; t < 2; t++) {
      trunks.set(tx - 3 - k + t, top - 2 - Math.floor(k * 0.8), 'wood', t === 0 ? 3 : 1);
      trunks.set(tx + 3 + k - t, top - 1 - Math.floor(k * 0.7), 'wood', t === 0 ? 2 : 0);
    }
  }
  // The crown: a big middle puff, two shoulders, a top; its foot hangs a few rows over the trunk's top.
  const cy = top - r + 4;
  if (tone === null) {
    // Winter (M6-14): limbs in the crown's place, reaching about as far.
    const reach = Math.round(r * 0.62);
    bareLimbs(
      leaves,
      [
        { x: tx, y: top + 1, heading: 5, length: reach, width: 3, forks: 2 },
        { x: tx - 3, y: top, heading: 2, length: reach, width: 3, forks: 2 },
        { x: tx + 2, y: top, heading: 9, length: reach, width: 3, forks: 2 },
        { x: tx - 2, y: top + 3, heading: 1, length: reach - 1, width: 2, forks: 1 },
        { x: tx + 3, y: top + 3, heading: 10, length: reach - 1, width: 2, forks: 1 },
      ],
      key,
    );
  } else {
    crown(
      leaves,
      [
        [tx, cy, r],
        [tx - r + 2, cy + 3, Math.round(r * 0.7)],
        [tx + r - 2, cy + 3, Math.round(r * 0.75)],
        [tx - 3, cy - Math.round(r * 0.6), Math.round(r * 0.65)],
        [tx + 5, cy - Math.round(r * 0.45), Math.round(r * 0.6)],
      ],
      seededRng(`${key}:crown`),
      tone,
    );
  }
  // The board: 3 × 6 inside a 1-px frame, two thirds up the trunk.
  const b = boardAt(cx, ground, tree, key);
  for (let r2 = -1; r2 <= 6; r2++) {
    for (let c = -1; c <= 3; c++) {
      const frame = r2 === -1 || r2 === 6 || c === -1 || c === 3;
      trunks.set(b.x + c, b.y + r2, 'wood', frame ? 0 : c === 0 ? 5 : 4);
    }
  }
  for (let c = 0; c < 3; c++) trunks.set(b.x + c, b.y + 4, 'ink', 1);
  // Dark AO at the foot.
  for (let c = -4; c <= w + 3; c++) trunks.set(cx - Math.floor(w / 2) + c, ground, 'ink', 2);
}

/** Драбина: a ladder leaning on a trunk from the ground at `x` up to the board (`h` rows), rungs every 4 rows. */
function ladder(p: Plot, x: number, ground: number, h: number): void {
  for (let k = 0; k < h; k++) {
    const dx = Math.floor((k * 6) / h);
    p.set(x + dx, ground - k, 'wood', 4);
    p.set(x + dx + 4, ground - k, 'wood', 2);
    if (k % 4 === 2) for (let c = 1; c < 4; c++) p.set(x + dx + c, ground - k, 'wood', 3);
  }
}

/** Grass tufts round the foot: short blades (grass 3/4) in small fans. */
function tuft(p: Plot, x: number, ground: number, key: string): void {
  for (let i = -2; i <= 2; i++) {
    const h = 3 + Math.floor(hashAt(x, i, key) * 3);
    for (let k = 0; k < h; k++) p.set(x + Math.round((i * k) / h), ground - k, 'grass', i < 0 ? 4 : 3);
  }
}

/** A gilt cross on a post (VI): a wood post, a three-bar cross in gold 4 lit / gold 3. */
function giltCross(p: Plot, x: number, ground: number): void {
  for (let y = ground - 16; y <= ground; y++) {
    p.set(x, y, 'wood', 4);
    p.set(x + 1, y, 'wood', 2);
  }
  const top = ground - 24;
  for (let y = top; y < top + 8; y++) p.set(x, y, 'gold', 4);
  for (let c = -2; c <= 2; c++) p.set(x + c, top + 3, 'gold', c < 1 ? 4 : 3);
  for (let c = -1; c <= 1; c++) p.set(x + c, top + 1, 'gold', 4);
  p.set(x - 1, top + 6, 'gold', 3);
  p.set(x + 1, top + 5, 'gold', 3);
}

/** The grove with its crowns in `tone`; null = bare, the winter one: limbs for crowns, no grass at the feet. */
export const bortGrove = (tone: CrownTone | null): SpriteGenerator => ({
  atlas: 'velykyi-luh',
  id: 'bort',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(BORT_TIERS),
  layers: ['shadow'],
  anchor: { x: BORT_PIVOT_X / W, y: (BORT_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const v = variant ?? 't1';
    const t = BORT_TIERS[v] ?? fallback;
    const key = `bort.${v}`;
    const bare = tone === null;
    const cx = BORT_PIVOT_X;
    const g = BORT_GROUND;
    const back = new Plot();
    if (t.fence === true && t.shelter !== undefined) {
      wattle(back, { seed: key, x: cx + t.shelter - 16, w: 32, ground: g - 1, top: g - 9, courses: 2 });
    }
    if (t.shelter !== undefined) shelter(back, cx + t.shelter, g - 2, 20, 17);
    const gilt = new Plot();
    if (t.cross !== undefined) giltCross(gilt, cx + t.cross, g - 1);
    const trunks = new Plot();
    const leaves = new Plot();
    t.trees.forEach((tree, i) => {
      oak(trunks, leaves, cx + tree[0], g, tree, `${key}:${String(i)}`, tone);
    });
    const first = t.trees[0];
    if (t.cross !== undefined && first) {
      // A log hive hung under the first crown on a rope (the old way of keeping a swarm caught in the grove).
      const hx = cx + first[0] - 8;
      for (let y = g - first[1] - 2; y < g - first[1] + 4; y++) leaves.set(hx, y, 'thatch', 2);
      logHive(leaves, hx, g - first[1] + 17, `${key}:hive`);
    }
    const front = new Plot();
    if (t.ladder === true && first) ladder(front, cx + first[0] + Math.ceil(first[2] / 2) + 1, g, boardLift(first[1]));
    if (t.bench !== undefined) {
      for (let c = 0; c < 12; c++) {
        front.set(cx + t.bench - 6 + c, g - 4, 'wood', 4);
        front.set(cx + t.bench - 6 + c, g - 3, 'wood', 2);
      }
      for (const lx of [-4, 4]) for (let k = 0; k < 3; k++) front.set(cx + t.bench + lx, g - k, 'wood', 1);
    }
    if (t.tub !== undefined) barrel(front, cx + t.tub, g, 8);
    for (const [dx, , w] of bare ? [] : t.trees) {
      tuft(front, cx + dx - Math.floor(w / 2) - 4, g, `${key}:tuft:${String(dx)}`);
      tuft(front, cx + dx + Math.ceil(w / 2) + 3, g, `${key}:tuft2:${String(dx)}`);
    }
    composeOutlined(
      buffer,
      [back.part(1, 1), trunks.part(2, 2), leaves.part(4, 4), front.part(3, 3), gilt.part(5, 5)],
      rampSize,
      // Bare limbs go without an outline: it would close 1-px twigs into bars.
      { drop: 1, outlineParts: bare ? [1, 2, 3] : [1, 2, 3, 4] },
    );
    if (!layers.shadow) return;
    for (const [dx, , , r] of t.trees) {
      castShadow(layers.shadow, { x0: cx + dx, x1: cx + dx + (bare ? 5 : r), groundY: g, reach: 16, depth: 5 });
    }
  },
});

export default bortGrove(CROWN_TONES.oak);
