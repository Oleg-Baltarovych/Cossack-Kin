// Зимівник з худобою, tiers I–VI (plan M5-12, SPEC §3.7 «Будівлі (Q1)», ART-BIBLE §6): the Cossack winter homestead
// of the Lower Dnipro — a whitewashed хата under reed on a silt pryzba and, beside it, the cattle yard (загорода) of
// woven willow (тин) where the grey steppe oxen (`luh-cow`, an add-on the layout puts in the yard) stand. I a small
// house with one window and a short back fence; II the yard wider, a trough (корито), a haycock; III the house longer
// with a second window, a рушник and the chimney, a reed lean-to (повітка) over the yard's back; IV a carved porch and
// a plank side wall under the lean-to; V a комора against the house's left end, a stack (стіг) behind the yard; VI a
// painted band under the eaves; the gilt bell on the gate post is the `luh-gilt.bell` add-on (`CATTLE_GATE`). Windows
// `@emissive`. Ramps: plaster, thatch, wood, ink, silt, crimson. 156×76, pivot at the house's base.
import { castShadow, compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { hashAt } from '../../lib/recipes-luh.ts';
import { haycock, haystack, house, reedLeanTo } from '../../lib/recipes-luh-yard.ts';
import { plankDoor, timberPost } from '../../lib/recipes-suburb.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 156;
const H = 76;
export const CATTLE_GROUND = 72;
export const CATTLE_PIVOT_X = 52;

interface Tier {
  /** House wall span (offsets from the pivot), wall height, roof rise, windows. */
  readonly wall: readonly [number, number];
  readonly wallH: number;
  readonly rise: number;
  readonly windows: number;
  /** The yard: right end of the fence (offset), its back row above the ground. */
  readonly yard: number;
  readonly trough?: boolean;
  readonly cock?: number;
  readonly chimney?: number;
  readonly rushnyk?: boolean;
  /** Lean-to over the yard's back (from the house's end to the offset); `walled` adds a plank back wall. */
  readonly leanTo?: number;
  readonly walled?: boolean;
  readonly porch?: boolean;
  readonly komora?: number;
  readonly stack?: number;
  readonly painted?: boolean;
}

export const CATTLE_TIERS: Readonly<Record<string, Tier>> = {
  t1: { wall: [-20, 14], wallH: 17, rise: 18, windows: 1, yard: 44 },
  t2: { wall: [-20, 14], wallH: 17, rise: 18, windows: 1, yard: 60, trough: true, cock: 54 },
  t3: {
    wall: [-24, 16],
    wallH: 18,
    rise: 20,
    windows: 2,
    yard: 72,
    trough: true,
    chimney: 7,
    rushnyk: true,
    leanTo: 52,
  },
  t4: {
    wall: [-26, 18],
    wallH: 19,
    rise: 21,
    windows: 2,
    yard: 80,
    trough: true,
    chimney: 7,
    rushnyk: true,
    leanTo: 60,
    walled: true,
    porch: true,
  },
  t5: {
    wall: [-28, 18],
    wallH: 19,
    rise: 22,
    windows: 2,
    yard: 90,
    trough: true,
    chimney: 7,
    rushnyk: true,
    leanTo: 64,
    walled: true,
    porch: true,
    komora: -42,
    stack: 80,
  },
  t6: {
    wall: [-30, 20],
    wallH: 19,
    rise: 23,
    windows: 3,
    yard: 98,
    trough: true,
    chimney: 9,
    rushnyk: true,
    leanTo: 70,
    walled: true,
    porch: true,
    komora: -46,
    stack: 88,
    painted: true,
  },
};

/** The yard's gate post (offset from the pivot, its top row above the ground): the `luh-gilt.bell` hangs on it. */
export function cattleGate(variant: string): { readonly dx: number; readonly lift: number } {
  const t = CATTLE_TIERS[variant] ?? CATTLE_TIERS.t1;
  return { dx: (t?.yard ?? 44) - 1, lift: 16 };
}

/**
 * Тин (art-director M5-12, like land 1's): willow rods woven horizontally between stakes every 7 px — each 1-px rod
 * passes in front of one stake (wood 4 lit, wood 3) and behind the next (wood 2), swapping each row, so the weave
 * reads as courses, not a lattice; a wood 1 shadow row at the foot. Stakes wood 4/2 with pointed tops above the rods.
 */
function tyn(p: Plot, x0: number, x1: number, top: number, bottom: number): void {
  const stake = (x: number): boolean => (x - x0) % 7 === 0 || (x - x0) % 7 === 1;
  for (let y = top; y <= bottom; y++) {
    for (let x = x0; x < x1; x++) {
      if (stake(x)) continue;
      const bay = Math.floor((x - x0) / 7);
      const front = (bay + y) % 2 === 0;
      const shade = y === bottom ? 1 : front ? ((x - x0) % 7 === 4 ? 4 : 3) : 2;
      p.set(x, y, 'wood', shade);
    }
  }
  for (let x = x0; x < x1; x++) {
    if (!stake(x)) continue;
    const lit = (x - x0) % 7 === 0;
    for (let y = top - 3; y <= bottom; y++) p.set(x, y, 'wood', lit ? 4 : 2);
    if (lit) p.delete(x, top - 3);
  }
}

/** Hay forked up onto the lean-to's roof (a loft): a low rounded heap of thatch 4/3 with straggling strands. */
function hayLoft(p: Plot, x0: number, x1: number, top: number, drop: number, key: string): void {
  const w = x1 - x0;
  for (let x = x0; x <= x1; x++) {
    const roof = top + Math.floor(((x - x0) * (drop + 0)) / Math.max(1, x1 - x0 + 4));
    const u = (x - x0) / w;
    const hgt = Math.round(4 * (1 - (2 * u - 1) * (2 * u - 1))) + (hashAt(x, 0, key) < 0.3 ? 1 : 0);
    for (let k = 1; k <= hgt; k++) p.set(x, roof - k + 1, 'thatch', k === hgt ? 4 : (x + k) % 3 === 0 ? 2 : 3);
  }
}

const cattle: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'cattle',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(CATTLE_TIERS),
  layers: ['emissive', 'shadow'],
  anchor: { x: CATTLE_PIVOT_X / W, y: (CATTLE_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const v = variant ?? 't1';
    const t = CATTLE_TIERS[v] ?? { wall: [-20, 14], wallH: 17, rise: 18, windows: 1, yard: 44 };
    const cx = CATTLE_PIVOT_X;
    const g = CATTLE_GROUND;
    const x1 = cx + t.wall[1];
    const h = house({
      seed: `cattle.${v}`,
      x0: cx + t.wall[0],
      x1,
      ground: g,
      wallH: t.wallH,
      rise: t.rise,
      windows: t.windows,
      door: 0.7,
      ...(t.chimney !== undefined ? { chimney: t.chimney } : {}),
      rushnyk: t.rushnyk === true,
      porch: t.porch === true,
      carved: t.porch === true,
      painted: t.painted === true,
    });

    // The yard behind the house's right end: lean-to and its back wall, then the stack, then the back fence, the
    // gate posts, the trough and the cock in front.
    const yard = new Plot();
    const backY = g - 6;
    const yEnd = cx + t.yard;
    if (t.stack !== undefined) haystack(yard, cx + t.stack - 12, backY - 2, 17, 22, `cattle.${v}:stack`, false);
    if (t.leanTo !== undefined) {
      const l1 = cx + t.leanTo;
      const top = g - 27;
      if (t.walled === true) {
        for (let y = top + 5; y <= backY; y++) {
          for (let x = x1; x <= l1; x++) yard.set(x, y, 'wood', (x - x1) % 3 === 2 ? 1 : y < top + 6 ? 1 : 2);
        }
        plankDoor(yard, l1 - 9, backY - 9, 6, 10);
      }
      for (const px of [Math.round((x1 + l1) / 2), l1 - 1]) timberPost(yard, px, top + 5, backY, 2);
      reedLeanTo(yard, x1 - 2, l1 + 2, top, 5, 5);
      hayLoft(yard, x1 + 2, l1 - 2, top, 5, `cattle.${v}:loft`);
    }
    tyn(yard, x1, yEnd, backY - 8, backY);
    // Gate posts at the yard's right end, taller than the fence.
    timberPost(yard, yEnd, g - 16, g, 2);
    for (let y = backY - 7; y <= g - 1; y += 4) {
      for (let x = yEnd + 2; x <= yEnd + 4; x++) yard.set(x, y, 'wood', 3);
    }
    if (t.trough === true) {
      // Корито: a hollowed log trough on the ground in the yard, water-dark inside (ink 2).
      const tx = x1 + 10;
      for (let c = 0; c < 14; c++) {
        yard.set(tx + c, g - 3, 'wood', c === 0 || c === 13 ? 3 : 4);
        yard.set(tx + c, g - 2, 'wood', c < 4 ? 3 : 2);
        yard.set(tx + c, g - 1, 'wood', 1);
      }
      for (let c = 1; c < 13; c++) yard.set(tx + c, g - 3, 'ink', 2);
    }
    if (t.cock !== undefined) haycock(yard, cx + t.cock, g - 2, 11, 9, `cattle.${v}:cock`, false);

    // Комора: a plank storeroom under a reed lean-to against the house's left end.
    const komora = new Plot();
    if (t.komora !== undefined) {
      const k0 = cx + t.komora;
      const x0 = cx + t.wall[0];
      const top = g - t.wallH + 4;
      for (let y = top; y <= g; y++) {
        for (let x = k0; x < x0; x++) komora.set(x, y, 'wood', (x - k0) % 3 === 2 ? 1 : x === k0 ? 4 : 3);
      }
      plankDoor(komora, k0 + 3, g - 9, 6, 10);
      reedLeanTo(komora, k0 - 2, x0 + 1, top - 3, 0);
    }

    compose(
      buffer,
      [
        yard.part(6, 6),
        komora.part(3, 3),
        h.body.part(2, 2, h.glow),
        h.roof.part(1, 1),
        h.flue.part(5, 5),
        h.porch.part(4, 4),
      ],
      rampSize,
      {
        light: false,
        occlusion: false,
        outline: { mode: 'outer', parts: [1, 3, 4, 6] },
        selective: { lit: 'vanish' },
        ...(layers.emissive ? { emissive: layers.emissive } : {}),
      },
    );
    if (layers.shadow) castShadow(layers.shadow, { x0: cx, x1: x1 + 1, groundY: g });
  },
};

export default cattle;
