// Vibration (SPEC §6.7 Q10, §9.4; plan M4.5 UI-04): on by default, only on the player's actions — a short pulse on a
// purchase, a slightly longer one on «Забрати» (and «Переселитися», M5-15; the tribute, M5-16; «Витягти», M5-17), one per batch of events (one action), never from an absence or a
// replaced state. Gated by the device pref `vibration` (ADR 016). Web: `navigator.vibrate` where it exists (not on
// iOS web — the settings page says «недоступно»); Capacitor Haptics in M9. The batch → kind rule is pure (`hapticOf`);
// lifecycle.ts subscribes it to the store.
import { HAPTICS } from '../content/juice.ts';
import type { GameEvent } from '../core/events.ts';

export type HapticKind = keyof typeof HAPTICS;

export interface Haptics {
  /** The device can vibrate at all (the settings switch shows «недоступно» when not). */
  readonly available: boolean;
  pulse(kind: HapticKind): void;
}

const BUY: ReadonlySet<GameEvent['type']> = new Set([
  'BuildingUpgraded',
  'SichUpgraded',
  'CossackHired',
  'CultureBought',
  'HeroLevelled',
  'LegacyBought',
]);
const CLAIM: ReadonlySet<GameEvent['type']> = new Set([
  'QuestClaimed',
  'RaidClaimed',
  'ReturnClaimed',
  'Resettled',
  'TributeClaimed',
  'NetsHauled',
]);
const NEVER: ReadonlySet<GameEvent['type']> = new Set(['OfflineApplied', 'StateReplaced']);

/** The one pulse a batch of events earns: a claim beats a purchase; nothing with an absence or a replaced state. */
export function hapticOf(events: readonly GameEvent[]): HapticKind | null {
  if (events.some((e) => NEVER.has(e.type))) return null;
  if (events.some((e) => CLAIM.has(e.type))) return 'claim';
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
