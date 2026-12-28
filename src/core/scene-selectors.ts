// What the scene shows of the shop, the fair day (plan M8-14) and the weather (M6-13): read only by the render bridge (a
// lazy chunk), never by the start. Looks only — nothing here touches the economy.
import { WEATHER, type WeatherId } from '../content/meta-time.ts';
import type { CosmeticId } from '../content/monetization.ts';
import type { Season } from '../content/season.ts';
import { hash32 } from './rng.ts';
import type { GameState } from './state.ts';
import { weatherAt } from './systems/meta-time.ts';
import { seasonAt } from './systems/season.ts';

/**
 * Whether the fair day runs at the state's clock (`boosts.fairUntil`, M8-06). Read from the state, not only from
 * `FairEnded`: that event is missing when the end falls past an offline window the game did not count.
 */
export const fairRunning = (s: Pick<GameState, 'time' | 'boosts'>): boolean => s.time.lastSeen < s.boosts.fairUntil;

/**
 * The cosmetics worn (`shop.equipped`, one per slot), sorted: the same set is the same list whatever the order they
 * were put on (the bridge compares lists). Which of them a land's world can show is the world's business (render).
 */
export function wornCosmetics(s: Pick<GameState, 'shop'>): readonly CosmeticId[] {
  return Object.values(s.shop.equipped).sort();
}

/**
 * What the world shows of the weather (M6-13, SPEC §2.6, §6.3): the core's weather and season at the state's clock. It
 * changes with `WeatherChanged` and at the season's local midnight, which has no event: the bridge watches the state.
 */
export interface WeatherView {
  readonly weather: WeatherId;
  readonly season: Season;
  /** When this weather began (ms; merged slots), looked for at most `STRETCH_SLOTS` back. */
  readonly since: number;
  /** The weather before it. */
  readonly before: WeatherId;
  /** This stretch's own draw (uint32), for the looks the render picks within a weather (thunder, a rainbow). */
  readonly draw: number;
}

/** A search bound, not a rule: a day of one weather is a < 1e-10 chance. */
const STRETCH_SLOTS = 48;

/** The weather of the moment: a pure function of the seed and the time, as the economy reads it (`weatherAt`). */
export function weatherView(s: Pick<GameState, 'seed' | 'time' | 'settings'>): WeatherView {
  const t = s.time.lastSeen;
  const slotMs = WEATHER.slotSec * 1000;
  const weather = weatherAt(s.seed, t);
  let slot = Math.floor(t / slotMs);
  const last = slot - STRETCH_SLOTS;
  while (slot > last && weatherAt(s.seed, slot * slotMs - 1) === weather) slot -= 1;
  return {
    weather,
    season: seasonAt(t, s.settings.tzOffsetMin),
    since: slot * slotMs,
    before: weatherAt(s.seed, slot * slotMs - 1),
    draw: hash32(hash32(s.seed, WEATHER.salt), slot),
  };
}
