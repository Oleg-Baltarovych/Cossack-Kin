// The box sizes `?frames` shows each `ui-frame` piece at (FramesPage.tsx; frames.spec reads the same list). Pure.
import { FRAME_SPECS, rushnykWidth, type FrameId } from '../frames.ts';

/** The strip's tile counts shown: the shortest, the two placed ones and a longer one. */
const TILES = [1, 2, 4, 6] as const;

/** The boxes of a piece, image px: the рушник in whole tiles. */
export function frameBoxes(id: FrameId): readonly (readonly [w: number, h: number])[] {
  return TILES.map((n) => [rushnykWidth(n), FRAME_SPECS[id].h] as const);
}
