// M7-05: a live voice's note gain (sopilka, drone) — AC 4 «no clicks» on the AudioParam recorder: the note starts
// from silence, every change is a ramp of at least MIX.minRampMs, and it ends at 0 before its nodes stop.
import { describe, expect, it } from 'vitest';
import { MIX } from '../../../src/audio/config.ts';
import { applyEnvelope, noteEnvelope } from '../../../src/audio/dsp/envelope.ts';
import { FakeContext, FakeParam } from './fake-context.ts';

const MIN = MIX.minRampMs / 1000;

function recorded(when: number, dur: number, level: number, attackMs: number, releaseMs: number) {
  const ctx = new FakeContext();
  const p = new FakeParam('env', ctx, 0);
  ctx.sounding = true;
  const env = noteEnvelope({ when, dur, level, attackMs, releaseMs });
  applyEnvelope(p, env.points);
  return { p, env };
}

describe('noteEnvelope', () => {
  it('rises from silence, holds the level for the note, falls to 0 after it', () => {
    const { p, env } = recorded(2, 1, 0.6, 40, 90);
    expect(p.jumps).toEqual([]);
    expect(p.valueAt(2)).toBe(0);
    expect(p.valueAt(2.5)).toBeCloseTo(0.6, 9);
    expect(p.valueAt(3)).toBeCloseTo(0.6, 9);
    expect(p.valueAt(3.045)).toBeCloseTo(0.3, 9);
    expect(env.end).toBeCloseTo(3.09, 9);
    expect(p.valueAt(env.end)).toBe(0);
  });

  it('never ramps faster than MIX.minRampMs, whatever the tone asks', () => {
    const { p } = recorded(0, 0.5, 1, 1, 0);
    expect(p.jumps).toEqual([]);
    for (const r of p.ramps) expect(r.t1 - r.t0).toBeGreaterThanOrEqual(MIN - 1e-12);
  });

  it('a note shorter than its attack still reaches its level before it falls (no cut ramp)', () => {
    const { p, env } = recorded(1, 0.01, 0.5, 40, 50);
    expect(p.jumps).toEqual([]);
    expect(p.valueAt(1.04)).toBeCloseTo(0.5, 9);
    expect(env.end).toBeCloseTo(1.09, 9);
    expect(p.valueAt(env.end)).toBe(0);
  });
});
