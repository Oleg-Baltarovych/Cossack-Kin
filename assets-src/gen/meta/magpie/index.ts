// Сорока — the bird of winter («сорока на хвості принесла», plan M6-15): black and white, with a tail as long as the
// rest of it and a blue sheen on the black, so that it is no crow and shows on snow and against a night sky. `fly`:
// 0 wings up (white primaries), 1 half up, 2 down, 3 half closed over the back (it drops between bursts of beats); `landing`: it brakes with
// the tail spread, folds up, the tail flicks and settles. Facing left; 26×20, pivot = its feet.
import { compose } from '../../lib/passes.ts';
import { drawn, type Legend } from '../../lib/drawn.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 26;
const H = 20;
export const MAGPIE_FEET = { x: 11, y: 18 } as const;

const TONES: Legend = {
  k: ['ink', 1],
  K: ['ink', 3],
  b: ['cloth', 3],
  c: ['cloth', 2],
  W: ['plaster', 6],
  w: ['plaster', 5],
  n: ['stone', 2],
};
/**
 * The same bird in the moon's light (`magpie-night`, M9-11): its black turned blue, the sheen along the back pale — ink
 * on a night sky left only the white of it to be seen, a bird without its tail.
 */
const NIGHT_TONES: Legend = { ...TONES, k: ['cloth', 3], K: ['cloth', 3], b: ['stone', 4], c: ['stone', 3] };

const FLY: readonly (readonly string[])[] = [
  [
    '',
    '...........WW.............',
    '..........WWWk............',
    '.........bWWWkk...........',
    '.........bWWWkk...........',
    '.........bbkkk............',
    '.........bkkkk............',
    '...bbb...WWkkk............',
    '.nnkkkbbbWWkkkbbbbbbbbb...',
    '....kkkWWWWWkkkkkkkkkkkk..',
    '......wWWWwkk....kkkk.....',
  ],
  [
    '',
    '',
    '',
    '',
    '............WWWWk.........',
    '...........bWWWWkk........',
    '..........bbkkkk..........',
    '...bbb...WWkkkk...........',
    '.nnkkkbbbWWkkkbbbbbbbbb...',
    '....kkkWWWWWkkkkkkkkkkkk..',
    '......wWWWwkk....kkkk.....',
  ],
  [
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '...bbb....................',
    '.nnkkkbbbbbbbbbbbbbbbbb...',
    '....kkkWWWbbkkkkkkkkkkkk..',
    '......wWWbkkkk...kkkk.....',
    '........wbkkkk............',
    '.........bWWWkk...........',
    '..........WWWWk...........',
    '...........WWk............',
  ],
  [
    '',
    '',
    '',
    '',
    '',
    '',
    '...........WWWWk..........',
    '...bbb....WWWWkk..........',
    '.nnkkkbbbWWckkkbbbbbbbb...',
    '....kkkWWWWkkkkkkkkkkkkk..',
    '......wWWWwkkk............',
  ],
];

const LANDING: readonly (readonly string[])[] = [
  [
    '...........WWW............',
    '..........WWWWk...........',
    '.........bWWWkk...........',
    '.........bWWkkk...........',
    '...bbb...bbkkk............',
    '.nnkkkb..bkkkk............',
    '....kkkbWWkkk.............',
    '.....kWWWWkkkk............',
    '......wWWwkkkkkk..........',
    '........wkkkbbkkkk........',
    '.........n..kbbkkkkk......',
    '.........n....kbbkkkk.....',
    '................kkkk......',
  ],
  [
    '',
    '............WWWk..........',
    '...........WWWWkk.........',
    '..........bWWWkk..........',
    '....bbb...bbkkk...........',
    '..nnkkkb.bbkkk............',
    '.....kkkWWkkkk............',
    '.....kkWWWkkk.............',
    '......WWWWkkkk............',
    '.......wWwkkkkk...........',
    '.........kkbbkkk..........',
    '........n.n.kbbkkk........',
    '........n.n..kkbbkkk......',
    '...............kkkkkk.....',
    '................kkk.......',
  ],
  [
    '',
    '',
    '',
    '',
    '................WWk.......',
    '..............WWWWk.......',
    '.....bbb.....bWWWk........',
    '...nnkkkb..bbbkkk.........',
    '......kkkbWWkkkk..........',
    '......kkWWWkkkk...........',
    '......kWWWWkkk............',
    '.......WWWwkkkk...........',
    '........wwkkbbkkk.........',
    '.........n.n.kbbkkk.......',
    '.........n.n...kbbkkk.....',
    '.........n.n.....kkkkk....',
    '........nn.n..............',
  ],
  // Folded, the tail thrown up for balance.
  [
    '',
    '',
    '',
    '',
    '',
    '......................bk..',
    '.....................bkk..',
    '....................bkk...',
    '...................bkk....',
    '......bbb.........bkk.....',
    '....nnkkkb.......bkk......',
    '.......kkkbb...bbkk.......',
    '.......kkWWWbbbbkk........',
    '.......kWWWWckkkk.........',
    '........WWWWckk...........',
    '.........wwwkk............',
    '..........n.n.............',
    '..........n.n.............',
    '.........nn.n.............',
  ],
  [
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '......bbb.................',
    '....nnkkkb................',
    '.......kkkb...............',
    '.......kkWWbb.............',
    '.......kWWWWcbbbbbbbbbbb..',
    '.......kWWWWckkkkkkkkkkk..',
    '........WWWwkkk..kkkkk....',
    '.........wwkk.............',
    '..........n.n.............',
    '..........n.n.............',
    '.........nn.n.............',
  ],
  [
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '......bbb.................',
    '....nnkkkb................',
    '.......kkkb...............',
    '.......kkWWb..............',
    '.......kWWWWbb............',
    '.......kWWWWcbb...........',
    '........WWWWckbb..........',
    '.........wwwkkkbbb........',
    '..........n.n.kkkbbc......',
    '..........n.n...kkkccc....',
    '..........n.n.....kkkck...',
    '.........nn.n........kk...',
  ],
];

const bird = (id: string, tones: Legend): SpriteGenerator => ({
  atlas: 'meta',
  id,
  size: { w: W, h: H },
  frames: { fly: 4, landing: 6 },
  anchor: { x: MAGPIE_FEET.x / W, y: (MAGPIE_FEET.y + 1) / H },
  generate(_rng, { anim, frame, buffer, rampSize }) {
    const rows = (anim === 'landing' ? LANDING : FLY)[frame] ?? [];
    compose(buffer, [drawn(rows, tones).part(1, 1)], rampSize, { light: false, occlusion: false });
  },
});

export const magpie = bird('magpie', TONES);
export const magpieNight = bird('magpie-night', NIGHT_TONES);
export default [magpie, magpieNight];
