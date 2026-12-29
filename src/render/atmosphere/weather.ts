// The weather on screen (M6-13, SPEC §6.3; ADR 026): which look the core's weather takes, how one look becomes another
// over WEATHER_SHIFT.seconds, and the looks inside a weather — a thunderstorm's flashes, a rainbow. Pure: the core decides
// the weather and the season (`weatherView` through the bridge), the debug params may pin them, this only draws from them.
import { hash32, hashUnit } from '../../core/rng.ts';
import type { WeatherView } from '../../core/scene-selectors.ts';
import type { SceneState } from '../scene.ts';
import type { Season, Weather, Wind } from '../settings.ts';
import { FLASH, RAINBOW, STORM, WEATHER_SHIFT, WIND_GALE_FROM, WIND_STRENGTH } from './config.ts';

/** What the sky does: the core's weather, with winter's rain drawn as snow. */
export type WeatherLook = Weather | 'snow';
/** The share of every look now; they add up to 1. */
export type WeatherMix = Readonly<Record<WeatherLook, number>>;

const NONE: WeatherMix = { clear: 0, rain: 0, fog: 0, snow: 0 };
const PURE: Readonly<Record<WeatherLook, WeatherMix>> = {
  clear: { ...NONE, clear: 1 },
  rain: { ...NONE, rain: 1 },
  fog: { ...NONE, fog: 1 },
  snow: { ...NONE, snow: 1 },
};

const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const smooth = (u: number): number => u * u * (3 - 2 * u);

/** A change of look: from the mix on screen when it began, to one look. */
export interface WeatherShift {
  readonly from: WeatherMix;
  readonly to: WeatherLook;
  /** Animation seconds at its start; −Infinity = already there. */
  readonly at: number;
}

/** The mix at `seconds`; a settled one is the look alone, exactly (its frames are those of a world opened in it). */
export function mixAt(shift: WeatherShift, seconds: number): WeatherMix {
  const u = (seconds - shift.at) / WEATHER_SHIFT.seconds;
  const to = PURE[shift.to];
  if (u >= 1) return to;
  const { from } = shift;
  if (u <= 0) return from;
  const k = smooth(u);
  const share = (look: WeatherLook): number => from[look] + (to[look] - from[look]) * k;
  return { clear: share('clear'), rain: share('rain'), fog: share('fog'), snow: share('snow') };
}

/**
 * The shift after the look becomes `look` at `seconds`. `prev` null: nothing was on screen yet, so the world opens in it.
 * A change in the middle of another starts from the mix on screen: no jump.
 */
export function shiftTo(prev: WeatherShift | null, look: WeatherLook, seconds: number): WeatherShift {
  if (!prev) return { from: PURE[look], to: look, at: Number.NEGATIVE_INFINITY };
  return prev.to === look ? prev : { from: mixAt(prev, seconds), to: look, at: seconds };
}

/** The closed grey sky's share: rain and snow have one sky, one grade and one air. */
export const overcast = (mix: WeatherMix): number => mix.rain + mix.snow;

/** How much of the fall (drops or flakes, wet ground) a look's share shows: it comes last and goes first. */
export const fallLevel = (share: number): number =>
  clamp01((share - WEATHER_SHIFT.fallFrom) / (1 - WEATHER_SHIFT.fallFrom));

/** What the sound hears: rain while drops are on screen, not from the change of the forecast. */
export function heardLook(mix: WeatherMix): WeatherLook {
  if (fallLevel(mix.rain) > 0) return 'rain';
  if (fallLevel(mix.snow) > 0) return 'snow';
  return mix.fog >= 0.5 ? 'fog' : 'clear';
}

/** The painted weathers' shares in Bayer steps, as rising bounds: clear below `clear`, overcast below `rain`, else fog. */
export interface DitherBounds {
  readonly clear: number;
  readonly rain: number;
}
export function ditherBounds(mix: WeatherMix): DitherBounds {
  const n = WEATHER_SHIFT.ditherSteps;
  return { clear: Math.round(mix.clear * n) / n, rain: Math.round((mix.clear + overcast(mix)) * n) / n };
}
/** Whether the painted weather `w` has any px at these bounds. */
export const ditherShows = ({ clear, rain }: DitherBounds, w: Weather): boolean =>
  w === 'clear' ? clear > 0 : w === 'rain' ? rain > clear : rain < 1;

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** The dissolve's threshold at a px: the Bayer grid moved off the ones the sky's bands and keys use. */
export const dissolveAt = (x: number, y: number): number =>
  ((BAYER4[((y + 3) & 3) * 4 + ((x + 1) & 3)] ?? 0) + 0.5) / 16;

/** Dissolves the weathers' paintings (`w` px wide, RGBA words) into `out`; one that shows no px may be missing. */
export function dissolve(
  out: Uint32Array,
  w: number,
  paintings: Readonly<Partial<Record<Weather, Uint32Array>>>,
  bounds: DitherBounds,
): void {
  // The four rows of the pattern, then one lookup per px.
  const pick = Array.from({ length: 16 }, (_, i) => {
    const t = dissolveAt(i & 3, i >> 2);
    return paintings[t < bounds.clear ? 'clear' : t < bounds.rain ? 'rain' : 'fog'];
  });
  // A settled weather is a plain copy: at night the sky is laid anew at every twinkle of the stars.
  const only = pick[0];
  if (only && pick.every((p) => p === only)) {
    out.set(only);
    return;
  }
  for (let i = 0, y = 0; i < out.length; y++)
    for (let x = 0; x < w; x++, i++) out[i] = pick[(y & 3) * 4 + (x & 3)]?.[i] ?? 0;
}

// --- The looks within a weather --------------------------------------------------------------------------------

/** The game's weather on the scene (render/bridge.ts). */
export interface WeatherScene extends WeatherView {
  /** The land has no wind of its own (land 2), so its thunder brings one. */
  readonly windless: boolean;
}

/** Dev/test pins; `null` = the game's. */
export interface WeatherPins {
  readonly weather: Weather | null;
  readonly season: Season | null;
  readonly fixedWind: Wind | null;
}

/** What the world shows for a scene. */
export interface SkyScene {
  /** The season asked for (the pin's or the game's); what is on screen waits for its sheets (render/season.ts). */
  readonly season: Season;
  readonly look: WeatherLook;
  /** The scene's wind, a gale in a thunderstorm. */
  readonly wind: number;
  readonly thunder: boolean;
  /** Keys the strikes of this rain. */
  readonly draw: number;
  /** When a rain that a rainbow follows ended (game ms), or null. */
  readonly rainbowFrom: number | null;
}

/** The streams of a stretch's draw. */
const DRAW = { thunder: 1, rainbow: 2, strikes: 3, far: 4 } as const;

export function skyScene(pins: WeatherPins, scene: Pick<SceneState, 'wind' | 'weather'>): SkyScene {
  const live = scene.weather;
  const weather = pins.weather ?? live?.weather ?? 'clear';
  const season = pins.season ?? live?.season ?? 'summer';
  const look: WeatherLook = weather === 'rain' && season === 'winter' ? 'snow' : weather;
  // Under a pinned weather the game's own schedule draws nothing: a shot depends on its URL alone.
  const free = pins.weather === null ? live : undefined;
  const draw = free?.draw ?? 0;
  const brings = pins.fixedWind === null && free?.windless === true && hashUnit(draw, DRAW.thunder) < STORM.share;
  const thunder = look === 'rain' && (brings || scene.wind >= WIND_GALE_FROM);
  const bow =
    free?.weather === 'clear' &&
    free.before === 'rain' &&
    season !== 'winter' &&
    hashUnit(draw, DRAW.rainbow) < RAINBOW.share;
  return {
    season,
    look,
    wind: thunder ? Math.max(scene.wind, WIND_STRENGTH.storm) : scene.wind,
    thunder,
    draw: hash32(draw, DRAW.strikes),
    rainbowFrom: bow ? free.since : null,
  };
}

/** The lightning's level 0…1 at animation time `seconds` of a thunderstorm drawing `draw`, in FLASH.steps steps. */
export function flashAt(draw: number, seconds: number): number {
  const window = Math.floor(seconds / STORM.periodS);
  if (hashUnit(draw, window * 2) >= STORM.chance) return 0;
  const t = seconds - window * STORM.periodS - (STORM.from + (STORM.to - STORM.from) * hashUnit(draw, window * 2 + 1));
  for (const p of STORM.pulses) {
    const u = (t - p.at) / p.len;
    if (u >= 0 && u < 1) return Math.ceil(p.level * (1 - u) * FLASH.steps) / FLASH.steps;
  }
  return 0;
}

/**
 * What tells the sound of a strike (M6-16): asked each frame with the light on screen (`flash`), it answers once per
 * strike, on its first lit frame — how far it fell, 0 (near) … 1 (far), drawn from the storm; else null. No light on
 * screen, no strike; none on a `frozen` clock, which may stand in one's light.
 */
export function createStrikes(frozen: boolean): (draw: number, seconds: number, flash: number) => number | null {
  let told: { readonly draw: number; readonly window: number } | null = null;
  return (draw, seconds, flash) => {
    if (frozen || flash <= 0) return null;
    const window = Math.floor(seconds / STORM.periodS);
    if (told?.draw === draw && told.window === window) return null;
    told = { draw, window };
    return hashUnit(hash32(draw, DRAW.far), window);
  };
}

/** The rainbow's level 0…1, `sinceS` s after its rain ended with the sun at `sunY` (share of the sky). */
export function rainbowAt(sinceS: number, sunY: number): number {
  const { delayS, inS, holdS, outS, sun, sunEdge } = RAINBOW;
  const t = sinceS - delayS;
  if (t <= 0) return 0;
  const time = Math.min(clamp01(t / inS), clamp01((inS + holdS + outS - t) / outS));
  const light = Math.min(clamp01((sunY - sun[0]) / sunEdge), clamp01((sun[1] - sunY) / sunEdge));
  return time * light;
}

/** One frame's sky (`LayerFrame.sky`). */
export interface SkyFrame {
  readonly mix: WeatherMix;
  /** A thunderstorm is on (its lightning may strike). */
  readonly thunder: boolean;
  readonly flash: number;
  readonly rainbow: number;
}

/** Whether a frame is in the middle of a change of weather. */
export const changing = (mix: WeatherMix): boolean => Math.max(mix.clear, mix.rain, mix.fog, mix.snow) < 1;
