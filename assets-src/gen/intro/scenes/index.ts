// The intro's three pictures (plan M9-05, SPEC §10): the kin leaves its old yard at dawn, crosses under the Dnipro's
// rapids by day, and lights its first fire on the shore of Khortytsia at the golden hour. One standalone sheet, a scene
// under a scene (src/ui/intro.ts); the window shows each centred and may cut up to 22 px off either side.
import { INTRO } from '../../../../src/ui/intro.ts';
import campfire from '../../khortytsia/campfire/index.ts';
import cart from '../../khortytsia/cart/index.ts';
import ground from '../../khortytsia/ground/index.ts';
import khata from '../../khortytsia/khata/index.ts';
import kovyla from '../../khortytsia/kovyla/index.ts';
import logpile from '../../khortytsia/logpile/index.ts';
import oak from '../../khortytsia/oak/index.ts';
import plant from '../../khortytsia/plant/index.ts';
import scaffold from '../../khortytsia/scaffold/index.ts';
import tyn from '../../khortytsia/tyn/index.ts';
import willow from '../../khortytsia/willow/index.ts';
import { rand2, valueNoise } from '../../lib/noise.ts';
import { canvasOn, ditherStep, type Canvas, type Tone } from '../../lib/picture.ts';
import type { SpriteGenerator } from '../../lib/types.ts';
import divchyna from '../../people/divchyna/index.ts';
import kobzar from '../../people/kobzar/index.ts';
import kozak from '../../people/kozak/index.ts';
import selianka from '../../people/selianka/index.ts';
import selianyn from '../../people/selianyn/index.ts';
import skrynia from '../../people/skrynia/index.ts';
import viz from '../../people/viz/index.ts';
import cloud from '../../sky/cloud/index.ts';

const W = INTRO.w;
const H = INTRO.h;

/** Rows `from`..`to` as one run of colours, top to bottom. */
function sky(c: Canvas, to: number, tones: readonly Tone[]): void {
  for (let y = 0; y < to; y++) {
    for (let x = 0; x < W; x++) c.put(x, y, tones[ditherStep(y / (to - 1), tones.length, x, y)] ?? ['sky', 7]);
  }
}

/** The sun's disc with a dithered glow round it, over the sky only. */
function sun(c: Canvas, cx: number, cy: number, r: number, below: number): void {
  for (let y = cy - 3 * r; y < below; y++) {
    for (let x = cx - 3 * r; x <= cx + 3 * r; x++) {
      const d = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
      if (d <= r) c.put(x, y, ['gold', 5]);
      else if (d <= 3 * r && ditherStep(1 - (d - r) / (2 * r), 2, x, y) === 1) c.put(x, y, ['sky', 7]);
    }
  }
}

/** A line of far land standing on row `base`, up to `height` px tall. */
function hills(c: Canvas, base: number, height: number, cell: number, seed: number, crest: Tone, body: Tone): void {
  for (let x = 0; x < W; x++) {
    const top = base - 1 - Math.round(height * valueNoise(x, 0, cell, 1, seed));
    for (let y = top; y < base; y++) c.put(x, y, y === top ? crest : body);
  }
}

/** Ground tiles from row `top` down, a variant list per row. */
function land(c: Canvas, top: number, rows: readonly (readonly string[])[]): void {
  rows.forEach((variants, r) => {
    for (let i = 0; i * ground.size.w < W; i++)
      c.part({
        gen: ground,
        variant: variants[i % variants.length] ?? 'steppe',
        x: i * ground.size.w,
        y: top + r * 32,
      });
  });
}

/** The river between two rows: broken waves in `tones` (dark → light), calmer far away. */
function river(c: Canvas, top: number, bottom: number, tones: readonly [Tone, Tone, Tone], seed: number): void {
  for (let y = top; y < bottom; y++) {
    const near = (y - top) / (bottom - top);
    for (let x = 0; x < W; x++) {
      const v = valueNoise(x, y * 3, 6 + 14 * near, 4, seed);
      c.put(x, y, v > 0.74 ? tones[2] : v > 0.36 ? tones[1] : tones[0]);
    }
  }
}

/** A boulder of the rapids: lit from the top left, white water broken round its foot. */
function boulder(c: Canvas, cx: number, foot: number, w: number, h: number, seed: number): void {
  for (let y = 0; y < h; y++) {
    const t = (y + 1) / h;
    const half = Math.round((w / 2) * Math.sqrt(t) + 1.5 * valueNoise(y, 0, 3, 1, seed));
    for (let x = -half; x <= half; x++) {
      const lit = (x + half) / (2 * half + 1) + 0.5 * t + 0.25 * rand2(cx + x, foot + y, seed);
      c.put(cx + x, foot - h + y, ['stone', lit < 0.45 ? 5 : lit < 0.8 ? 4 : lit < 1.15 ? 3 : 2]);
    }
  }
  for (let x = -w; x <= w + 5; x++) {
    const d = Math.abs(x - 2) / (w + 3);
    for (let y = -1; y <= 2; y++)
      if (rand2(cx + x, foot + y, seed + 1) > d + 0.12 * Math.abs(y)) c.put(cx + x, foot + y, ['water', y < 1 ? 7 : 6]);
  }
}

/** A broad river boat (a plank-sided dugout), `w` px long, its waterline on row `y`; the bow to the right. */
function hull(c: Canvas, cx: number, y: number, w: number): void {
  const half = w / 2;
  for (let row = -8; row <= 1; row++) {
    for (let x = -half; x <= half; x++) {
      const t = Math.abs(x) / half;
      const gunwale = -6 - Math.round(4 * Math.max(0, t - 0.6) * 2);
      const reach = half - Math.max(0, row + 5) * 1.6;
      if (row < gunwale || Math.abs(x) > reach) continue;
      const shade = row === gunwale ? 5 : row >= 0 ? 0 : (row + 12) % 3 === 0 ? 1 : x < 0 ? 3 : 2;
      c.put(cx + x, y + row, ['wood', shade]);
    }
  }
  for (let x = -half - 4; x <= half + 6; x++) {
    if (rand2(cx + x, y, 71) > 0.35) c.put(cx + x, y + 2, ['water', 6]);
    if (rand2(cx + x, y, 72) > 0.7) c.put(cx + x, y + 3, ['water', 7]);
  }
}

/** A long steering oar from the hands down into the water. */
function oar(c: Canvas, x: number, y: number, dx: number, length: number): void {
  for (let i = 0; i < length; i++) {
    const px = x + Math.round((dx * i) / length);
    c.put(px, y + i, ['wood', 5]);
    if (i > length - 5) c.put(px + 1, y + i, ['wood', 3]);
  }
}

function leaving(c: Canvas): void {
  const horizon = 66;
  sky(c, horizon, [
    ['water', 3],
    ['water', 4],
    ['water', 5],
    ['water', 6],
    ['sky', 7],
    ['sky', 6],
  ]);
  sun(c, 96, horizon - 6, 7, horizon);
  c.part({ gen: cloud, variant: 'c4', x: 232, y: 30 });
  hills(c, horizon, 9, 40, 11, ['water', 5], ['water', 4]);
  hills(c, horizon, 6, 34, 12, ['foliage', 3], ['foliage', 2]);
  land(c, horizon, [
    ['steppe-edge', 'steppe-edge-b', 'steppe-edge-c'],
    ['steppe', 'steppe-b', 'steppe-c'],
    ['steppe-b', 'steppe-c', 'steppe'],
  ]);
  // The road out of the yard: worn earth between ragged edges, two ruts.
  for (let x = 0; x < W; x++) {
    const top = 113 + Math.round(3 * valueNoise(x, 0, 30, 1, 21));
    const bottom = 133 + Math.round(3 * valueNoise(x, 0, 26, 1, 22));
    for (let y = top; y <= bottom; y++) {
      const rut = y - top === 6 || bottom - y === 5;
      const edge = y === top || y === bottom;
      const v = valueNoise(x, y, 24, 2, 23);
      if (edge && rand2(x, y, 24) > 0.5) continue;
      c.put(x, y, ['earth', edge ? 2 : rut ? 3 : v > 0.82 ? 5 : 4]);
    }
  }
  c.part({ gen: willow, x: 22, y: 98 });
  c.part({ gen: khata, variant: 't1', x: 66, y: 104 });
  c.part({ gen: tyn, x: 116, y: 108 });
  // The old man stays by the gate; the kin walks after the wagon.
  c.part({ gen: selianyn, variant: 'd', x: 98, y: 114, anim: 'cheer', frame: 1 });
  c.part({ gen: selianka, variant: 'b', x: 144, y: 126, anim: 'walk', frame: 1 });
  c.part({ gen: divchyna, variant: 'a', x: 162, y: 130, anim: 'walk', frame: 4 });
  c.part({ gen: viz, variant: 'full', x: 208, y: 129, anim: 'walk', frame: 1 });
  c.part({ gen: selianyn, variant: 'a', x: 254, y: 131, anim: 'walk', frame: 2 });
  c.part({ gen: kovyla, variant: 'a', x: 40, y: 146 });
  c.part({ gen: kovyla, variant: 'b', x: 278, y: 148 });
  c.part({ gen: kovyla, variant: 'b', x: 186, y: 149 });
}

function rapids(c: Canvas): void {
  const horizon = 50;
  sky(c, horizon, [
    ['water', 4],
    ['water', 5],
    ['water', 6],
    ['water', 7],
  ]);
  c.part({ gen: cloud, variant: 'c1', x: 84, y: 34 });
  c.part({ gen: cloud, variant: 'c3', x: 236, y: 26 });
  hills(c, horizon + 2, 12, 44, 31, ['water', 5], ['water', 4]);
  river(
    c,
    horizon + 2,
    H,
    [
      ['water', 3],
      ['water', 4],
      ['water', 5],
    ],
    33,
  );
  // The high granite bank on the far side, grass on its brow.
  for (let x = 0; x < W; x++) {
    const rise = x < 150 ? 1 - x / 190 : 0.22 + (x - 150) / 420;
    const top = horizon + 6 - Math.round(rise * 16 + 5 * valueNoise(x, 0, 12, 1, 41));
    const foot = horizon + 9 + Math.round(2 * valueNoise(x, 0, 18, 1, 42));
    for (let y = top; y < foot; y++) {
      const crack = valueNoise(x, y, 5, 9, 43);
      const grassy = y - top < 2 + Math.round(2 * valueNoise(x, 0, 6, 1, 44));
      if (grassy) c.put(x, y, ['grass', y === top ? 5 : 3]);
      else c.put(x, y, ['stone', crack > 0.72 ? 5 : crack > 0.34 ? 4 : 3]);
    }
    if (rand2(x, 0, 45) > 0.4) c.put(x, foot, ['water', 7]);
  }
  boulder(c, 40, 76, 24, 13, 51);
  boulder(c, 82, 71, 12, 7, 52);
  boulder(c, 128, 74, 18, 10, 53);
  boulder(c, 196, 72, 14, 8, 54);
  boulder(c, 246, 78, 26, 14, 55);
  boulder(c, 284, 72, 12, 7, 56);
  // The second boat, behind and smaller in the crowd.
  c.part({ gen: selianka, variant: 'c', x: 82, y: 100, rows: 18 });
  c.part({ gen: selianyn, variant: 'c', x: 100, y: 99, rows: 20 });
  oar(c, 108, 88, 10, 22);
  hull(c, 92, 101, 62);
  c.part({ gen: selianka, variant: 'b', x: 176, y: 121, rows: 18 });
  c.part({ gen: skrynia, x: 194, y: 115 });
  c.part({ gen: divchyna, variant: 'a', x: 212, y: 121, rows: 18 });
  c.part({ gen: kozak, variant: 'a', x: 232, y: 120, rows: 20 });
  oar(c, 240, 108, 12, 26);
  hull(c, 204, 122, 86);
  boulder(c, 128, 134, 20, 10, 57);
  c.part({ gen: plant, variant: 'reeds', x: 24, y: 164 });
  c.part({ gen: plant, variant: 'reeds', x: 290, y: 168 });
}

function shore(c: Canvas): void {
  const horizon = 58;
  const bank = 80;
  sky(c, horizon, [
    ['sky', 3],
    ['sky', 4],
    ['sky', 5],
    ['sky', 6],
    ['sky', 7],
  ]);
  sun(c, 92, horizon - 11, 8, horizon);
  hills(c, horizon, 8, 36, 61, ['sky', 3], ['sky', 2]);
  river(
    c,
    horizon,
    bank + 3,
    [
      ['sky', 4],
      ['sky', 5],
      ['sky', 6],
    ],
    63,
  );
  // The sun's path on the water.
  for (let y = horizon; y < bank + 3; y++) {
    const half = 5 + Math.round((y - horizon) * 0.5);
    for (let x = 92 - half; x <= 92 + half; x++) if (rand2(x >> 1, y, 64) > 0.45) c.put(x, y, ['sky', 7]);
  }
  hull(c, 176, 78, 50);
  land(c, bank, [
    ['steppe-edge-b', 'steppe-edge', 'steppe-edge-c'],
    ['steppe-c', 'steppe', 'steppe-b'],
    ['steppe', 'steppe-b', 'steppe-c'],
  ]);
  // The low sun over the brow of the bank.
  for (let y = bank; y < bank + 26; y++) {
    for (let x = 0; x < W; x++) if (ditherStep(1 - (y - bank) / 26, 2, x, y) === 1) c.shift(x, y, 1);
  }
  c.part({ gen: oak, x: 268, y: 112 });
  c.part({ gen: scaffold, variant: 'l', x: 214, y: 116, frame: 1 });
  c.part({ gen: logpile, x: 176, y: 120 });
  c.part({ gen: selianyn, variant: 'a', x: 190, y: 126, anim: 'work-build', frame: 1 });
  c.part({ gen: cart, x: 48, y: 112 });
  c.part({ gen: selianka, variant: 'b', x: 98, y: 137, anim: 'sit' });
  c.part({ gen: divchyna, variant: 'a', x: 74, y: 124, anim: 'walk', frame: 2 });
  // The fire warms the grass round it.
  for (let y = 122; y < 144; y++) {
    for (let x = 96; x < 160; x++) {
      const d = Math.sqrt(((x - 128) * (x - 128)) / 9 + (y - 133) * (y - 133)) / 10;
      if (ditherStep(1.3 - d, 2, x, y) === 1) c.shift(x, y, d < 0.6 ? 2 : 1);
    }
  }
  c.part({ gen: campfire, x: 128, y: 136, lit: true });
  c.part({ gen: kobzar, variant: 'a', x: 156, y: 138, anim: 'play', flip: true });
  c.part({ gen: kovyla, variant: 'a', x: 30, y: 147 });
  c.part({ gen: kovyla, variant: 'b', x: 250, y: 148 });
}

const SCENES = [leaving, rapids, shore];

const intro: SpriteGenerator = {
  atlas: 'intro',
  id: 'intro',
  size: { w: W, h: SCENES.length * INTRO.pitch },
  frames: { idle: 1 },
  standalone: true,
  anchor: { x: 0, y: 0 },
  generate(_rng, { buffer, rampSize }) {
    SCENES.forEach((draw, i) => {
      draw(canvasOn(buffer, rampSize, { ox: 0, oy: i * INTRO.pitch, w: W, h: H }));
    });
  },
};

export default intro;
