// Дім на мапі походів (plan M5-17; art-director M5-13): the Sich's mark — a church dome (lit top-left) over a palisade,
// drawn flat in the map's sepia ink — as its own sprite, so the DOM sets it where the player's land has its Sich
// (`RAID_MAP.home`: Khortytsia's north end in land 1, the island in the Luh in land 2). Land 1's map looks as before:
// the mark left the base map at the very place it now stands. 5×5, pivot top-left (map px = frame px from `home`).
import type { SpriteGenerator } from '../../lib/types.ts';

export const HOME_SIZE = 5;

/** [dx, dy, ramp, shade] of the mark (the M3-10 map's pixels, unchanged). */
export const HOME_MARK = [
  [2, 0, 'earth', 1],
  [1, 1, 'thatch', 4],
  [2, 1, 'earth', 2],
  [3, 1, 'earth', 1],
  [1, 2, 'earth', 2],
  [2, 2, 'earth', 2],
  [3, 2, 'earth', 1],
  [0, 3, 'earth', 1],
  [2, 3, 'earth', 1],
  [4, 3, 'earth', 1],
  [0, 4, 'earth', 1],
  [1, 4, 'earth', 1],
  [2, 4, 'earth', 1],
  [3, 4, 'earth', 1],
  [4, 4, 'earth', 1],
] as const;

const raidHome: SpriteGenerator = {
  atlas: 'map',
  id: 'raid-home',
  size: { w: HOME_SIZE, h: HOME_SIZE },
  frames: { idle: 1 },
  anchor: { x: 0, y: 0 },
  generate(_rng, { buffer }) {
    for (const [x, y, ramp, shade] of HOME_MARK) buffer.set(x, y, { ramp, shade });
  },
};

export default raidHome;
