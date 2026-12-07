// Рибний торг, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6 «ярмарок (ятки, рядна, бочки)»): the
// fish market of the ferry suburb — the floodplain's catch sold off plank tables under reed awnings, dried fish hung
// from the awning beams. I one stall with a lantern hung at its post (the market's light at night, a 3×4 pane with a
// warm halo and a rim on the nearest fish); II a second stall, fish traps (верші); III the fish store (рибальня), a
// whitewashed house on the left with a window, a рушник and the chimney; IV a carved porch, barrels of salted fish, a
// drying rack of fresh fish, a second lantern at the far end; V a long market row (ряди) under one deep roof on three
// posts — fish laid out, a rack of dried fish, barrels and a basket; VI a painted band; the gilt scales of VI are the
// `luh-gilt.scales` add-on. Lanterns and windows are `@emissive`. Ramps: plaster, thatch, wood, ink, silt, crimson.
// 168×72, pivot at the market's centre.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { barrel } from '../../lib/recipes-suburb.ts';
import {
  composeYard,
  toReed,
  fishRack,
  fishStall,
  house,
  noHouse,
  reedLeanTo,
  stallLantern,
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
  /** A second lantern at the far end (from IV). */
  readonly lantern2?: boolean;
  readonly traps?: readonly number[];
  /** The fish store: wall span, roof rise, windows. */
  readonly store?: { readonly wall: readonly [number, number]; readonly rise: number; readonly windows: number };
  readonly porch?: boolean;
  readonly barrels?: readonly number[];
  readonly rack?: readonly [number, number];
  readonly painted?: boolean;
}

export const FISHMARKET_TIERS: Readonly<Record<string, Tier>> = {
  t1: { stalls: [[-12, 24]] },
  t2: {
    stalls: [
      [-20, 22],
      [8, 22],
    ],
    traps: [34],
  },
  t3: {
    stalls: [
      [-10, 22],
      [18, 22],
    ],
    traps: [44],
    store: { wall: [-62, -22], rise: 20, windows: 1 },
  },
  t4: {
    stalls: [
      [-10, 22],
      [18, 22],
    ],
    traps: [48],
    store: { wall: [-64, -22], rise: 21, windows: 1 },
    porch: true,
    lantern2: true,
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
    traps: [64],
    store: { wall: [-70, -24], rise: 22, windows: 2 },
    porch: true,
    lantern2: true,
    barrels: [-78, 74],
  },
  t6: {
    stalls: [
      [-12, 20],
      [12, 20],
      [36, 20],
    ],
    row: [-16, 60],
    traps: [64],
    store: { wall: [-74, -24], rise: 23, windows: 2 },
    porch: true,
    lantern2: true,
    barrels: [-80, 74, 67],
    painted: true,
  },
};

const fallback: Tier = { stalls: [] };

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

    // The store and the row roofs are thatched with reed (grey-green), unlike the yards' straw.
    toReed(h.roof);
    const back = new Plot();
    const side = new Plot();
    const glow = new Plot();
    const front = new Plot();
    if (t.rack) fishRack(back, cx + t.rack[0], g - 1, t.rack[1], 15, false);
    const first = t.stalls[0];
    const last = t.stalls[t.stalls.length - 1];
    if (t.row) {
      // Ряди (art-director M5-12): one long reed roof with a wide overhang on posts at the ends and the centre only;
      // the bays differ — fish laid out, a rack of dried fish, barrels and a basket.
      const [r0, r1] = t.row;
      for (const x of [cx + r0, cx + Math.round((r0 + r1) / 2), cx + r1]) {
        for (let y = g - 21; y <= g; y++) {
          back.set(x, y, 'wood', 4);
          back.set(x + 1, y, 'wood', 2);
        }
      }
      reedLeanTo(side, cx + r0 - 7, cx + r1 + 8, g - 27, 3, 6);
      t.stalls.forEach(([dx, w], i) => {
        if (i === 1) fishRack(back, cx + dx + 2, g - 1, w - 4, 14, true);
        else if (i === 2) {
          barrel(front, cx + dx + 5, g, 9);
          barrel(front, cx + dx + 13, g, 8);
          versha(front, cx + dx + 8, g - 9, 8);
        } else fishStall(front, cx + dx, g, w, { awning: false, shaded: true, rim: glow });
      });
    } else {
      t.stalls.forEach(([dx, w], i) => {
        fishStall(front, cx + dx, g, w, { rim: i === 0 ? glow : null });
      });
    }
    for (const tx of t.traps ?? []) versha(front, cx + tx, g, 9);
    for (const bx of t.barrels ?? []) barrel(front, cx + bx, g, 9);
    // Lanterns last (their halo lands on what is already drawn): hung at the first stall's (row's) front-left post,
    // from IV a second one at the far end.
    const solid = (x: number, y: number): boolean =>
      front.has(x, y) || back.has(x, y) || side.has(x, y) || h.body.has(x, y) || h.roof.has(x, y);
    const lampTop = t.row ? g - 20 : g - 15;
    if (first) stallLantern(front, glow, cx + (t.row ? t.row[0] : first[0]) - 3, lampTop, solid);
    if (t.lantern2 === true && last) {
      stallLantern(front, glow, cx + (t.row ? t.row[1] : last[0] + last[1]) - 3, lampTop, solid);
    }

    // Reed, not straw, everywhere in the market: roofs, awnings and baskets (the ramp count stays: reed for thatch).
    for (const plot of [back, side, front]) toReed(plot);
    composeYard(buffer, rampSize, layers.emissive, h, { back, side, front, glow });
    if (layers.shadow) {
      const right = Math.max(...t.stalls.map(([dx, w]) => dx + w), t.row?.[1] ?? 0);
      castShadow(layers.shadow, { x0: cx, x1: cx + right + 1, groundY: g, reach: 10, depth: 4 });
    }
  },
};

export default fishmarket;
