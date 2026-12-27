// Верба-головата — the pollard willow of the floodplain (plan M5-11, ART-BIBLE §4 «Великий Луг — сиза верба»;
// reworked after the art-director's M5-11 review): a short, thick trunk leaning a little right, topped by an uneven,
// swollen, knobby head (the pollard's «голова»), and out of the head a fan — a broom — of straight osier shoots: 1-px
// stems (reed 0 in shade, reed 1 lit) with narrow leaf clusters along their upper half, narrow at the head and
// widest at the top. Glaucous green from the land's reed ramp: reed 0 shade, reed 1, reed 2 on the lit top-left (the
// leaves' silvery backs); since the M5-14 review the lit leaves are grass 4 (a greener, denser crown), three lit shoots
// over the head, the trunk a wood tone darker; shoot tips wood 3 or reed 2. 2 rows of dark
// AO (ink 2) at the trunk's foot. 56×64, pivot at the foot; five sway frames (trunk and head still, the fan leaning
// more toward its top); cast shadow lower right. `wet`: the same frames standing in the flood (`wade`: the foot under a
// rippled waterline, a 1-px ripple, no cast shadow — M5-21 Б3).
import { castShadow, compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { lean, SWAY_SHIFTS, swayed } from '../../lib/recipes-plants.ts';
import { hashAt, wade } from '../../lib/recipes-luh.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 56;
const H = 64;
export const LUH_WILLOW_GROUND = 62;
const CX = 27;
/** The head's top row: shoots start here; the head and trunk below stand still. */
const HEAD = 40;
/** The trunk's top row (under the head). */
const TRUNK_TOP = 47;
const SHOOTS = 15;

/** Trunk lean: x offset of row y (0 at the foot, +2 at the top). */
const leanAt = (y: number): number => Math.round(((LUH_WILLOW_GROUND - y) * 2) / (LUH_WILLOW_GROUND - TRUNK_TOP));

function trunkAndHead(p: Plot): void {
  // Trunk: 10 px at the foot (a 1-px flare), 9 above; bark wood 1/2, furrows wood 0, the lit left column wood 3; a
  // hollow scar (wood 0) on the shaded side; 2 rows of AO (ink 2) at the foot.
  for (let y = TRUNK_TOP; y <= LUH_WILLOW_GROUND; y++) {
    const w = y >= LUH_WILLOW_GROUND - 1 ? 10 : 9;
    const x0 = CX - 4 + leanAt(y) - (w === 10 ? 1 : 0);
    for (let c = 0; c < w; c++) {
      const furrow = hashAt(c, y >> 1, 'luh-willow:bark') < 0.2;
      // One wood tone darker than the head (M5-14 review: a bright trunk read as a pot under a shrub).
      const shade = c === 0 ? 2 : c >= w - 1 ? 0 : furrow ? 0 : c < w / 2 ? 1 : 0;
      if (y >= LUH_WILLOW_GROUND - 1 && c > 0) p.set(x0 + c, y, 'ink', 2);
      else p.set(x0 + c, y, 'wood', shade);
    }
  }
  for (let y = TRUNK_TOP + 4; y < TRUNK_TOP + 8; y++) {
    for (let x = CX + 2; x < CX + 4; x++) p.set(x + leanAt(y), y, 'wood', 0);
  }
  // The head: wider than the trunk and uneven — each row's half-width 6–8 px by knobs; knuckles lit top-left (wood 4),
  // the body wood 2, the right side wood 1, a dark crease (wood 0) between knobs.
  const lx = leanAt(TRUNK_TOP);
  for (let y = HEAD; y < TRUNK_TOP; y++) {
    const row = y - HEAD;
    const left = 6 + Math.floor(hashAt(row, 0, 'luh-willow:knob') * 3) - (row === 0 ? 2 : 0);
    const right = 6 + Math.floor(hashAt(row, 1, 'luh-willow:knob') * 3) - (row === 0 ? 2 : 0);
    for (let dx = -left; dx <= right; dx++) {
      const knob = hashAt(dx >> 1, row >> 1, 'luh-willow:knuckle');
      const lit = dx < -1 && row < 4;
      const shade = knob < 0.12 ? 0 : lit ? (knob > 0.6 ? 4 : 3) : dx > 2 ? 1 : 2;
      p.set(CX + lx + dx, y, 'wood', shade);
    }
  }
}

/** Shoot `i` of SHOOTS: from a point on the head's top to its tip — a fan, the outer ones lower and further out. */
function shoot(i: number): { x0: number; y0: number; x1: number; y1: number } {
  const t = (i / (SHOOTS - 1)) * 2 - 1; // −1 … 1 across the fan
  const jitter = hashAt(i, 0, 'luh-willow:shoot') - 0.5;
  return {
    x0: CX + leanAt(TRUNK_TOP) + Math.round(t * 5),
    y0: HEAD,
    x1: CX + Math.round(t * 23 + jitter * 3),
    y1: 3 + Math.round(Math.abs(t) * 9 + hashAt(i, 1, 'luh-willow:shoot') * 4),
  };
}

function crownPlot(p: Plot, bare: boolean): void {
  const light = (x: number, y: number): number => {
    const u = (x - CX) / 24;
    const v = (y - 18) / 20;
    return -u * 0.7 - v * 0.7 + (hashAt(x >> 1, y >> 1, 'luh-willow:clump') - 0.5) * 0.5;
  };
  const stems = new Plot();
  const leaves = new Plot();
  for (let i = 0; i < SHOOTS; i++) {
    const { x0, y0, x1, y1 } = shoot(i);
    const len = y0 - y1;
    for (let k = 0; k <= len; k++) {
      const x = x0 + Math.round(((x1 - x0) * k) / len);
      const y = y0 - k;
      stems.set(x, y, 'reed', light(x, y) > 0 ? 1 : 0);
      // Leaf clusters on the upper two thirds, every 3 rows (M5-14 review: a denser, greener crown): a 3×2 (or 2×2)
      // clump hugging the stem: the lit leaves fresh green (grass 4) over the land's сизий reed 1/2, bare stems between.
      if (!bare && k > len / 3 && (k + i) % 3 === 0) {
        const w = hashAt(i, k, 'luh-willow:leaf') < 0.35 ? 2 : 3;
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < w; dx++) {
            const lx = x - 1 + dx;
            const l = light(lx, y + dy);
            if (l > 0.35) leaves.set(lx, y + dy, 'grass', 4);
            else leaves.set(lx, y + dy, 'reed', l > -0.35 ? 2 : 1);
          }
        }
      }
    }
    // The tip: a px of new growth, wood 3 (osier bark) or reed 2.
    const tip = hashAt(i, 9, 'luh-willow:tip') < 0.5;
    stems.set(x1, y1 - 1, tip ? 'wood' : 'reed', tip ? 3 : 2);
  }
  for (const plot of [stems, leaves]) {
    for (const [key, px] of [...plot.px.entries()].sort((a, b) => a[0] - b[0])) {
      p.set(key % 4096, Math.floor(key / 4096), px.ramp, px.shade);
    }
  }
  // Lit shoots (M5-14 review): the three fan shoots left of the middle catch the light along their length over the
  // head (reed 2 on the bare stem px), so the broom reads as shoots, not as a ball.
  for (const i of [4, 6, 7]) {
    const { x0, y0, x1, y1 } = shoot(i);
    const len = y0 - y1;
    for (let k = 3; k <= len; k++) {
      const x = x0 + Math.round(((x1 - x0) * k) / len);
      if (p.get(x, y0 - k)?.ramp === 'reed') p.set(x, y0 - k, 'reed', 2);
    }
  }
}

/** The pollard willow; `bare` = the winter one (atlas `velykyi-luh-winter`): the same broom of shoots, no leaves. */
export const pollardWillow = (bare: boolean): SpriteGenerator => ({
  atlas: 'velykyi-luh',
  id: 'luh-willow',
  size: { w: W, h: H },
  frames: { idle: SWAY_SHIFTS.length, wet: SWAY_SHIFTS.length },
  layers: ['shadow'],
  anchor: { x: CX / W, y: (LUH_WILLOW_GROUND + 1) / H },
  generate(_rng, { anim, frame, buffer, layers, rampSize }) {
    const shift = SWAY_SHIFTS[frame] ?? 0;
    const wood = new Plot();
    trunkAndHead(wood);
    const fan = new Plot();
    crownPlot(fan, bare);
    // The fan leans from the head up: nothing near the head, half the shift in the middle, the whole shift on top.
    const profile = (s: number, _x: number, y: number): number => (y >= HEAD - 4 ? 0 : lean(s, y < 18 ? 1 : 0.5));
    // Trunk and head with the outer outline; the fan in a second pass without one — an outline around 1-px stems
    // 2–3 px apart filled the gaps between them and the broom read as a solid cone.
    compose(buffer, [swayed(wood, shift, () => 0).part(1, 1)], rampSize, {
      light: false,
      occlusion: false,
      outline: { mode: 'outer', drop: 2 },
      selective: { lit: 'vanish' },
    });
    compose(buffer, [swayed(fan, shift, profile).part(2, 2)], rampSize, { light: false, occlusion: false });
    if (anim === 'wet') {
      wade(buffer, LUH_WILLOW_GROUND, 'luh-willow');
      return;
    }
    if (layers.shadow) {
      castShadow(layers.shadow, { x0: CX, x1: CX + 22, groundY: LUH_WILLOW_GROUND, reach: 12, depth: 6 });
    }
  },
});

export default pollardWillow(false);
