// Vibration (SPEC §6.7 Q10, §9.4; plan M4.5 UI-04): on by default, only on the player's actions — a short pulse on a
// purchase, a slightly longer one on «Забрати» (and «Переселитися», M5-15; the tribute, M5-16; «Витягти», M5-17), one per batch of events (one action), never from an absence or a
// replaced state: `startHaptics` hands over only the player's batches (`byPlayer`, M5-18), and a replaced state vetoes. Gated by the device pref `vibration` (ADR 016). `navigator.vibrate` where it exists (not on
// iOS web — the settings page says «недоступно»), in the Android app too: the WebView has it once the manifest asks for
// `VIBRATE` (M9-04), so no plugin. The batch → kind rule is pure (`hapticOf`);
// lifecycle.ts subscribes it to the store.
import { HAPTICS } from '../content/juice.ts';
import type { GameEvent } from '../core/events.ts';

export type HapticKind = keyof typeof HAPTICS;

export interface Haptics {
  /** The device can vibrate at all (the settings switch shows «недоступно» when not). */
  readonly available: boolean;
  pulse(kind: HapticKind): void;
}

/** M8-08: a daily quest swapped for pysanky — a purchase pulse and an important save (autosave.ts). */
export const DAY_SPENDS: readonly GameEvent['type'][] = ['DailyRerolled'];
const BUY: ReadonlySet<GameEvent['type']> = new Set([
  'BuildingUpgraded',
  'SichUpgraded',
  'CossackHired',
  'CultureBought',
  'HeroLevelled',
  'LegacyBought',
  ...DAY_SPENDS,
]);
/**
 * The player's day-bound claims (M8-08): the calendar, the daily/weekly quests and their chest, any rewarded placement
 * paid — a «Забрати» pulse, and an important save (autosave.ts) — they cannot be redone after a closed tab.
 */
export const DAY_CLAIMS: readonly GameEvent['type'][] = [
  'CalendarClaimed',
  'DailyClaimed',
  'DailyBonusClaimed',
  'WeeklyClaimed',
  'WeeklyChestOpened',
  'AdRewarded',
];
const CLAIM: ReadonlySet<GameEvent['type']> = new Set([
  'QuestClaimed',
  'RaidClaimed',
  'ReturnClaimed',
  'Resettled',
  'TributeClaimed',
  'NetsHauled',
  ...DAY_CLAIMS,
]);
/**
 * The one pulse a batch of events earns: a claim beats a purchase; nothing with a replaced state. An absence alone earns
 * nothing (no purchase in it); the player's first purchase after a gap no resume covered still pulses — its own tick
 * carries `OfflineApplied` (M5-21 #1) — but the report that tick credits on its own is no claim of the player's.
 */
export function hapticOf(events: readonly GameEvent[]): HapticKind | null {
  if (events.some((e) => e.type === 'StateReplaced')) return null;
  // An absence applied in the action's own tick credits a waiting report by itself (`creditReport`): that
  // `ReturnClaimed` is not the player's «Забрати» — a real claim never carries an absence.
  const away = events.some((e) => e.type === 'OfflineApplied');
  if (events.some((e) => CLAIM.has(e.type) && !(away && e.type === 'ReturnClaimed'))) return 'claim';
  if (events.some((e) => BUY.has(e.type))) return 'buy';
  return null;
}

/** What `webHaptics` reads of `navigator` (both members are missing on some browsers). */
export interface VibrateNavigator {
  readonly vibrate?: (pattern: VibratePattern) => boolean;
  readonly userActivation?: { readonly hasBeenActive: boolean };
}

/** Whether this browser can vibrate at all (iOS web cannot, Q10): the settings switch then says so and stays off. */
export function canVibrate(nav: VibrateNavigator = navigator): boolean {
  return typeof nav.vibrate === 'function';
}

/**
 * `navigator.vibrate`, while `enabled()` (the pref). Before the page saw a tap the browser refuses (and logs an
 * intervention) — a pulse then is skipped; real player actions always come after one.
 */
export function webHaptics(nav: VibrateNavigator, enabled: () => boolean): Haptics {
  const vibrate = nav.vibrate?.bind(nav);
  return {
    available: canVibrate(nav),
    pulse(kind) {
      if (!vibrate || !enabled() || nav.userActivation?.hasBeenActive === false) return;
      vibrate(HAPTICS[kind]);
    },
  };
}
