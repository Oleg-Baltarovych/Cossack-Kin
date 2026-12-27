// M7-09 (SPEC §7.2, AC 2): the ambience layers' gains are a pure function of what the camera sees — the zones and the
// river in the view, the time of day (the sky's keys), the scene's weather, wind and land 2's water.
import { describe, expect, it } from 'vitest';
import {
  ambienceMix,
  ambienceTarget,
  daylight,
  LAYERS,
  viewShares,
  type AmbienceScene,
} from '../../../src/audio/ambience.ts';
import type { WorldZone } from '../../../src/content/villages/khortytsia.layout.ts';

const SKY = { dusk: 21 * 60, night: 23 * 60, dawn: 5 * 60 + 30 };
/** Land 1's zones and river as laid out (farm 0–768, suburb 768–1152, Sich 1152–1920; river over farm + suburb). */
const ZONES: readonly WorldZone[] = [
  { id: 'farm', x0: 0, x1: 768, anchorX: 0 },
  { id: 'suburb', x0: 768, x1: 1152, anchorX: 768 },
  { id: 'sich', x0: 1152, x1: 1920, anchorX: 1152 },
];
const RIVER = { x0: 0, x1: 1152 };
const VIEW = 130;

const at = (zone: 'farm' | 'suburb' | 'sich'): number => ({ farm: 200, suburb: 900, sich: 1500 })[zone];
const DAY = 13 * 60;
const NIGHT = 23 * 60 + 40;

function scene(o: Partial<AmbienceScene> & { zone?: 'farm' | 'suburb' | 'sich' } = {}): AmbienceScene {
  const { zone = 'farm', ...rest } = o;
  return {
    camX: at(zone),
    viewW: VIEW,
    minutes: DAY,
    sky: SKY,
    weather: 'clear',
    wind: 0.5,
    water: undefined,
    zones: ZONES,
    river: RIVER,
    ...rest,
  };
}

describe('viewShares', () => {
  it('a view inside one zone is all that zone; the river share is the view over the river', () => {
    expect(viewShares(ZONES, RIVER, 200, VIEW)).toEqual({ farm: 1, suburb: 0, sich: 0, river: 1 });
    expect(viewShares(ZONES, RIVER, 1500, VIEW)).toEqual({ farm: 0, suburb: 0, sich: 1, river: 0 });
  });

  it('a view across a border splits by the columns on each side', () => {
    const s = viewShares(ZONES, RIVER, 1152 - 30, 120);
    expect(s.suburb).toBeCloseTo(0.25, 9);
    expect(s.sich).toBeCloseTo(0.75, 9);
    expect(s.river).toBeCloseTo(0.25, 9);
  });

  it('a land without a river has no river share', () => {
    expect(viewShares(ZONES, null, 200, VIEW).river).toBe(0);
  });
});

describe('daylight', () => {
  it('1 by day, 0 in the night, ramps between (dusk → night key; from the dawn key on)', () => {
    expect(daylight(DAY, SKY)).toBe(1);
    expect(daylight(NIGHT, SKY)).toBe(0);
    expect(daylight(2 * 60, SKY)).toBe(0);
    const dusk = daylight(22 * 60, SKY);
    expect(dusk).toBeGreaterThan(0);
    expect(dusk).toBeLessThan(1);
    expect(daylight(SKY.dawn, SKY)).toBe(0);
    expect(daylight(SKY.dawn + 20, SKY)).toBeGreaterThan(0);
  });
});

describe('ambienceMix (the table)', () => {
  it('every layer has a gain in [0, 1], and the sweep is not silent (a mix of zeros would pass the bounds)', () => {
    const loudest = new Map(LAYERS.map((l) => [l, 0]));
    for (const zone of ['farm', 'suburb', 'sich'] as const)
      for (const minutes of [DAY, NIGHT, 22 * 60, 6 * 60])
        for (const weather of ['clear', 'rain', 'fog'] as const) {
          const g = ambienceMix(scene({ zone, minutes, weather, wind: 1, water: 'flood' }));
          for (const l of LAYERS) {
            expect(g[l]).toBeGreaterThanOrEqual(0);
            expect(g[l]).toBeLessThanOrEqual(1);
            loudest.set(l, Math.max(loudest.get(l) ?? 0, g[l]));
          }
        }
    for (const [layer, top] of loudest) expect(top, layer).toBeGreaterThan(0);
  });

  it('the Sich at night: the campfire and the hubbub sound; no birds', () => {
    const g = ambienceMix(scene({ zone: 'sich', minutes: NIGHT }));
    expect(g.fire).toBeGreaterThan(0);
    expect(g.hubbub).toBeGreaterThan(0);
    expect(g.birds).toBe(0);
  });

  it('the farm by day: birds, the river and its reeds; no night chorus, no fire, no hubbub', () => {
    const g = ambienceMix(scene({ zone: 'farm', minutes: DAY }));
    expect(g.birds).toBeGreaterThan(0);
    expect(g.water).toBeGreaterThan(0);
    expect(g.reeds).toBeGreaterThan(0);
    expect(g.night).toBe(0);
    expect(g.fire).toBe(0);
    expect(g.hubbub).toBe(0);
  });

  it('the farm at night: frogs and crickets, no birds', () => {
    const g = ambienceMix(scene({ zone: 'farm', minutes: NIGHT }));
    expect(g.night).toBeGreaterThan(0);
    expect(g.birds).toBe(0);
  });

  it('land 2 in flood: the water is louder than at a middle water, louder still than at low water', () => {
    const flood = ambienceMix(scene({ water: 'flood' })).water;
    const mid = ambienceMix(scene({ water: 'mid' })).water;
    const low = ambienceMix(scene({ water: 'low' })).water;
    expect(flood).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(low);
  });

  it('no river in the view: no water', () => {
    expect(ambienceMix(scene({ zone: 'sich' })).water).toBe(0);
  });

  // M6-13: winter's rain is drawn as snow, which falls without a sound; the birds still shelter from it.
  it('snow makes no sound of rain and hushes the birds as the rain does', () => {
    const snow = ambienceMix(scene({ weather: 'snow' }));
    expect(snow.rain).toBe(0);
    expect(snow.birds).toBe(ambienceMix(scene({ weather: 'rain' })).birds);
  });

  it('rain only with rain weather (clear and fog: none)', () => {
    expect(ambienceMix(scene({ weather: 'rain' })).rain).toBeGreaterThan(0);
    expect(ambienceMix(scene({ weather: 'clear' })).rain).toBe(0);
    expect(ambienceMix(scene({ weather: 'fog' })).rain).toBe(0);
  });

  it('rain hushes the birds', () => {
    expect(ambienceMix(scene({ weather: 'rain' })).birds).toBeLessThan(ambienceMix(scene()).birds);
  });

  it('the reeds follow the wind', () => {
    expect(ambienceMix(scene({ wind: 0.95 })).reeds).toBeGreaterThan(ambienceMix(scene({ wind: 0.15 })).reeds);
  });

  it('panning from the farm to the Sich moves the sound with the camera: birds fall, the Sich rises', () => {
    const farm = ambienceMix(scene({ zone: 'farm' }));
    const sich = ambienceMix(scene({ zone: 'sich' }));
    expect(sich.birds).toBeLessThan(farm.birds);
    expect(sich.hubbub).toBeGreaterThan(farm.hubbub);
  });
});

describe('ambienceTarget', () => {
  const silent = Object.fromEntries(LAYERS.map((l) => [l, 0]));

  it('the bus off: silence, with a world on screen or without (chains never run on between worlds)', () => {
    expect(ambienceTarget(false, scene())).toEqual(silent);
    expect(ambienceTarget(false, undefined)).toEqual(silent);
  });

  it('the bus on: the mix of the scene; no world on screen (between worlds): hold the last mix', () => {
    expect(ambienceTarget(true, scene({ zone: 'sich' }))).toEqual(ambienceMix(scene({ zone: 'sich' })));
    expect(ambienceTarget(true, undefined)).toBeNull();
  });
});
