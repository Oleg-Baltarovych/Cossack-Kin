// Сіті на кілках — a net slot on the water of land 2 (plan M5-13 for M5-14; core `netsView`/`netSlotsView`: a slot is
// `idle`, `set` or `ready`): three willow stakes driven into the protoka, and by the slot's state — `empty` the stakes
// alone (a free slot), `set` the net strung between them under a rope with cork floats, its mesh going down into the
// water, `catch` (ready to haul) the floats pulled under in the middle, the mesh bulging with silver fish caught in it.
// Seen from the bank a little from above; the water under the waterline is the render's (M5-14), so only what stands
// above it is drawn. 40×20, pivot = the waterline row's bottom-left. Ramps: wood, plaster, silt (≤ 4, a prop).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 40;
const H = 20;
/** The waterline row: stakes and mesh end here. */
export const NET_WATERLINE = 19;
export const NET_STATES = ['empty', 'set', 'catch'] as const;
/** Stake columns and how tall each stands over the water. */
const STAKES: readonly (readonly [number, number])[] = [
  [2, 15],
  [19, 17],
  [36, 14],
];

const net: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-net',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: NET_STATES,
  anchor: { x: 0, y: (NET_WATERLINE + 1) / H },
  generate(_rng, { variant, buffer, rampSize }) {
    const state = NET_STATES.find((s) => s === variant) ?? 'empty';
    const p = new Plot();
    const wl = NET_WATERLINE;
    const ropeAt = (x: number): number => {
      // The rope sags between the stakes (2 px), pulled down a further 2 px in the middle bay by the catch.
      const [a, b] = x < (STAKES[1]?.[0] ?? 19) ? [STAKES[0], STAKES[1]] : [STAKES[1], STAKES[2]];
      const x0 = a?.[0] ?? 0;
      const x1 = b?.[0] ?? W;
      const t = Math.min(x - x0, x1 - x);
      const sag = Math.min(2, Math.floor(t / 4)) + (state === 'catch' ? Math.min(2, Math.floor(t / 3)) : 0);
      return wl - 10 + sag;
    };
    if (state !== 'empty') {
      for (let x = (STAKES[0]?.[0] ?? 2) + 2; x < (STAKES[2]?.[0] ?? 36); x++) {
        const top = ropeAt(x);
        if (STAKES.some(([sx]) => x === sx || x === sx + 1)) continue;
        p.set(x, top, 'wood', 2);
        // Cork floats every 5 px; in the catch the middle ones are under (no float drawn).
        if (x % 5 === 0 && !(state === 'catch' && top > wl - 9)) p.set(x, top - 1, 'wood', 4);
        // The mesh: two crossing diagonals every 5 px, linen-grey, wet and darker near the water.
        for (let y = top + 1; y < wl; y++) {
          const d = y - top;
          if ((x + d) % 5 === 0 || (x - d + 40) % 5 === 0) p.set(x, y, 'plaster', y > wl - 3 ? 2 : 3);
        }
      }
      if (state === 'catch') {
        // Silver fish caught in the mesh, bellies lit, a dark back px; one tail flicking out of the water.
        for (const [fx, fy] of [
          [10, wl - 4],
          [15, wl - 2],
          [23, wl - 3],
          [28, wl - 5],
          [32, wl - 2],
        ] as const) {
          p.set(fx, fy, 'plaster', 5);
          p.set(fx + 1, fy, 'plaster', 4);
          p.set(fx + 2, fy, 'silt', 1);
          p.set(fx + 1, fy - 1, 'silt', 2);
        }
        p.set(21, wl - 1, 'plaster', 5);
        p.set(22, wl - 2, 'plaster', 4);
      }
    }
    // The stakes: willow poles 2 px (lit left, shaded right), a cut top, darker and wet at the waterline.
    for (const [sx, h] of STAKES) {
      for (let y = wl - h; y <= wl; y++) {
        const wet = wl - y < 2;
        p.set(sx, y, 'wood', y === wl - h ? 4 : wet ? 2 : 3);
        p.set(sx + 1, y, 'wood', y === wl - h ? 2 : wet ? 0 : 1);
      }
    }
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default net;
