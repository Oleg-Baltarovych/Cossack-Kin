// Вишня — a cherry tree by the khata (plan M6-14, brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md §3): a short
// trunk that forks low, a round loose crown with the sky and the limbs showing through it. It stands on the same spots
// all year: green in summer (this atlas, which holds nothing else, so no other atlas is packed anew), in blossom in
// spring, crimson and brown in autumn, bare under snow in winter (the `<land>-<season>` sheets, `cherryTree`). Five sway
// frames (SWAY_SHIFTS): the trunk stands still, the crown leans. 40×44, pivot at the base; cast shadow.
import type { RampName } from '../../lib/buffer.ts';
import { rand2, seedOf } from '../../lib/noise.ts';
import { castShadow, compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { lean, SWAY_SHIFTS, swayed } from '../../lib/recipes-plants.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 40;
const H = 44;
export const CHERRY_GROUND = 42;
const CX = 20;
/** Rows above it are crown (they sway). */
const CROWN_FOOT = 30;

type Tone = readonly [RampName, number];
type Puff = readonly [x: number, y: number, r: number];

/** The crown: clusters at the ends of the limbs, 31 px wide, with bays between them. */
const PUFFS: readonly Puff[] = [
  [9, 20, 5],
  [13, 12, 6],
  [22, 8, 6],
  [30, 14, 6],
  [32, 22, 4],
  [20, 19, 6],
  [26, 24, 4],
  [13, 25, 4],
];
/** The crown covers the limbs down to this row. */
const PUFFS_FOOT = 24;
/** Limbs from the fork to the clusters. */
const LIMBS: readonly (readonly [x: number, y: number])[] = [
  [10, 20],
  [13, 11],
  [22, 7],
  [30, 14],
  [32, 21],
];
const FORK: { readonly x: number; readonly y: number } = { x: CX, y: 31 };

export interface CherryLook {
  /** Shade of a leaf (or a blossom), from the underside to the lit side. */
  readonly steps: readonly [Tone, Tone, Tone, Tone];
  /** The crown's sunlit edge. */
  readonly rim: Tone;
  /** Single px strewn over the crown. */
  readonly speck: { readonly tone: Tone; readonly share: number };
  /** What shows in the gaps between the clumps, and how many clumps in a hundred are one. */
  readonly gap: { readonly tone: Tone; readonly share: number };
  /** Shade of the trunk's lit left edge (wood; 3 when absent). */
  readonly bark?: number;
}

export const CHERRY_LOOKS = {
  /** Dark and glossy, between the oak and the willow; its lit side a step over the sward (grass 2) or it melts into it. */
  summer: {
    steps: [
      ['foliage', 1],
      ['foliage', 2],
      ['grass', 3],
      ['grass', 4],
    ],
    rim: ['grass', 5],
    speck: { tone: ['grass', 5], share: 0.05 },
    gap: { tone: ['foliage', 1], share: 0.1 },
  },
  /** Warm white with pink in it, young leaves in the gaps: neither a cloud nor a snowy tree. */
  spring: {
    steps: [
      ['plaster', 3],
      ['plaster', 3],
      ['plaster', 4],
      ['plaster', 5],
    ],
    // Not plaster 6, and a lighter trunk: at night the crown would float over the ground without them.
    rim: ['plaster', 5],
    bark: 4,
    speck: { tone: ['skin', 4], share: 0.14 },
    gap: { tone: ['grass', 4], share: 0.34 },
  },
  autumn: {
    steps: [
      ['crimson', 1],
      ['crimson', 2],
      ['crimson', 2],
      ['wood', 3],
    ],
    rim: ['wood', 4],
    speck: { tone: ['crimson', 3], share: 0.05 },
    gap: { tone: ['wood', 3], share: 0.3 },
  },
} as const satisfies Record<string, CherryLook>;

/** The short trunk, leaning a little to the right as it rises, with its flare; wood 1–2, lit on the left. */
export function cherryTrunk(plot: Plot, bark = 3): void {
  for (let y = FORK.y; y <= CHERRY_GROUND; y++) {
    const up = CHERRY_GROUND - y;
    const x0 = CX - (up === 0 ? 4 : up < 3 ? 3 : up < 7 ? 2 : 1);
    const w = up === 0 ? 7 : up < 3 ? 5 : up < 7 ? 4 : 3;
    for (let c = 0; c < w; c++) {
      // Cherry bark is ringed: a dark band every fourth row.
      const ring = y % 4 === 1 && c > 0 && c < w - 1;
      plot.set(x0 + c, y, 'wood', c === 0 ? bark : ring || c === w - 1 ? 1 : 2);
    }
  }
}

/** Limbs out of the fork: 2 px thick at the root, 1 px where they reach the crown. */
function limbs(plot: Plot): void {
  for (const [x1, y1] of LIMBS) {
    const n = Math.max(Math.abs(x1 - FORK.x), FORK.y - y1);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      // They rise first and spread after.
      const x = Math.round(FORK.x + (x1 - FORK.x) * t * (0.55 + 0.45 * t));
      const y = Math.round(FORK.y + (y1 - FORK.y) * t);
      plot.set(x, y, 'wood', x1 < CX ? 2 : 1);
      if (t < 0.5) plot.set(x + 1, y, 'wood', 1);
    }
  }
}

function leaves(plot: Plot, look: CherryLook): void {
  const s = seedOf('cherry:crown');
  const inside = (x: number, y: number): boolean => PUFFS.some(([cx, cy, r]) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r);
  for (const [cx, cy, r] of PUFFS) {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d > r * r) continue;
        // A ragged edge: every third clump of the outline is missing.
        const edge = !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1);
        if (edge && rand2(x >> 1, y >> 1, s) < 0.34) continue;
        const clump = rand2(x >> 1, y >> 1, s + 1);
        if (!edge && clump < look.gap.share) {
          // Half of the gaps are open: the limb behind them shows.
          if (clump < look.gap.share / 2) plot.px.delete(y * 4096 + x);
          else plot.set(x, y, ...look.gap.tone);
          continue;
        }
        const light = (-(x - cx) * 0.6 - (y - cy) * 0.8) / r + (rand2(x >> 1, y >> 1, s + 2) - 0.5) * 0.6;
        const step = light > 0.45 ? 3 : light > -0.1 ? 2 : light > -0.6 ? 1 : 0;
        const rim = light > 0.3 && !inside(x - 1, y - 1);
        const speck = rand2(x, y, s + 3) < look.speck.share;
        plot.set(x, y, ...(rim ? look.rim : speck ? look.speck.tone : look.steps[step]));
      }
    }
  }
}

/** Above the fork the tree leans: the top by the whole shift, the lower crown by half of it. */
export const cherrySway = (shift: number, _x: number, y: number): number =>
  y >= CROWN_FOOT ? 0 : lean(shift, y < 14 ? 1 : 0.5);

/** The cherry in `look`; the seasons' sheets draw theirs with it. */
export const cherryTree = (look: CherryLook): SpriteGenerator => ({
  atlas: 'orchard',
  id: 'cherry',
  size: { w: W, h: H },
  frames: { idle: SWAY_SHIFTS.length },
  layers: ['shadow'],
  anchor: { x: CX / W, y: (CHERRY_GROUND + 1) / H },
  generate(_rng, { frame, buffer, layers, rampSize }) {
    const shift = SWAY_SHIFTS[frame] ?? 0;
    const wood = new Plot();
    limbs(wood);
    cherryTrunk(wood, look.bark);
    if (look.bark !== undefined) {
      // One px more on the root's flare, and the lit edge goes on up the fork, to where the crown hides it.
      wood.set(CX - 5, CHERRY_GROUND, 'wood', look.bark);
      for (let y = FORK.y - 1; y > PUFFS_FOOT; y--) {
        const left = Array.from({ length: CX }, (_, x) => x).find((x) => wood.px.has(y * 4096 + x));
        if (left !== undefined) wood.set(left, y, 'wood', look.bark);
      }
    }
    const crown = new Plot();
    leaves(crown, look);
    const p = swayed(wood, shift, cherrySway);
    swayed(crown, shift, cherrySway, p);
    compose(buffer, [p.part(1, 1)], rampSize, {
      light: false,
      occlusion: false,
      outline: { mode: 'outer', drop: 2 },
      selective: { lit: 'vanish' },
    });
    if (layers.shadow) castShadow(layers.shadow, { x0: 19, x1: 33, groundY: CHERRY_GROUND, reach: 6, depth: 4 });
  },
});

export default cherryTree(CHERRY_LOOKS.summer);
