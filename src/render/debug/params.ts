// Debug URL params (plan M0-05, SPEC §12.2). Dev/test builds only: render/index.ts imports this module
// behind `__CK_DEBUG__`, so it is tree-shaken out of production. Any mode outside DEBUG_MODES still
// returns defaults as a second line of defence. URL values are untrusted (security.md): length-capped,
// strictly parsed, finite, and only known keys are read.
import { LANDS, type VillageId } from '../../content/lands.ts';
import type { WaterLevel } from '../../content/villages/velykyi-luh.ts';
import { isDebugMode } from './modes.ts';
import {
  QUALITIES,
  SEASONS,
  WEATHERS,
  WATERS,
  WINDS,
  ZONES,
  type LineupSet,
  type Quality,
  type RenderSettings,
  type Season,
  type Weather,
  type Wind,
  type Zone,
} from '../settings.ts';
import type { ZoomLevel } from '../viewport.ts';

export interface DebugParams {
  /** Cosmetic RNG seed; `null` = random. */
  readonly seed: number | null;
  /** Time of day 'HH:MM'; `null` = local time. */
  readonly time: string | null;
  /**
   * `null` = the game's own (`?weather=live`, `?season=live`): the default, except in the test build, where it is clear
   * and summer (`TEST_PINS`, SPEC §6.3).
   */
  readonly weather: Weather | null;
  readonly season: Season | null;
  readonly zone: Zone;
  /** `false` = live animation; a number = animation frozen at that many seconds (`?freeze` = 0). */
  readonly freeze: false | number;
  /** `null` = automatic. */
  readonly quality: Quality | null;
  readonly overlay: boolean;
  /** Initial camera x in logical px; `null` = scene default. */
  readonly cam: number | null;
  /** Start at the closer zoom level (`?zoom=1`, M2-03). */
  readonly zoom: ZoomLevel;
  /** «Менше руху»: still plants. */
  readonly still: boolean;
  /** An animation lineup instead of the agents: `?lineup` the villagers (M2-17), `?lineup=raid` the raid set (M3-13). */
  readonly lineup: false | LineupSet;
  /** Wind level for shots of calm / storm (M2-29 B3); `null` = the game's wind. */
  readonly wind: Wind | null;
  /** Land 2's water level for shots of the flood (M5-14); `null` = the game's water. */
  readonly water: WaterLevel | null;
  /** Fully lit light-map px at the bottom corners of the frame (M4-15a: the grade ↔ light-map mapping, e2e). */
  readonly lightprobe: boolean;
  /** The ui-frame nine-slice page instead of the game (UI-06, ui/debug/FramesPage.tsx). */
  readonly frames: boolean;
  /**
   * `?guests=off|on` (M6-15): the bird, the sign over a visitor, the deal's pennant and its mark in the row; off in the
   * test build unless asked for (`TEST_PINS`).
   */
  readonly guests: boolean;
  /** `?noswatch` (M5-19 review shots): no debug palette swatch in the frame (it shows where the sheet is hidden). */
  readonly noswatch: boolean;
  /**
   * `?land=<id>` (M5-14): the land of a debug game preset (`state=fresh|rich|showcase|tiers`), and the world's land
   * when no game is attached; `null` = land 1 (or the game's).
   */
  readonly land: VillageId | null;
}

export const DEBUG_DEFAULTS: DebugParams = {
  seed: null,
  time: null,
  weather: null,
  season: null,
  zone: 'farm',
  freeze: false,
  quality: null,
  overlay: false,
  cam: null,
  zoom: 0,
  still: false,
  lineup: false,
  wind: null,
  water: null,
  lightprobe: false,
  frames: false,
  noswatch: false,
  guests: true,
  land: null,
};

/** What a test build shows without the params (plan M6 Q15): the frames of every shot keep one weather and season. */
const TEST_PINS = { weather: 'clear', season: 'summer', guests: false } as const satisfies Partial<DebugParams>;

type Parser<T> = (raw: string) => T | undefined;

/** Longest raw value accepted for any param; longer values are rejected before parsing. */
export const MAX_PARAM_LENGTH = 16;
const DECIMAL = /^-?\d+(\.\d+)?$/;
const TRUE_FLAGS = new Set(['', '1', 'true']);
const FALSE_FLAGS = new Set(['0', 'false']);

const oneOf =
  <T extends string>(values: readonly T[]): Parser<T> =>
  (raw) =>
    values.find((v) => v === raw);

/** One of `values`, or `live`: the game's own (`null`). */
const orLive = <T extends string>(values: readonly T[]): Parser<T | null> => {
  const known = oneOf(values);
  return (raw) => (raw === 'live' ? null : known(raw));
};

const parseSeed: Parser<number> = (raw) => {
  if (!/^\d+$/.test(raw)) return undefined;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : undefined;
};

const parseTime: Parser<string> = (raw) => {
  const match = /^(\d{1,2}):?(\d{2})$/.exec(raw);
  if (!match) return undefined;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return undefined;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const parseFreeze: Parser<false | number> = (raw) => {
  // A bare flag pins t=0; '1' is read as seconds below.
  if (raw === '' || raw === 'true') return 0;
  if (raw === 'false') return false;
  if (!DECIMAL.test(raw)) return undefined;
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
};

const parseFlag: Parser<boolean> = (raw) => {
  if (TRUE_FLAGS.has(raw)) return true;
  if (FALSE_FLAGS.has(raw)) return false;
  return undefined;
};

const parseOnOff: Parser<boolean> = (raw) => (raw === 'on' ? true : raw === 'off' ? false : parseFlag(raw));

const parseLineup: Parser<false | LineupSet> = (raw) => {
  if (raw === 'raid' || raw === 'work') return raw;
  const flag = parseFlag(raw);
  return flag === undefined ? undefined : flag && 'work';
};

const parseCam: Parser<number> = (raw) => {
  if (!DECIMAL.test(raw)) return undefined;
  const x = Number(raw);
  return Number.isFinite(x) ? x : undefined;
};

const parseZoom: Parser<ZoomLevel> = (raw) => (raw === '1' || raw === '' ? 1 : raw === '0' ? 0 : undefined);

export function parseDebugParams(search: string, mode: string): DebugParams {
  if (!isDebugMode(mode)) return DEBUG_DEFAULTS;
  const query = new URLSearchParams(search);
  const defaults: DebugParams = mode === 'test' ? { ...DEBUG_DEFAULTS, ...TEST_PINS } : DEBUG_DEFAULTS;

  const read = <K extends keyof DebugParams>(key: K, parse: Parser<DebugParams[K]>): DebugParams[K] => {
    const raw = query.get(key);
    if (raw === null) return defaults[key];
    const value = raw.length <= MAX_PARAM_LENGTH ? parse(raw) : undefined;
    if (value !== undefined) return value;
    // Raw value as a format argument, never inside the format string.
    console.warn('debug param %s=%o is invalid; using default %o', key, raw, defaults[key]);
    return defaults[key];
  };

  return {
    seed: read('seed', parseSeed),
    time: read('time', parseTime),
    weather: read('weather', orLive(WEATHERS)),
    season: read('season', orLive(SEASONS)),
    zone: read('zone', oneOf(ZONES)),
    freeze: read('freeze', parseFreeze),
    quality: read('quality', oneOf(QUALITIES)),
    overlay: read('overlay', parseFlag),
    cam: read('cam', parseCam),
    zoom: read('zoom', parseZoom),
    still: read('still', parseFlag),
    lineup: read('lineup', parseLineup),
    wind: read('wind', oneOf(WINDS)),
    water: read('water', oneOf(WATERS)),
    lightprobe: read('lightprobe', parseFlag),
    frames: read('frames', parseFlag),
    noswatch: read('noswatch', parseFlag),
    guests: read('guests', parseOnOff),
    land: read('land', oneOf(LANDS.map((l) => l.id))),
  };
}

/** 'HH:MM' → minutes after midnight. */
export function timeToMinutes(time: string): number {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return h * 60 + m;
}

export function toRenderSettings(params: DebugParams): RenderSettings {
  return {
    seed: params.seed,
    frozenAt: params.freeze === false ? null : params.freeze,
    fixedMinutes: params.time === null ? null : timeToMinutes(params.time),
    weather: params.weather,
    season: params.season,
    zone: params.zone,
    quality: params.quality,
    showOverlay: params.overlay,
    camX: params.cam,
    zoom: params.zoom,
    lessMotion: params.still,
    lineup: params.lineup,
    fixedWind: params.wind,
    fixedWater: params.water,
    lightProbe: params.lightprobe,
    noSwatch: params.noswatch,
    guests: params.guests,
    land: params.land,
  };
}
