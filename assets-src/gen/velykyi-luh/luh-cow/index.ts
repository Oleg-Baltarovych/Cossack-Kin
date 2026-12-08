// Сірий український віл — the grey steppe ox of the zymivnyk's yard (plan M5-12, add-on of `cattle`; ART-BIBLE §6):
// the old Ukrainian grey breed the chumaks drove — a long, deep body in ash-grey (stone 5 lit back, stone 4, stone 3
// flank shade, stone 2 belly and far legs), a darker head and dewlap, a dark muzzle (ink 2), and the breed's long
// lyre horns, 1 px wide, grey-tan with light tips (out sideways, up, the tips a px out; grazing: up and back). Seen side-on facing left. `a` grazes (head down, the jaw
// chewing), `b` stands with its head up (an ear flick); in both the tail swishes. 4 frames @ 4 fps; no outline on the
// 1-px tail and horn tips (the sprite's own darkest steps rim it). 32×24, pivot at the feet; a contact shadow.
import { compose, contactShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 32;
const H = 24;
export const COW_GROUND = 22;
export const COW_FRAMES = 4;
const BODY: Readonly<Record<'x0' | 'x1' | 'top' | 'bottom', number>> = { x0: 9, x1: 27, top: 8, bottom: 15 };

/** Tail tip offsets per frame (a lazy swish). */
const TAIL = [0, 1, 2, 1] as const;

function body(p: Plot): void {
  for (let x = BODY.x0; x <= BODY.x1; x++) {
    // The back dips behind the withers and rises to the rump; the belly hangs a px in the middle.
    // The withers' hump (x 10–12) a px higher; the rump rounds off at the end.
    const back = BODY.top + (x > 13 && x < 21 ? 1 : 0) - (x >= 10 && x <= 12 ? 1 : 0) + (x === BODY.x1 ? 2 : 0);
    const belly = BODY.bottom + (x > 13 && x < 22 ? 1 : 0) - (x === BODY.x0 || x === BODY.x1 ? 2 : 0);
    for (let y = back; y <= belly; y++) {
      const shade = y === back ? 5 : y < back + 3 ? 4 : y < belly - 1 ? 3 : 2;
      p.set(x, y, 'stone', shade);
    }
  }
  // Legs: near pair lit (stone 3 / 4), far pair one step darker, hooves ink 1.
  for (const [lx, far] of [
    [11, false],
    [13, true],
    [23, false],
    [25, true],
  ] as const) {
    for (let y = BODY.bottom; y < COW_GROUND; y++) {
      p.set(lx, y, 'stone', far ? 2 : 3);
      p.set(lx + 1, y, 'stone', far ? 1 : 2);
    }
    p.set(lx, COW_GROUND, 'ink', 1);
    p.set(lx + 1, COW_GROUND, 'ink', 1);
  }
}

/** Head and neck: grazing (head down to the grass, `chew` drops the jaw a px) or up. */
function head(p: Plot, down: boolean, chew: number, flick: number): void {
  if (down) {
    // Neck slopes down-left from the withers to the head at the ground.
    for (let k = 0; k < 6; k++) {
      for (let r = 0; r < 4; r++) p.set(9 - k, 10 + k + r, 'stone', r === 0 ? 4 : r < 3 ? 3 : 2);
    }
    // Head: 5 × 4, muzzle at the bottom-left.
    for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) p.set(1 + c, 16 + r, 'stone', c < 2 ? 2 : 3);
    // Muzzle: 2 px of ink at the front-bottom (the jaw drops with `chew`); the eye.
    p.set(1, 18 + chew, 'ink', 2);
    p.set(1, 19 + chew, 'ink', 2);
    p.set(2, 19 + chew, 'ink', 2);
    p.set(3, 17, 'ink', 1);
    // Horns: from the lowered poll they turn up and back over the neck.
    lyre(p, 4, 15, GRAZE_NEAR, GRAZE_FAR);
    return;
  }
  // Head up: the neck rises from the withers, the head held forward.
  for (let k = 0; k < 4; k++)
    for (let r = 0; r < 5; r++) p.set(8 - k, 7 + r - Math.floor(k / 2), 'stone', r === 0 ? 4 : 3);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) p.set(1 + c, 6 + r, 'stone', c < 2 ? 2 : r === 0 ? 4 : 3);
  p.set(1, 8, 'ink', 2);
  p.set(1, 9, 'ink', 2);
  p.set(2, 9, 'ink', 2);
  p.set(3, 7, 'ink', 1);
  // Ear (flicks up a px) and a 2-px dewlap under the throat.
  p.set(7, 6 - flick, 'stone', 2);
  p.set(6, 10, 'stone', 2);
  p.set(6, 11, 'stone', 2);
  // Lyre horns: out sideways, up, and the tips a px out.
  lyre(p, 4, 5, LYRE_NEAR, LYRE_FAR);
}

type Horn = readonly (readonly [number, number])[];
/**
 * Head up: the near horn sweeps forward (out) and up, its tip turned a px out again (a lyre, not a ring: art-director
 * M5-12); the far one mirrors it behind the poll.
 */
const LYRE_NEAR: Horn = [
  [-1, 0],
  [-2, -1],
  [-3, -2],
  [-3, -3],
  [-3, -4],
  [-4, -5],
];
const LYRE_FAR: Horn = [
  [1, 0],
  [2, -1],
  [3, -2],
  [3, -3],
  [3, -4],
  [4, -5],
];
/** Grazing: from the lowered poll the horns rise clear of the neck, their tips flicking apart (a lyre, art-director M5-13). */
const GRAZE_NEAR: Horn = [
  [0, -1],
  [0, -2],
  [0, -3],
  [1, -4],
  [2, -5],
];
const GRAZE_FAR: Horn = [
  [-1, -1],
  [-1, -2],
  [-1, -3],
  [-1, -4],
  [-2, -5],
];

/**
 * The breed's lyre horns from the poll at (x, y), 1 px wide: grey-tan at the base (plaster 2, plaster 3 on the near
 * horn), only the top 2 px light (plaster 5 / 4 on the far horn).
 */
function lyre(p: Plot, x: number, y: number, near: Horn, far: Horn): void {
  for (const [horn, base, tip] of [
    [far, 2, 4],
    [near, 3, 5],
  ] as const) {
    horn.forEach(([dx, dy], i) => {
      p.set(x + dx, y + dy, 'plaster', i >= horn.length - 2 ? tip : base);
    });
  }
}

function tail(p: Plot, swing: number): void {
  for (let k = 0; k < 7; k++) p.set(BODY.x1 + 1 + Math.floor((k * swing) / 6), BODY.top + 2 + k, 'stone', 2);
  p.set(BODY.x1 + 1 + swing, BODY.top + 9, 'ink', 2);
  p.set(BODY.x1 + 2 + swing, BODY.top + 9, 'ink', 2);
}

const luhCow: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'luh-cow',
  size: { w: W, h: H },
  frames: { idle: COW_FRAMES },
  variants: ['a', 'b'],
  layers: ['shadow'],
  anchor: { x: 18 / W, y: (COW_GROUND + 1) / H },
  generate(_rng, { variant, frame, buffer, layers, rampSize }) {
    const p = new Plot();
    const grazing = variant !== 'b';
    body(p);
    head(p, grazing, grazing ? frame % 2 : 0, !grazing && frame === 2 ? 1 : 0);
    const bare = new Plot();
    tail(bare, TAIL[frame] ?? 0);
    compose(buffer, [p.part(1, 1)], rampSize, {
      light: false,
      occlusion: false,
      outline: { mode: 'outer', drop: 2 },
      selective: { lit: 'vanish' },
    });
    compose(buffer, [bare.part(2, 2)], rampSize, { light: false, occlusion: false });
    if (layers.shadow) contactShadow(layers.shadow, { x0: 9, x1: 28, groundY: COW_GROUND, height: 3 });
  },
};

export default luhCow;
