// Хортиця взимку (plan M6-14, brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md): the winter sheet of land 1, a
// lazy atlas the game loads only while the season is winter. Every frame is `winter-<summer frame>`, same size and
// anchor; what has no winter frame keeps its summer look (sails, flags, gilt, the yard's bare earth). Three kinds:
// - capped hosts (`CAPS`): the summer frame with snow on what faces the sky (`snowCap`), its table for what the cap
//   cannot see by itself (board roofs, domes, chimneys);
// - the ground: tiles and edge decals under thin steppe snow, the moat and the ditch frozen (`snowGround`,
//   `freezeWater`), the ice shelf on the Dnipro (`winter-ice`);
// - what a cap is not enough for: bare oak and willow, the field in stubble, the garden dug over, the apiary without
//   its flowers, the nest without its stork, dry grass and reeds by the camera.
// The parts: caps.ts, ground.ts (and the ice), plots.ts (and trees, plants).
import { winterChumak } from '../people/chumak/index.ts';
import { peasant } from '../people/selianyn/index.ts';
import smoke from '../khortytsia/smoke/index.ts';
import { remap, seasonal } from '../lib/recipes-season.ts';
import type { SpriteGenerator } from '../lib/types.ts';
import { cappedHosts } from './caps.ts';
import { groundPieces } from './ground.ts';
import { plotsAndPlants } from './plots.ts';

const generators: SpriteGenerator[] = [
  // Men in straw hats wear sheepskin ones; everyone else is dressed for it already.
  ...[peasant(true), winterChumak].map((host) => seasonal(host, 'khortytsia-winter', () => undefined)),
  // Against snow the old puffs' stone 3 reads as soot: none is darker than stone 4.
  seasonal(smoke, 'khortytsia-winter', ({ buffer }) => {
    remap(buffer, { stone: [...Array.from({ length: 5 }, () => ['stone', 4] as const), ['stone', 5]] });
  }),
  ...groundPieces,
  ...plotsAndPlants,
  ...cappedHosts,
];

export default generators;
