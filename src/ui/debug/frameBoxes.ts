// The box sizes `?frames` shows each `ui-frame` piece at (FramesPage.tsx; frames.spec reads the same list). Pure.
import { FRAME_SPECS, rushnykWidth, type FrameId } from '../frames.ts';

/** Box sizes in image px beyond the smallest one; widths even, as a box with a repeated piece must be (`repeatFits`). */
const WIDTHS = [24, 44, 80] as const;
/** Heights odd and even: every vertical axis but the рушник's stretches. */
const HEIGHTS = [13, 22, 33] as const;
/** The toothed frame never goes on a box narrower than this (.claude/rules/art.md): its smallest shown box. */
const FRAME_MIN_W = 24;

/** The four boxes of a piece, image px: the smallest it is used at, then fixed sizes; the рушник in whole tiles. */
export function frameBoxes(id: FrameId): readonly (readonly [w: number, h: number])[] {
  const { slice, h, repeat } = FRAME_SPECS[id];
  if (id === 'rushnyk') return [1, 2, 4, 6].map((n) => [rushnykWidth(n), h] as const);
  const sides = slice[1] + slice[3];
  // The smallest box with a middle; even when the piece repeats across.
  const smallest = repeat[0] === 'repeat' ? sides + 2 - (sides % 2) : sides + 1;
  const minW = id === 'frame' ? FRAME_MIN_W : smallest;
  const minH = slice[0] + slice[2] + 1;
  return [[minW, minH], ...WIDTHS.map((w, i) => [w, HEIGHTS[i] ?? minH] as const)];
}
