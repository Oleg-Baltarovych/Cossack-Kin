import { describe, expect, it } from 'vitest';
import { KHORTYTSIA_WORLD } from '../../../src/content/villages/khortytsia.layout.ts';
import { FIRE_LIGHTS, TORCH_LIGHT } from '../../../src/render/atmosphere/config.ts';
import {
  lightAt,
  lightLevel,
  paintPool,
  paintSpill,
  POOL_ALPHA,
  propLights,
  SPILL_ALPHA,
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

describe('lightAt against the painted pools (M4-15a): the same rings, only without the dither', () => {
  /** Ring index of an alpha in `table` (the nearest entry: lightAt rounds to 1/8). */
  const ring = (table: readonly number[], a: number): number => {
    let best = 0;
    table.forEach((t, i) => {
      if (Math.abs(t - a) < Math.abs((table[best] ?? 0) - a)) best = i;
    });
    return best;
  };
  const cases = [
    { name: 'a fire pool', table: POOL_ALPHA, spill: false, img: paintPool(46, 20, 0xffffff), rx: 46, ry: 20 },
    { name: 'a window spill', table: SPILL_ALPHA, spill: true, img: paintSpill(20, 14, 0xffffff), rx: 20, ry: 14 },
  ];
  for (const c of cases)
    it(`${c.name}: every px within one ring of the painted one, no bias, the wall-foot row included`, () => {
      const light: LitSpot = {
        x: c.rx,
        ground: c.spill ? 0 : c.ry,
        rx: c.rx,
        ry: c.ry,
        spill: c.spill,
        alpha: 1,
        fire: true,
        seed: 0,
        level: 1,
      };
      let sum = 0;
      let n = 0;
      let equal = 0;
      for (let y = 0; y < c.img.h; y++)
        for (let x = 0; x < c.img.w; x++) {
          const painted = ring(c.table, (c.img.pixels[(y * c.img.w + x) * 4 + 3] ?? 0) / 255);
          const at = ring(c.table, lightAt([light], x, y));
          expect(Math.abs(painted - at), `${String(x)},${String(y)}`).toBeLessThanOrEqual(1);
          sum += at - painted;
          n += 1;
          if (at === painted) equal += 1;
        }
      // The dither straddles the 0.5 threshold: as many px a ring up as down, and most px on the same ring.
      expect(Math.abs(sum / n)).toBeLessThan(0.05);
      expect(equal / n).toBeGreaterThan(0.5);
      // The wall-foot row of a spill (its brightest) is lit on its middle column.
      if (c.spill) expect(lightAt([light], c.rx, 0)).toBe(1);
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

describe('the heroes by the Sich fire (M4-15a, art-director): in its light, not on the rim', () => {
  const fires = propLights(KHORTYTSIA_WORLD, () => null)
    .filter((l) => l.prop.sprite === 'campfire')
    .map((l) => ({ ...l.light, level: 1 }));
  const seat = (hero: 'kobzar' | 'kharakternyk') => {
    const spawn = KHORTYTSIA_WORLD.agents.find((s) => s.routine === 'hero' && s.hero === hero);
    if (spawn?.routine !== 'hero') throw new Error(`no ${hero} on the scene`);
    const node = KHORTYTSIA_WORLD.paths.nodes.find((n) => n.id === spawn.night.at);
    if (!node) throw new Error(`no node ${spawn.night.at}`);
    return { x: node.x + spawn.night.dx, ground: node.ground, facing: spawn.night.facing };
  };
  // At full light (level 1) the middle ring is POOL_ALPHA[2]; the rim POOL_ALPHA[1].
  for (const hero of ['kobzar', 'kharakternyk'] as const)
    it(`the ${hero}'s night seat is in the fire pool's middle ring and he faces the fire`, () => {
      const { x, ground, facing } = seat(hero);
      expect(lightAt(fires, x, ground)).toBeGreaterThanOrEqual(POOL_ALPHA[2]);
      const fire = fires.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a));
      expect(Math.sign(fire.x - x)).toBe(facing);
    });
});
