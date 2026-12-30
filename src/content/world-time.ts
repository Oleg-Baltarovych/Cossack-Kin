// The world's clock (SPEC §6.3; ADR 031; owner 2026-12-30): a day of the village lasts an hour, so one visit to the game
// sees the light change. Only the look, the sounds and the visitors' hours follow it; quests, the calendar, holidays,
// the deal and the notifications keep the player's own day (`settings.tzOffsetMin`).
export const WORLD_DAY = {
  /** How long a day of the world lasts, ms. */
  lengthMs: 3_600_000,
  /**
   * The world's minutes at :00 of every hour: noon. People open the game (and notifications come) on round hours, and
   * a midnight there would show them the night every time.
   */
  atHour: 12 * 60,
} as const satisfies { readonly lengthMs: number; readonly atHour: number };
