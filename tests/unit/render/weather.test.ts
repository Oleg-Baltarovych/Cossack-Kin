// The weather on screen (M6-13): the change from look to look, what a scene's weather looks like, the lightning, the
// rainbow and the snow tile.
import { describe, expect, it } from 'vitest';
import {
  FLASH,
  RAINBOW,
  RAIN_NIGHT_GRADE,
  SNOW,
  SOLAR_NOON,
  STORM,
  WEATHER_SHIFT,
  WIND_STRENGTH,
} from '../../../src/render/atmosphere/config.ts';
import { dayCycle, type DayCycle } from '../../../src/render/atmosphere/dayCycle.ts';
import { flashStage, paintFlash, paintStormSkies } from '../../../src/render/atmosphere/flashSky.ts';
import { composeLut, createLutMix, flashLut, type LutMix, type Luts } from '../../../src/render/atmosphere/grading.ts';
import { paintRainbow, rainbowArc } from '../../../src/render/atmosphere/rainbow.ts';
import { paintSkyBase, prepared } from '../../../src/render/atmosphere/skyPaint.ts';
import { flakeOffset, paintFlakeTile } from '../../../src/render/atmosphere/snow.ts';
import {
  dissolve,
  createStrikes,
  dissolveAt,
  ditherBounds,
  fallLevel,
  flashAt,
  heardLook,
  mixAt,
  rainbowAt,
  shiftTo,
  skyScene,
  type WeatherLook,
  type WeatherMix,
  type WeatherPins,
  type WeatherScene,
  type WeatherShift,
} from '../../../src/render/atmosphere/weather.ts';
import { rampColor } from '../../../src/render/palette.ts';

const LOOKS: readonly WeatherLook[] = ['clear', 'rain', 'fog', 'snow'];
const { seconds: SHIFT } = WEATHER_SHIFT;
const open = (look: WeatherLook): WeatherShift => shiftTo(null, look, 0);
const total = (m: WeatherMix): number => LOOKS.reduce((a, l) => a + m[l], 0);
/** The largest change of any look's share between two mixes. */
const step = (a: WeatherMix, b: WeatherMix): number => Math.max(...LOOKS.map((l) => Math.abs(a[l] - b[l])));

describe('the change of weather', () => {
  it('a world opens in its weather: there is nothing to fade from', () => {
    for (const look of LOOKS) expect(mixAt(open(look), 0)[look]).toBe(1);
  });

  it('goes from one look to the next over WEATHER_SHIFT.seconds, exactly at both ends', () => {
    const s = shiftTo(open('clear'), 'rain', 100);
    expect(mixAt(s, 100)).toEqual({ clear: 1, rain: 0, fog: 0, snow: 0 });
    expect(mixAt(s, 100 + SHIFT / 2).rain).toBeCloseTo(0.5, 6);
    expect(mixAt(s, 100 + SHIFT - 0.05).rain).toBeLessThan(1);
    expect(mixAt(s, 100 + SHIFT)).toEqual({ clear: 0, rain: 1, fog: 0, snow: 0 });
  });

  it('a change in the middle of another starts from what is on screen: no jump, the shares still add up to 1', () => {
    let s = shiftTo(open('clear'), 'rain', 0);
    const turns: readonly (readonly [number, WeatherLook])[] = [
      [1.7, 'fog'],
      [2.9, 'clear'],
      [4.1, 'snow'],
    ];
    let last = mixAt(s, 0);
    for (let i = 1; i <= 90; i++) {
      const t = i / 10;
      for (const [at, look] of turns) if (Math.abs(t - at) < 1e-9) s = shiftTo(s, look, t);
      const mix = mixAt(s, t);
      expect(total(mix)).toBeCloseTo(1, 9);
      expect(step(last, mix)).toBeLessThan(0.05);
      last = mix;
    }
    expect(last.snow).toBe(1);
  });

  it('the same weather again does not start the change over', () => {
    const s = shiftTo(open('clear'), 'rain', 10);
    expect(shiftTo(s, 'rain', 12)).toBe(s);
  });

  it('the rain falls only once the sky has begun to close, and the sound hears the drops on screen', () => {
    const s = shiftTo(open('clear'), 'rain', 0);
    const early = mixAt(s, SHIFT * 0.3);
    expect(early.rain).toBeGreaterThan(0.1);
    expect(fallLevel(early.rain)).toBe(0);
    expect(heardLook(early)).toBe('clear');
    expect(heardLook(mixAt(s, SHIFT * 0.6))).toBe('rain');
    expect(fallLevel(1)).toBe(1);
    expect(heardLook(mixAt(open('snow'), 0))).toBe('snow');
    expect(heardLook(mixAt(open('fog'), 0))).toBe('fog');
  });
});

describe('the dissolve', () => {
  const W = 16;
  const N = W * 8;
  const paintings = {
    clear: new Uint32Array(N).fill(1),
    rain: new Uint32Array(N).fill(2),
    fog: new Uint32Array(N).fill(3),
  };
  const shares = (mix: WeatherMix): number[] => {
    const out = new Uint32Array(N);
    dissolve(out, W, paintings, ditherBounds(mix));
    return [1, 2, 3].map((v) => out.filter((x) => x === v).length / N);
  };

  it('a settled weather is its own painting to the px; snow has the rain’s sky', () => {
    expect(shares(mixAt(open('clear'), 0))).toEqual([1, 0, 0]);
    expect(shares(mixAt(open('rain'), 0))).toEqual([0, 1, 0]);
    expect(shares(mixAt(open('fog'), 0))).toEqual([0, 0, 1]);
    expect(shares(mixAt(open('snow'), 0))).toEqual([0, 1, 0]);
  });

  it('a painting that shows no px may be missing', () => {
    const out = new Uint32Array(N);
    dissolve(out, W, { fog: paintings.fog }, ditherBounds(mixAt(open('fog'), 0)));
    expect(out.every((v) => v === 3)).toBe(true);
  });

  it('a mix gives each painting its share of the px, never a blend of colours', () => {
    expect(shares({ clear: 0.25, rain: 0.25, fog: 0.25, snow: 0.25 })).toEqual([0.25, 0.5, 0.25]);
  });

  it('a px that turned stays turned as the share grows', () => {
    for (let y = 0; y < 4; y++)
      for (let x = 0; x < 4; x++) {
        const at = dissolveAt(x, y);
        expect(at).toBeGreaterThan(0);
        expect(at).toBeLessThan(1);
        expect(dissolveAt(x + 4, y + 8)).toBe(at);
      }
  });
});

const GAME: WeatherPins = { weather: null, season: null, fixedWind: null };
const scene = (over: Partial<WeatherScene>, wind = 0.3): { wind: number; weather: WeatherScene } => ({
  wind,
  weather: { weather: 'clear', season: 'summer', since: 0, before: 'fog', draw: 1, windless: false, ...over },
});
const draws = Array.from({ length: 400 }, (_, i) => i * 7919 + 13);

describe('skyScene: what the world shows for the game’s weather', () => {
  it('follows the game when nothing is pinned; no game is clear', () => {
    expect(skyScene(GAME, scene({ weather: 'fog' })).look).toBe('fog');
    expect(skyScene(GAME, scene({ weather: 'rain' })).look).toBe('rain');
    expect(skyScene(GAME, { wind: 0.3 }).look).toBe('clear');
  });

  it('a pin wins over the game', () => {
    const pinned: WeatherPins = { weather: 'clear', season: 'summer', fixedWind: null };
    expect(skyScene(pinned, scene({ weather: 'rain', season: 'winter' })).look).toBe('clear');
    expect(skyScene({ ...pinned, weather: 'rain' }, scene({ season: 'winter' })).look).toBe('rain');
  });

  it('winter’s rain is snow, whether the season is the game’s or pinned; the other seasons’ is rain', () => {
    expect(skyScene(GAME, scene({ weather: 'rain', season: 'winter' })).look).toBe('snow');
    expect(skyScene({ ...GAME, season: 'winter' }, scene({ weather: 'rain' })).look).toBe('snow');
    for (const season of ['spring', 'summer', 'autumn'] as const)
      expect(skyScene(GAME, scene({ weather: 'rain', season })).look).toBe('rain');
  });

  it('a gale in the rain is a thunderstorm, and keeps its wind; not in snow, fog or a breeze', () => {
    const storm = skyScene(GAME, scene({ weather: 'rain' }, WIND_STRENGTH.storm));
    expect(storm.thunder).toBe(true);
    expect(storm.wind).toBe(WIND_STRENGTH.storm);
    expect(skyScene(GAME, scene({ weather: 'rain' }, WIND_STRENGTH.breeze)).thunder).toBe(false);
    expect(skyScene(GAME, scene({ weather: 'fog' }, WIND_STRENGTH.storm)).thunder).toBe(false);
    expect(skyScene(GAME, scene({ weather: 'rain', season: 'winter' }, WIND_STRENGTH.storm)).thunder).toBe(false);
  });

  it('a land without wind has thunder in about STORM.share of its rains, and those blow a gale', () => {
    const rains = draws.map((draw) => skyScene(GAME, scene({ weather: 'rain', draw, windless: true })));
    const storms = rains.filter((s) => s.thunder);
    expect(storms.length / rains.length).toBeGreaterThan(STORM.share - 0.08);
    expect(storms.length / rains.length).toBeLessThan(STORM.share + 0.08);
    for (const s of rains) expect(s.wind).toBe(s.thunder ? WIND_STRENGTH.storm : 0.3);
    // Its dry weather stays calm.
    expect(draws.some((draw) => skyScene(GAME, scene({ draw, windless: true })).thunder)).toBe(false);
  });

  it('a rainbow may follow the rain only: not fog, not in winter, not under a pin', () => {
    const bows = (over: Partial<WeatherScene>, pins = GAME): number =>
      draws.filter((draw) => skyScene(pins, scene({ before: 'rain', since: 42, draw, ...over })).rainbowFrom === 42)
        .length / draws.length;
    expect(bows({})).toBeGreaterThan(RAINBOW.share - 0.08);
    expect(bows({})).toBeLessThan(RAINBOW.share + 0.08);
    expect(bows({ before: 'fog' })).toBe(0);
    expect(bows({ weather: 'fog' })).toBe(0);
    expect(bows({ season: 'winter' })).toBe(0);
    expect(bows({}, { ...GAME, weather: 'clear' })).toBe(0);
  });
});

describe('lightning', () => {
  const STEP = 1 / 60;
  /** The moments the light goes up, over ten minutes of a storm. */
  const rises = (draw: number): number[] => {
    const out: number[] = [];
    let last = 0;
    for (let i = 0; i < 600 * 60; i++) {
      const level = flashAt(draw, i * STEP);
      if (level > last) out.push(i * STEP);
      last = level;
    }
    return out;
  };

  it('never flashes more than 3 times in any second, and rests between strikes (WCAG 2.3.1)', () => {
    for (const draw of draws.slice(0, 30)) {
      const at = rises(draw);
      expect(at.length).toBeGreaterThan(5);
      at.forEach((t, i) => {
        expect(at.filter((u) => u >= t && u < t + 1).length).toBeLessThanOrEqual(3);
        const gap = (at[i + 1] ?? Infinity) - t;
        expect(gap < 1 || gap > STORM.periodS - (STORM.to - STORM.from) - 1).toBe(true);
      });
    }
  });

  it('is rare, whole steps, none in the first seconds, and another storm strikes at other times', () => {
    const lit = Array.from({ length: 6000 }, (_, i) => flashAt(5, i / 10)).filter((v) => v > 0);
    expect(lit.length / 6000).toBeLessThan(0.06);
    for (const v of lit) {
      expect(Number.isInteger(v * FLASH.steps)).toBe(true);
      expect(v).toBeLessThanOrEqual(1);
    }
    for (const draw of draws) expect(flashAt(draw, STORM.from - 0.01)).toBe(0);
    expect(rises(5)).not.toEqual(rises(6));
  });
});

describe('the strikes heard (M6-16)', () => {
  const STEP = 1 / 60;
  /** When each strike is told, and how far it is, over `minutes` of a storm drawing `draw`. */
  const told = (draw: number, minutes: number, light = flashAt) => {
    const next = createStrikes(false);
    const out: { at: number; far: number }[] = [];
    for (let i = 0; i < minutes * 3600; i++) {
      const far = next(draw, i * STEP, light(draw, i * STEP));
      if (far !== null) out.push({ at: i * STEP, far });
    }
    return out;
  };

  it('one per strike (its two pulses are one), on the first lit frame', () => {
    const at = told(5, 10);
    expect(at.length).toBeGreaterThan(5);
    at.forEach(({ at: t }, i) => {
      expect(flashAt(5, t)).toBeGreaterThan(0);
      expect(flashAt(5, t - STEP)).toBe(0);
      expect((at[i + 1]?.at ?? Infinity) - t).toBeGreaterThan(STORM.periodS - (STORM.to - STORM.from) - 1);
    });
  });

  it('near and far strikes, the same every time', () => {
    const far = told(5, 20).map((s) => s.far);
    expect(Math.min(...far)).toBeLessThan(0.3);
    expect(Math.max(...far)).toBeGreaterThan(0.7);
    for (const f of far) expect(f >= 0 && f <= 1).toBe(true);
    expect(told(5, 20).map((s) => s.far)).toEqual(far);
  });

  it('no light on screen («менше руху», no storm): no thunder', () => {
    expect(told(5, 10, () => 0)).toEqual([]);
  });

  it('a frozen world, though it stands in the light of a strike: none', () => {
    expect(createStrikes(false)(5, 10, 1)).not.toBeNull();
    expect(createStrikes(true)(5, 10, 1)).toBeNull();
  });

  it('another storm in the same window tells its own strike', () => {
    const next = createStrikes(false);
    expect(next(5, 10, 1)).not.toBeNull();
    expect(next(5, 10.1, 0.7)).toBeNull();
    expect(next(6, 10.2, 1)).not.toBeNull();
  });
});

describe('the sky under lightning', () => {
  const W = 48;
  const H = 64;
  const skies = paintStormSkies(W, H);
  const night = { ...dayCycle(0), keyA: 'night', keyB: 'night', t: 0 } as const;
  /** The night's rain sky with a flash of `level` over it, beside the sky before it. */
  const flashed = (level: number, cycle: DayCycle = night): { from: Uint32Array; out: Uint32Array } => {
    const px = new Uint8Array(W * H * 4);
    paintSkyBase(px, new Float32Array(W * H), W, H, cycle, 'rain');
    const out = new Uint32Array(px.buffer);
    const from = out.slice();
    const stage = flashStage(level, cycle);
    if (stage) paintFlash(out, stage, skies, cycle);
    return { from, out };
  };
  /** How many colours each colour of `from` became. */
  const spread = (from: Uint32Array, out: Uint32Array): number => {
    const to = new Map<number, Set<number>>();
    from.forEach((c, i) => to.set(c, (to.get(c) ?? new Set()).add(out[i] ?? 0)));
    return Math.max(...[...to.values()].map((s) => s.size));
  };
  /** The px's lightness (Rec. 709, near enough linear). */
  const luminance = (px: Uint32Array): number[] =>
    [...px].map((c) => {
      const [r = 0, g = 0, b = 0] = [c, c >>> 8, c >>> 16].map((v) => ((v & 0xff) / 255) ** 2.2);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    });
  const rgbOf = (px: Uint32Array): number[] =>
    [...new Set(px)].map((c) => ((c & 0xff) << 16) | (c & 0xff00) | ((c >> 16) & 0xff));

  it('falls through three flat stages, each strike from its brightest', () => {
    expect([1, 0.7, 0.6, 0.4, 0.3, 0.01, 0].map((level) => flashStage(level, night))).toEqual([
      'lit',
      'lit',
      'noon',
      'noon',
      'step',
      'step',
      null,
    ]);
  });

  it('at any hour the sky only darkens as a flash falls: a rise would be one flash more (WCAG 2.3.1)', () => {
    const light = (px: Uint32Array): number => luminance(px).reduce((a, v) => a + v, 0) / px.length;
    for (let minute = 0; minute < 1440; minute += 20) {
      const stages = [1, 0.5, 0.2, 0].map((level) => light(flashed(level, dayCycle(minute)).out));
      expect(stages, `minute ${String(minute)}`).toEqual([...stages].sort((a, b) => b - a));
      expect(stages[0]).toBeGreaterThan((stages[3] ?? 0) * 1.1);
    }
  });

  it('a middle level is one whole sky, not a mesh of two', () => {
    const { from, out } = flashed(0.5);
    expect(out).toEqual(skies.noon);
    expect(out).not.toEqual(from);
    // The lit sky is that sky colour by colour, too: the clouds keep their shape.
    expect(spread(skies.noon, skies.lit)).toBe(1);
    expect(skies.lit).not.toEqual(skies.noon);
    expect(new Set(skies.lit).size).toBeGreaterThan(1);
  });

  it('the last stage is the key’s own sky a step up its chain', () => {
    const { from, out } = flashed(0.2);
    expect(spread(from, out)).toBe(1);
    const { chain } = prepared('night', 'rain');
    const up = chain.map((_, i) => chain[Math.min(i + 1, chain.length - 1)]);
    const [a, b] = [rgbOf(from), rgbOf(out)];
    expect(b).toEqual(a.map((c) => up[chain.indexOf(c)]));
  });

  it('a sky of another size is painted on its own grid: a narrower one is the left of the wide one', () => {
    const narrow = 31;
    expect(paintStormSkies(narrow, H).noon).toEqual(skies.noon.filter((_, i) => i % W < narrow));
  });
});

describe('the rainbow', () => {
  const HIGH_ENOUGH = 0.25;
  const mid = RAINBOW.delayS + RAINBOW.inS + RAINBOW.holdS / 2;

  it('comes after the rain’s end, stays, and goes', () => {
    expect(rainbowAt(0, HIGH_ENOUGH)).toBe(0);
    expect(rainbowAt(RAINBOW.delayS + RAINBOW.inS / 2, HIGH_ENOUGH)).toBeCloseTo(0.5, 6);
    expect(rainbowAt(mid, HIGH_ENOUGH)).toBe(1);
    expect(rainbowAt(RAINBOW.delayS + RAINBOW.inS + RAINBOW.holdS + RAINBOW.outS + 1, HIGH_ENOUGH)).toBe(0);
  });

  it('needs the sun up and low: none at night, none at noon', () => {
    expect(rainbowAt(mid, -0.2)).toBe(0);
    expect(rainbowAt(mid, dayCycle(SOLAR_NOON).sun.y)).toBe(0);
  });

  it('is an arc of palette colours, red outside, that leaves the rest of the sky alone', () => {
    const [w, h] = [200, 150];
    const out = new Uint8Array(w * h * 4);
    paintRainbow(out, w, h, { y: HIGH_ENOUGH }, 1);
    const arc = rainbowArc(w, h, HIGH_ENOUGH);
    const colors = new Set(RAINBOW.bands.map(([ramp, i]) => rampColor(ramp, i)));
    const meanR = new Map<number, number[]>();
    let n = 0;
    for (let i = 0; i < w * h; i++) {
      const c = ((out[i * 4] ?? 0) << 16) | ((out[i * 4 + 1] ?? 0) << 8) | (out[i * 4 + 2] ?? 0);
      if (c === 0) continue;
      n++;
      expect(colors).toContain(c);
      const r = Math.hypot((i % w) - arc.x, arc.y - Math.floor(i / w));
      expect(r).toBeLessThan(arc.r);
      expect(r).toBeGreaterThanOrEqual(arc.r - RAINBOW.bands.length * RAINBOW.bandPx);
      meanR.set(c, [...(meanR.get(c) ?? []), r]);
    }
    expect(n).toBeGreaterThan(200);
    const radii = RAINBOW.bands.map(([ramp, i]) => {
      const list = meanR.get(rampColor(ramp, i)) ?? [];
      return list.reduce((a, b) => a + b, 0) / list.length;
    });
    expect(radii).toEqual([...radii].sort((a, b) => b - a));
  });
});

describe('the grade between the clear and the rain sets', () => {
  const flat = (v: number): Uint8Array => new Uint8Array(LUT_BYTES).fill(v);
  const LUT_BYTES = 16 * 16 * 16 * 4;
  const set = (from: number): Luts['clear'] => ({
    dawn: flat(from),
    morning: flat(from + 10),
    day: flat(from + 20),
    golden: flat(from + 30),
    dusk: flat(from + 40),
    night: flat(from + 50),
  });
  const rain = set(100);
  const luts = { clear: set(0), rain, lightning: flashLut(rain.day), scratch: new Uint8Array(LUT_BYTES) };
  const noon = dayCycle(SOLAR_NOON);
  const at = (overcast: number, flash = 0, cycle = noon): number => {
    const out = new Uint8Array(LUT_BYTES);
    composeLut(out, luts, cycle, overcast, flash);
    return out[0] ?? -1;
  };

  it('is the clear set, then the rain set, and both by share between', () => {
    expect(at(0)).toBe(20);
    expect(at(1)).toBe(120);
    expect(at(0.5)).toBe(70);
  });

  it('the rain keeps its lighter night', () => {
    const night = { ...noon, keyA: 'dusk', keyB: 'night', t: 1 } as const;
    expect(at(0, 0, night)).toBe(50);
    expect(at(1, 0, night)).toBe(Math.round(140 + 10 * RAIN_NIGHT_GRADE));
  });

  it('lightning lifts the land toward its day', () => {
    const night = { ...noon, keyA: 'night', keyB: 'night', t: 0 } as const;
    const base = at(1);
    expect(at(1, 1)).toBeGreaterThan(base);
    expect(at(1, 1, night)).not.toBe(at(1, 0, night));
  });
});

describe('a season’s own golden hour in the grade', () => {
  const flat = (v: number): Uint8Array => new Uint8Array(16 * 16 * 16 * 4).fill(v);
  const set = (v: number): Luts['clear'] => {
    const lut = flat(v);
    return { dawn: lut, morning: lut, day: lut, golden: lut, dusk: lut, night: lut };
  };
  const SUMMER = 40;
  const WINTER = 140;
  const RAIN = 100;
  /** The grade’s first byte at `hhmm` after an update. */
  const at = (mix: LutMix, hour: number, overcast = 0): number => {
    mix.update(dayCycle(hour * 60), hour * 60, overcast, 0);
    return mix.data[0] ?? -1;
  };
  const open = (): LutMix => createLutMix({ clear: set(SUMMER), rain: set(RAIN) });

  it('takes part in the blend on both sides of 19:30 and leaves the other hours alone', () => {
    const mix = open();
    mix.setSeason({ golden: flat(WINTER) });
    expect(at(mix, 13)).toBe(SUMMER);
    expect(at(mix, 23)).toBe(SUMMER);
    expect(at(mix, 19.5)).toBe(WINTER);
    for (const hour of [18.25, 20.1]) {
      const { keyA, keyB, t } = dayCycle(hour * 60);
      const share = keyA === 'golden' ? 1 - t : keyB === 'golden' ? t : 0;
      expect(share).toBeGreaterThan(0);
      expect(share).toBeLessThan(1);
      expect(at(mix, hour)).toBe(Math.round(SUMMER + (WINTER - SUMMER) * share));
    }
  });

  it('gives way to the rain by the share of the closed sky', () => {
    const mix = open();
    mix.setSeason({ golden: flat(WINTER) });
    expect(at(mix, 19.5, 0.5)).toBe((WINTER + RAIN) / 2);
    expect(at(mix, 19.5, 1)).toBe(RAIN);
  });

  it('a season that turns shows at once, though neither the hour nor the weather moved: both ways', () => {
    const mix = open();
    const golden = 19.5 * 60;
    expect(at(mix, 19.5)).toBe(SUMMER);
    expect(mix.update(dayCycle(golden), golden, 0, 0)).toBe(false);
    mix.setSeason({ golden: flat(WINTER) });
    expect(mix.update(dayCycle(golden), golden, 0, 0)).toBe(true);
    expect(mix.data[0]).toBe(WINTER);
    mix.setSeason({});
    expect(mix.update(dayCycle(golden), golden, 0, 0)).toBe(true);
    expect(mix.data[0]).toBe(SUMMER);
  });
});

describe('snow', () => {
  it('the tile is whole flakes (no soft alpha), about as many as asked', () => {
    for (const { count, size } of [SNOW.far, SNOW.near]) {
      const tile = paintFlakeTile(SNOW.tile, count, size, 5);
      let n = 0;
      for (let i = 3; i < tile.length; i += 4) {
        expect([0, 255]).toContain(tile[i]);
        if (tile[i] === 255) n++;
      }
      expect(n).toBeGreaterThan(count * size * size * 0.7);
      expect(n).toBeLessThanOrEqual(count * size * size);
    }
  });

  it('falls in whole px, leans with the wind and stays inside its tile', () => {
    let y = 0;
    let fell = 0;
    for (let i = 1; i <= 200; i++) {
      const o = flakeOffset(i / 20, SNOW.near, SNOW.tile, SNOW.slant);
      expect(Number.isInteger(o.x) && Number.isInteger(o.y)).toBe(true);
      for (const v of [o.x, o.y]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(SNOW.tile);
      }
      fell += (o.y - y + SNOW.tile) % SNOW.tile;
      y = o.y;
    }
    expect(fell).toBe(Math.round(10 * SNOW.near.speed));
    const calm = flakeOffset(3.5, SNOW.near, SNOW.tile, 0);
    expect(flakeOffset(3.5, SNOW.near, SNOW.tile, SNOW.slant).x).not.toBe(calm.x);
  });
});
