// Товар дня — the pennant of the deal of the day (plan M6-15, SPEC §3.9): a thin pole set by the building, a gold cloth
// with a crimson hoist band — neither the fair's crimson pennant nor a new tier's standard. The cloth waves as the
// pennant's (khortytsia/pennant). 4 frames at the wind's rate; 18×32, pivot at the pole's foot; cast shadow.
import { castShadow, compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { pennantOffset } from '../../khortytsia/pennant/index.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 18;
const H = 32;
const POLE = 2;
const FOOT = 30;
const TOP = 2;
/** The cloth: length, height at the hoist, its top row. */
const CLOTH = { w: 13, h: 7, y: TOP + 2 } as const;

const dealPennant: SpriteGenerator = {
  atlas: 'meta',
  id: 'deal-pennant',
  size: { w: W, h: H },
  frames: { idle: 4 },
  layers: ['shadow'],
  anchor: { x: POLE / W, y: (FOOT + 1) / H },
  generate(_rng, { frame, buffer, layers, rampSize }) {
    const p = new Plot();
    for (let y = TOP; y <= FOOT; y++) {
      p.set(POLE, y, 'wood', 5);
      p.set(POLE + 1, y, 'wood', 1);
    }
    for (const [dx, shade] of [
      [0, 5],
      [1, 3],
    ] as const)
      for (const y of [TOP - 1, TOP]) p.set(POLE + dx, y, 'gold', shade);
    for (let c = 0; c < CLOTH.w; c++) {
      const dy = pennantOffset(c, frame);
      const fold = pennantOffset(c + 1, frame) > dy ? 1 : 0;
      // A long triangle: its lower edge climbs to the tip.
      const n = CLOTH.h - Math.floor((c * 5) / CLOTH.w);
      const band = c < 3;
      for (let r = 0; r < n; r++) {
        const x = POLE + 2 + c;
        const y = CLOTH.y + r + dy;
        // Its lit rim, almost white: graded with the world it is what one still sees of it at night.
        if (r === 0 || c === CLOTH.w - 1) p.set(x, y, 'plaster', band ? 6 : 5);
        else p.set(x, y, band ? 'crimson' : 'gold', r === n - 1 ? 1 : 3 - fold);
      }
    }
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
    if (layers.shadow) castShadow(layers.shadow, { x0: POLE, x1: POLE + 1, groundY: FOOT, reach: 7, depth: 2 });
  },
};

export default dealPennant;
