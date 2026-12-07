// Бджоли біля борті — the wild bees at a bort's entrance (plan M5-12, add-on of `bort` at `bortBoards`, the land-1
// `bees` motion language): four bees on small lopsided loops in front of the board's slot, one landing on and leaving
// the slot's sill. Each bee a 3×2 body (gold 4 · ink 1 stripe · gold 4 over gold 3 · ink 1 · gold 3), a 1-px light
// wing (plaster 6) on alternate frames. 4 frames @ 8 fps; day only, never under «менше руху» (as land 1's `bees`).
// 1-px detail: no outline, no shadow. 18×16, pivot at the bottom centre = the slot.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 18;
const H = 16;
export const BORT_BEES_FRAMES = 4;
/** Home points (body's left px) and loop phase; the last one walks the sill at the bottom. */
const BEES = [
  [2, 6, 0],
  [11, 3, 1],
  [12, 9, 2],
  [5, 1, 3],
] as const;
const LOOP = [
  [0, 0],
  [2, -1],
  [3, 1],
  [1, 2],
] as const;
/** The sill bee: walks into the slot and out (x offsets). */
const SILL = [6, 7, 8, 7] as const;

const bortBees: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'bort-bees',
  size: { w: W, h: H },
  frames: { idle: BORT_BEES_FRAMES },
  anchor: { x: 9 / W, y: 1 },
  generate(_rng, { frame, buffer, rampSize }) {
    const p = new Plot();
    const bee = (bx: number, by: number, wing: boolean): void => {
      p.set(bx, by, 'gold', 4);
      p.set(bx + 1, by, 'ink', 1);
      p.set(bx + 2, by, 'gold', 4);
      p.set(bx, by + 1, 'gold', 3);
      p.set(bx + 1, by + 1, 'ink', 1);
      p.set(bx + 2, by + 1, 'gold', 3);
      if (wing) p.set(bx + 1, by - 1, 'plaster', 6);
    };
    BEES.forEach(([x, y, phase], i) => {
      const [dx, dy] = LOOP[(frame + phase) % LOOP.length] ?? [0, 0];
      bee(x + (i % 2 === 0 ? dx : -dx), y + dy, (frame + i) % 2 === 0);
    });
    bee(SILL[frame] ?? 6, H - 2, false);
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default bortBees;
