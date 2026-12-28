// Хортиця восени (plan M6-14, brief docs/art/reviews/2026-12-27-m6-14-seasons-brief.md §2): the autumn sheet of land 1,
// a lazy atlas like `khortytsia-winter` (its header): `autumn-<summer frame>`, same size and anchor; what has no autumn
// frame keeps its summer look. Russet oaks and yellowing willows with their leaves on the ground, dry tufts, the field
// reaped to the stubble with stooks on it, the garden's cabbages and pumpkins between dry beans, sunflowers bowed by
// the camera, the stork's nest empty. `autumn-leaf` are the falling leaves (render/fx/leaves.ts). Reused by land 2.
import { apiaryAutumn, ground, leaf, nest, treasuryAutumn } from './pieces.ts';
import { field, garden } from './plots.ts';
import { cherry, oak, plant, willow } from './trees.ts';
import type { SpriteGenerator } from '../lib/types.ts';

const generators: SpriteGenerator[] = [
  ...ground,
  oak,
  willow,
  cherry,
  field,
  garden,
  apiaryAutumn,
  treasuryAutumn,
  plant,
  nest,
  leaf,
];

export default generators;
