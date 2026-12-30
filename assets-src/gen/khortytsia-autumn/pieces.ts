// The ground of the autumn sheet (index.ts), the apiary's meadow, the empty nest, the falling leaves.
import { APIARY_FLOWERS_FROM, APIARY_NO_MALLOWS, apiaryMeadow } from '../khortytsia/apiary/index.ts';
import ditchEnd from '../khortytsia/ditch-end/index.ts';
import groundHost from '../khortytsia/ground/index.ts';
import maidanEdge from '../khortytsia/maidan-edge/index.ts';
import roadMouth from '../khortytsia/road-mouth/index.ts';
import shore from '../khortytsia/shore/index.ts';
import storkNest from '../khortytsia/stork-nest/index.ts';
import treasury from '../khortytsia/treasury/index.ts';
import valEnd from '../khortytsia/val-end/index.ts';
import {
  drySward,
  dryTurf,
  emptyNest,
  remap,
  seasonal,
  seasonOf,
  STEPPE_TILES,
  SWARD_BASE,
  swardTiles,
} from '../lib/recipes-season.ts';
import type { RampName, SpriteGenerator } from '../lib/types.ts';

const ATLAS = 'khortytsia-autumn';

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
    { variants: [...swardTiles(groundHost.variants ?? []), ...STEPPE_TILES] },
  ),
  decal(valEnd, 3),
  decal(ditchEnd, 3),
  decal(maidanEdge),
  decal(roadMouth),
  decal(shore),
];

/** The bees' meadow in September: seed heads for the clover, a few late gold dots, the mallows over. */
export const apiaryAutumn = seasonal(apiaryMeadow(APIARY_NO_MALLOWS), ATLAS, ({ buffer }) => {
  remap(buffer, {
    grass: [
      ['grass', 0],
      ['grass', 1],
      ['grass', 2],
      ['grass', 3],
      ['thatch', 2],
      ['thatch', 3],
    ],
  });
  for (let y = APIARY_FLOWERS_FROM; y < buffer.height; y++) {
    for (let x = 0; x < buffer.width; x++) {
      const px = buffer.get(x, y);
      if (px.ramp === 'crimson') buffer.set(x, y, { ...px, ramp: 'earth', shade: px.shade >= 4 ? 3 : 2 });
    }
  }
});

/** The dugout treasury's turf. */
export const treasuryAutumn = seasonal(treasury, ATLAS, ({ buffer, stem }) => {
  dryTurf(buffer, stem);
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
