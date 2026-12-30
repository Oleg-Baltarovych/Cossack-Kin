// The native notification service (ADR 027, M6-12, SPEC §9.4) over the subset of `@capacitor/local-notifications` it uses
// (`LocalNotificationsLike`, checked against the installed 8.3.1 typings in localNotifications.ts) — so it runs on a
// fake plugin in unit tests. Lazy: only localNotifications.ts imports it, and only on native. What the 8.3.1 sources
// make it do:
//   prompt   `schedule` itself opens the system permission prompt when the permission is not granted: the planner reads
//            `permission()` first (Android ends the process when it is taken away) — a prompt only from the player's «Так».
//   order    the bridge runs the calls one by one in the order they were sent: the channel, then the alert, no waiting —
//            a page being left may never get an answer.
//   exact    a notification is exact unless `isExactNotification: false`; an exact one opens the «Alarms & reminders»
//            settings on Android 12+. Always inexact (Play policy), `allowWhileIdle` for Doze.
//   past     an `at` already gone fires at once: never sent.
//   cancel   leaves a shown notification in the shade: `removeDeliveredNotificationsById` clears it (stale on return).
import type { NotificationPermission, NotificationService } from './notifications.ts';
import type { KeyValue } from './storage.ts';

export interface LocalNotificationsLike {
  schedule(options: {
    notifications: {
      id: number;
      title: string;
      body: string;
      channelId: string;
      isExactNotification: false;
      schedule: { at: Date; allowWhileIdle: true };
    }[];
  }): Promise<unknown>;
  cancel(options: { notifications: { id: number }[] }): Promise<void>;
  removeDeliveredNotificationsById(options: { ids: number[] }): Promise<void>;
  createChannel(channel: { id: string; name: string; importance: 3 }): Promise<void>;
  checkPermissions(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
}

/**
 * The plugin's int id of every alert id. Append-only: a planned notification outlives an app update, so a number is
 * never changed or given to another id. A source that may plan more gets new numbers at the end.
 */
export const INT_IDS: Readonly<Record<string, number>> = {
  'raid.0': 1,
  'raid.1': 2,
  'raid.2': 3,
  'net.0': 4,
  'net.1': 5,
  'calendar.0': 6,
  'storage.0': 7,
};

/** The Android channel. Its id is for good (the player's own settings of the channel hang on it). */
const CHANNEL_ID = 'village';
/** Importance «default»: a sound, no heads-up banner over what the player does. */
const CHANNEL_IMPORTANCE = 3;

/** What was scheduled, and for when: `[id, at][]`, on the device only (never in the save). */
export const NOTIFY_LOG_KEY = 'ck.notify';
/** An alert this old is in no local day the planner still counts. */
const LOG_KEEP_MS = 2 * 24 * 3_600_000;
type Log = readonly (readonly [id: string, at: number])[];

export interface AdapterOptions {
  readonly now: () => number;
  /** The channel's name in the player's language (shown in the system settings). */
  readonly channelName: () => string;
  readonly storage: () => Pick<KeyValue, 'getItem' | 'setItem'>;
}

function readLog(open: AdapterOptions['storage']): Log {
  try {
    const parsed: unknown = JSON.parse(open().getItem(NOTIFY_LOG_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((e: unknown): Log => {
      const [id, at]: readonly unknown[] = Array.isArray(e) ? (e as unknown[]) : [];
      return typeof id === 'string' && Object.hasOwn(INT_IDS, id) && Number.isFinite(at) ? [[id, Number(at)]] : [];
    });
  } catch {
    return [];
  }
}

const stateOf = (display: string): NotificationPermission =>
  display === 'granted' || display === 'denied' ? display : 'prompt';

export function notifyAdapter(plugin: LocalNotificationsLike, o: AdapterOptions): NotificationService {
  let log = readLog(o.storage);
  let channel: string | null = null;

  /** Written before the bridge is called. `id` has a new plan (or none): its earlier one goes — unless its time has come: that one was shown. */
  const note = (id: string, at?: number): void => {
    const now = o.now();
    log = log.filter(([i, t]) => t > now - LOG_KEEP_MS && (i !== id || t <= now));
    if (at !== undefined) log = [...log, [id, at]];
    try {
      Promise.resolve(o.storage().setItem(NOTIFY_LOG_KEY, JSON.stringify(log))).catch(() => undefined);
    } catch {
      // Not kept: the day's limit is counted from this session alone.
    }
  };
  const intId = (id: string): number => {
    const n = INT_IDS[id];
    if (n === undefined) throw new Error(`no int id for the notification ${id} (INT_IDS)`);
    return n;
  };
  /** The channel, once and again when its name changed (a language switch): creating it anew renames it. */
  const openChannel = async (): Promise<void> => {
    const name = o.channelName();
    if (name === channel) return;
    channel = name;
    try {
      await plugin.createChannel({ id: CHANNEL_ID, name, importance: CHANNEL_IMPORTANCE });
    } catch (error) {
      channel = null;
      throw error;
    }
  };

  return {
    async schedule(id, at, title, body) {
      const n = intId(id);
      if (at <= o.now()) return;
      note(id, at);
      const opened = openChannel();
      const sent = plugin.schedule({
        notifications: [
          {
            id: n,
            title,
            body,
            channelId: CHANNEL_ID,
            isExactNotification: false,
            schedule: { at: new Date(at), allowWhileIdle: true },
          },
        ],
      });
      const [, result] = await Promise.allSettled([opened, sent]);
      if (result.status === 'rejected') note(id);
      await sent;
      await opened;
    },
    async cancel(id) {
      const n = intId(id);
      note(id);
      await Promise.all([
        plugin.cancel({ notifications: [{ id: n }] }),
        plugin.removeDeliveredNotificationsById({ ids: [n] }),
      ]);
    },
    ids: () => Object.keys(INT_IDS),
    permission: async () => stateOf((await plugin.checkPermissions()).display),
    requestPermission: async () =>
      stateOf((await plugin.requestPermissions()).display) === 'granted' ? 'granted' : 'denied',
    shown: () => log.filter(([, t]) => t <= o.now()).map(([, t]) => t),
  };
}
