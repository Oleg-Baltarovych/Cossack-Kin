// Шинок на перевозі, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): the inn at the ferry over a
// channel of the Великий Луг — the long whitewashed house of the land-1 tavern on a silt pryzba, with the ferryman's
// gear on its right: a mooring post with a coil of rope (I), a ferry boat pulled up on the bank (II), a bench by the
// wall, then III a gallery on posts on the water side, a рушник and the chimney; IV three windows, carved gallery posts, a комора
// against the left end, barrels; V longer, the ferry's rope posts (the cable that hauls the пором across) and the
// gallery run on into a cart shed (заїзд); VI a painted band under the eaves. The віхоть sign with a lantern swinging on the bank is the
// `ferry-sign` add-on (`ferrySign`), the gilt jug of VI the `luh-gilt.jug` add-on. Windows `@emissive`. Ramps:
// plaster, thatch, wood, ink, silt, crimson. 168×80, pivot at the house's base.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { bench } from '../../lib/recipes-farm.ts';
import { barrel, line, plankDoor, timberPost } from '../../lib/recipes-suburb.ts';
import { boatHull, composeYard, house, reedLeanTo } from '../../lib/recipes-luh-yard.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 168;
const H = 80;
export const FERRY_GROUND = 76;
export const FERRY_PIVOT_X = 66;

interface Tier {
  readonly wall: readonly [number, number];
  readonly rise: number;
  readonly windows: number;
  /** Mooring post, or from V the cable posts (offset). */
  readonly post: number;
  /** Boat on the bank: left offset, length. */
  readonly boat?: readonly [number, number];
  readonly bench?: boolean;
  readonly porch?: boolean;
  readonly carved?: boolean;
  readonly chimney?: number;
  readonly komora?: number;
  readonly barrels?: readonly number[];
  /** The ferry's cable posts (offset of the pair's left post; they replace the mooring post). */
  readonly cable?: number;
  readonly shed?: number;
  readonly painted?: boolean;
}

export const FERRY_TIERS: Readonly<Record<string, Tier>> = {
  t1: { wall: [-22, 22], rise: 21, windows: 1, post: 34 },
  t2: { wall: [-26, 26], rise: 22, windows: 2, post: 62, boat: [30, 28], bench: true },
  t3: { wall: [-30, 30], rise: 23, windows: 2, post: 76, boat: [46, 26], bench: true, porch: true, chimney: 7 },
  t4: {
    wall: [-34, 34],
    rise: 24,
    windows: 3,
    post: 84,
    boat: [50, 30],
    porch: true,
    carved: true,
    chimney: 7,
    komora: -48,
    barrels: [-56],
  },
  t5: {
    wall: [-36, 36],
    rise: 25,
    windows: 3,
    post: 82,
    boat: [54, 26],
    porch: true,
    carved: true,
    chimney: 7,
    komora: -50,
    barrels: [-58],
    cable: 82,
    shed: 52,
  },
  t6: {
    wall: [-38, 38],
    rise: 25,
    windows: 3,
    post: 84,
    boat: [56, 26],
    porch: true,
    carved: true,
    chimney: 11,
    komora: -52,
    barrels: [-60, -53],
    cable: 84,
    shed: 54,
    painted: true,
  },
};

const fallback: Tier = { wall: [-22, 22], rise: 21, windows: 1, post: 34 };
const tierOf = (variant: string): Tier => FERRY_TIERS[variant] ?? fallback;

/** Where the `ferry-sign` stands: left of the house, on the bank (offset from the pivot). */
export function ferrySign(variant: string): { readonly dx: number } {
  const t = tierOf(variant);
  return { dx: t.wall[0] - 6 + (t.komora !== undefined ? t.komora - t.wall[0] - 4 : 0) };
}

/** Мотузка: a coil of rope (thatch 3/2 rings) on the ground at `cx`. */
function coil(p: Plot, cx: number, ground: number): void {
  for (let r = 0; r < 3; r++) {
    for (let c = -3 + (r === 0 ? 1 : 0); c <= 3 - (r === 0 ? 1 : 0); c++) {
      p.set(cx + c, ground - r, 'thatch', (c + r) % 2 === 0 ? 3 : 2);
    }
  }
}

const ferry: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'ferry',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(FERRY_TIERS),
  layers: ['emissive', 'shadow'],
  anchor: { x: FERRY_PIVOT_X / W, y: (FERRY_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const v = variant ?? 't1';
    const t = tierOf(v);
    const cx = FERRY_PIVOT_X;
    const g = FERRY_GROUND;
    const x0 = cx + t.wall[0];
    const x1 = cx + t.wall[1];
    const h = house({
      seed: `ferry.${v}`,
      x0,
      x1,
      ground: g,
      wallH: 20,
      rise: t.rise,
      windows: t.windows,
      ...(t.chimney !== undefined ? { chimney: t.chimney } : {}),
      rushnyk: t.porch === true,
      painted: t.painted === true,
    });

    const back = new Plot();
    // The ferry's cable posts (from V, instead of the mooring post): two tall posts with a crossbar; the cable runs off
    // down to the water on the right (the frame's edge).
    if (t.cable !== undefined) {
      const c0 = cx + t.cable;
      for (const px of [c0, c0 + 6]) timberPost(back, px, g - 30, g, 2);
      for (let x = c0 - 1; x <= c0 + 8; x++) back.set(x, g - 28, 'wood', 3);
      line(back, c0 + 8, g - 27, W - 1, g - 18, 'thatch', 2);
    }
    // From III the porch is a gallery on posts along the water side (right), its deck raised over the wet bank with
    // a baluster rail; from V it runs on as the cart shed (заїзд). Carved posts (IV) carry crimson notches.
    if (t.porch === true) {
      const s1 = t.shed !== undefined ? cx + t.shed : x1 + 12;
      const posts = t.shed !== undefined ? [x1 + 1, x1 + 12, s1 - 2] : [x1 + 1, s1 - 2];
      for (const px of posts) {
        timberPost(back, px, g - 16, g, 2);
        if (t.carved === true) for (let y = g - 14; y < g - 4; y += 3) back.set(px, y, 'crimson', 3);
      }
      for (let x = x1; x <= x1 + 11; x++) {
        back.set(x, g - 3, 'wood', 4);
        back.set(x, g - 2, 'wood', 2);
        back.set(x, g - 8, 'wood', x === x1 ? 4 : 3);
        if ((x - x1) % 3 === 1) for (let y = g - 7; y <= g - 4; y++) back.set(x, y, 'wood', 2);
      }
      reedLeanTo(back, x1, s1, g - 20, 3, 4);
    }
    const side = new Plot();
    if (t.komora !== undefined) {
      const k0 = cx + t.komora;
      const top = g - 16;
      for (let y = top; y <= g; y++) {
        for (let x = k0; x < x0; x++) side.set(x, y, 'wood', (x - k0) % 3 === 2 ? 1 : x === k0 ? 4 : 3);
      }
      plankDoor(side, k0 + 3, g - 10, 6, 11);
      reedLeanTo(side, k0 - 2, x0 + 1, top - 4, 2, 4);
    }
    const front = new Plot();
    if (t.boat) {
      // The boat pulled up on the bank, bow to the left, resting on its keel.
      boatHull(front, cx + t.boat[0], g, t.boat[1], 7);
    }
    // Mooring post with an iron ring (I–IV) and a coil of rope at its foot.
    if (t.cable === undefined) {
      timberPost(front, cx + t.post, g - 12, g, 3);
      front.set(cx + t.post - 1, g - 9, 'ink', 2);
    }
    coil(front, cx + t.post - 6, g);
    if (t.bench === true) bench(front, x0 + 3, g, 14);
    for (const bx of t.barrels ?? []) barrel(front, cx + bx, g, 9);

    composeYard(buffer, rampSize, layers.emissive, h, { back, side, front });
    if (layers.shadow) {
      castShadow(layers.shadow, { x0: cx, x1: (t.shed !== undefined ? cx + t.shed : x1) + 1, groundY: g });
    }
  },
};

export default ferry;
