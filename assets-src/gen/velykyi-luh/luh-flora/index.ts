// Floodplain props (M5-14 review, art-director C8: a fresh farm read empty): small still pieces for the front meadow
// and the channel's bank, appended after a zone's other props.
// - `iris`  a clump of yellow flag iris (півники): sword leaves (grass 1–3, the lit left blades grass 3) fanning from
//           the root, three flowers on stems above them (gold 4 petals, a gold 5 lit px, gold 2 under the fall);
// - `sedge` a sedge tuft on the wet bank (reed ramp, `sedgeTuft`), a dark wet foot (silt 0);
// - `rack`  a fish-drying rack (в'ялка): two forked posts (wood 2, lit left wood 3) and a pole with fish hanging in pairs
//           (stone 3 bodies, stone 4 lit backs, silt 1 tails).
// 20×20, pivot at the root/post foot centre; no outline (the ground sprites' look), a 1-row contact shadow.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { hashAt, sedgeTuft } from '../../lib/recipes-luh.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 20;
const H = 20;
export const LUH_FLORA_GROUND = 18;
const CX = 10;

function iris(p: Plot): void {
  // Sword leaves: 7 blades fanning out, each a 1-px line leaning by its index.
  for (let i = -3; i <= 3; i++) {
    const tall = 9 - Math.abs(i) + Math.floor(hashAt(i, 0, 'luh-flora:iris') * 2);
    for (let k = 0; k < tall; k++) {
      const x = CX + i + Math.round((i * k) / 7);
      p.set(x, LUH_FLORA_GROUND - k, 'grass', k === tall - 1 ? 3 : i < 0 ? 2 : 1);
    }
  }
  // Flowers on stems over the leaves: a 3-px fall, a 1-px standard, lit on the left.
  for (const [dx, top] of [
    [-3, 5],
    [1, 3],
    [4, 6],
  ] as const) {
    for (let y = top + 2; y < LUH_FLORA_GROUND - 3; y++) p.set(CX + dx, y, 'grass', 2);
    p.set(CX + dx, top, 'gold', 5);
    p.set(CX + dx - 1, top + 1, 'gold', 4);
    p.set(CX + dx, top + 1, 'gold', 4);
    p.set(CX + dx + 1, top + 1, 'gold', 2);
  }
}

function sedge(p: Plot): void {
  sedgeTuft(p, CX, LUH_FLORA_GROUND, 9, 'luh-flora:sedge', 3);
  for (let dx = -3; dx <= 3; dx++) p.set(CX + dx, LUH_FLORA_GROUND + 1, 'silt', 0);
}

function rack(p: Plot): void {
  for (const x of [CX - 7, CX + 7]) {
    for (let y = 4; y <= LUH_FLORA_GROUND; y++) p.set(x, y, 'wood', x < CX ? 3 : 2);
    p.set(x - 1, 3, 'wood', 2);
    p.set(x + 1, 3, 'wood', 2);
  }
  for (let x = CX - 8; x <= CX + 8; x++) p.set(x, 4, 'wood', x < CX ? 3 : 2);
  // Fish in pairs under the pole: head up at the pole, 6 px long, the back lit.
  for (const x of [CX - 4, CX - 2, CX + 2, CX + 4]) {
    for (let k = 1; k <= 6; k++) p.set(x, 4 + k, 'stone', k === 1 ? 4 : 3);
    p.set(x - 1, 11, 'silt', 1);
    p.set(x + 1, 11, 'silt', 1);
  }
}

const luhFlora: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-flora',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: ['iris', 'sedge', 'rack'],
  layers: ['shadow'],
  anchor: { x: CX / W, y: (LUH_FLORA_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const p = new Plot();
    if (variant === 'iris') iris(p);
    else if (variant === 'sedge') sedge(p);
    else rack(p);
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
    const shadow = layers.shadow;
    const reach = variant === 'rack' ? 8 : 3;
    if (shadow)
      for (let x = CX - reach; x <= CX + reach; x++) shadow.set(x, LUH_FLORA_GROUND + 1, { ramp: 'ink', shade: 1 });
  },
};

export default luhFlora;
