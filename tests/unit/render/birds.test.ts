// The bird of the slot (plan M6-15, SPEC §2.6): it crosses the view in exactly core's flight, a caught one lands on its
// perch and leaves, and both are pure functions of the time — a frozen frame repeats.
import { describe, expect, it } from 'vitest';
import { STORK } from '../../../src/content/meta.ts';
import { BIRD } from '../../../src/render/atmosphere/config.ts';
import { crossing, homeS, homing, type BirdKind, type BirdSky } from '../../../src/render/birds.ts';

const SKY: BirdSky = { x0: 640, w: 390, top: 100, horizon: 297 };
const KINDS: readonly BirdKind[] = ['stork', 'magpie'];
const SLOTS = Array.from({ length: 40 }, (_, i) => 2_967_193 + i);
const steps = (from: number, to: number, by: number): number[] =>
  Array.from({ length: Math.round((to - from) / by) + 1 }, (_, i) => from + i * by);

describe('the crossing (M6-15)', () => {
  it('out of sight `edgeS` within the flight’s both ends, in sight between: in by one edge, out by the other', () => {
    const ways = new Set<number>();
    for (const kind of KINDS)
      for (const slot of SLOTS) {
        const first = crossing(kind, slot, BIRD.edgeS, SKY, false);
        const last = crossing(kind, slot, STORK.flightSec - BIRD.edgeS, SKY, false);
        const [enter, leave] = first.facing === 1 ? [first.x, last.x] : [last.x, first.x];
        expect(enter).toBeLessThanOrEqual(SKY.x0 - BIRD.half);
        expect(leave).toBeGreaterThanOrEqual(SKY.x0 + SKY.w + BIRD.half);
        const mid = crossing(kind, slot, STORK.flightSec / 2, SKY, false);
        expect(Math.abs(mid.x - (SKY.x0 + SKY.w / 2))).toBeLessThanOrEqual(1);
        ways.add(first.facing);
      }
    expect([...ways].sort()).toEqual([-1, 1]);
  });

  it('it never turns back, and its body stays between the HUD and the horizon', () => {
    for (const kind of KINDS)
      for (const slot of SLOTS) {
        const flight = steps(0, STORK.flightSec, 0.25).map((s) => crossing(kind, slot, s, SKY, false));
        flight.slice(1).forEach((p, i) => {
          expect((p.x - (flight[i]?.x ?? 0)) * p.facing).toBeGreaterThanOrEqual(0);
        });
        for (const p of flight) {
          expect(p.y - 2 * BIRD.body).toBeGreaterThanOrEqual(SKY.top);
          expect(p.y).toBeLessThanOrEqual(SKY.horizon);
        }
      }
  });

  it('the same moment is the same frame; the slots differ', () => {
    expect(crossing('stork', 7, 3.21, SKY, false)).toEqual(crossing('stork', 7, 3.21, SKY, false));
    expect(new Set(SLOTS.map((s) => crossing('stork', s, 10, SKY, true).y)).size).toBeGreaterThan(5);
  });

  it('the stork glides with a beat now and then; the magpie beats most of the time', () => {
    const beating = (kind: BirdKind): number => {
      const frames = steps(0, 18, 0.05).map((s) => crossing(kind, 1, s, SKY, false).frame);
      return frames.filter((f) => f !== BIRD.kinds[kind].hold).length / frames.length;
    };
    expect(beating('stork')).toBeLessThan(0.3);
    expect(beating('magpie')).toBeGreaterThan(0.5);
  });

  it('«менше руху»: a level glide with still wings, over the same way and time', () => {
    for (const kind of KINDS) {
      const still = steps(0, STORK.flightSec, 0.25).map((s) => crossing(kind, 3, s, SKY, true));
      expect(new Set(still.map((p) => p.y)).size).toBe(1);
      expect(new Set(still.map((p) => p.frame)).size).toBe(1);
      expect(still.map((p) => p.x)).toEqual(
        steps(0, STORK.flightSec, 0.25).map((s) => crossing(kind, 3, s, SKY, false).x),
      );
    }
  });
});

describe('the caught bird (M6-15)', () => {
  const from = { x: 800, y: 200 };
  const spot = { x: 377, y: 330, facing: 1 } as const;
  const over = { x: spot.x + BIRD.drop, y: spot.y - BIRD.drop };

  it('it flies from where it was caught, plays its landing once and stands on the perch', () => {
    for (const kind of KINDS) {
      const start = homing(kind, from, spot, 0, false);
      expect(start).toMatchObject({ x: from.x, y: from.y, anim: 'fly', facing: -1 });
      const down = homeS(kind, from, over);
      const landing = steps(0, (BIRD.landFrames - 1) / BIRD.landFps, 1 / BIRD.landFps).map((s) =>
        homing(kind, from, spot, down + s + 0.001, false),
      );
      expect(landing.map((p) => p?.anim)).toEqual(landing.map(() => 'landing'));
      expect(landing.map((p) => p?.frame)).toEqual([0, 1, 2, 3, 4, 5]);
      expect(landing.at(-1)).toMatchObject({ x: spot.x, y: spot.y, facing: 1 });
    }
  });

  it('it turns to the perch’s way while it brakes, not on the last frame', () => {
    const down = homeS('stork', { x: 0, y: 200 }, { x: spot.x - BIRD.drop, y: over.y });
    // From the left, to a perch that faces left.
    const facing = [0, 1, 2, 3, 4, 5].map(
      (i) => homing('stork', { x: 0, y: 200 }, { ...spot, facing: -1 }, down + i / BIRD.landFps + 0.001, false)?.facing,
    );
    expect(facing[0]).toBe(1);
    expect(facing.slice(BIRD.turnFrame)).toEqual(facing.slice(BIRD.turnFrame).map(() => -1));
    expect(BIRD.turnFrame).toBeLessThan(BIRD.landFrames - 2);
  });

  it('it stands `perchS` s, then takes off, climbs away and is gone', () => {
    const down = homeS('stork', from, over);
    const at = (s: number) => homing('stork', from, spot, down + s, false);
    expect(at(BIRD.perchS - 0.1)).toMatchObject({ x: spot.x, y: spot.y, anim: 'landing' });
    const away = at(BIRD.perchS + 2);
    expect(away?.anim).toBe('fly');
    expect(away?.y).toBeLessThan(spot.y);
    expect(at(BIRD.perchS + BIRD.leaveS)).toBeNull();
  });

  it('«менше руху»: on its perch at once, and gone at once', () => {
    expect(homing('magpie', from, spot, 0, true)).toMatchObject({ x: spot.x, y: spot.y, frame: BIRD.landFrames - 1 });
    expect(homing('magpie', from, spot, BIRD.perchS, true)).toBeNull();
  });
});
