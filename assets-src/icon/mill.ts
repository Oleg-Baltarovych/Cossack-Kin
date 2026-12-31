// The app's icon (owner 2026-12-30): the windmill before a full moon, in the master palette. One picture of 72×72 px =
// the 108 dp of an Android adaptive icon (1.5 dp a px): a launcher shows the middle 48×48 through its own mask, so
// what must be seen stands within 22 px of the centre and the sky and the grass run to the edges.
import { createIndexBuffer, quantize, type RampName } from '../gen/lib/buffer.ts';
import type { Palette } from '../gen/lib/palette.ts';

export const ICON_PX = 72;
/** The part a launcher's mask can show. */
export const ICON_VISIBLE_PX = 48;

type Tone = readonly [RampName, number];
/** A grid of tones; `null` = nothing drawn. */
type Layer = (Tone | null)[];

const C = ICON_PX / 2;
const HUB_Y = 34;
const MOON_R = 20;
const SAIL = { turn: Math.PI / 5, length: 20, width: 7.5, spar: 1.15, from: 5, batten: 12.5 } as const;

const layer = (): Layer => Array.from({ length: ICON_PX * ICON_PX }, () => null);

/** Paints every px whose centre `tone` answers for. */
function paint(on: Layer, tone: (x: number, y: number) => Tone | null): void {
  for (let i = 0; i < on.length; i++) {
    const t = tone((i % ICON_PX) + 0.5, Math.floor(i / ICON_PX) + 0.5);
    if (t !== null) on[i] = t;
  }
}

/** A trapezoid: half its width runs from `top` to `foot` between `y0` and `y1`; `t` = −1 (left edge) … 1. */
const tower =
  (y0: number, y1: number, top: number, foot: number, tone: (t: number) => Tone) =>
  (x: number, y: number): Tone | null => {
    if (y < y0 || y > y1) return null;
    const half = top + ((foot - top) * (y - y0)) / (y1 - y0);
    const t = (x - C) / half;
    return Math.abs(t) <= 1 ? tone(t) : null;
  };

/** A 1-px ink outline round what the layer holds. */
function outline(on: Layer): void {
  const drawn = on.map((t) => t !== null);
  const at = (x: number, y: number): boolean =>
    x >= 0 && y >= 0 && x < ICON_PX && y < ICON_PX && drawn[y * ICON_PX + x] === true;
  paint(on, (cx, cy) => {
    const x = Math.floor(cx);
    const y = Math.floor(cy);
    return !at(x, y) && (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) ? ['ink', 1] : null;
  });
}

/** The mill alone: the tower with its lit door, the four sails (turned on by `spin`, radians), the hub. */
function mill(spin = 0): Layer {
  const house = layer();
  paint(
    house,
    tower(35, 56, 5.5, 10, (t) => ['wood', t < -0.35 ? 4 : t > 0.4 ? 1 : 2]),
  );
  paint(
    house,
    tower(24, 36, 0, 9, (t) => ['crimson', t < 0 ? 3 : 2]),
  );
  paint(house, (x, y) => (Math.abs(x - C) < 3 && y > 48 && y < 56 ? ['gold', y < 49 ? 5 : 4] : null));
  outline(house);

  const sails = layer();
  for (let k = 0; k < 4; k++) {
    const turn = SAIL.turn + spin + (k * Math.PI) / 2;
    paint(sails, (x, y) => {
      const along = (x - C) * Math.cos(turn) + (y - HUB_Y) * Math.sin(turn);
      const across = (y - HUB_Y) * Math.cos(turn) - (x - C) * Math.sin(turn);
      if (along <= 0 || along >= SAIL.length) return null;
      if (Math.abs(across) < SAIL.spar) return ['wood', 2];
      if (along <= SAIL.from || across <= 0 || across >= SAIL.width) return null;
      if (Math.abs(along - SAIL.batten) < 0.55) return ['thatch', 4];
      return ['plaster', across > SAIL.width - 1.6 ? 5 : 6];
    });
  }
  outline(sails);

  const hub = layer();
  paint(hub, (x, y) => (Math.hypot(x - C, y - HUB_Y) <= 3.2 ? ['gold', x - C + (y - HUB_Y) < 0 ? 5 : 3] : null));
  outline(hub);

  const all = layer();
  for (const part of [house, sails, hub]) paint(all, (x, y) => part[index(x, y)] ?? null);
  return all;
}

const index = (x: number, y: number): number => Math.floor(y) * ICON_PX + Math.floor(x);

const STARS: readonly (readonly [number, number])[] = [
  [15, 24],
  [57, 20],
  [59, 40],
  [14, 42],
  [24, 15],
  [49, 14],
];

/** The whole picture, opaque to its edges; `spin` turns the sails (the loading screen's frames). */
export function drawIcon(palette: Palette, spin = 0): ReturnType<typeof quantize> {
  const all = layer();
  paint(all, (_, y) => ['cloth', 0.3 + (2.1 * y) / ICON_PX]);
  for (const [x, y] of STARS) all[y * ICON_PX + x] = ['plaster', 6];
  paint(all, (x, y) => {
    const r = Math.hypot(x - C, y - HUB_Y) / MOON_R;
    return r > 1 ? null : ['gold', r < 0.86 ? 5 : 4];
  });
  paint(all, (x, y) => {
    const top = 51 + ((x - C) / C) ** 2 * 4;
    return y < top ? null : ['grass', y < top + 3 ? 4 : 3 - (y - top) / 12];
  });
  const front = mill(spin);
  paint(all, (x, y) => front[index(x, y)] ?? null);
  return picture(all, palette);
}

/** The mill as one white shape, for Android's themed icons (13+): the launcher colours it. */
export function drawMonochrome(palette: Palette): ReturnType<typeof quantize> {
  const all = layer();
  // The ink lines and the door stay open, so the sails read apart from the tower.
  const front = mill();
  paint(all, (x, y) => {
    const t = front[index(x, y)] ?? null;
    return t === null || t[0] === 'ink' || (t[0] === 'gold' && y > 45) ? null : ['plaster', 6];
  });
  return picture(all, palette);
}

function picture(from: Layer, palette: Palette): ReturnType<typeof quantize> {
  const buffer = createIndexBuffer(ICON_PX, ICON_PX, palette);
  from.forEach((t, i) => {
    if (t !== null) buffer.set(i % ICON_PX, Math.floor(i / ICON_PX), { ramp: t[0], shade: t[1] });
  });
  return quantize(buffer, palette);
}
