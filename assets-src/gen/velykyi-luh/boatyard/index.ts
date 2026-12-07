// Човнярня, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): the boatwrights' yard of the ferry
// suburb, where the Host's boats are built — the land's `army` building. I a hull in frames (ribs on a keel) on two
// trestles (козли) and a tar fire under a cauldron (смолярня) beside it; II a reed canopy on posts over the hull, a
// stack of planks; III the hull planked, the wrights' house on the left with a window, a рушник and the chimney; IV a
// carved porch, a finished boat tarred upside down on the trestles beside; V the canopy longer with a plank back
// wall, a big boat (байдак), a pole with a crimson pennant; VI a painted band; the gilt boat vane over the
// canopy is the `luh-gilt.boat` add-on (`boatyardVane`). The tar fire and the windows are `@emissive`. No silt pryzba:
// the yard's floor is its silt — ramps plaster, thatch, wood, ink, silt, crimson. 176×80, pivot at the yard's centre.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { timberPost } from '../../lib/recipes-suburb.ts';
import { boatHull, composeYard, house, noHouse, reedLeanTo, tarFire, trestle } from '../../lib/recipes-luh-yard.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 176;
const H = 80;
export const BOATYARD_GROUND = 76;
export const BOATYARD_PIVOT_X = 88;

interface Tier {
  /** The hull on the trestles: left offset, length, height; `ribs` while it is in frames. */
  readonly hull: readonly [number, number, number];
  readonly ribs: boolean;
  readonly fire: number;
  /** Canopy over the hull: span (offsets), `walled` with a plank back wall. */
  readonly canopy?: readonly [number, number];
  readonly walled?: boolean;
  readonly planks?: number;
  readonly house?: { readonly wall: readonly [number, number]; readonly rise: number; readonly windows: number };
  readonly porch?: boolean;
  /** A finished boat upside down on trestles: left offset, length. */
  readonly upturned?: readonly [number, number];
  readonly mast?: boolean;
  readonly painted?: boolean;
}

export const BOATYARD_TIERS: Readonly<Record<string, Tier>> = {
  t1: { hull: [-16, 34, 9], ribs: true, fire: -28 },
  t2: { hull: [-16, 34, 9], ribs: true, fire: -34, canopy: [-22, 24], planks: 30 },
  t3: {
    hull: [-14, 38, 10],
    ribs: false,
    fire: -26,
    canopy: [-20, 30],
    planks: 36,
    house: { wall: [-74, -38], rise: 19, windows: 1 },
  },
  t4: {
    hull: [-14, 38, 10],
    ribs: false,
    fire: -26,
    canopy: [-20, 30],
    planks: 62,
    house: { wall: [-76, -38], rise: 20, windows: 1 },
    porch: true,
    upturned: [36, 26],
  },
  t5: {
    hull: [-16, 52, 12],
    ribs: false,
    fire: -28,
    canopy: [-22, 42],
    walled: true,
    planks: 72,
    house: { wall: [-80, -40], rise: 21, windows: 2 },
    porch: true,
    upturned: [48, 22],
    mast: true,
  },
  t6: {
    hull: [-16, 52, 12],
    ribs: false,
    fire: -28,
    canopy: [-22, 42],
    walled: true,
    planks: 74,
    house: { wall: [-84, -40], rise: 22, windows: 2 },
    porch: true,
    upturned: [48, 24],
    mast: true,
    painted: true,
  },
};

const fallback: Tier = { hull: [-16, 34, 9], ribs: true, fire: -28 };

/** The canopy's ridge middle (offset, rows above the ground): the `luh-gilt.boat` vane stands there (V–VI). */
export function boatyardVane(variant: string): { readonly dx: number; readonly lift: number } {
  const t = BOATYARD_TIERS[variant] ?? fallback;
  const [c0, c1] = t.canopy ?? [0, 0];
  return { dx: Math.round((c0 + c1) / 2), lift: 30 };
}

/** Дошки: a stack of sawn planks `w` long, 4 boards — lit top edges (wood 5), dark gaps between. */
function planks(p: Plot, x: number, ground: number, w: number): void {
  for (let r = 0; r < 4; r++) {
    const y = ground - r * 2;
    const off = r % 2;
    for (let c = off; c < w - off; c++) {
      p.set(x + c, y - 1, 'wood', c === off ? 3 : 5);
      p.set(x + c, y, 'wood', c === w - off - 1 ? 1 : 3);
    }
  }
  for (const sx of [x + 3, x + w - 4]) p.set(sx, ground + 0, 'wood', 1);
}

const boatyard: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'boatyard',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(BOATYARD_TIERS),
  layers: ['emissive', 'shadow'],
  anchor: { x: BOATYARD_PIVOT_X / W, y: (BOATYARD_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const v = variant ?? 't1';
    const t = BOATYARD_TIERS[v] ?? fallback;
    const cx = BOATYARD_PIVOT_X;
    const g = BOATYARD_GROUND;
    const h = t.house
      ? house({
          seed: `boatyard.${v}`,
          x0: cx + t.house.wall[0],
          x1: cx + t.house.wall[1],
          ground: g,
          wallH: 17,
          rise: t.house.rise,
          windows: t.house.windows,
          chimney: 7,
          rushnyk: true,
          porch: t.porch === true,
          carved: t.porch === true,
          painted: t.painted === true,
          pryzba: false,
        })
      : noHouse();

    const back = new Plot();
    const glow = new Plot();
    // Canopy: a reed roof on posts over the hull, a plank back wall from V.
    if (t.canopy) {
      const [c0, c1] = t.canopy;
      const top = g - 30;
      if (t.walled === true) {
        for (let y = top + 6; y <= g - 4; y++) {
          for (let x = cx + c0; x <= cx + c1; x++) back.set(x, y, 'wood', (x - c0) % 3 === 2 ? 1 : 2);
        }
      }
      for (let x = cx + c0; x <= cx + c1 + 1; x += Math.max(12, Math.floor((c1 - c0) / 3))) {
        timberPost(back, x, top + 5, g, 2);
      }
      timberPost(back, cx + c1, top + 5, g, 2);
      // A gabled reed roof seen from the long side: the ridge row, 5 rows of reed falling toward the viewer.
      reedLeanTo(back, cx + c0 - 4, cx + c1 + 4, top, 0, 6);
      for (let x = cx + c0 - 2; x <= cx + c1 + 2; x++) back.set(x, top - 1, 'thatch', x % 3 === 0 ? 2 : 3);
    }
    const front = new Plot();
    const bare = new Plot();
    // The hull on two trestles; the mast stub with a pennant (V–VI).
    const [hx, hl, hh] = t.hull;
    const keel = g - 6;
    for (const tx of [hx + 7, hx + hl - 8]) trestle(front, cx + tx, g, 6);
    boatHull(front, cx + hx, keel, hl, hh, t.ribs);
    if (t.mast === true && t.canopy) {
      // A pole by the canopy's right end, over its roof, with a crimson pennant (the boats are the Host's).
      const mx = cx + t.canopy[1] + 6;
      for (let y = g - 42; y <= g; y++) {
        front.set(mx, y, 'wood', 4);
        front.set(mx + 1, y, 'wood', 2);
      }
      for (let r = 0; r < 4; r++) {
        for (let c = 0; c < 8 - r * 2; c++) bare.set(mx + 2 + c, g - 41 + r, 'crimson', r < 2 ? 3 : 2);
      }
    }
    if (t.upturned) {
      const [ux, ul] = t.upturned;
      trestle(front, cx + ux + 5, g, 5);
      trestle(front, cx + ux + ul - 6, g, 5);
      // Upside down: a hull drawn below and flipped, the tarred bottom on top, the gunwale on the trestles.
      const hull = new Plot();
      boatHull(hull, 0, 10, ul, 6);
      for (const [key, px] of hull.px) {
        const x = key % 4096;
        const y = Math.floor(key / 4096);
        front.set(cx + ux + x, g - y, px.ramp, px.shade);
      }
    }
    if (t.planks !== undefined) planks(front, cx + t.planks, g, 14);
    tarFire(front, glow, cx + t.fire, g);

    composeYard(buffer, rampSize, layers.emissive, h, { back, front, glow, bare });
    if (layers.shadow) {
      const right = t.canopy ? t.canopy[1] : hx + hl;
      castShadow(layers.shadow, { x0: cx + hx, x1: cx + right + 1, groundY: g, reach: 10, depth: 4 });
    }
  },
};

export default boatyard;
