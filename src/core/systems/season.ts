// The season of a time (SPEC §6.3; ADR 031), a pure function of (time, zone) like `meta-time.ts` — apart from it because
// that module is in the start chunk and only lazy code reads the season (M6-09: the news of the season).
import { HOLIDAY_SEASON, SEASON_CYCLE, type Season } from '../../content/season.ts';
import { weekAt } from './daily.ts';
import { holidayAt } from './meta-time.ts';

/**
 * The season of `t`: one a week, by the local week (`tzOffsetMin`, minutes east of UTC);
 * Koliada is always winter. */
export function seasonAt(t: number, tzOffsetMin: number): Season {
  const holiday = holidayAt(t, tzOffsetMin);
  const own = holiday === null ? undefined : HOLIDAY_SEASON[holiday];
  if (own) return own;
  const { order, shift } = SEASON_CYCLE;
  const season = order[(weekAt(t, tzOffsetMin) + shift) % order.length];
  if (!season) throw new Error('season: no season for this week');
  return season;
}
