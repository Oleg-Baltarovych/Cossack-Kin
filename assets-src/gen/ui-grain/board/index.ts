// `ui-grain-board` (UI-10 art re-check): the grain under a list row's `board` caps (src/ui/frames.ts BOARD_GRAIN) —
// one broken wood 1 streak every 4–5 px on wood 0. Dashes of 11/5/8/3 px cover 27 of the tile's 48 (≈ 56 %); each
// streak shifts the rhythm by 7 or 13 px, so the dashes never stack into columns (also across the tile's vertical
// join). Only wood 0 and wood 1: no knots, no vertical marks. Integer math only (types.ts determinism).
import type { SpriteGenerator } from '../../lib/types.ts';
import { BOARD_GRAIN } from '../../../../src/ui/frames.ts';

/** The dash rhythm along a streak: [on, off] pairs over the tile's width. */
const DASHES: readonly (readonly [number, number])[] = [
  [11, 4],
  [5, 4],
  [8, 5],
  [3, 8],
];
/** Rows of the four streaks (spacing 4, 5, 4, then 5 across the join) and each streak's shift of the rhythm. */
const STREAKS: readonly (readonly [row: number, shift: number])[] = [
  [2, 0],
  [6, 7],
  [11, 14],
  [15, 21],
];

/** Whether column `x` of a streak shifted by `shift` lies on a dash. */
function onDash(x: number, shift: number): boolean {
  let at = (((x - shift) % BOARD_GRAIN.w) + BOARD_GRAIN.w) % BOARD_GRAIN.w;
  for (const [on, off] of DASHES) {
    if (at < on) return true;
    at -= on + off;
    if (at < 0) return false;
  }
  return false;
}

const generator: SpriteGenerator = {
  atlas: BOARD_GRAIN.atlas,
  id: BOARD_GRAIN.atlas,
  size: { w: BOARD_GRAIN.w, h: BOARD_GRAIN.h },
  frames: { idle: 1 },
  standalone: true,
  anchor: { x: 0, y: 0 },
  generate(_rng, { buffer }) {
    for (let y = 0; y < BOARD_GRAIN.h; y++) {
      const streak = STREAKS.find(([row]) => row === y);
      for (let x = 0; x < BOARD_GRAIN.w; x++) {
        const lit = streak !== undefined && onDash(x, streak[1]);
        buffer.set(x, y, { ramp: 'wood', shade: lit ? 1 : 0 });
      }
    }
  },
};

export default generator;
