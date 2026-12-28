// Пшеничне поле, tiers I–VI (plan M2-06, ART-BIBLE §6): ploughed land that grows with the tier, wider and deeper
// (more furrows = more receding rows of ears = taller) — I three furrows of sprouts, II green wheat with poppies and
// cornflowers, III ripe wheat, IV–V the right part reaped (stubble beside a shaded cut face), VI the widest, gold
// glints on the ears and «борода» (the last tuft left uncut, tied with a ribbon) in the stubble. Add-ons (scarecrow,
// stooks, cart) are separate sprites placed by the layout.
import { castShadow } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { boroda, composeOutlined, stook, wheatField, type Crop } from '../../lib/recipes-farm.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 112;
const H = 44;
/** Front soil row; the pivot is the bottom edge of this row. */
export const FIELD_GROUND = 38;
export const FIELD_PIVOT_X = 56;

export interface FieldTier {
  readonly w: number;
  readonly depth: number;
  readonly crop: Crop;
  readonly height: number;
  readonly mown?: number;
  readonly flowers?: boolean;
  readonly gold?: boolean;
  /** «Борода»: its offset from the field's left end, on the stubble. */
  readonly boroda?: number;
  /** Stooks on the stubble (autumn): offset from the pivot, rows behind the front row, rows tall. */
  readonly stooks?: readonly (readonly [dx: number, back: number, h: number])[];
}

export const FIELD_TIERS: Readonly<Record<string, FieldTier>> = {
  t1: { w: 48, depth: 10, crop: 'sprout', height: 0 },
  t2: { w: 64, depth: 10, crop: 'green', height: 5, flowers: true },
  t3: { w: 80, depth: 13, crop: 'ripe', height: 6, flowers: true },
  t4: { w: 88, depth: 13, crop: 'ripe', height: 7, mown: 0.3, flowers: true },
  t5: { w: 96, depth: 16, crop: 'ripe', height: 7, mown: 0.4, flowers: true },
  t6: { w: 104, depth: 16, crop: 'ripe', height: 8, mown: 0.4, flowers: true, gold: true, boroda: 71 },
};

/** The field with its plots as `tiers` has them: the summer's, or a season's (its sheet). */
export const fieldPlot = (tiers: Readonly<Record<string, FieldTier>>): SpriteGenerator => ({
  atlas: 'khortytsia',
  id: 'field',
  size: { w: W, h: H },
  frames: { idle: 1 },
  variants: Object.keys(tiers),
  layers: ['shadow'],
  anchor: { x: FIELD_PIVOT_X / W, y: (FIELD_GROUND + 1) / H },
  generate(_rng, { variant, buffer, layers, rampSize }) {
    const tier = tiers[variant ?? 't1'] ?? { w: 48, depth: 10, crop: 'sprout', height: 0 };
    const x = FIELD_PIVOT_X - tier.w / 2;
    const plot = new Plot();
    const { standX1 } = wheatField(plot, { seed: `field.${variant ?? 't1'}`, x, ground: FIELD_GROUND, ...tier });
    if (tier.boroda !== undefined) boroda(plot, x + tier.boroda, FIELD_GROUND - 2);
    for (const [dx, back, h] of tier.stooks ?? []) stook(plot, FIELD_PIVOT_X + dx, FIELD_GROUND - back, h);
    composeOutlined(buffer, [plot.part(1, 1)], rampSize);
    const shadow = layers.shadow;
    if (!shadow) return;
    const crop = standX1 > x;
    // The standing crop throws a low shadow onto the stubble / grass to its right; a sprouting patch only a contact line.
    castShadow(shadow, {
      x0: crop ? Math.round((x + standX1) / 2) : x,
      x1: crop ? standX1 : x + tier.w,
      groundY: FIELD_GROUND,
      reach: crop ? 6 : 0,
      depth: crop ? 3 : 1,
    });
    for (const [dx, back] of tier.stooks ?? []) {
      const at = FIELD_PIVOT_X + dx;
      castShadow(shadow, { x0: at, x1: at + 4, groundY: FIELD_GROUND - back, reach: 4, depth: 2 });
    }
  },
});

export default fieldPlot(FIELD_TIERS);
