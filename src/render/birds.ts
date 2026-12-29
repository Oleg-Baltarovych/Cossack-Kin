// The bird of the slot (plan M6-15, SPEC §2.6): the stork, in winter the magpie. Core says when it flies (`storkAt`: a
// pure function of the seed and the time) and whether it is caught; here is only where it is drawn — pure functions of
// the flight's time and the view, so a frozen frame repeats. It crosses the view, not the world: wherever the camera
// is, it comes in by one edge as the flight starts and is out by the other as it ends, `BIRD.edgeS` within both: render's
// clock may differ from core's by less, so whom one sees core lets one catch. A caught one flies to a perch in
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

/** A drawn bird: its feet (world px), its frame, and the way it faces. The functions below write one into `out`. */
export interface BirdPose {
  readonly x: number;
  readonly y: number;
  readonly anim: 'fly' | 'landing';
  readonly frame: number;
  readonly facing: 1 | -1;
}

export type BirdPoseSlot = { -readonly [K in keyof BirdPose]: BirdPose[K] };
export const poseSlot = (): BirdPoseSlot => ({ x: 0, y: 0, anim: 'fly', frame: 0, facing: 1 });

function write(
  out: BirdPoseSlot,
  x: number,
  y: number,
  anim: BirdPose['anim'],
  frame: number,
  facing: 1 | -1,
): BirdPoseSlot {
  out.x = Math.round(x);
  out.y = Math.round(y);
  out.anim = anim;
  out.frame = frame;
  out.facing = facing;
  return out;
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

/** The beat of the wings at `s` seconds. */
function beat(kind: BirdKind, s: number): number {
  const b = BIRD.kinds[kind];
  const t = s % b.cycleS;
  return t < b.beatS ? (b.stroke[Math.floor(t * b.fps) % b.stroke.length] ?? b.hold) : b.hold;
}

/** The ride up and down at `s` seconds, px. */
function ride(kind: BirdKind, s: number): number {
  const b = BIRD.kinds[kind];
  return b.bob * Math.cos((2 * Math.PI * s) / b.bobS);
}

/** Whether the bird of a flight is in sight `s` seconds into it. */
export const inSight = (s: number): boolean => s >= BIRD.edgeS && s < STORK.flightSec - BIRD.edgeS;

/** The bird of `slot`, `s` seconds into its flight, over `sky`. */
export function crossing(
  kind: BirdKind,
  slot: number,
  s: number,
  sky: BirdSky,
  still: boolean,
  out: BirdPoseSlot = poseSlot(),
): BirdPose {
  const facing = hash32(slot, LANE_SALT) % 2 === 0 ? 1 : -1;
  const u = (s - BIRD.edgeS) / (STORK.flightSec - 2 * BIRD.edgeS);
  const span = sky.w + 2 * BIRD.half;
  const x = sky.x0 - BIRD.half + span * (facing === 1 ? u : 1 - u);
  const [low, high] = BIRD.lane;
  const lane = low + (high - low) * hashUnit(LANE_SALT, slot);
  const from = sky.top + BIRD.margin;
  const middle = from + Math.max(0, sky.horizon - BIRD.margin - from) * lane;
  const dy = still ? 0 : ride(kind, s);
  return write(out, x, middle + BIRD.body + dy, 'fly', still ? 1 : beat(kind, s), facing);
}

const homeTime = (kind: BirdKind, dx: number, dy: number): number =>
  Math.max(0.8, Math.hypot(dx, dy) / BIRD.kinds[kind].home);

const ease = (k: number): number => k * k * (3 - 2 * k);

/** How long a caught bird flies from `from` to `to`, s. */
export const homeS = (kind: BirdKind, from: Point, to: Point): number => homeTime(kind, to.x - from.x, to.y - from.y);

/** The caught bird `s` seconds after the catch at `from`, on its way to `spot`, on it or leaving it; null = gone. */
export function homing(
  kind: BirdKind,
  from: Point,
  spot: PerchSpot,
  s: number,
  still: boolean,
  out: BirdPoseSlot = poseSlot(),
): BirdPose | null {
  const last = BIRD.landFrames - 1;
  const dir = spot.x >= from.x ? 1 : -1;
  const facing = spot.facing ?? dir;
  if (still) return s < BIRD.perchS ? write(out, spot.x, spot.y, 'landing', last, facing) : null;
  const overX = spot.x - dir * BIRD.drop;
  const overY = spot.y - BIRD.drop;
  const flight = homeTime(kind, overX - from.x, overY - from.y);
  if (s < flight) {
    const k = ease(s / flight);
    // It leaves its lane and meets the perch without the ride.
    const calm = 4 * k * (1 - k);
    const y = from.y + (overY - from.y) * k + ride(kind, s) * calm;
    return write(out, from.x + (overX - from.x) * k, y, 'fly', beat(kind, s), dir);
  }
  const down = s - flight;
  const frame = Math.floor(down * BIRD.landFps);
  if (frame < last) {
    // Its feet touch on the third frame.
    const k = Math.min(1, frame / 2);
    // It turns to the perch's way as it brakes; folded and standing it no longer moves.
    const way = frame < BIRD.turnFrame ? dir : facing;
    return write(out, overX + (spot.x - overX) * k, overY + (spot.y - overY) * k, 'landing', frame, way);
  }
  const away = down - BIRD.perchS;
  if (away < 0) return write(out, spot.x, spot.y, 'landing', last, facing);
  if (away >= BIRD.leaveS) return null;
  const { home, beatS } = BIRD.kinds[kind];
  return write(out, spot.x + facing * home * away, spot.y - BIRD.climb * away, 'fly', beat(kind, away % beatS), facing);
}
