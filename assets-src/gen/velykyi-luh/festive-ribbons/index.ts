// Стрічки на човнах (plan M8-13, cosmetic `velykyi-luh.boatyard` of «Рибальське свято»): knots of crimson, gold and
// white ribbons tied to the stem and the stern post of the boat on the trestles, and from V to the mast under its
// pennant, streaming downwind (4 frames, `fps: 'wind'`). Anchor = the knot; `boatyardRibbons(tier)` lists where each
// knot is tied from the boatyard's pivot (content `BOATYARD_RIBBONS`, tested).
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { ribbons, RIBBONS_KNOT, RIBBONS_SIZE } from '../../lib/recipes-festive.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import { BOATYARD_GROUND, BOATYARD_TIERS } from '../boatyard/index.ts';

/**
 * Each knot from the boatyard's pivot on tier `t1`…`t6`: `[dx, lift]` — the stem's and the stern's top px
 * (`boatHull`: 3 rows over the sheer, a px in from the end), then the mast under its pennant (V–VI).
 */
export function boatyardRibbons(variant: string): readonly (readonly [number, number])[] {
  const t = BOATYARD_TIERS[variant] ?? BOATYARD_TIERS.t1;
  if (!t) return [];
  const g = BOATYARD_GROUND;
  const [hx, hl, hh] = t.hull;
  const keel = g - 6;
  const tip = keel - hh + 1 - 4 - 3;
  const knots: (readonly [number, number])[] = [
    [hx + 1, tip],
    [hx + hl - 2, tip],
  ];
  if (t.mast === true && t.canopy) knots.push([t.canopy[1] + 7, g - 36]);
  return knots.map(([dx, y]) => [dx, g + 1 - y] as const);
}

const festiveRibbons: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'festive-ribbons',
  size: RIBBONS_SIZE,
  frames: { idle: 4 },
  anchor: { x: RIBBONS_KNOT.x / RIBBONS_SIZE.w, y: RIBBONS_KNOT.y / RIBBONS_SIZE.h },
  generate(_rng, { frame, buffer, rampSize }) {
    const p = new Plot();
    ribbons(p, frame);
    compose(buffer, [p.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default festiveRibbons;
