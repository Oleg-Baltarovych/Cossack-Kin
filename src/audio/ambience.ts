// The ambience mix (M7-09, SPEC §7.2, AC 2): pure. The seven layers' gains (0…1) from what the camera sees — each
// zone's and the river's share of the view, the time of day against the sky's keys, the scene's weather, wind and land
// 2's water. The voices (`ambienceVoices.ts`) glide to them; the numbers are `config.ts` `AMBIENCE`.
import type { WorldZone, ZoneId } from '../content/villages/khortytsia.layout.ts';
import type { SoundScene, SoundSky } from '../render/scene.ts';
import { AMBIENCE } from './config.ts';
import { minutesTo } from './theme.ts';

export const LAYERS = ['water', 'reeds', 'birds', 'night', 'rain', 'hubbub', 'fire'] as const;
/** `night`: frogs and crickets. */
export type Layer = (typeof LAYERS)[number];
export type LayerGains = Readonly<Record<Layer, number>>;

/** What the mix reads of the scene (`WorldApp.soundScene()`). */
export type AmbienceScene = Pick<
  SoundScene,
  'camX' | 'viewW' | 'minutes' | 'sky' | 'weather' | 'wind' | 'water' | 'zones' | 'river'
>;

export type ViewShares = Readonly<Record<ZoneId | 'river', number>>;

const overlap = (a0: number, a1: number, b0: number, b1: number): number =>
  Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Each zone's and the river's share (0…1) of the view [camX, camX + viewW). */
export function viewShares(
  zones: readonly WorldZone[],
  river: SoundScene['river'],
  camX: number,
  viewW: number,
): ViewShares {
  const share = (x0: number, x1: number): number => (viewW > 0 ? overlap(camX, camX + viewW, x0, x1) / viewW : 0);
  const of = (id: ZoneId): number => zones.reduce((s, z) => (z.id === id ? s + share(z.x0, z.x1) : s), 0);
  return { farm: of('farm'), suburb: of('suburb'), sich: of('sich'), river: river ? share(river.x0, river.x1) : 0 };
}

/**
 * Day light 0…1 for the living layers: 0 in the sky's night (its night key to its dawn key), rising over
 * `AMBIENCE.dawnRampMin` from the dawn key, 1 through the day, falling from the dusk key to the night key.
 */
export function daylight(minutes: number, sky: SoundSky): number {
  const sinceDusk = minutesTo(sky.dusk, minutes);
  const duskLen = minutesTo(sky.dusk, sky.night);
  if (sinceDusk < duskLen) return 1 - sinceDusk / duskLen;
  const sinceDawn = minutesTo(sky.dawn, minutes);
  const dayLen = minutesTo(sky.dawn, sky.dusk);
  if (sinceDawn >= dayLen) return 0;
  return Math.min(1, sinceDawn / AMBIENCE.dawnRampMin);
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** The layers' gains for the scene. */
export function ambienceMix(s: AmbienceScene): LayerGains {
  const v = viewShares(s.zones, s.river, s.camX, s.viewW);
  const day = daylight(s.minutes, s.sky);
  const rain = s.weather === 'rain';
  // Snow falls without a sound of its own; the living layers keep in under it as under rain.
  const falling = rain || s.weather === 'snow';
  const hush = (k: keyof typeof AMBIENCE.rainHush): number => (falling ? AMBIENCE.rainHush[k] : 1);
  const zones = (w: Readonly<Record<ZoneId, number>>): number =>
    v.farm * w.farm + v.suburb * w.suburb + v.sich * w.sich;
  const r = AMBIENCE.reeds;
  return {
    water: clamp01(v.river * AMBIENCE.water[s.water ?? 'mid']),
    reeds: clamp01((v.river * r.river + v.farm * r.farm) * (r.calm + (1 - r.calm) * clamp01(s.wind))),
    birds: clamp01(day * zones(AMBIENCE.birds) * hush('birds')),
    night: clamp01((1 - day) * zones(AMBIENCE.night) * hush('night')),
    rain: rain ? 1 : 0,
    hubbub: clamp01(v.sich * lerp(AMBIENCE.hubbub.night, 1, day) * hush('hubbub')),
    fire: clamp01(v.sich * lerp(1, AMBIENCE.fire.day, day) * hush('fire')),
  };
}

/** Every layer silent (the ambience bus off: the voices glide to it, stop their chains and place nothing). */
export const ambienceSilence = (): LayerGains =>
  ({ water: 0, reeds: 0, birds: 0, night: 0, rain: 0, hubbub: 0, fire: 0 }) satisfies LayerGains;

/**
 * What the voices glide to on a scene read: silence whenever the ambience bus is off (slider 0, away, hushed) — with
 * a world on screen or without, so no chain runs on between worlds; the bus on — the scene's mix, or null with no world
 * on screen (between worlds: hold the last mix, the next world takes over by a glide).
 */
export function ambienceTarget(active: boolean, scene: AmbienceScene | undefined): LayerGains | null {
  if (!active) return ambienceSilence();
  return scene ? ambienceMix(scene) : null;
}
