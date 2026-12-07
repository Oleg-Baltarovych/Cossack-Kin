// Gilt accents of land 2's tier VI (plan M5-12, ART-BIBLE §6 «VI — золотий акцент і легке мерехтіння … золото — в
// окремому додатку»; land 1's `gilt`): `bell` — the brass bell on the zymivnyk's gate post; `fish` — the gilt fish
// vane on the smokehouse's ridge; `scales` — the fish market's brass scales (терези); `boat` — a boat vane over the
// boatyard's canopy; `jug` — the ferry inn's gilt jug on a stake. The shimmer is baked: 8 frames, a glint (gold 5)
// sweeps diagonally over the gold in the last three, the rest still. Ramps: gold, wood, ink (+ crimson on the boat's
// sail). 15×20, pivot at the base of the rod or stake (the bell: its bracket).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 15;
const H = 20;
export const LUH_GILT_FRAMES = 8;
const GROUND = 19;
const CX = 7;

/**
 * Masks, rows top → bottom ending on the GROUND row, 15 wide. `#` gold body (lit left half gold 4, gold 3 right),
 * `o` gold 2 shade, `r` the rod (wood 4 / 2 by column parity), `k` ink 1, `c` crimson 3, `w` wood 3.
 */
const MASKS: Readonly<Record<string, readonly string[]>> = {
  bell: [
    '.......ww......',
    '.......w.......',
    '......###......',
    '.....#####.....',
    '.....#####.....',
    '.....#####.....',
    '....#######....',
    '....ooooooo....',
    '.......k.......',
  ],
  fish: [
    '...............',
    '..#.....###....',
    '..##..#######..',
    '...#########k#.',
    '..##..ooooooo..',
    '..#.....ooo....',
    '.......r.......',
    '.......r.......',
    '.......r.......',
    '.......r.......',
    '.......r.......',
    '.......r.......',
  ],
  scales: [
    '.......#.......',
    '.#############.',
    '.r...........r.',
    '.r...........r.',
    'r.r.........r.r',
    '###.........###',
    'ooo.........ooo',
    '.......r.......',
    '.......r.......',
    '.......r.......',
    '.......r.......',
  ],
  boat: [
    '.......r.......',
    '.......rccc....',
    '.......rcccc...',
    '.......rccccc..',
    '.......r.......',
    '.#############.',
    '..###########..',
    '...ooooooooo...',
    '.......r.......',
    '.......r.......',
    '.......r.......',
    '.......r.......',
  ],
  jug: [
    '......###......',
    '.......#.......',
    '......###.#....',
    '.....######....',
    '....#######....',
    '....########...',
    '....#######....',
    '.....#####.....',
    '......ooo......',
    '.......r.......',
    '.......r.......',
    '.......r.......',
    '.......r.......',
  ],
};

const luhGilt: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-gilt',
  size: { w: W, h: H },
  frames: { idle: LUH_GILT_FRAMES },
  variants: Object.keys(MASKS),
  anchor: { x: CX / W, y: (GROUND + 1) / H },
  generate(_rng, { variant, frame, buffer, rampSize }) {
    const mask = MASKS[variant ?? 'bell'] ?? [];
    const top = GROUND + 1 - mask.length;
    const p = new Plot();
    const gold: [number, number][] = [];
    mask.forEach((row, r) => {
      Array.from(row).forEach((ch, x) => {
        const y = top + r;
        if (ch === '#') {
          p.set(x, y, 'gold', x < CX ? 4 : 3);
          gold.push([x, y]);
        } else if (ch === 'o') p.set(x, y, 'gold', 2);
        else if (ch === 'r') p.set(x, y, 'wood', x <= CX ? 4 : 2);
        else if (ch === 'k') p.set(x, y, 'ink', 1);
        else if (ch === 'c') p.set(x, y, 'crimson', 3);
        else if (ch === 'w') p.set(x, y, 'wood', 3);
      });
    });
    // One gold 5 px that survives the night grade (the top-left of the gold), then the baked glint in frames 5–7.
    const first = gold[0];
    if (first) p.set(first[0], first[1], 'gold', 5);
    const sweep = frame - (LUH_GILT_FRAMES - 3);
    if (sweep >= 0) {
      const d = top + 2 + sweep * 6;
      for (const [x, y] of gold) if (x + y === d || x + y === d + 1) p.set(x, y, 'gold', 5);
    }
    compose(buffer, [p.part(1, 1)], rampSize, {
      light: false,
      occlusion: false,
      outline: { mode: 'outer', drop: 2 },
      selective: { lit: 'vanish' },
    });
  },
};

export default luhGilt;
