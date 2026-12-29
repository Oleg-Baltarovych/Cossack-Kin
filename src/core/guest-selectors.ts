// What the chip of a tapped visitor, the row of the day's deal and the holiday's banner show (M6-15, SPEC §2.6, §3.9) — lazy, with their UI.
import type { HolidayId } from '../content/holidays.ts';
import type { BuildingId } from '../content/lands.ts';
import { DEAL, VISITOR_LASTING } from '../content/meta-time.ts';
import type { VisitorId } from '../content/visitors.ts';
import { dealMultAt, visitorMultAt } from './modifiers.ts';
import { effectPercent } from './percent.ts';
import type { GameState } from './state.ts';
import { dayChanges, holidayAt } from './systems/meta-time.ts';

const MS_PER_HOUR = 3_600_000;

export interface VisitorBuffView {
  readonly id: VisitorId;
  /** What it gives, %. */
  readonly percent: number;
  /** It gives nothing now: the day's fair or holiday already gives the most (`TEMPORARY_MAX`). */
  readonly idle: boolean;
  readonly until: number;
}

/** The visitor's buff running now; null without one. */
export function visitorBuffView(s: GameState): VisitorBuffView | null {
  const now = s.time.lastSeen;
  const b = s.boosts.visitor;
  if (b === null || now >= b.until || b.id === 'chumak') return null;
  const { id, until } = b;
  const lasting = VISITOR_LASTING[id];
  if (lasting.kind === 'cultureCost' || lasting.kind === 'cheapestCost')
    return { id, percent: effectPercent(lasting.cut), idle: false, until };
  const percent = effectPercent(visitorMultAt(s, now, lasting.kind === 'income' ? 'incomeMult' : 'gloryMult') - 1);
  return percent > 0
    ? { id, percent, idle: false, until }
    : { id, percent: effectPercent(lasting.mult - 1), idle: true, until };
}

/**
 * When the day's bonus that leaves no room for the buff of `id` is over (`TEMPORARY_MAX`): the fair for the income, the
 * holiday for the glory; now when none runs.
 */
export function ceilingEnd(s: GameState, id: VisitorId): number {
  const now = s.time.lastSeen;
  const tz = s.settings.tzOffsetMin;
  if (id === 'hanchar') return Math.max(now, s.boosts.fairUntil);
  const holiday = id === 'kobzar' ? holidayAt(now, tz) : null;
  return holiday === null ? now : holidayEnd(holiday, now, tz);
}

/** The deal of the day on building `id`, % of its income; 0 on the others. */
export const dealPercent = (s: GameState, id: BuildingId): number =>
  dealMultAt(s, s.time.lastSeen, id) > 1 ? effectPercent(DEAL.mult - 1) : 0;

/** When the holiday `id` running at `at` ends, in the player's zone. */
export const holidayEnd = (id: HolidayId, at: number, tzOffsetMin: number): number =>
  nextChange(at, (to) => dayChanges(at, to, tzOffsetMin).filter((t) => holidayAt(t, tzOffsetMin) !== id));

/** The first time `changes` finds after `from`: its span doubles from one hour (the content's spans all end). */
export function nextChange(from: number, changes: (to: number) => readonly number[]): number {
  for (let span = MS_PER_HOUR; ; span *= 2) {
    const [first] = changes(from + span);
    if (first !== undefined) return first;
  }
}
