// Сіті на кілках — a net slot on the water of land 2 (plan M5-13 for M5-14; core `netsView`/`netSlotsView`: a slot is
// `idle`, `set` or `ready`): three willow stakes driven into the protoka, and by the slot's state — `empty` the stakes
// alone (a free slot), `set` the net strung between them under a dark cord with cork floats, a 3-px diagonal mesh (`netMesh`) going
// down into the water, `catch` (ready to haul) the floats pulled under in the middle and 2–3 silver glints of fish.
// Seen from the bank a little from above; the water under the waterline is the render's (M5-14), so only what stands
// above it is drawn. 40×20, pivot = the waterline row's bottom-left. Ramps: wood, plaster, silt, gold (the full net's
// float glint; ≤ 4, a prop).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { netMesh } from '../../lib/recipes-luh-yard.ts';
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
      const x0 = (STAKES[0]?.[0] ?? 2) + 2;
      const x1 = (STAKES[2]?.[0] ?? 36) - 1;
      // The mesh between the stakes (the stakes are drawn over it), its floats under in the middle when it is full.
      netMesh(
        p,
        x0,
        x1,
        ropeAt,
        () => wl - 1,
        (x) => !(state === 'catch' && ropeAt(x) > wl - 9),
      );
      if (state === 'catch') {
        // The float by the middle stake catches the light (M5-21 Б3, art-director M5-17): gold 4 with a gold 5 glint
        // over it — the one mark of a full net that reads at a glance (gold = take, ADR 014).
        const floats: number[] = [];
        for (let x = x0; x <= x1; x++) if ((x - x0) % 5 === 2 && ropeAt(x) <= wl - 9) floats.push(x);
        const mid = STAKES[1]?.[0] ?? 19;
        const gx = floats.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a), floats[0] ?? mid);
        p.set(gx, ropeAt(gx) - 1, 'gold', 4);
        p.set(gx, ropeAt(gx) - 2, 'gold', 5);
        // Two or three silver glints of fish caught in the mesh (plaster 4, a plaster 3 body px), no more.
        for (const [fx, fy] of [
          [11, wl - 3],
          [24, wl - 4],
          [31, wl - 2],
        ] as const) {
          p.set(fx, fy, 'plaster', 4);
          p.set(fx + 1, fy, 'plaster', 3);
        }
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
