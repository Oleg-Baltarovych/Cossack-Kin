// The timer of «Комора майже повна». A module of its own: only the lazy notification planner reads it (ui/alerts.ts).
import { NOTIFY } from '../content/meta-time.ts';
import { steadyModifiers } from './modifiers.ts';
import type { GameState } from './state.ts';

/**
 * «Комора майже повна» (SPEC §3.9, ADR 027): `NOTIFY.storeShare` of the player's own offline limit after the state's last
 * moment — read when the player leaves.
 */
export function storageAlerts(state: GameState): readonly { readonly at: number }[] {
  return [{ at: state.time.lastSeen + steadyModifiers(state).offlineCapSec * NOTIFY.storeShare * 1000 }];
}
