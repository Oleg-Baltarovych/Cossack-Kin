// The holidays' emblems (plan M6-19; SPEC §3.9): one sign each at the left of the holiday's banner, 24×24 at 1:1 — the
// same drawing by day and by night, light from the top-left, an ink line round every thing, a clear 1-px margin, ≤ 10
// colours. A DOM-only `holiday` sheet of their own, fetched by the first banner (`src/ui/holidayEmblems.ts`): nothing at
// the start.
//   koliada   the carollers' «звізда»: an eight-pointed star of gold and crimson rays on a pole with two ribbons.
//   easter    a low round паска with a plaited cross of dough, a писанка leaning on it, a рушник under them.
//   kupala    a wreath on the water with a lit candle in it.
//   pokrova   the омофор — a white cloth held over a wooden church dome.
import { drawn, type Legend } from '../../lib/drawn.ts';
import { Plot } from '../../lib/plot.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

export const EMBLEM_FRAME = 24;
export const HOLIDAY_EMBLEMS = ['koliada', 'easter', 'kupala', 'pokrova'] as const;
export type HolidayEmblemId = (typeof HOLIDAY_EMBLEMS)[number];

/** One thing of the drawing: `front` = its ink line is drawn over what stands behind it. */
interface Layer {
  readonly rows: readonly string[];
  readonly at: readonly [x: number, y: number];
  readonly front?: true;
}
interface Emblem {
  readonly legend: Legend;
  readonly layers: readonly Layer[];
}

const EMBLEMS: Readonly<Record<HolidayEmblemId, Emblem>> = {
  koliada: {
    legend: {
      G: ['gold', 4],
      g: ['gold', 2],
      o: ['gold', 3],
      R: ['crimson', 3],
      r: ['crimson', 2],
      P: ['plaster', 6],
      w: ['wood', 4],
      l: ['grass', 4],
    },
    layers: [
      { at: [10, 17], rows: ['ww', 'ww', 'ww', 'ww', 'ww', 'ww'] },
      { at: [6, 18], rows: ['..RR', '.RR.', '.RR.', 'RR..'] },
      { at: [12, 18], rows: ['ll..', '.ll.', '.ll.', '..ll'] },
      {
        at: [3, 2],
        front: true,
        rows: [
          '........G........',
          '........G........',
          '..R.....G.....R..',
          '...RR..GGg..RR...',
          '...RRR.GGg.RRr...',
          '....RRRGGgRRr....',
          '.....RRPPPRr.....',
          '...GGGPPPPPGGG...',
          'GGGGGGPPoPPGGGGGG',
          '...gggPPPPPggg...',
          '.....RRPPPRR.....',
          '....RRrGGgrRR....',
          '...RRr.GGg.rRR...',
          '...Rr..GGg..rR...',
          '..r.....G.....r..',
          '........G........',
          '........G........',
        ],
      },
    ],
  },
  easter: {
    legend: {
      5: ['wood', 5],
      4: ['wood', 4],
      3: ['wood', 3],
      C: ['thatch', 5],
      P: ['plaster', 5],
      W: ['plaster', 6],
      R: ['crimson', 3],
      G: ['gold', 4],
    },
    layers: [
      {
        at: [2, 17],
        rows: ['PPRPPPRPPPRPPPRPPPRP', 'PRPRPRPRPRPRPRPRPRPR'],
      },
      {
        at: [2, 6],
        front: true,
        rows: [
          '.....554CC4444...',
          '...555554CC44444.',
          '..555554CC444444.',
          '.44444444CC44444.',
          '4CC3CC3CCCC3CC3C4',
          '3CCC3CC3CC3CC3CC3',
          '43333333CC3333334',
          '44444444CC4444443',
          '44444444CC4444333',
          '.3444444CC443333.',
          '..3333333333333..',
        ],
      },
      {
        at: [15, 9],
        front: true,
        rows: ['.RRR..', 'RRWRR.', 'RRRRRG', 'RRRGGG', 'RGGGRR', 'GGRRRR', '.RRRRR', '..RRR.'],
      },
    ],
  },
  kupala: {
    legend: {
      a: ['grass', 3],
      A: ['grass', 4],
      R: ['crimson', 4],
      G: ['gold', 4],
      P: ['plaster', 6],
      f: ['gold', 5],
      b: ['gold', 2],
      W: ['water', 5],
      w: ['water', 4],
      '#': ['ink', 0],
    },
    layers: [
      { at: [3, 18], rows: ['WWWWW..WWWWGWW..WWW', '..wwwwww...wwwww...'] },
      {
        at: [2, 8],
        front: true,
        rows: [
          '......AAAaAAPP......',
          '...RRAAaAAaAPPAaA...',
          '.AARRa########aAAGG.',
          'AAaA############AGGa',
          'AGGa############aAaA',
          'aGGAaA########aAaRRa',
          '.aAaAPPAaAAGGAaAaRR.',
          '..aaAPPaAaaGGaAaAa..',
          '.....aaaaaaaaaaa....',
        ],
      },
      { at: [10, 4], front: true, rows: ['.G.', 'GfG', 'GfG', '.b.', 'PP.', 'PP.', 'PP.', 'PP.', 'PP.', 'PP.'] },
    ],
  },
  pokrova: {
    legend: {
      6: ['plaster', 6],
      5: ['plaster', 5],
      3: ['plaster', 3],
      g: ['gold', 3],
      G: ['gold', 4],
      R: ['crimson', 3],
      L: ['wood', 5],
      M: ['wood', 4],
      D: ['wood', 3],
    },
    layers: [
      {
        at: [2, 2],
        rows: [
          '.....6666666666.....',
          '..6666636666366666..',
          '.666366gggggg663666.',
          '6663gg........gg3665',
          '66636..........66365',
          '66636..........66365',
          '66R66..........66R65',
          '6RRR6..........6RRR5',
          '66R66..........66R65',
          '66636..........66365',
          'ggggg..........ggggg',
        ],
      },
      {
        at: [6, 8],
        rows: [
          '.....G.....',
          '....GGG....',
          '.....G.....',
          '.....M.....',
          '.....M.....',
          '....LMD....',
          '..LLMMMDD..',
          '.LLMMMMDDD.',
          'LLMMMMMDDDD',
          'LMMMMMDDDDD',
          '.LMMMDDDDD.',
          '..DDDDDDD..',
          '..LMDMDDD..',
          '..LMDMDDD..',
        ],
      },
    ],
  },
};

const SIDES = [
  [0, -1],
  [-1, 0],
  [1, 0],
  [0, 1],
] as const;

const emblem: SpriteGenerator = {
  atlas: 'holiday',
  // Frames `holiday-emblem.<id>/idle/00` (src/ui/holidayEmblems.ts reads that prefix).
  id: 'holiday-emblem',
  size: { w: EMBLEM_FRAME, h: EMBLEM_FRAME },
  frames: { idle: 1 },
  variants: HOLIDAY_EMBLEMS,
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, buffer }) {
    const id = HOLIDAY_EMBLEMS.find((x) => x === variant);
    if (!id) throw new Error(`holiday emblem: unknown variant ${String(variant)}`);
    const { legend, layers } = EMBLEMS[id];
    const all = new Plot();
    for (const { rows, at, front } of layers) {
      const thing = drawn(rows, legend, ...at);
      for (let y = 0; y < EMBLEM_FRAME; y++)
        for (let x = 0; x < EMBLEM_FRAME; x++) {
          const px = thing.get(x, y);
          if (px) all.set(x, y, px.ramp, px.shade);
          // The frame's last row is the margin: the star's pole goes out of the picture there.
          else if (
            y < EMBLEM_FRAME - 1 &&
            (front === true || !all.has(x, y)) &&
            SIDES.some(([dx, dy]) => thing.has(x + dx, y + dy))
          )
            all.set(x, y, 'ink', 0);
        }
    }
    for (const { x, y } of all.fragments()) {
      const px = all.get(x, y);
      if (px) buffer.set(x, y, px);
    }
  },
};

export default emblem;
