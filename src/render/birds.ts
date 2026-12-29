// The bird of the slot (plan M6-15, SPEC §2.6): the stork, in winter the magpie. Core says when it flies (`storkAt`: a
// pure function of the seed and the time) and whether it is caught; here is only where it is drawn — pure functions of
// the flight's time and the view, so a frozen frame repeats. It crosses the view, not the world: wherever the camera
// is, it comes in by one edge as the flight starts and is out by the other as it ends. A caught one flies to a perch in
// the world, lands, stands a while and flies off. «Менше руху»: a straight level glide, no beats; once caught it simply
// stands on its perch.
import { STORK } from '../content/meta.ts';
import { hash32, hashUnit } from '../core/rng.ts';
import { BIRD } from './atmosphere/config.ts';

export type BirdKind = keyof typeof BIRD.kinds;

/** What the camera shows of the world: its left edge and width, the first row under the HUD, the horizon's row. */
export interface BirdSky {
  readonly x0: number;
  readonly w: number;
  readonly top: number;
  readonly horizon: number;
}

/** A drawn bird: its feet (world px), its frame, and the way it faces. */
export interface BirdPose {
  readonly x: number;
  readonly y: number;
  readonly anim: 'fly' | 'landing';
  readonly frame: number;
  readonly facing: 1 | -1;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** Where a caught bird stands, and the way it faces there (absent: as it came). */
export interface PerchSpot extends Point {
  readonly facing?: 1 | -1 | undefined;
}

const LANE_SALT = 0x5b1d;

/** The beat of the wings and the ride up and down at `s` seconds. */
function ride(kind: BirdKind, s: number, still: boolean): { frame: number; dy: number } {
  const b = BIRD.kinds[kind];
  if (still) return { frame: 1, dy: 0 };
  const t = s % b.cycleS;
  const frame = t < b.beatS ? (b.stroke[Math.floor(t * b.fps) % b.stroke.length] ?? b.hold) : b.hold;
  return { frame, dy: b.bob * Math.cos((2 * Math.PI * s) / b.bobS) };
}

/** The bird of `slot`, `s` seconds into its flight, over `sky`. */
export function crossing(kind: BirdKind, slot: number, s: number, sky: BirdSky, still: boolean): BirdPose {
  const facing = hash32(slot, LANE_SALT) % 2 === 0 ? 1 : -1;
  const u = s / STORK.flightSec;
  const span = sky.w + 2 * BIRD.half;
  const x = sky.x0 - BIRD.half + span * (facing === 1 ? u : 1 - u);
  const [low, high] = BIRD.lane;
  const lane = low + (high - low) * hashUnit(LANE_SALT, slot);
  const from = sky.top + BIRD.margin;
  const middle = from + Math.max(0, sky.horizon - BIRD.margin - from) * lane;
  const { frame, dy } = ride(kind, s, still);
  return { x: Math.round(x), y: Math.round(middle + BIRD.body + dy), anim: 'fly', frame, facing };
}

const ease = (k: number): number => k * k * (3 - 2 * k);

/** How long a caught bird flies from `from` to `to`, s. */
export const homeS = (kind: BirdKind, from: Point, to: Point): number =>
  Math.max(0.8, Math.hypot(to.x - from.x, to.y - from.y) / BIRD.kinds[kind].home);

/** The caught bird `s` seconds after the catch at `from`, on its way to `spot`, on it or leaving it; null = gone. */
export function homing(kind: BirdKind, from: Point, spot: PerchSpot, s: number, still: boolean): BirdPose | null {
  const last = BIRD.landFrames - 1;
  const dir = spot.x >= from.x ? 1 : -1;
  const facing = spot.facing ?? dir;
  const standing: BirdPose = { x: spot.x, y: spot.y, anim: 'landing', frame: last, facing };
  if (still) return s < BIRD.perchS ? standing : null;
  const over = { x: spot.x - dir * BIRD.drop, y: spot.y - BIRD.drop };
  const flight = homeS(kind, from, over);
  if (s < flight) {
    const k = ease(s / flight);
    const { frame, dy } = ride(kind, s, false);
    // It leaves its lane and meets the perch without the ride.
    const calm = 4 * k * (1 - k);
    return {
      x: Math.round(from.x + (over.x - from.x) * k),
      y: Math.round(from.y + (over.y - from.y) * k + dy * calm),
      anim: 'fly',
      frame,
      facing: dir,
    };
  }
  const down = s - flight;
  const frame = Math.floor(down * BIRD.landFps);
  if (frame < last) {
    // Its feet touch on the third frame.
    const k = Math.min(1, frame / 2);
    return {
      x: Math.round(over.x + (spot.x - over.x) * k),
      y: Math.round(over.y + (spot.y - over.y) * k),
      anim: 'landing',
      frame,
      facing,
    };
  }
  const away = down - BIRD.perchS;
  if (away < 0) return standing;
  if (away >= BIRD.leaveS) return null;
  const { frame: beat } = ride(kind, away % BIRD.kinds[kind].beatS, false);
  return {
    x: Math.round(spot.x + facing * BIRD.kinds[kind].home * away),
    y: Math.round(spot.y - BIRD.climb * away),
    anim: 'fly',
    frame: beat,
    facing,
  };
}
