// Falling leaves (plan M6-14, SPEC §6.3 «восени — листя в повітрі»): leaves let go inside the crowns of the oaks and
// willows, float down on the wind and lie on the ground a moment. Pure functions of atmosphere time and the wind
// strength (seeded hashes, no Math.random), whole px, so `?freeze=<s>` frames repeat. render/layers/Fx.ts draws them.
import { STEPPE_BAND, type Prop } from '../../content/villages/khortytsia.layout.ts';
import { LEAVES, QUALITY_TIERS } from '../atmosphere/config.ts';
import type { WeatherMix } from '../atmosphere/weather.ts';
import type { Quality } from '../settings.ts';

/** A crown leaves fall from: its box in ground space (y rows below the horizon) and the ground row under it. */
export interface Crown {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly ground: number;
}

export interface Leaf {
  readonly x: number;
  readonly y: number;
  /** Index into `LEAVES.colours`. */
  readonly colour: number;
  /** 0 flat, 1 on edge: it turns over as it falls; on the ground it lies flat. */
  readonly frame: 0 | 1;
}

/**
 * The crowns of `props`: every tree in `LEAVES.crowns` down to the meadow steppe. The oaks on it are mostly under the
 * sheet, and would thin out the leaves where they are seen.
 */
export function leafCrowns(props: readonly Prop[]): Crown[] {
  const crowns: Readonly<Partial<Record<Prop['sprite'], (typeof LEAVES.crowns)[keyof typeof LEAVES.crowns]>>> =
    LEAVES.crowns;
  return props.flatMap((p) => {
    const c = crowns[p.sprite];
    if (!c || p.ground >= STEPPE_BAND.top) return [];
    return [{ x0: p.x - c.half, x1: p.x + c.half, y0: p.ground - c.top, y1: p.ground - c.foot, ground: p.ground }];
  });
}

/** Integer hash → 0..1. */
function hash(a: number, b: number): number {
  let h = Math.imul(a + 1, 374761393) + Math.imul(b + 1, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How many leaves are in the air of the whole world: none in the rain or a snowfall (they lie wet). */
export const leafCount = (tier: Quality, mix: WeatherMix): number =>
  Math.round(QUALITY_TIERS[tier].leaves * Math.max(0, 1 - mix.rain - mix.snow));

/** Which of its lives leaf `i` is in at `seconds`. */
export const leafLife = (i: number, seconds: number): number => Math.floor(seconds / LEAVES.life + hash(i, 1));

/**
 * The wind each leaf fell in. The game's wind steps (land 1), and a leaf's place is the wind times its time in the air:
 * a leaf keeps the wind of its first moment, the next one takes the new. While the clock stands (`?freeze`) all have the
 * wind of now, so a frozen frame does not depend on when the wind came.
 */
export function createLeafWinds(): (i: number, seconds: number, wind: number) => number {
  const held: { life: number; seconds: number; wind: number }[] = [];
  return (i, seconds, wind) => {
    const life = leafLife(i, seconds);
    const last = held[i];
    if (last?.life === life && last.seconds !== seconds) {
      last.seconds = seconds;
      return last.wind;
    }
    held[i] = { life, seconds, wind };
    return wind;
  };
}

/**
 * Leaf `i` at `seconds`, or null between two lives (it has lain on the ground and gone). Leaves are dealt to the crowns
 * in turn; each life starts elsewhere in the crown.
 */
export function leafAt(crowns: readonly Crown[], i: number, seconds: number, wind: number): Leaf | null {
  const crown = crowns[i % crowns.length];
  if (!crown) return null;
  const cycle = seconds / LEAVES.life + hash(i, 1);
  const gen = Math.floor(cycle);
  const age = (cycle - gen) * LEAVES.life;
  const born = {
    x: crown.x0 + hash(i * 31 + gen, 2) * (crown.x1 - crown.x0),
    y: crown.y0 + hash(i * 31 + gen, 3) * (crown.y1 - crown.y0),
  };
  const down = (crown.ground - born.y) / LEAVES.fall;
  if (age > down + LEAVES.rest) return null;
  const air = Math.min(age, down);
  const swing = air * ((2 * Math.PI) / LEAVES.swayPeriod) + hash(i, 4) * 2 * Math.PI;
  return {
    x: Math.round(born.x + LEAVES.sway * Math.sin(swing) + LEAVES.drift * wind * air),
    y: Math.round(born.y + LEAVES.fall * air),
    colour: Math.floor(hash(i, 5) * LEAVES.colours.length),
    frame: age < down && Math.cos(swing) < 0 ? 1 : 0,
  };
}
