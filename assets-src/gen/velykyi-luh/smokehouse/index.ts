// Коптильня, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): where the floodplain's catch is smoked
// and dried for the Sich — a low soot-stained daub hut under reed with a firebox mouth glowing on its front, and drying
// racks (в'ялки) of golden smoked fish beside it. I the hut alone (no window) and one rack; II a second rack and a log
// stack; III the hut longer with a window, a рушник; IV a carved porch, barrels of salted fish; V
// larger, a third rack and a komora lean-to; VI a painted band; the gilt fish on the ridge is the `luh-gilt.fish`
// add-on. The firebox and windows are `@emissive`: the yard's focal point at night from tier I. No chimney: the smoke
// seeps through a hole in the reed straight over the firebox — the `luh-smoke` add-on at `smokehouseVent`. Ramps: plaster, thatch,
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
    rushnyk: t.windows > 0,
    porch: t.porch === true,
    carved: t.porch === true,
    painted: t.painted === true,
  });
}

/**
 * The smoke-hole's column: the front-face x nearest the ridge's middle whose firebox (7 px) and soot clear the door
 * and windows by a px — the fire, the hole in the reed and the smoke stand on one line (art-director M5-12).
 */
function ventX(h: ReturnType<typeof house>): number {
  const mid = Math.round((h.ridgeX0 + h.ridgeX1) / 2);
  const blocked = [...h.windows, ...(h.door ? [h.door] : [])];
  const clear = (x: number): boolean => blocked.every((r) => x + 4 < r.x || x - 4 >= r.x + r.w);
  for (let d = 0; d <= h.ridgeX1 - h.ridgeX0; d++) {
    for (const x of [mid - d, mid + d]) if (x > h.ridgeX0 + 2 && x < h.ridgeX1 - 2 && clear(x)) return x;
  }
  return mid;
}

/** Top row of the roof at column `x` (the ridge or the thatch slope there). */
function roofTop(h: ReturnType<typeof house>, x: number): number {
  let y = 0;
  while (y < SMOKEHOUSE_GROUND && !h.roof.has(x, y)) y++;
  return y;
}

/**
 * Where the `luh-smoke` add-on rises (offset of its pivot from the building's pivot, rows above the ground): the
 * smoke-hole cut in the reed roof (no chimney: a smoking hut lets its smoke seep out under a hood), straight over
 * the firebox.
 */
export function smokehouseVent(variant: string): { readonly dx: number; readonly lift: number } {
  const h = build(variant);
  const x = ventX(h);
  return { dx: x - SMOKEHOUSE_PIVOT_X, lift: SMOKEHOUSE_GROUND + 1 - roofTop(h, x) };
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
    // The firebox on the front under the smoke-hole: a clay (silt) surround, a 2–3 px dithered soot smudge above it.
    const fireX = ventX(h);
    const glow = new Plot();
    firebox(h.body, glow, fireX, g);
    for (let k = 6; k <= 8; k++) {
      for (let c = -3 + (k - 6); c <= 3 - (k - 6); c++) {
        if (k > 6 && (c + k) % 2 !== 0) continue;
        h.body.set(fireX + c, g - k, 'plaster', k === 6 ? 1 : 2);
      }
    }
    // Soot staining under the eave: the whitewash greys in a sparse checker along the front's top rows.
    for (let x = x0; x <= cx + t.wall[1]; x++) {
      for (let r = 0; r < 3; r++) {
        const y = h.wallTop + r;
        const px = h.body.get(x, y);
        if (px?.ramp !== 'plaster' || px.shade < 4 || (x + y) % (r + 2) !== 0) continue;
        h.body.set(x, y, 'plaster', r === 0 ? 2 : 3);
      }
    }
    // The smoke-hole: a dark gap in the reed under a lifted hood, soot-stained thatch around it.
    const top = roofTop(h, fireX);
    for (let c = -1; c <= 1; c++) {
      h.roof.set(fireX + c, top, 'ink', 1);
      h.roof.set(fireX + c, top + 1, 'ink', c === 0 ? 1 : 2);
    }
    for (let c = -3; c <= 3; c++) {
      if (Math.abs(c) >= 2) h.roof.set(fireX + c, top, 'thatch', c < 0 ? 3 : 1);
      if ((c + top) % 2 === 0) h.roof.set(fireX + c, top + 2, 'thatch', 1);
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
