import { describe, expect, it } from 'vitest';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { FIRE_LIGHTS, TORCH_LIGHT } from '../../../src/render/atmosphere/config.ts';
import {
  lightAt,
  lightLevel,
  propLights,
  torchLight,
  type LitSpot,
  type NightLight,
} from '../../../src/render/atmosphere/nightLights.ts';

const fire: NightLight = { x: 100, ground: 40, rx: 20, ry: 8, spill: false, alpha: 0.6, fire: true, seed: 3 };
const spill: NightLight = { x: 300, ground: 30, rx: 10, ry: 14, spill: true, alpha: 0.6, fire: false, seed: 4 };
const lit = (light: NightLight, level: number): LitSpot => ({ ...light, level });
const isStep = (v: number): boolean => Math.abs(v * 8 - Math.round(v * 8)) < 1e-9;

describe('lightAt (M4-15a): one undithered light level at an agent’s feet', () => {
  it('is the light’s own level in the core of a pool and 0 on and past its rim', () => {
    const spots = [lit(fire, 0.5)];
    expect(lightAt(spots, 100, 40)).toBe(0.5);
    expect(lightAt(spots, 100 + 20, 40)).toBe(0);
    expect(lightAt(spots, 100, 40 + 8)).toBe(0);
    expect(lightAt(spots, 100 + 30, 40)).toBe(0);
    expect(lightAt([], 100, 40)).toBe(0);
  });

  it('falls off from the core to the rim in whole 1/8 steps, without dither (neighbours on one ring agree)', () => {
    const spots = [lit(fire, 0.625)];
    let last = Infinity;
    for (let x = 100; x <= 121; x++) {
      const v = lightAt(spots, x, 40);
      expect(isStep(v)).toBe(true);
      expect(v).toBeLessThanOrEqual(last);
      last = v;
    }
    // A Bayer threshold would differ between these two mirrored px; the 0.5 threshold does not.
    expect(lightAt(spots, 85, 40)).toBe(lightAt(spots, 115, 40));
    expect(lightAt(spots, 100, 36)).toBe(lightAt(spots, 100, 44));
    // Between the core and the rim there is a step lower than the core.
    const mid = lightAt(spots, 112, 40);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(0.625);
  });

  it('takes the brightest light where two overlap', () => {
    const near = { ...fire, x: 110, seed: 5 };
    const a = lightAt([lit(fire, 0.5)], 106, 40);
    const b = lightAt([lit(near, 0.375)], 106, 40);
    expect(lightAt([lit(fire, 0.5), lit(near, 0.375)], 106, 40)).toBe(Math.max(a, b));
    expect(lightAt([lit(near, 0.375), lit(fire, 0.5)], 106, 40)).toBe(Math.max(a, b));
  });

  it('a window spill lights only in front of the wall: full at its foot, nothing behind it', () => {
    const spots = [lit(spill, 0.5)];
    expect(lightAt(spots, 300, 30)).toBe(0.5);
    expect(lightAt(spots, 300, 29)).toBe(0);
    expect(lightAt(spots, 300, 30 + 14)).toBe(0);
    expect(lightAt(spots, 300, 37)).toBeGreaterThan(0);
    expect(lightAt(spots, 300, 37)).toBeLessThan(0.5);
  });
});

describe('lightLevel (M4-15a): a light’s strength this frame', () => {
  it('is alpha × pool level × flicker in 1/8 steps, and repeats for the same (frozen) time', () => {
    for (let i = 0; i < 100; i++) {
      const s = i / 13;
      const v = lightLevel(fire, s, 1);
      expect(isStep(v)).toBe(true);
      expect(v).toBeLessThanOrEqual(fire.alpha + 1 / 16); // rounded to the nearest 1/8
      expect(v).toBeGreaterThan(0);
      expect(lightLevel(fire, s, 1)).toBe(v);
      expect(lightLevel(fire, s, 0)).toBe(0);
    }
  });

  it('a fire flickers more than a window', () => {
    const levels = (light: NightLight): Set<number> =>
      new Set(Array.from({ length: 200 }, (_, i) => lightLevel(light, i / 8, 1)));
    expect(levels(fire).size).toBeGreaterThan(1);
    expect(levels(fire).size).toBeGreaterThanOrEqual(levels({ ...spill, alpha: fire.alpha }).size);
  });
});

describe('scene lights (M4-15a): fires, windows, torches, the beacon', () => {
  const maskWidth = (): number | null => null;
  const lights = propLights(KHORTYTSIA_WORLD, maskWidth);

  it('every campfire of the land is a fire light at its look, centred on the flames', () => {
    const fires = KHORTYTSIA_WORLD.props.filter((p) => p.sprite === 'campfire');
    expect(fires.length).toBeGreaterThan(0);
    for (const prop of fires) {
      const found = lights.find((l) => l.prop === prop);
      expect(found?.light).toMatchObject({
        x: prop.x,
        ground: prop.ground + FIRE_LIGHTS.campfire.below,
        rx: FIRE_LIGHTS.campfire.rx,
        fire: true,
        spill: false,
      });
    }
  });

  it('the watchtower beacon is a light high on the tower, off the sprite’s axis', () => {
    const tower = lights.find((l) => l.prop.sprite === 'watchtower.t3');
    expect(tower).toBeDefined();
    if (!tower) return;
    expect(tower.light.x).toBe(tower.prop.x + (FIRE_LIGHTS['watchtower.t3'].dx ?? 0));
    expect(tower.light.ground).toBeLessThan(tower.prop.ground - 50);
  });

  it('a prop with a night mask throws a window spill; without one, nothing', () => {
    const withMask = propLights(KHORTYTSIA_WORLD, (sprite) => (sprite === 'khata.t1' ? 20 : null));
    const khata = withMask.find((l) => l.prop.sprite === 'khata.t1');
    expect(khata?.light.spill).toBe(true);
    expect(lights.some((l) => l.prop.sprite === 'khata.t1')).toBe(false);
  });

  it('flicker seeds count props from their zone’s first one', () => {
    const seeds = lights.map((l) => l.light.seed);
    expect(Math.min(...seeds)).toBeGreaterThanOrEqual(0);
  });

  it('a guard’s torch lights round his feet toward the torch hand, mirrored with him', () => {
    const right = torchLight({ id: 7, x: 500, ground: 12, facing: 1 });
    const left = torchLight({ id: 7, x: 500, ground: 12, facing: -1 });
    expect(right).toMatchObject({ x: 500 + (TORCH_LIGHT.dx ?? 0), ground: 12 + TORCH_LIGHT.below, fire: true });
    expect(left.x).toBe(500 - (TORCH_LIGHT.dx ?? 0));
    expect(right.seed).toBe(TORCH_LIGHT.seedBase + 7);
  });
});

describe('the Кобзар by the Sich fire (M4-15a, art-director): warm, not on the pool’s rim', () => {
  it('his night seat is in the fire pool’s middle ring, as lit as the kozaks round the fire', () => {
    const kobzar = KHORTYTSIA_WORLD.agents.find((s) => s.routine === 'hero' && s.hero === 'kobzar');
    if (kobzar?.routine !== 'hero') throw new Error('no Кобзар on the scene');
    const node = KHORTYTSIA_WORLD.paths.nodes.find((n) => n.id === kobzar.night.at);
    if (!node) throw new Error(`no node ${kobzar.night.at}`);
    const fires = propLights(KHORTYTSIA_WORLD, () => null)
      .filter((l) => l.prop.sprite === 'campfire')
      .map((l) => ({ ...l.light, level: 1 }));
    // At full light (level 1) the middle ring is ½; the rim ⅛.
    expect(lightAt(fires, node.x + kobzar.night.dx, node.ground)).toBeGreaterThanOrEqual(0.5);
  });
});
