// The ground of the autumn sheet (index.ts), the apiary's meadow, the empty nest, the falling leaves.
import apiary from '../khortytsia/apiary/index.ts';
import ditchEnd from '../khortytsia/ditch-end/index.ts';
import groundHost from '../khortytsia/ground/index.ts';
import maidanEdge from '../khortytsia/maidan-edge/index.ts';
import roadMouth from '../khortytsia/road-mouth/index.ts';
import shore from '../khortytsia/shore/index.ts';
import storkNest from '../khortytsia/stork-nest/index.ts';
import valEnd from '../khortytsia/val-end/index.ts';
import { emptyNest } from '../khortytsia-winter/caps.ts';
import { drySward, remap, seasonal, seasonOf } from '../lib/recipes-season.ts';
import type { RampName, SpriteGenerator } from '../lib/types.ts';

const ATLAS = 'khortytsia-autumn';

/** The ground shade of the grass where it is not 2 (`GroundSpec.base`). */
export const SWARD_BASE: Readonly<Record<string, number>> = { meadow: 3, ditch: 3, val: 3, moat: 3, rampart: 3 };
/** Tiles with a sward of their own: the packed earth and the steppe's straw look the same all year. */
export const SWARD_TILES = (groundHost.variants ?? []).filter(
  (v) => !/^(steppe(-[bc])?|maidan(-[bc])?|earth(-[bc])?)$/.test(v),
);

const decal = (host: SpriteGenerator, base = 2): SpriteGenerator =>
  seasonal(host, ATLAS, ({ buffer, stem }) => {
    drySward(buffer, stem, base);
  });
export const ground: readonly SpriteGenerator[] = [
  seasonal(
    groundHost,
    ATLAS,
    ({ buffer, stem, params }) => {
      drySward(buffer, stem, SWARD_BASE[params.variant ?? '']);
    },
    { variants: SWARD_TILES },
  ),
  decal(valEnd, 3),
  decal(ditchEnd, 3),
  decal(maidanEdge),
  decal(roadMouth),
  decal(shore),
];

/** The bees' meadow in September: seed heads for the clover, a few late gold dots. */
export const apiaryAutumn = seasonal(apiary, ATLAS, ({ buffer }) => {
  remap(buffer, {
    grass: [
      ['grass', 0],
      ['grass', 1],
      ['grass', 2],
      ['grass', 3],
      ['thatch', 2],
      ['thatch', 3],
    ],
    crimson: [
      ['earth', 1],
      ['earth', 1],
      ['earth', 2],
      ['earth', 2],
      ['earth', 3],
    ],
  });
});

export const nest = seasonal(storkNest, ATLAS, ({ buffer }) => {
  emptyNest(buffer);
});

const LEAVES: Readonly<Record<string, readonly [RampName, number]>> = {
  a: ['thatch', 3],
  b: ['gold', 1],
  c: ['wood', 4],
};
/** A falling leaf: 2 px flat, then 2 px on edge as it turns over. */
export const leaf: SpriteGenerator = {
  atlas: ATLAS,
  id: `${seasonOf(ATLAS)}-leaf`,
  size: { w: 2, h: 2 },
  frames: { idle: 2 },
  variants: Object.keys(LEAVES),
  anchor: { x: 0, y: 0 },
  generate(_rng, { variant, frame, buffer }) {
    const [ramp, shade] = LEAVES[variant ?? 'a'] ?? ['thatch', 3];
    for (const [x, y] of [[0, 0], frame === 0 ? [1, 0] : [0, 1]] as const) buffer.set(x, y, { ramp, shade });
  },
};
