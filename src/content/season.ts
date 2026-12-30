// The seasons by week (SPEC §6.3; ADR 031), read by `core/systems/season.ts`. A module of its own: only lazy code reads
// it (M6-09: the news of the season), so it stays out of the start chunk, unlike `meta-time.ts`.

import type { HolidayId } from './holidays.ts';

/** The season (SPEC §6.3, Q2): only the look and the news — and «Колядки» (`KOLIADKY`), the one economy reader. */
export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/**
 * One season a week (owner 2026-12-30), in this order, round and round; it turns with the player's week, on Monday at
 * local midnight, like the weekly quests. `shift` sets the phase: the week of 28 December 2026 is winter.
 */
export const SEASON_CYCLE = {
  order: ['spring', 'summer', 'autumn', 'winter'],
  shift: 1,
} as const satisfies { readonly order: readonly Season[]; readonly shift: number };

/** A holiday that keeps its own season whatever week it falls in: carols need snow (ADR 031). */
export const HOLIDAY_SEASON: Readonly<Partial<Record<HolidayId, Season>>> = { koliada: 'winter' };

/** «Колядки» (SPEC §3.5; plan M6 Q11, M6-10): when the node's share of the pysanky of play counts. */
export const KOLIADKY = {
  season: 'winter',
  /** The stream that rounds the share to whole pysanky (`playPysanky`). FROZEN ONCE SHIPPED. */
  salt: 0xc01a,
} as const satisfies { readonly season: Season; readonly salt: number };
