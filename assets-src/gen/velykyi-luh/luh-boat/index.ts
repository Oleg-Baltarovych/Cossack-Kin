// Рибальський човен of land 2 (plan M5-13 for M5-14, SPEC §3.7 «сіті й човни»): a tarred dugout (дуб) of the
// floodplain's fishers seen side-on from the bank, a little from above, with a Cossack at the oars facing the stern
// (a dark-red shirt, a grey hat). `idle`: moored, the oars shipped along the gunwale; `row` 4 frames — the oar blade
// swings forward over the water, dips, sweeps back under the surface line and lifts (the rower leans with it). The
// water under the waterline is the render's (M5-14). 36×18, pivot = the waterline row's centre. Ramps: wood, silt,
// plaster, crimson (≤ 4, a prop: the rower's skin in plaster, the tar in silt).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 36;
const H = 18;
export const BOAT_WATERLINE = 15;
const CX = 18;
const LEN = 26;
/** Oar blade per row frame: [dx from the oarlock, dy from the gunwale] — forward, dip, back, lift. */
const STROKE: readonly (readonly [number, number])[] = [
  [-8, 1],
  [-6, 5],
  [5, 5],
  [7, 1],
];
/** The rower's lean per row frame (px toward the bow, negative = toward the stern). */
const LEAN = [1, 1, -1, -1] as const;

const boat: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-boat',
  size: { w: W, h: H },
  frames: { idle: 1, row: 4 },
  anchor: { x: CX / W, y: (BOAT_WATERLINE + 1) / H },
  generate(_rng, { anim, frame, buffer, rampSize }) {
    const p = new Plot();
    const wl = BOAT_WATERLINE;
    const x0 = CX - LEN / 2;
    const gun = wl - 3;
    // The hull: a dugout's rounded ends rising 1–2 px, tarred (silt 0/1), a lit gunwale (wood 3, wood 4 on the left).
    for (let c = 0; c < LEN; c++) {
      const end = Math.min(c, LEN - 1 - c);
      const rise = end < 2 ? 2 - end : 0;
      const inset = end === 0 ? 1 : 0;
      for (let y = gun - rise; y <= wl - inset; y++) {
        const r = y - (gun - rise);
        p.set(x0 + c, y, r === 0 ? 'wood' : 'silt', r === 0 ? (c < LEN / 3 ? 4 : 3) : r === 1 ? 1 : 0);
      }
      // The dark inside over the near gunwale (2 rows, so the rower sits in the boat), the far gunwale behind.
      if (end >= 2) {
        p.set(x0 + c, gun - 1, 'silt', 0);
        p.set(x0 + c, gun - 2, end >= 3 ? 'silt' : 'wood', end >= 3 ? 0 : 2);
        if (end >= 3) p.set(x0 + c, gun - 3, 'wood', 2);
      }
    }
    const rowing = anim === 'row';
    const f = frame % 4;
    const lean = rowing ? (LEAN[f] ?? 0) : 0;
    // The rower, sitting mid-boat: hat, face, shirt, the back bending with the stroke.
    const rx = CX + lean;
    for (const [dx, dy, ramp, shade] of [
      [0, -9, 'silt', 2],
      [1, -9, 'silt', 1],
      [-1, -8, 'silt', 2],
      [0, -8, 'silt', 2],
      [1, -8, 'silt', 1],
      [2, -8, 'silt', 1],
      [0, -7, 'plaster', 4],
      [1, -7, 'plaster', 3],
      [-1, -6, 'crimson', 3],
      [0, -6, 'crimson', 3],
      [1, -6, 'crimson', 2],
      [-1, -5, 'crimson', 3],
      [0, -5, 'crimson', 2],
      [1, -5, 'crimson', 2],
      [0, -4, 'crimson', 2],
      // Sitting low in the boat: the torso goes down past the far gunwale into the dark hull interior.
      [-1, -4, 'crimson', 3],
      [1, -4, 'crimson', 2],
      [-1, -3, 'crimson', 2],
      [0, -3, 'crimson', 2],
      [1, -3, 'crimson', 1],
    ] as const)
      p.set(rx + dx, gun + dy, ramp, shade);
    if (!rowing) {
      // Moored: the oar shipped along the gunwale, its blade over the stern.
      for (let x = x0 + 4; x < x0 + LEN - 6; x++) p.set(x, gun - 3, 'wood', x < CX ? 4 : 3);
      p.set(x0 + 3, gun - 3, 'wood', 3);
      p.set(x0 + 2, gun - 3, 'wood', 3);
    } else {
      // The oar: from the rower's hands down through the oarlock to the blade of this frame.
      const lock = { x: CX + 2, y: gun - 1 };
      const [bdx, bdy] = STROKE[f] ?? [0, 1];
      const blade = { x: lock.x + bdx, y: gun + bdy };
      const hands = { x: rx + 2, y: gun - 5 };
      const steps = Math.max(Math.abs(blade.x - hands.x), Math.abs(blade.y - hands.y));
      for (let k = 0; k <= steps; k++) {
        const x = Math.round(hands.x + ((blade.x - hands.x) * k) / steps);
        const y = Math.round(hands.y + ((blade.y - hands.y) * k) / steps);
        // The loom over the hull is drawn; under the waterline only above the water row (the render's water covers it).
        if (y <= wl) p.set(x, y, 'wood', k < 2 ? 2 : 4);
      }
      if (blade.y < wl) {
        p.set(blade.x, blade.y, 'wood', 4);
        p.set(blade.x + (bdx < 0 ? -1 : 1), blade.y, 'wood', 3);
      }
      p.set(hands.x, hands.y, 'plaster', 4);
    }
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default boat;
