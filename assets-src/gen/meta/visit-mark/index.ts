// The sign over a visitor (plan M6-15): `ask` — a parchment bubble with three dots, he has something to say (tap him);
// `done` — a smaller one with a green tick, this visit is heard. Two shapes, not two colours. 13×13, pivot = the tip of
// the bubble's tail, over the head.
import { compose } from '../../lib/passes.ts';
import { drawn, type Legend } from '../../lib/drawn.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 13;
const H = 12;

const TONES: Legend = {
  k: ['ink', 1],
  p: ['plaster', 6],
  q: ['plaster', 4],
  r: ['crimson', 3],
  g: ['grass', 3],
};

const LOOKS: Readonly<Record<string, readonly string[]>> = {
  ask: [
    '..kkkkkkkkk..',
    '.kpppppppppk.',
    'kpppppppppppk',
    'kprrprrprrpqk',
    'kprrprrprrpqk',
    'kppppppppppqk',
    '.kpppppppqqk.',
    '..kkkppkkkk..',
    '....kpqk.....',
    '.....kqk.....',
    '......k......',
  ],
  done: [
    '',
    '',
    '...kkkkkkk...',
    '..kppppppgk..',
    '..kpppppggk..',
    '..kgpppggqk..',
    '..kggpggqqk..',
    '..kpgggpqqk..',
    '...kkkpkkk...',
    '.....kpk.....',
    '......k......',
  ],
};

const visitMark: SpriteGenerator = {
  atlas: 'meta',
  id: 'visit-mark',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(LOOKS),
  anchor: { x: 6 / W, y: 11 / H },
  generate(_rng, { variant, buffer, rampSize }) {
    const rows = LOOKS[variant ?? 'ask'] ?? [];
    compose(buffer, [drawn(rows, TONES).part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default visitMark;
