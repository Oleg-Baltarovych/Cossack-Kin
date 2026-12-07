// Рибний торг, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6 «ярмарок (ятки, рядна, бочки)»): the
// fish market of the ferry suburb — the floodplain's catch sold off plank tables under reed awnings. I one stall with
// a lantern on its post (the market's light at night); II a second stall, fish traps (верші); III the fish store
// (рибальня), a whitewashed house on the left with a window, a рушник and the chimney; IV a carved porch, barrels of
// salted fish, a drying rack of fresh fish; V a long covered row (ряди) of three stalls under one roof; VI a painted
// band; the gilt scales of VI are the `luh-gilt.scales` add-on. The lantern and the windows are `@emissive`. Ramps:
// plaster, thatch, wood, ink, silt, crimson. 168×72, pivot at the market's centre.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { barrel } from '../../lib/recipes-suburb.ts';
import {
  composeYard,
  fishRack,
  fishStall,
  house,
  lanternPost,
  noHouse,
  reedLeanTo,
  versha,
} from '../../lib/recipes-luh-yard.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 168;
const H = 72;
export const FISHMARKET_GROUND = 68;
export const FISHMARKET_PIVOT_X = 84;

interface Tier {
  /** Stalls: left offset, width. */
  readonly stalls: readonly (readonly [number, number])[];
  /** One long roof over the stalls (V–VI) instead of an awning each: its span. */
  readonly row?: readonly [number, number];
  readonly lantern: number;
  readonly traps?: readonly number[];
  /** The fish store: wall span, roof rise, windows. */
  readonly store?: { readonly wall: readonly [number, number]; readonly rise: number; readonly windows: number };
  readonly porch?: boolean;
  readonly barrels?: readonly number[];
  readonly rack?: readonly [number, number];
  readonly painted?: boolean;
}

export const FISHMARKET_TIERS: Readonly<Record<string, Tier>> = {
  t1: { stalls: [[-12, 24]], lantern: -20 },
  t2: {
    stalls: [
      [-20, 22],
      [8, 22],
    ],
    lantern: -28,
    traps: [34],
  },
  t3: {
    stalls: [
      [-10, 22],
      [18, 22],
    ],
    lantern: -18,
    traps: [44],
    store: { wall: [-62, -22], rise: 20, windows: 1 },
  },
  t4: {
    stalls: [
      [-10, 22],
      [18, 22],
    ],
    lantern: -18,
    traps: [48],
    store: { wall: [-64, -22], rise: 21, windows: 1 },
    porch: true,
    barrels: [-72, 60],
    rack: [44, 16],
  },
  t5: {
    stalls: [
      [-12, 20],
      [12, 20],
      [36, 20],
    ],
    row: [-16, 60],
    lantern: -20,
    traps: [64],
    store: { wall: [-70, -24], rise: 22, windows: 2 },
    porch: true,
    barrels: [-78, 74],
  },
  t6: {
    stalls: [
      [-12, 20],
      [12, 20],
      [36, 20],
    ],
    row: [-16, 60],
    lantern: -20,
    traps: [64],
    store: { wall: [-74, -24], rise: 23, windows: 2 },
    porch: true,
    barrels: [-80, 74, 67],
    painted: true,
  },
};

const fallback: Tier = { stalls: [], lantern: -20 };

/** Where the `luh-gilt.scales` add-on hangs (offset from the pivot): on the first stall's front. */
export function fishmarketScales(variant: string): { readonly dx: number } {
  const t = FISHMARKET_TIERS[variant] ?? fallback;
  return { dx: (t.stalls[0]?.[0] ?? 0) + 4 };
}

const fishmarket: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'fishmarket',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(FISHMARKET_TIERS),
  layers: ['emissive', 'shadow'],
  anchor: { x: FISHMARKET_PIVOT_X / W, y: (FISHMARKET_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const v = variant ?? 't1';
    const t = FISHMARKET_TIERS[v] ?? fallback;
    const cx = FISHMARKET_PIVOT_X;
    const g = FISHMARKET_GROUND;
    const h = t.store
      ? house({
          seed: `fishmarket.${v}`,
          x0: cx + t.store.wall[0],
          x1: cx + t.store.wall[1],
          ground: g,
          wallH: 17,
          rise: t.store.rise,
          windows: t.store.windows,
          chimney: 7,
          rushnyk: true,
          porch: t.porch === true,
          carved: t.porch === true,
          painted: t.painted === true,
        })
      : noHouse();

    const back = new Plot();
    const glow = new Plot();
    if (t.rack) fishRack(back, cx + t.rack[0], g - 1, t.rack[1], 15, false);
    if (t.row) {
      // Ряди: one long reed roof on posts every 12 px over the stalls.
      const [r0, r1] = t.row;
      for (let x = cx + r0; x <= cx + r1; x += 12) {
        for (let y = g - 21; y <= g; y++) back.set(x, y, 'wood', 4);
        for (let y = g - 21; y <= g; y++) back.set(x + 1, y, 'wood', 2);
      }
      reedLeanTo(back, cx + r0 - 3, cx + r1 + 4, g - 26, 3, 5);
    }
    const front = new Plot();
    for (const [dx, w] of t.stalls) fishStall(front, cx + dx, g, w, !t.row);
    lanternPost(front, glow, cx + t.lantern, g, 22);
    for (const tx of t.traps ?? []) versha(front, cx + tx, g, 9);
    for (const bx of t.barrels ?? []) barrel(front, cx + bx, g, 9);

    composeYard(buffer, rampSize, layers.emissive, h, { back, front, glow });
    if (layers.shadow) {
      const right = Math.max(...t.stalls.map(([dx, w]) => dx + w), t.row?.[1] ?? 0);
      castShadow(layers.shadow, { x0: cx, x1: cx + right + 1, groundY: g, reach: 10, depth: 4 });
    }
  },
};

export default fishmarket;
