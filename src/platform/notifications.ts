// Local notifications (SPEC §9.4, §3.9; ADR 027; plan M3 §0.1 П6, M3-16; M5-18, M6-12). The planner: alerts are for the
// player who is away. While the page is visible nothing is scheduled; when it is left, every alert source — a list
// «timers → text» (ui/alerts.ts) — is planned under the rules of `NOTIFY`: quiet hours, at most `perDay` a local day over
// all sources (`planAlerts`), nothing without consent (`ck.prefs` `notify`) and the system's permission. The service is
// the Capacitor adapter on native (`localNotifications.ts`, a lazy chunk); the production web build has none; dev/test
// keep the plan in `mockNotifications` (`window.__CK_GAME__.notifications()`, ui/debug/gameDebug.ts).
import { NOTIFY, type NotifySource } from '../content/meta-time.ts';
import type { GameState } from '../core/state.ts';
import type { GameStore } from '../core/store.ts';
import type { Prefs } from './prefs.ts';

export type NotificationPermission = 'granted' | 'denied' | 'prompt';

/**
 * SPEC §9.4. Ids are strings here (`raid.<n>`, `net.<n>`, `calendar.<n>`, `storage.<n>`); the adapter owns their int
 * ids, the inexact scheduling and the Android channel (notifyAdapter.ts).
 */
export interface NotificationService {
  /**
   * Plans one notification at `at` (ms); the same id replaces the earlier one. Sent to the system in the caller's own
   * turn (the app may be gone after it); needs the permission — the planner asks `permission()` first.
   */
  schedule(id: string, at: number, title: string, body: string): Promise<void>;
  cancel(id: string): Promise<void>;
  /** Every id that may still be scheduled, an earlier version's too: what the planner cancels. */
  ids(): readonly string[];
  permission(): Promise<NotificationPermission>;
  /** The system prompt — only from a press of the player's (the card, the Settings switch). */
  requestPermission(): Promise<Exclude<NotificationPermission, 'prompt'>>;
  /** When the alerts already shown were due (ms, at least today's): they count in the day's limit. */
  shown(): readonly number[];
}

export interface PlannedNotification {
  readonly id: string;
  readonly at: number;
  readonly title: string;
  readonly body: string;
}

/**
 * `?notify=` (dev/test): `off` — no notifications in the UI, as the web production (baselines stay put); `ask` — the
 * system has not asked yet and will grant; `denied` — it refuses.
 */
export type NotifyMode = 'off' | 'ask' | 'denied';

/** The dev/test service: nothing is shown; `planned()` is the current plan, in `at` order. */
export interface MockNotifications extends NotificationService {
  planned(): readonly PlannedNotification[];
}

export function mockNotifications(mode: NotifyMode = 'off'): MockNotifications {
  const plan = new Map<string, PlannedNotification>();
  let permission: NotificationPermission = mode === 'denied' ? 'denied' : 'prompt';
  return {
    schedule(id, at, title, body) {
      plan.set(id, { id, at, title, body });
      return Promise.resolve();
    },
    cancel(id) {
      plan.delete(id);
      return Promise.resolve();
    },
    ids: () => [...plan.keys()],
    permission: () => Promise.resolve(permission),
    requestPermission: () => {
      permission = mode === 'ask' ? 'granted' : 'denied';
      return Promise.resolve(permission);
    },
    shown: () => [],
    planned: () => [...plan.values()].sort((a, b) => a.at - b.at),
  };
}

/** A notification's moment (ms) and its player-facing text. */
export interface Alert {
  readonly at: number;
  readonly title: string;
  readonly body: string;
}

/** One kind of alert: its id prefix (ids `<id>.0…max-1`), the most it can plan at once, and its alerts now. */
export interface AlertSource {
  readonly id: NotifySource;
  readonly max: number;
  readonly alerts: (state: GameState) => readonly Alert[];
}

/** A source from the core's timers and their text (the UI fills it from i18n in the player's language). */
export function alertSource<A extends { readonly at: number }>(
  id: NotifySource,
  max: number,
  timers: (state: GameState) => readonly A[],
  text: (alert: A, state: GameState) => { readonly title: string; readonly body: string },
): AlertSource {
  return { id, max, alerts: (state) => timers(state).map((a) => ({ at: a.at, ...text(a, state) })) };
}

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;

/** The device's local time minus UTC (minutes) at `ms` — by its zone's rules, so a clock change ahead counts. */
const deviceOffsetAt = (ms: number): number => -new Date(ms).getTimezoneOffset();

/**
 * What to schedule now (SPEC §3.9, ADR 027). Every alert still ahead of `now`; one due in the quiet hours moves to their
 * end; then, by `NOTIFY.priority` and in time order inside a source, each takes one of its local day's `perDay` places
 * while there is one — the alerts `shown` today hold theirs. Ids `<source>.0…k-1`.
 */
export function planAlerts(
  sources: readonly AlertSource[],
  state: GameState,
  now: number,
  shown: readonly number[],
  offsetAt: (ms: number) => number = deviceOffsetAt,
): PlannedNotification[] {
  const { quietStart, quietEnd, perDay, priority } = NOTIFY;
  const local = (ms: number): number => ms + offsetAt(ms) * MIN_MS;
  const dayOf = (ms: number): number => Math.floor(local(ms) / DAY_MS);
  const awake = (at: number): number => {
    const hour = local(at) / HOUR_MS - dayOf(at) * 24;
    if (hour >= quietEnd && hour < quietStart) return at;
    const end = (dayOf(at) + (hour < quietEnd ? 0 : 1)) * DAY_MS + quietEnd * HOUR_MS;
    // The offset of the morning itself: the clocks may change in the night.
    return end - offsetAt(end - offsetAt(at) * MIN_MS) * MIN_MS;
  };
  const taken = new Map<number, number>();
  const take = (at: number): boolean => {
    const n = (taken.get(dayOf(at)) ?? 0) + 1;
    if (n > perDay) return false;
    taken.set(dayOf(at), n);
    return true;
  };
  shown.forEach(take);
  return priority.flatMap((id) =>
    sources
      .filter((s) => s.id === id)
      .flatMap((s) => s.alerts(state).slice(0, s.max))
      .filter((a) => a.at > now)
      .map((a) => ({ ...a, at: awake(a.at) }))
      .filter((a) => take(a.at))
      .map((a, n) => ({ ...a, id: `${id}.${String(n)}` })),
  );
}

export interface Notifications {
  /** The page was left (hidden): plans every alert, the calls sent before this returns if the last ones have ended. */
  readonly leave: () => void;
  /** The page is on screen (also at boot): nothing stays scheduled; the system's permission is read again. */
  readonly back: () => void;
}

export interface PlannerOptions {
  readonly now: () => number;
  /** The device prefs: alerts only while `notify` is `on` (the UI's `appPrefs()`). */
  readonly prefs: {
    readonly get: () => Pick<Prefs, 'notify'>;
    readonly subscribe: (listener: () => void) => () => void;
  };
  readonly offsetAt?: (ms: number) => number;
}

/**
 * The planner of the page, for its whole life; it does nothing before `leave` or `back`. While the player is away the
 * plan follows what can still change — a reward or a purchase that arrives over the hidden page, the answer to the
 * system's prompt. Runs never overlap: a change during one starts one more after it, from the newest state. The
 * permission is read while the page is on screen, so leaving waits for nothing. A call that fails stops no other, and
 * nothing here can throw into the store's event delivery.
 */
export function startNotifications(
  store: Pick<GameStore, 'getState' | 'onEvents'>,
  service: NotificationService,
  sources: readonly AlertSource[],
  { now, prefs, offsetAt }: PlannerOptions,
): Notifications {
  let away = false;
  let busy = false;
  let again = false;
  let allowed = false;
  /** `allowed` may be old: read it with the next run. */
  let stale = true;
  const readPermission = async (): Promise<void> => {
    stale = false;
    allowed = false;
    try {
      allowed = (await service.permission()) === 'granted';
    } catch (error) {
      stale = true;
      throw error;
    }
  };
  const run = async (): Promise<void> => {
    const reading = stale ? readPermission() : null;
    // Only a plan needs the answer; a cancel must not wait for it.
    if (away && reading) await reading.catch(() => undefined);
    const plan =
      away && allowed && prefs.get().notify === 'on'
        ? planAlerts(sources, store.getState(), now(), service.shown(), offsetAt)
        : [];
    const kept = new Set(plan.map((p) => p.id));
    const calls = await Promise.allSettled([
      ...plan.map((p) => service.schedule(p.id, p.at, p.title, p.body)),
      ...service
        .ids()
        .filter((id) => !kept.has(id))
        .map((id) => service.cancel(id)),
      reading,
    ]);
    for (const c of calls) if (c.status === 'rejected') console.warn('notifications: a call failed', c.reason);
  };
  const update = (): void => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    void run()
      .catch((error: unknown) => {
        console.warn('notifications: planning failed', error);
      })
      .finally(() => {
        busy = false;
        if (!again) return;
        again = false;
        update();
      });
  };
  let consent = prefs.get().notify;
  prefs.subscribe(() => {
    const next = prefs.get().notify;
    if (next === consent) return;
    consent = next;
    stale = true;
    update();
  });
  store.onEvents(() => {
    if (away) update();
  });
  return {
    leave: () => {
      away = true;
      update();
    },
    back: () => {
      away = false;
      stale = true;
      update();
    },
  };
}
