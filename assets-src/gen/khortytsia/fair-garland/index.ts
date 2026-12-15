// Ярмаркові прапорці — the fair day's garland (plan M8-14, SPEC §4.3 «Ярмарковий день», §6.5 «прапорці на ярмарку»):
// two thin posts behind the stalls and a sagging cord between their tops with small triangular flags in crimson, gold
// and white linen (§16: no state symbols — plain cloth). Shown only while the fair day runs (render), in both lands (this
// atlas is land 2's shared one too). The flags' tips flutter 1 px in turn: 4 frames at the wind's rate. Variants by
// span and post height: `short`/`long` over land 1's tall stalls, `low-short`/`low-long` over land 2's low fish stalls.
// Ramps: wood, crimson, gold, plaster (prop budget ≤ 4). Pivot at the base centre, between the posts; no shadow.
import { compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import type { RampName, SpriteGenerator } from '../../lib/types.ts';

/** Span between the posts (px, outer edges) and post height by variant. */
export const GARLAND_SIZES = {
  short: { w: 44, h: 44 },
  long: { w: 76, h: 44 },
  'low-short': { w: 44, h: 34 },
  'low-long': { w: 76, h: 34 },
} as const satisfies Readonly<Record<string, { readonly w: number; readonly h: number }>>;
type Variant = keyof typeof GARLAND_SIZES;
const VARIANTS = Object.keys(GARLAND_SIZES) as Variant[];

const W = GARLAND_SIZES.long.w;
const H = GARLAND_SIZES.short.h + 2;
const GROUND = H - 2;
const CX = W / 2;
export const GARLAND_FRAMES = 4;
/** Flags every `step` px along the cord, `sag` rows at the middle. */
const STEP = 6;
const SAG = 5;
/** A flag's tip shift by (flag + frame) mod 4: one column each way, in turn along the cord. */
const FLUTTER = [0, 1, 0, -1] as const;
const FLAGS: readonly { readonly ramp: RampName; readonly body: number; readonly top: number }[] = [
  { ramp: 'crimson', body: 3, top: 4 },
  { ramp: 'gold', body: 3, top: 4 },
  // Bleached linen, the рушник's cloth (`plaster` 5/6): green flags vanished against the grass (art-director M8-14).
  { ramp: 'plaster', body: 5, top: 6 },
];

const garland: SpriteGenerator = {
  atlas: 'khortytsia',
  id: 'fair-garland',
  size: { w: W, h: H },
  frames: { idle: GARLAND_FRAMES },
  variants: VARIANTS,
  anchor: { x: CX / W, y: (GROUND + 1) / H },
  generate(_rng, { variant, frame, buffer, rampSize }) {
    const size = GARLAND_SIZES[(variant ?? 'short') as Variant];
    const plot = new Plot();
    const x0 = CX - size.w / 2;
    const x1 = x0 + size.w - 1;
    const top = GROUND - size.h + 1;
    // The posts: lit on the left (light from the top-left), a darker foot.
    for (const x of [x0, x1]) {
      for (let y = top; y <= GROUND; y++) plot.set(x, y, 'wood', y > GROUND - 3 ? 1 : x === x0 ? 3 : 2);
      plot.set(x, top, 'wood', 4);
    }
    // The cord: a parabola from post top to post top (+ − × ÷ only), dark wood.
    const span = x1 - x0;
    const cordAt = (x: number): number => top + 1 + Math.round((SAG * 4 * (x - x0) * (x1 - x)) / (span * span));
    for (let x = x0 + 1; x < x1; x++) plot.set(x, cordAt(x), 'wood', 1);
    // The flags hang from the cord: 3 px at the cord row below, 2, then the tip (which flutters).
    let n = 0;
    for (let x = x0 + 4; x <= x1 - 4; x += STEP) {
      const look = FLAGS[n % FLAGS.length] ?? FLAGS[0];
      if (!look) continue;
      const y = cordAt(x) + 1;
      const tip = FLUTTER[(n + frame) % FLUTTER.length] ?? 0;
      for (let dx = -1; dx <= 1; dx++) plot.set(x + dx, y, look.ramp, look.top);
      plot.set(x - 1 + (tip > 0 ? 1 : 0), y + 1, look.ramp, look.body);
      plot.set(x + (tip > 0 ? 1 : 0), y + 1, look.ramp, look.body);
      plot.set(x + tip, y + 2, look.ramp, look.body - 1);
      n += 1;
    }
    compose(buffer, [plot.part(1, 1)], rampSize, { light: false, occlusion: false });
  },
};

export default garland;
