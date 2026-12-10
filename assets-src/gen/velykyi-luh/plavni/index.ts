// Плавні — a reed bed (очерет) of Великий Луг (plan M5-11, SPEC §3.7, ART-BIBLE §4 «Великий Луг — очерет»): the
// floodplain's walls of reed taller than a man (a Cossack is 28 px; the reed 34–48 px), standing at the channels, the
// bank and the isle's foot. 64×56, pivot at the foot's centre; five sway frames (SWAY_SHIFTS, the foot stays, the
// plumes lean up to 2 px — `swayed`, whole px). Two layers of stalks: a back one in shade (reed 0/1), a front one lit
// (reed 1/2) with blade leaves; a few dry stalks of last year (thatch 1/2); plumes (волоть) on the tallest — thatch 2
// tips over thatch 1, the late-summer gold; cattail heads (earth) on some front stalks.
// The skyline wanders ±9 px, 1–2 dark gaps per bed, a reed 2 rim on each front stem's lit side, straight dry stalks
// with 1–2 diagonal leaves, 2 rows of dark AO at the foot (art-director M5-11 review).
// - `a`, `b`  dense beds (two seeds) — tile side by side with a few px of overlap;
// - `edge`    the bed's left end: stalks thinning and shortening toward the left, sedge at the foot.
// Anims: `idle` on the ground; `wet` the same sway frames standing in the flood (`wade`: foot under a rippled
// waterline, a 1-px ripple; render picks it for a bed the flood covers, M5-21 Б3).
// Outline: outer only, the lit side vanishing (a wall of 1-px stalks must not grow a dark rim on the sky side).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { footProfile, SWAY_SHIFTS, swayed } from '../../lib/recipes-plants.ts';
import { hashAt, reedStalk, sedgeTuft, wade } from '../../lib/recipes-luh.ts';
import { seedOf, valueNoise } from '../../lib/noise.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 64;
const H = 56;
export const PLAVNI_GROUND = 54;
/** The sway profile's height (the tallest stalk with its plume). */
const TALL = 48;

/** Plume (волоть): a 3–4 px wide, 5–7 px tall drooping tuft on the stalk top, thatch 2 lit / thatch 1. */
function plume(plot: Plot, x: number, top: number, side: 1 | -1, k: number): void {
  const h = 5 + (k % 3);
  for (let i = 0; i < h; i++) {
    const dx = Math.floor((i * side) / 3);
    plot.set(x + dx, top + i, 'thatch', i < 2 ? 2 : 1);
    if (i > 0 && i < h - 1) plot.set(x + dx + side, top + i, 'thatch', i < 3 ? 2 : 1);
  }
}

function bed(variant: string): Plot {
  const key = `plavni.${variant}`;
  const edge = variant === 'edge';
  const p = new Plot();
  // The bed's skyline rises and falls ±9 px over 14-px cells (art-director M5-11 review: no hedge-flat tops).
  const s = seedOf(key);
  const env = (x: number): number => Math.round((valueNoise(x, 0, 14, 1, s) - 0.5) * 18);
  // 1–2 dark gaps per bed (2–3 px wide): no front stalk there, the shade between the stalks shows (reed 0).
  const gaps = Array.from({ length: edge ? 1 : 2 }, (_, k) => {
    const x0 = 14 + k * 24 + Math.floor(hashAt(k, 0, `${key}:gap`) * 14);
    return [x0, x0 + 2 + Math.floor(hashAt(k, 1, `${key}:gap`) * 2)] as const;
  });
  const inGap = (x: number): boolean => gaps.some(([a, b]) => x >= a - 1 && x <= b);
  // Back layer: shaded stalks, plain (no leaves), shorter.
  for (let x = 2, k = 0; x < W - 2; x += 2 + Math.floor(hashAt(k, 0, `${key}:back`) * 2), k++) {
    const thin = edge ? x / W : 1;
    if (edge && hashAt(k, 1, `${key}:back`) > thin + 0.2) continue;
    const h = Math.round((26 + hashAt(k, 2, `${key}:back`) * 8 + env(x)) * (edge ? 0.6 + 0.4 * thin : 1));
    const lean = Math.floor(hashAt(k, 3, `${key}:back`) * 5) - 2;
    for (let i = 0; i < h; i++) {
      p.set(x + Math.round((lean * i) / h), PLAVNI_GROUND - 2 - i, 'reed', i < h - 6 ? 0 : 1);
    }
  }
  // Front layer: lit stalks with blades, plumes, a few dry ones and cattails.
  for (let x = 1, k = 0; x < W - 2; x += 3 + Math.floor(hashAt(k, 0, `${key}:front`) * 3), k++) {
    const thin = edge ? x / W : 1;
    if (edge && hashAt(k, 1, `${key}:front`) > thin + 0.25) continue;
    if (inGap(x)) continue;
    const h = Math.round((30 + hashAt(k, 2, `${key}:front`) * 8 + env(x)) * (edge ? 0.55 + 0.45 * thin : 1));
    const lean = Math.floor(hashAt(k, 3, `${key}:front`) * 5) - 2;
    const dry = hashAt(k, 4, `${key}:front`) < 0.12;
    const side: 1 | -1 = hashAt(k, 5, `${key}:front`) < 0.5 ? 1 : -1;
    reedStalk(p, x, PLAVNI_GROUND, h, lean, {
      dry,
      head: !dry && h < 40 && hashAt(k, 6, `${key}:front`) < 0.35,
      leafSide: side,
      leafAt: 0.2 + hashAt(k, 7, `${key}:front`) * 0.45,
      rim: true,
    });
    if (!dry && h >= 33) plume(p, x + lean, PLAVNI_GROUND - h - 1, side, k);
  }
  // The gaps: shade (reed 0) from the foot up to two thirds of the bed there, over whatever back stalk stood in it.
  for (const [a, b] of gaps) {
    for (let x = a; x < b; x++) {
      const top = Math.round((26 + env(x)) * 0.66);
      for (let i = 2; i < top; i++) p.set(x, PLAVNI_GROUND - i, 'reed', 0);
    }
  }
  // The foot: 2 rows of dark AO (reed 0, art-director M5-11: it holds the bed down at night) with sedge tufts in
  // front, so the bed stands in the ground, not on it.
  for (let x = 0; x < W; x++) {
    if (!p.has(x, PLAVNI_GROUND - 3) && !(edge && x > 4)) continue;
    p.set(x, PLAVNI_GROUND, 'reed', 0);
    p.set(x, PLAVNI_GROUND - 1, 'reed', 0);
  }
  for (let k = 0; k < (edge ? 3 : 4); k++) {
    const x = 4 + Math.floor(hashAt(k, 0, `${key}:sedge`) * (W - 8));
    sedgeTuft(p, x, PLAVNI_GROUND + 1, 6, `${key}:sedge:${String(k)}`, 2);
  }
  return p;
}

const plavni: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'plavni',
  size: { w: W, h: H },
  frames: { idle: SWAY_SHIFTS.length, wet: SWAY_SHIFTS.length },
  variants: ['a', 'b', 'edge'],
  anchor: { x: 32 / W, y: (PLAVNI_GROUND + 1) / H },
  generate(_rng, { variant, anim, frame, buffer, rampSize }) {
    const shift = SWAY_SHIFTS[frame] ?? 0;
    const p = swayed(bed(variant ?? 'a'), shift, footProfile(PLAVNI_GROUND, TALL));
    compose(buffer, [p.part(1, 1)], rampSize, {
      light: false,
      occlusion: false,
      outline: { mode: 'outer', drop: 2 },
      selective: { lit: 'vanish' },
    });
    if (anim === 'wet') wade(buffer, PLAVNI_GROUND, `plavni.${variant ?? 'a'}`, ['grass']);
  },
};

export default plavni;
