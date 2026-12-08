// Рибальські коші — the special building of land 2's Sich (plan M5-13; SPEC §3.7, §3.2.1 row 7; content
// SICH_SPECIAL_EFFECTS['velykyi-luh']): the fishers' camp on the island's shore that feeds the Host and holds its
// evenings. Sich tiers I–IV (levels 1/10/25/50), like the land-1 watchtower: I a reed шалаш with its door lit by the
// fire, the fire with a kettle beside it (never over it, art.md), a net drying on two poles, a boat turned over; II a
// second шалаш behind and a rack of fresh fish; III a wattle windbreak behind the fire, two верші, a second net high
// on its poles; IV gilt — a gold fish vane on a pole over the first шалаш. Night: the fire and the шалаш doors on
// `@emissive` from tier I (the 23:00 focal points of the island). Ramps: reed, silt, wood, plaster, gold, ink (the boat's tar; the
// island's one reed material, `lib/sich-material.ts`). 160×56, pivot at the base centre; a cast shadow.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { composeOutlined } from '../../lib/recipes-farm.ts';
import { fishRack, netMesh, upturnedBoat, versha } from '../../lib/recipes-luh-yard.ts';
import { LUH_SICH, reedTent } from '../../lib/sich-material.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 160;
const H = 56;
export const KOSHI_GROUND = 54;
export const KOSHI_TIERS = ['t1', 't2', 't3', 't4'] as const;
type Tier = (typeof KOSHI_TIERS)[number];
const rank = (t: Tier): number => KOSHI_TIERS.indexOf(t) + 1;

/** Places (frame px): the шалаші's centres, the fire, the nets, the boat, the rack. */
const AT = {
  hutA: 44,
  hutB: 22,
  fire: 70,
  kettle: 79,
  net: [88, 108] as const,
  netHigh: [6, 30] as const,
  boat: 114,
  rack: 140,
  versha: 54,
  vane: 44,
} as const;

/** A reed шалаш: a reed tent down to the ground, `w` wide, `h` tall, its doorway dark (lit on `glow` at night). */
function shalash(plot: Plot, glow: Plot, cx: number, ground: number, w: number, h: number): void {
  reedTent(plot, cx, ground - h + 1, ground, w);
  // The doorway: a dark triangle-topped opening in the front face, the fire's light inside at night.
  const dh = Math.round(h / 2);
  for (let r = 0; r < dh; r++) {
    const y = ground - r;
    const half = r < dh - 2 ? 2 : r < dh - 1 ? 1 : 0;
    for (let x = cx - half; x <= cx + half; x++) {
      plot.set(x, y, 'silt', 0);
      if (r < dh - 1) glow.set(x, y, 'gold', r < 2 ? 4 : 3);
    }
  }
  // Two tie bands across the bundles (1 px, wood 1), a third and two thirds up.
  for (const k of [0.35, 0.7]) {
    const y = ground - Math.round(h * k);
    const t = (y - (ground - h + 1) + 1) / (h + 1);
    const half = Math.round((w / 2) * t);
    for (let x = cx - half + 1; x < cx + half - 1; x++)
      if (plot.get(x, y)?.ramp !== 'silt' || x < cx - 2 || x > cx + 2) plot.set(x, y, 'wood', 1);
  }
}

/** The fire on the ground: a ring of silt clods, flames in golds (lit on `glow`), a wisp of embers. */
function fire(plot: Plot, glow: Plot, cx: number, ground: number): void {
  for (let x = cx - 4; x <= cx + 4; x++) plot.set(x, ground, 'silt', x < cx ? 2 : 1);
  plot.set(cx - 4, ground - 1, 'silt', 2);
  plot.set(cx + 4, ground - 1, 'silt', 1);
  // Two crossed logs.
  for (let k = -3; k <= 3; k++) plot.set(cx + k, ground - 1, 'wood', k < 0 ? 3 : 1);
  const FLAME: readonly (readonly [number, number, number])[] = [
    [-2, 2, 2],
    [-1, 2, 3],
    [0, 2, 4],
    [1, 2, 3],
    [2, 2, 2],
    [-1, 3, 4],
    [0, 3, 5],
    [1, 3, 3],
    [-1, 4, 3],
    [0, 4, 4],
    [1, 5, 3],
    [0, 6, 4],
  ];
  for (const [dx, dy, shade] of FLAME) {
    plot.set(cx + dx, ground - dy, 'gold', shade);
    glow.set(cx + dx, ground - dy, 'gold', Math.min(5, shade + 1));
  }
}

/** A kettle (казанок) on the ground beside the fire: a squat dark pot with a lit rim and a bail handle. */
function kettle(plot: Plot, cx: number, ground: number): void {
  for (let r = 0; r < 4; r++) {
    const half = r === 0 ? 2 : 3;
    for (let x = cx - half; x <= cx + half; x++) plot.set(x, ground - r, 'silt', x < cx ? 1 : 0);
  }
  for (let x = cx - 3; x <= cx + 3; x++) plot.set(x, ground - 4, 'plaster', x < cx ? 3 : 2);
  plot.set(cx - 3, ground - 5, 'wood', 2);
  plot.set(cx + 3, ground - 5, 'wood', 1);
  for (let x = cx - 2; x <= cx + 2; x++) plot.set(x, ground - 6, 'wood', 2);
}

/**
 * A net drying on two poles `x0`…`x1`: forked poles `h` tall on `plot`, the net on `mesh` (not outlined, so its holes
 * stay open) — a dark cord sagging 2 px between the poles with cork floats, the 3-px diagonal lattice (`netMesh`).
 */
function dryingNet(plot: Plot, mesh: Plot, x0: number, x1: number, ground: number, h: number): void {
  const top = ground - h;
  for (const px of [x0, x1]) {
    for (let y = top - 1; y <= ground; y++) plot.set(px, y, 'wood', px === x0 ? 3 : 2);
    plot.set(px - 1, top - 2, 'wood', 3);
    plot.set(px + 1, top - 2, 'wood', 2);
  }
  const depth = Math.round(h * 0.55);
  const cord = (x: number): number => top + Math.min(2, Math.floor(Math.min(x - x0, x1 - x) / 4));
  netMesh(mesh, x0 + 1, x1 - 1, cord, (x) => cord(x) + depth);
}

/** A wattle windbreak (плетінь) `w` × `h` behind the fire: woven rods between stakes, lit rows over dark gaps. */
function windbreak(plot: Plot, x: number, ground: number, w: number, h: number): void {
  for (let y = ground - h; y <= ground; y++) {
    const course = Math.floor((y - ground + h) / 2);
    const row = (y - ground + h) % 2;
    for (let c = x; c < x + w; c++) {
      const front = (Math.floor((c - x) / 4) + course) % 2 === 0;
      plot.set(c, y, 'wood', row === 1 ? (front ? 2 : 0) : front ? 4 : 2);
    }
  }
  for (const c of [x, x + w - 1]) {
    plot.set(c, ground - h - 1, 'wood', 3);
    plot.set(c, ground - h - 2, 'wood', 3);
  }
}

/**
 * The gilt fish vane (IV; art-director M5-13: it must not read as a bird): a pole, a 1-px gold spindle above it, and a
 * flat gold fish turning on the spindle, side on — a spindle body lit on its back, a dark eye, a forked tail.
 */
function fishVane(plot: Plot, x: number, ground: number, h: number): void {
  for (let y = ground - h; y <= ground; y++) {
    plot.set(x, y, 'wood', 3);
    plot.set(x + 1, y, 'wood', 1);
  }
  for (let k = 1; k <= 3; k++) plot.set(x, ground - h - k, 'gold', 2);
  const y = ground - h - 5;
  const FISH: readonly (readonly [number, number, number])[] = [
    // Back (lit), belly (shade), the middle row to the snout; the eye; the forked tail.
    ...[-2, -1, 0, 1, 2].map((dx) => [dx, -1, dx === 0 ? 5 : 4] as const),
    ...[-3, -2, -1, 0, 1, 2, 3, 4].map((dx) => [dx, 0, 3] as const),
    ...[-2, -1, 0, 1, 2].map((dx) => [dx, 1, 2] as const),
    [-4, -1, 3],
    [-5, -2, 4],
    [-4, 1, 2],
    [-5, 2, 2],
  ];
  for (const [dx, dy, shade] of FISH) plot.set(x + dx, y + dy, 'gold', shade);
  plot.set(x + 3, y, 'silt', 0);
}

const koshi: SpriteGenerator = {
  atlas: LUH_SICH.atlas,
  id: 'koshi',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: KOSHI_TIERS,
  layers: ['emissive', 'shadow'],
  anchor: { x: W / 2 / W, y: (KOSHI_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const tier = KOSHI_TIERS.find((t) => t === variant) ?? 't1';
    const n = rank(tier);
    const g = KOSHI_GROUND;
    const back = new Plot();
    const huts = new Plot();
    const front = new Plot();
    const glow = new Plot();
    const backNet = new Plot();
    const frontNet = new Plot();
    if (n >= 3) {
      // III: the second net high on its poles at the back, the wattle windbreak behind the fire.
      dryingNet(back, backNet, AT.netHigh[0], AT.netHigh[1], g - 2, 26);
      windbreak(back, AT.fire - 16, g - 1, 12, 6);
    }
    if (n >= 2) shalash(huts, glow, AT.hutB, g - 2, 20, 18);
    shalash(huts, glow, AT.hutA, g, 26, 24);
    if (n >= 4) fishVane(huts, AT.vane - 10, g - 1, 30);
    fire(front, glow, AT.fire, g);
    kettle(front, AT.kettle, g);
    dryingNet(front, frontNet, AT.net[0], AT.net[1], g, 18);
    if (n >= 2) fishRack(front, AT.rack, g, 14, 14, false);
    if (n >= 3) {
      versha(front, AT.versha, g, 7);
      versha(front, AT.versha + 2, g - 4, 6);
    }
    // The island's dark is silt (the верша's mouth, the doorways): reed and silt replace ink; the boat keeps its tar.
    for (const p of [back, huts, front]) LUH_SICH.soil(p);
    upturnedBoat(front, AT.boat, g, 20, 8);
    const parts = [
      back.part(1, 1, glow),
      backNet.part(4, 4),
      huts.part(2, 2, glow),
      front.part(3, 3, glow),
      frontNet.part(5, 5),
    ];
    composeOutlined(buffer, parts, rampSize, {
      drop: 1,
      outlineParts: [1, 2, 3],
      ...(layers.emissive ? { emissive: layers.emissive } : {}),
    });
    if (!layers.shadow) return;
    castShadow(layers.shadow, { x0: AT.hutA, x1: AT.hutA + 14, groundY: g, reach: 10, depth: 4 });
    castShadow(layers.shadow, { x0: AT.boat + 10, x1: AT.boat + 21, groundY: g, reach: 3, depth: 3 });
    if (n >= 2) castShadow(layers.shadow, { x0: AT.rack + 7, x1: AT.rack + 15, groundY: g, reach: 5, depth: 3 });
  },
};

export default koshi;
