// The page's notifications (ADR 027, M6-12): the planner over the game's sources (ui/alerts.ts) and the service it plans
// into. A lazy chunk of its own: `ui/game.ts` loads it on native, and in dev/test for the mock's plan; the production web
// build never does — it could show nothing (the start budget, ui.md). The plugin's adapter is one more chunk behind it.
import type { GameStore } from '../core/store.ts';
import {
  mockNotifications,
  startNotifications,
  type NotificationService,
  type NotifyMode,
  type PlannedNotification,
} from '../platform/notifications.ts';
import { ALERTS } from './alerts.ts';
import { appPrefs } from './prefs.ts';

export interface Notifier {
  readonly service: NotificationService;
  /** Plans again (App: each pause and resume of the page). */
  readonly replan: () => void;
  /** Dev/test: the mock's plan. */
  readonly planned: () => readonly PlannedNotification[];
}

/**
 * Starts the planner once for the page. Its first plan may come before the saved language's table: the plan of the
 * first resume (App drives the loop only then) has the right words.
 */
export async function startNotifier(
  store: GameStore,
  now: () => number,
  native: boolean,
  mode: NotifyMode,
): Promise<Notifier> {
  const mock = mockNotifications(mode);
  const service = native ? (await import('../platform/localNotifications.ts')).nativeNotifications(store, now) : mock;
  const { replan } = startNotifications(store, service, ALERTS, { now, prefs: appPrefs() });
  return { service, replan, planned: () => mock.planned() };
}
