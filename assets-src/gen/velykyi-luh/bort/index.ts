// Борті, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): forest beekeeping (бортництво) of the
// floodplain — wild bees kept in hollows cut high in old trees, each hollow closed by a board (должея) with the owner's
// carved mark (знамено). The trees are the land's pollard willows (верби-головаті): a thick old trunk, a knobby head,
// a fan of young grey-green shoots. I one tree with its bort; II a second tree and a ladder (драбина) against the
// first; III the bortnyk's reed shelter (курінь) and a honey tub; IV a third tree and a bench; V a fourth tree and a
// wattle fence round the shelter; VI a голубець with the icon of the beekeepers' saints (the gold accent). The bees
// are the `bort-bees` add-on at each board (`bortBoards`). No window: no `@emissive`. Ramps: wood, reed, thatch, ink
// (+ gold and crimson at VI). 140×88, pivot at the grove's centre.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { composeOutlined, holubets, shelter } from '../../lib/recipes-farm.ts';
import { hashAt } from '../../lib/recipes-luh.ts';
import { barrel } from '../../lib/recipes-suburb.ts';
import { wattle } from '../../lib/recipes.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 140;
const H = 88;
export const BORT_GROUND = 84;
export const BORT_PIVOT_X = 70;

/** A bort tree: offset from the pivot, trunk height and width, the board's height share on the trunk. */
type Tree = readonly [dx: number, h: number, w: number, board: number];

interface Tier {
  readonly trees: readonly Tree[];
  readonly ladder?: boolean;
  readonly shelter?: number;
  readonly tub?: number;
  readonly bench?: number;
  readonly fence?: boolean;
  readonly holubets?: number;
}

export const BORT_TIERS: Readonly<Record<string, Tier>> = {
  t1: { trees: [[0, 44, 11, 0.62]] },
  t2: {
    trees: [
      [-8, 46, 11, 0.62],
      [16, 36, 9, 0.6],
    ],
    ladder: true,
  },
  t3: {
    trees: [
      [-8, 46, 11, 0.62],
      [16, 36, 9, 0.6],
    ],
    ladder: true,
    shelter: -36,
    tub: 32,
  },
  t4: {
    trees: [
      [-22, 40, 10, 0.6],
      [-2, 48, 12, 0.62],
      [22, 36, 9, 0.6],
    ],
    ladder: true,
    shelter: -46,
    tub: 38,
    bench: 30,
  },
  t5: {
    trees: [
      [-30, 40, 10, 0.6],
      [-10, 51, 12, 0.62],
      [12, 38, 10, 0.6],
      [32, 44, 11, 0.62],
    ],
    ladder: true,
    shelter: -54,
    tub: 48,
    bench: 42,
    fence: true,
  },
  t6: {
    trees: [
      [-30, 40, 10, 0.6],
      [-10, 54, 12, 0.62],
      [12, 38, 10, 0.6],
      [32, 44, 11, 0.62],
    ],
    ladder: true,
    shelter: -54,
    tub: 48,
    bench: 42,
    fence: true,
    holubets: 58,
  },
};

const fallback: Tier = { trees: [] };

/** The boards' entrances (offsets from the pivot, rows above the ground): a `bort-bees` swarm at each. */
export function bortBoards(variant: string): readonly { readonly dx: number; readonly lift: number }[] {
  const t = BORT_TIERS[variant] ?? fallback;
  return t.trees.map(([dx, h, , b]) => ({ dx: dx + 1, lift: Math.round(h * b) - 2 }));
}

/**
 * A pollard willow with a bort: a trunk `w` wide and `h` tall (bark wood 1/2, furrows wood 0, a lit wood 3 left
 * column; the trunk one step darker than land 1's — the land-2 willow's bark), a swollen knobby head, a fan of short
 * young shoots (reed 0/1, reed 2 leaf tips on the lit side) and the bort board (должея) — a plank wood 4/3 set into
 * the trunk with the entrance slot (ink 1) and the owner's mark carved in it (wood 1).
 */
function pollard(p: Plot, cx: number, ground: number, [, h, w, board]: Tree, key: string): void {
  const top = ground - h;
  // The trunk leans up to 2 px (one way or the other per tree), swells and narrows by a px every few rows, and flares
  // at the foot: an old tree, not a post.
  const tilt = hashAt(0, 0, `${key}:tilt`) < 0.5 ? -2 : 2;
  const leanAt = (y: number): number => Math.round(((ground - y) * tilt) / h);
  const x0 = cx - Math.floor(w / 2) + leanAt(top);
  for (let y = top; y <= ground; y++) {
    const flare = y >= ground - 2 ? 2 : y >= ground - 5 ? 1 : 0;
    const bulgeL = hashAt(0, y >> 2, `${key}:bulge`) < 0.3 ? 1 : 0;
    const bulgeR = hashAt(1, y >> 2, `${key}:bulge`) < 0.3 ? 1 : 0;
    const l = -flare - bulgeL;
    const r = w + flare + bulgeR;
    for (let c = l; c < r; c++) {
      const furrow = hashAt(c, y >> 1, `${key}:bark`) < 0.18;
      const shade = c <= l ? 3 : c >= r - 1 ? 0 : furrow ? 0 : c < w / 2 ? 2 : 1;
      p.set(cx - Math.floor(w / 2) + leanAt(y) + c, y, 'wood', shade);
    }
  }
  // The head: knobs 3–5 px past the trunk each side, 6 rows, lit top-left knuckles.
  for (let r = 0; r < 6; r++) {
    const y = top - 6 + r;
    const l = 2 + Math.floor(hashAt(r, 0, `${key}:knob`) * 3) - (r === 0 ? 2 : 0);
    const rr = 2 + Math.floor(hashAt(r, 1, `${key}:knob`) * 3) - (r === 0 ? 2 : 0);
    for (let c = -l; c < w + rr; c++) {
      const k = hashAt(c >> 1, r, `${key}:knuckle`);
      const shade = k < 0.12 ? 0 : c < w / 3 && r < 3 ? (k > 0.6 ? 4 : 3) : c > w - 2 ? 1 : 2;
      p.set(x0 + c, y, 'wood', shade);
    }
  }
  // Shoots: a fan of 9 from the head's top, 9–16 px, every third row a leaf px.
  const n = 9;
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * 2 - 1;
    const len = 9 + Math.floor(hashAt(i, 0, `${key}:shoot`) * 8) - Math.round(Math.abs(t) * 3);
    const bx = cx + Math.round(t * (w / 2 + 1));
    for (let k = 0; k < len; k++) {
      const x = bx + Math.round((t * 7 * k) / len);
      const y = top - 7 - k;
      const lit = t < 0.2;
      p.set(x, y, 'reed', lit ? 1 : 0);
      if (k > 3 && (k + i) % 3 === 0) p.set(x + (t < 0 ? -1 : 1), y, 'reed', lit ? 2 : 1);
    }
  }
  // The board: 5 × 10 px, a third of the way into the trunk's lit side.
  const by = ground - Math.round(h * board);
  const bx = cx - Math.floor(w / 2) + leanAt(by + 5) + Math.floor((w - 5) / 2);
  for (let r = 0; r < 10; r++) {
    for (let c = 0; c < 5; c++) {
      const edge = c === 0 || r === 0;
      p.set(bx + c, by + r, 'wood', edge ? 5 : c === 4 ? 2 : 4);
    }
  }
  // Entrance slot near the board's foot, the owner's mark (a carved cross-cut «знамено») above it.
  p.set(bx + 1, by + 7, 'ink', 1);
  p.set(bx + 2, by + 7, 'ink', 1);
  p.set(bx + 3, by + 7, 'ink', 1);
  p.set(bx + 1, by + 3, 'wood', 2);
  p.set(bx + 3, by + 3, 'wood', 2);
  p.set(bx + 2, by + 4, 'wood', 2);
  // Two rows of dark AO at the foot (ink 2) and reed sedge round it.
  for (let c = -3; c <= w + 2; c++) p.set(cx - Math.floor(w / 2) + c, ground, 'ink', 2);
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

/** Sedge round the grove: short reed blades (reed 1/2) in small fans. */
function sedge(p: Plot, x: number, ground: number, key: string): void {
  for (let i = -2; i <= 2; i++) {
    const h = 3 + Math.floor(hashAt(x, i, key) * 3);
    for (let k = 0; k < h; k++) p.set(x + Math.round((i * k) / h), ground - k, 'reed', i < 0 ? 2 : 1);
  }
}

const bort: SpriteGenerator = {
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
    const cx = BORT_PIVOT_X;
    const g = BORT_GROUND;
    const back = new Plot();
    if (t.fence === true && t.shelter !== undefined) {
      wattle(back, { seed: key, x: cx + t.shelter - 16, w: 32, ground: g - 1, top: g - 9, courses: 2 });
    }
    if (t.shelter !== undefined) shelter(back, cx + t.shelter, g - 2, 20, 17);
    if (t.holubets !== undefined) holubets(back, cx + t.holubets, g - 1, 24);
    const trees = new Plot();
    t.trees.forEach((tree, i) => {
      pollard(trees, cx + tree[0], g, tree, `${key}:${String(i)}`);
    });
    const front = new Plot();
    const first = t.trees[0];
    if (t.ladder === true && first)
      ladder(front, cx + first[0] + Math.ceil(first[2] / 2) + 1, g, Math.round(first[1] * first[3]));
    if (t.bench !== undefined) {
      for (let c = 0; c < 12; c++) {
        front.set(cx + t.bench - 6 + c, g - 4, 'wood', 4);
        front.set(cx + t.bench - 6 + c, g - 3, 'wood', 2);
      }
      for (const lx of [-4, 4]) for (let k = 0; k < 3; k++) front.set(cx + t.bench + lx, g - k, 'wood', 1);
    }
    if (t.tub !== undefined) barrel(front, cx + t.tub, g, 8);
    for (const [dx, , w] of t.trees) {
      sedge(front, cx + dx - Math.floor(w / 2) - 2, g, `${key}:sedge:${String(dx)}`);
      sedge(front, cx + dx + Math.ceil(w / 2) + 1, g, `${key}:sedge2:${String(dx)}`);
    }
    composeOutlined(buffer, [back.part(1, 1), trees.part(2, 2), front.part(3, 3)], rampSize, { drop: 1 });
    if (!layers.shadow) return;
    for (const [dx, , w] of t.trees) {
      castShadow(layers.shadow, { x0: cx + dx, x1: cx + dx + Math.ceil(w / 2) + 2, groundY: g, reach: 14, depth: 5 });
    }
  },
};

export default bort;
