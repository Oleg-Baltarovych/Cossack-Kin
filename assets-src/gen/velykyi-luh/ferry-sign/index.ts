// Віхоть перевозу — the ferry inn's sign (plan M5-12, add-on of `ferry` at `ferrySign`; land 1's `broom-sign`, ART-BIBLE
// §6 «вивіска-віник»): a шинок was known by a bundle of straw on a pole; at the ferry a lantern hangs beside it, so the
// ferryman and late travellers find the crossing at night. A leaning pole (wood 4 lit, 2 shaded) with a crossbar; the
// straw bundle (thatch 5 → 2, two crimson ties) and the lantern (`lantern`, its panes `@emissive`) hang from the bar
// and swing in the wind: 4 frames (0, +1, 0, −1 px at the bottom, whole px), @ the wind's rate. 24×48, pivot at the
// pole's foot; a thin cast shadow.
import { castShadow, compose } from '../../lib/passes.ts';
import { Plot } from '../../lib/plot.ts';
import { lantern } from '../../lib/recipes-luh-yard.ts';
import type { SpriteGenerator } from '../../lib/types.ts';

const W = 24;
const H = 48;
const GROUND = 46;
const POLE_X = 4;
export const FERRY_SIGN_FRAMES = 4;
const SWING = [0, 1, 0, -1] as const;

const ferrySign: SpriteGenerator = {
  atlas: 'velykyi-luh',
  id: 'ferry-sign',
  size: { w: W, h: H },
  frames: { idle: FERRY_SIGN_FRAMES },
  layers: ['emissive', 'shadow'],
  anchor: { x: POLE_X / W, y: (GROUND + 1) / H },
  generate(_rng, { frame, buffer, layers, rampSize }) {
    const swing = SWING[frame] ?? 0;
    const p = new Plot();
    const glow = new Plot();
    for (let y = 2; y <= GROUND; y++) {
      p.set(POLE_X, y, 'wood', 4);
      p.set(POLE_X + 1, y, 'wood', 2);
    }
    for (let x = POLE_X + 2; x <= 20; x++) p.set(x, 5, 'wood', x === 20 ? 2 : 3);
    for (let k = 1; k <= 4; k++) p.set(POLE_X + 1 + k, 5 + k, 'wood', 2);
    // The bundle on its cord: the neck stays, the straw below it swings by whole px.
    const bx = 11;
    p.set(bx, 6, 'wood', 1);
    const rows = [3, 3, 3, 5, 5, 5, 5, 7, 7, 7, 9, 9];
    rows.forEach((w, r) => {
      const y = 7 + r;
      const off = r >= 6 ? swing : 0;
      const half = (w - 1) / 2;
      for (let c = -half; c <= half; c++) {
        const tie = r === 1 || r === 5;
        const strand = (c + r) % 2 === 0;
        const shade = c < -1 ? 5 : c > 1 ? 2 : strand ? 4 : 3;
        p.set(bx + c + off, y, tie ? 'crimson' : 'thatch', tie ? (c < 0 ? 4 : 3) : shade);
      }
    });
    for (const c of [-4, -2, 1, 3]) p.set(bx + c + swing, 19, 'thatch', c < 0 ? 4 : 2);
    // The lantern on a short chain at the bar's end.
    const lx = 17;
    p.set(lx + 2, 6, 'wood', 1);
    p.set(lx + 2 + (swing > 0 ? 1 : 0), 7, 'wood', 1);
    lantern(p, glow, lx + swing, 8);
    compose(buffer, [p.part(1, 1, glow)], rampSize, {
      light: false,
      occlusion: false,
      outline: { mode: 'outer', drop: 2 },
      selective: { lit: 'vanish' },
      ...(layers.emissive ? { emissive: layers.emissive } : {}),
    });
    if (layers.shadow) castShadow(layers.shadow, { x0: POLE_X, x1: POLE_X + 3, groundY: GROUND, reach: 8, depth: 3 });
  },
};

export default ferrySign;
