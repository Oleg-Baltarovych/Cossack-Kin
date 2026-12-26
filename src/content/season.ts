// The seasons by month (SPEC §6.3; plan M6 §0, Q2; ADR 026), read by `core/systems/season.ts`. A module of its own: only
// lazy code reads it (M6-09: the news of the season), so it stays out of the start chunk, unlike `meta-time.ts`.

/** The season (SPEC §6.3, Q2): only the look and the news — and «Колядки» (`KOLIADKY`), the one economy reader. */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** The season of each local month, January first. */
export const SEASON_OF_MONTH = [
  'winter',
  'winter',
  'spring',
  'spring',
  'spring',
  'summer',
  'summer',
  'summer',
  'autumn',
  'autumn',
  'autumn',
  'winter',
] as const satisfies readonly Season[];

/** «Колядки» (SPEC §3.5; plan M6 Q11, M6-10): when the node's share of the pysanky of play counts. */
export const KOLIADKY = {
  season: 'winter',
  /** The stream that rounds the share to whole pysanky (`playPysanky`). FROZEN ONCE SHIPPED. */
  salt: 0xc01a,
} as const satisfies { readonly season: Season; readonly salt: number };
