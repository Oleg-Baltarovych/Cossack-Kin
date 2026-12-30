// The `ui-frame` nine-slice (ADR 029; the table is src/ui/frames.ts `FRAME_SPECS`): the рушник, a standalone PNG
// `public/atlases/ui-frame-rushnyk.png` drawn px by px from its distances to the four sides, so a repeated tile's joins
// match (frames.ts rules). Every other box of the UI is CSS (src/ui/components/Surface.tsx).
// Integer math only (types.ts determinism).
import type { RampName } from '../lib/buffer.ts';
import type { SpriteGenerator } from '../lib/types.ts';
import { FRAME_SPECS, frameAtlas, type FrameId, type FrameSpec } from '../../../src/ui/frames.ts';

/** A drawn px (ramp, shade). */
type Px = readonly [RampName, number];

interface At {
  readonly x: number;
  readonly y: number;
  /** Distances to the top, left, bottom and right edge, px. */
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly spec: FrameSpec;
}

/** Two lozenges per 12-px tile: filled at 1–4, hollow at 7–10 (2-px linen between, across the join too). */
const LOZENGES = [
  { start: 1, filled: true },
  { start: 7, filled: false },
];

/** What a strip is sewn with: its ground, thread, the filled lozenge's heart and the hem. */
interface Cloth {
  readonly linen: Px;
  readonly thread: Px;
  readonly heart: Px;
  readonly hem: Px;
}
const WHITE: Cloth = { linen: ['plaster', 4], thread: ['crimson', 3], heart: ['crimson', 1], hem: ['crimson', 1] };
const BLACK: Cloth = { linen: ['ink', 0], thread: ['crimson', 4], heart: ['crimson', 2], hem: ['crimson', 2] };

/** One lozenge 4 px wide (`c` = 0…3 across it) on rows 1–4: tips at the middle columns, sides at the outer ones. */
function lozenge(cloth: Cloth, c: number, row: number, filled: boolean): Px {
  const tip = row === 1 || row === 4;
  if (tip) return c === 1 || c === 2 ? cloth.thread : cloth.linen;
  if (c === 0 || c === 3) return cloth.thread;
  return filled ? cloth.heart : cloth.linen;
}

/** End caps (the 6-px left/right slices): the hem, 2 px of linen, half a hollow lozenge facing the middle, 1 px of linen. */
const CAP_LINEN = 2;

function rushnyk(a: At, cloth: Cloth): Px {
  const { slice } = a.spec;
  if (a.top === 0 || a.bottom === 0 || a.left === 0 || a.right === 0) return cloth.hem;
  const row = a.y; // 1..4
  if (a.left < slice[3]) {
    const c = a.left - 1 - CAP_LINEN; // 0, 1: the lozenge's left half
    return c === 0 || c === 1 ? lozenge(cloth, c, row, false) : cloth.linen;
  }
  if (a.right < slice[1]) {
    const c = 3 - (a.right - 1 - CAP_LINEN); // 3, 2: its right half
    return c === 2 || c === 3 ? lozenge(cloth, c, row, false) : cloth.linen;
  }
  const i = a.x - slice[3];
  for (const z of LOZENGES) {
    const c = i - z.start;
    if (c >= 0 && c <= 3) return lozenge(cloth, c, row, z.filled);
  }
  return cloth.linen;
}

const PAINT: Readonly<Record<FrameId, (a: At) => Px>> = {
  rushnyk: (a) => rushnyk(a, WHITE),
  'rushnyk-night': (a) => rushnyk(a, BLACK),
};

/** The standalone generator of one piece (`ui-frame-<id>`). */
export function nineSlice(id: FrameId): SpriteGenerator {
  const spec = FRAME_SPECS[id];
  const atlas = frameAtlas(id);
  return {
    atlas,
    id: atlas,
    size: { w: spec.w, h: spec.h },
    frames: { idle: 1 },
    standalone: true,
    anchor: { x: 0, y: 0 },
    generate(_rng, { buffer }) {
      for (let y = 0; y < spec.h; y++) {
        for (let x = 0; x < spec.w; x++) {
          const px = PAINT[id]({ x, y, top: y, left: x, bottom: spec.h - 1 - y, right: spec.w - 1 - x, spec });
          buffer.set(x, y, { ramp: px[0], shade: px[1] });
        }
      }
    },
  };
}
