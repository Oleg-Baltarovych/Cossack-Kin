// The holidays' emblems on their banner (plan M6-19; assets-src/gen/holiday/emblem → public/atlases/holiday.png|json): a
// DOM-only sheet that only the lazy guests' chunk reads, fetched by the first banner of the session.
import { HOLIDAY_IDS, type HolidayId } from '../content/holidays.ts';
import { ATLAS_DIR, ATLAS_IMAGE, atlasSource, isCount, isRecord } from './atlasSource.ts';

/** An emblem's frame, its clear 1-px margin in it. */
export const EMBLEM_PX = 24;

export interface EmblemAtlas {
  readonly url: string;
  readonly frames: ReadonlyMap<HolidayId, { readonly x: number; readonly y: number }>;
}

/** The sheet's JSON (untrusted input): throws when it is malformed; a holiday without a whole frame has no emblem. */
export function parseEmblems(json: unknown, dir = ATLAS_DIR): EmblemAtlas {
  const { frames: all, meta } = isRecord(json) ? json : {};
  const image = isRecord(meta) ? meta['image'] : undefined;
  if (!isRecord(all) || typeof image !== 'string' || !ATLAS_IMAGE.test(image))
    throw new Error('holiday atlas: bad json');
  const frames = new Map<HolidayId, { x: number; y: number }>();
  for (const id of HOLIDAY_IDS) {
    const entry = all[`holiday-emblem.${id}/idle/00`];
    const f = isRecord(entry) ? entry['frame'] : undefined;
    if (isRecord(f) && isCount(f['x']) && isCount(f['y']) && f['w'] === EMBLEM_PX && f['h'] === EMBLEM_PX)
      frames.set(id, { x: f['x'], y: f['y'] });
  }
  return { url: `${dir}${image}`, frames };
}

export const HOLIDAY_SHEET = atlasSource('holiday.json', parseEmblems, 'holiday emblems: the atlas did not load: %o');
