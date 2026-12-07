// Верба-головата — the pollard willow of the floodplain (plan M5-11, ART-BIBLE §4 «Великий Луг — сиза верба»):
// a short thick trunk, gnarled and hollow-scarred, topped by a knobbly head (the pollard's «голова») that sprouts a
// round crown of straight osier shoots. The crown is the land's glaucous green — reed 0 underside, reed 1, reed 2 lit,
// silvery leaf-backs (plaster 3) flickering on the lit top-left, no lime rim — so it reads apart from land 1's yellow-green willow.
// Thin osier shoots (reed 1, straw tips thatch 2) bristle above the crown. 56×64, pivot at the trunk's foot;
// five sway frames (trunk and head still, crown up to the shift, shoot tips the most); cast shadow.
import { castShadow, compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { lean, SWAY_SHIFTS, swayed } from '../../lib/recipes-plants.ts';
import { hashAt } from '../../lib/recipes-luh.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 56;
const H = 64;
export const LUH_WILLOW_GROUND = 62;
const CX = 28;
/** The head's top row: trunk and head below it stand still. */
const HEAD = 44;
/** Crown puffs: centre x, centre y, radius (one round mass over the head, a little wider on the lit side). */
const PUFFS = [
  [27, 28, 13],
  [15, 33, 8],
  [40, 32, 9],
  [21, 19, 8],
  [34, 18, 8],
  [28, 38, 9],
] as const;

const inCrown = (x: number, y: number): boolean =>
  PUFFS.some(([cx, cy, r]) => (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r);

function trunkAndHead(p: Plot): void {
  // Trunk: 8 px wide, flaring 1 px at the foot, from the head down; bark wood 1/2 with furrows wood 0, lit left
  // column wood 3; a dark hollow scar (wood 0) on the shaded side.
  for (let y = HEAD + 4; y <= LUH_WILLOW_GROUND; y++) {
    const flare = y >= LUH_WILLOW_GROUND - 1 ? 1 : 0;
    for (let c = -flare; c < 8 + flare; c++) {
      const x = CX - 4 + c;
      const furrow = hashAt(c, y >> 1, 'luh-willow:bark') < 0.18;
      const shade = c <= 0 ? 3 : c >= 7 ? 0 : furrow ? 0 : c < 4 ? 2 : 1;
      p.set(x, y, 'wood', shade);
    }
  }
  for (let y = HEAD + 7; y < HEAD + 11; y++) {
    for (let x = CX + 1; x < CX + 3; x++) p.set(x, y, 'wood', 0);
  }
  // The head: a knobbly swelling 12 px wide, knuckles lit top-left.
  for (let y = HEAD; y < HEAD + 5; y++) {
    const half = y === HEAD ? 4 : 6;
    for (let dx = -half; dx < half; dx++) {
      const knob = hashAt(dx, y, 'luh-willow:head') < 0.3;
      p.set(CX + dx, y, 'wood', dx < -2 && y < HEAD + 3 ? 4 : knob ? 3 : dx > 2 ? 1 : 2);
    }
  }
}

function crownPlot(p: Plot): void {
  for (let y = 0; y < HEAD + 2; y++) {
    for (let x = 0; x < W; x++) {
      if (!inCrown(x, y)) continue;
      // Light from the top-left over the whole mass, broken into 2×2 leaf clumps.
      const u = (x - CX) / 16;
      const v = (y - 28) / 16;
      const jitter = (hashAt(x >> 1, y >> 1, 'luh-willow:clump') - 0.5) * 0.6;
      const l = -u * 0.6 - v * 0.8 + jitter;
      let shade = l > 0.5 ? 2 : l > -0.3 ? 1 : 0;
      if (y >= HEAD - 1) shade = 0;
      p.set(x, y, 'reed', shade);
      // Silvery leaf-backs on the lit side, a sprinkle only.
      if (shade === 2 && hashAt(x, y, 'luh-willow:silver') < 0.12) p.set(x, y, 'plaster', 3);
    }
  }
  // Young osier shoots above the crown: straight 1-px strokes 4–8 px long, thatch 3 tips over wood 4.
  for (let k = 0; k < 12; k++) {
    const x = 13 + Math.floor(hashAt(k, 0, 'luh-willow:shoot') * 30);
    let top = 0;
    while (top < H && !inCrown(x, top)) top++;
    const len = 4 + Math.floor(hashAt(k, 1, 'luh-willow:shoot') * 5);
    for (let i = 0; i <= len; i++) {
      const tip = i > len - 2;
      p.set(x + (tip ? (x < CX ? -1 : 1) : 0), top - i + 1, tip ? 'thatch' : 'reed', tip ? 2 : 1);
    }
  }
}

const luhWillow: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-willow',
  size: { w: W, h: H },
  frames: { idle: SWAY_SHIFTS.length },
  layers: ['shadow'],
  anchor: { x: CX / W, y: (LUH_WILLOW_GROUND + 1) / H },
  generate(_rng, { frame, buffer, layers, rampSize }) {
    const shift = SWAY_SHIFTS[frame] ?? 0;
    const wood = new Plot();
    trunkAndHead(wood);
    const leaves = new Plot();
    crownPlot(leaves);
    // The crown sways as a mass (half the shift low, the whole shift high); the shoots above it a px more.
    const profile = (s: number, _x: number, y: number): number => lean(s, y < 16 ? 1 : 0.5);
    const p = swayed(wood, shift, () => 0);
    swayed(leaves, shift, profile, p);
    compose(buffer, [p.part(1, 1)], rampSize, {
      light: false,
      occlusion: false,
      outline: { mode: 'outer', drop: 2 },
      selective: { lit: 'vanish' },
    });
    if (layers.shadow) {
      castShadow(layers.shadow, { x0: CX, x1: CX + 22, groundY: LUH_WILLOW_GROUND, reach: 12, depth: 6 });
    }
  },
};

export default luhWillow;
