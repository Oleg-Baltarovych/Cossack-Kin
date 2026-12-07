// Коптильня, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): where the floodplain's catch is smoked
// and dried for the Sich — a low daub hut under reed with a firebox mouth (паланиця) glowing at the foot of its side, and drying
// racks (в'ялки) of golden smoked fish beside it. I the hut alone (no window) and one rack; II a second rack and a log
// stack; III the hut longer with a window, a рушник and the chimney; IV a carved porch, barrels of salted fish; V
// larger, a third rack and a komora lean-to; VI a painted band; the gilt fish on the ridge is the `luh-gilt.fish`
// add-on. The firebox and windows are `@emissive`: the yard's focal point at night from tier I. Its smoke is the
// `luh-smoke` add-on at `smokehouseVent` (from the ridge at I–II, the chimney from III). Ramps: plaster, thatch,
// wood, ink, silt, crimson. 136×76, pivot at the hut's base.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { barrel, plankDoor } from '../../lib/recipes-suburb.ts';
import { composeYard, firebox, fishRack, house, logStack, reedLeanTo } from '../../lib/recipes-luh-yard.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 136;
const H = 76;
export const SMOKEHOUSE_GROUND = 72;
export const SMOKEHOUSE_PIVOT_X = 56;

interface Tier {
  readonly wall: readonly [number, number];
  readonly wallH: number;
  readonly rise: number;
  readonly windows: number;
  /** Racks: left offset from the pivot, width. */
  readonly racks: readonly (readonly [number, number])[];
  readonly logs?: number;
  readonly chimney?: number;
  readonly porch?: boolean;
  readonly barrels?: readonly number[];
  readonly komora?: number;
  readonly painted?: boolean;
}

export const SMOKEHOUSE_TIERS: Readonly<Record<string, Tier>> = {
  t1: { wall: [-16, 10], wallH: 13, rise: 15, windows: 0, racks: [[16, 18]] },
  t2: {
    wall: [-16, 10],
    wallH: 13,
    rise: 15,
    windows: 0,
    racks: [
      [16, 18],
      [38, 18],
    ],
    logs: -34,
  },
  t3: {
    wall: [-22, 14],
    wallH: 16,
    rise: 18,
    windows: 1,
    racks: [
      [20, 18],
      [42, 20],
    ],
    logs: -40,
    chimney: 8,
  },
  t4: {
    wall: [-24, 16],
    wallH: 17,
    rise: 20,
    windows: 1,
    racks: [
      [22, 18],
      [44, 22],
    ],
    logs: -44,
    chimney: 8,
    porch: true,
    barrels: [-30, 70],
  },
  t5: {
    wall: [-28, 18],
    wallH: 18,
    rise: 21,
    windows: 2,
    racks: [
      [24, 18],
      [44, 20],
      [66, 12],
    ],
    logs: -52,
    chimney: 9,
    porch: true,
    barrels: [-48, 76],
    komora: -44,
  },
  t6: {
    wall: [-30, 20],
    wallH: 18,
    rise: 22,
    windows: 2,
    racks: [
      [26, 18],
      [46, 20],
      [68, 12],
    ],
    logs: -54,
    chimney: 10,
    porch: true,
    barrels: [-50, 78],
    komora: -46,
    painted: true,
  },
};

const tierOf = (variant: string): Tier => SMOKEHOUSE_TIERS[variant] ?? SMOKEHOUSE_TIERS.t1 ?? fallback;
const fallback: Tier = { wall: [-16, 10], wallH: 13, rise: 15, windows: 0, racks: [] };

function build(variant: string): ReturnType<typeof house> {
  const t = tierOf(variant);
  return house({
    seed: `smokehouse.${variant}`,
    x0: SMOKEHOUSE_PIVOT_X + t.wall[0],
    x1: SMOKEHOUSE_PIVOT_X + t.wall[1],
    ground: SMOKEHOUSE_GROUND,
    wallH: t.wallH,
    rise: t.rise,
    windows: t.windows,
    door: 0.66,
    ...(t.chimney !== undefined ? { chimney: t.chimney } : {}),
    rushnyk: t.chimney !== undefined,
    porch: t.porch === true,
    carved: t.porch === true,
    painted: t.painted === true,
  });
}

/**
 * Where the `luh-smoke` add-on rises (offset of its pivot from the building's pivot, rows above the ground): the
 * chimney's mouth from III, the middle of the ridge (smoke seeping through the reed) before.
 */
export function smokehouseVent(variant: string): { readonly dx: number; readonly lift: number } {
  const h = build(variant);
  const at = h.vent ?? { x: Math.round((h.ridgeX0 + h.ridgeX1) / 2), y: h.lip - tierOf(variant).rise };
  return { dx: at.x - SMOKEHOUSE_PIVOT_X, lift: SMOKEHOUSE_GROUND + 1 - at.y };
}

const smokehouse: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'smokehouse',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(SMOKEHOUSE_TIERS),
  layers: ['emissive', 'shadow'],
  anchor: { x: SMOKEHOUSE_PIVOT_X / W, y: (SMOKEHOUSE_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const v = variant ?? 't1';
    const t = tierOf(v);
    const cx = SMOKEHOUSE_PIVOT_X;
    const g = SMOKEHOUSE_GROUND;
    const h = build(v);
    const x0 = cx + t.wall[0];
    // The firebox at the foot of the side wall (the front keeps its door and windows).
    const fireX = cx + t.wall[1] - 5;
    const glow = new Plot();
    firebox(h.body, glow, fireX, g);
    // Soot over the firebox: a smudge of plaster 1/2 up the whitewash.
    for (let k = 6; k <= 9; k++) {
      for (let c = -2 + Math.floor(k / 4); c <= 2 - Math.floor(k / 4); c++)
        h.body.set(fireX + c, g - k, 'plaster', k < 8 ? 1 : 2);
    }

    const back = new Plot();
    for (const [dx, w] of t.racks) fishRack(back, cx + dx, g - 1, w, 15, true);
    const side = new Plot();
    if (t.komora !== undefined) {
      const k0 = cx + t.komora;
      const top = g - t.wallH + 5;
      for (let y = top; y <= g; y++) {
        for (let x = k0; x < x0; x++) side.set(x, y, 'wood', (x - k0) % 3 === 2 ? 1 : x === k0 ? 4 : 3);
      }
      plankDoor(side, k0 + 3, g - 9, 6, 10);
      reedLeanTo(side, k0 - 2, x0 + 1, top - 4, 1, 4);
    }
    const front = new Plot();
    if (t.logs !== undefined) logStack(front, cx + t.logs, g, 12);
    for (const bx of t.barrels ?? []) barrel(front, cx + bx, g, 9);

    composeYard(buffer, rampSize, layers.emissive, h, { back, side, front, glow });
    if (layers.shadow) castShadow(layers.shadow, { x0: cx, x1: cx + t.wall[1] + 1, groundY: g });
  },
};

export default smokehouse;
