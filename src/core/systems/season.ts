// The season of a time (SPEC §6.3; ADR 026), a pure function of (time, zone) like `meta-time.ts` — apart from it because
// that module is in the start chunk and only lazy code reads the season (M6-09: the news of the season).
import { SEASON_OF_MONTH, type Season } from '../../content/season.ts';
import { localDate } from './meta-time.ts';

/** The season of `t` by its local month (`tzOffsetMin`, minutes east of UTC). */
export function seasonAt(t: number, tzOffsetMin: number): Season {
  const season = SEASON_OF_MONTH[localDate(t, tzOffsetMin).month - 1];
  if (!season) throw new Error('season: a month outside 1–12');
  return season;
}
