// The player's «Так» to notifications (ADR 027, M6-12): the card (NotifyCard.tsx) and the Settings switch ask the system the
// same way, and only from a press. A refusal of the system is the player's «Ні»: the pref says what will really come.
import { NOTIFY } from '../content/meta-time.ts';
import type { NotificationPermission } from '../platform/notifications.ts';
import { appPrefs } from './prefs.ts';
import type { TransferHost } from './transferHost.ts';

/** The notifications of a page that can show them. */
export type NotifyHost = NonNullable<TransferHost['notify']>;

/** The rules of `NOTIFY` the player is told, as i18n params. */
export const NOTIFY_RULES = { perDay: NOTIFY.perDay, quietStart: NOTIFY.quietStart, quietEnd: NOTIFY.quietEnd };

/** The system prompt (none if it has the answer already), then the pref; rejects when the service did not load. */
export async function askNotify(notifier: NotifyHost): Promise<NotificationPermission> {
  const permission = await (await notifier).service.requestPermission();
  appPrefs().set({ notify: permission === 'granted' ? 'on' : 'off' });
  return permission;
}
