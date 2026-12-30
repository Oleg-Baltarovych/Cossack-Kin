// The Capacitor side of the notifications (ADR 027, M6-12): binds the plugin to its adapter. A lazy chunk — `ui/game.ts`
// imports it only when the Capacitor bridge says native; the web never loads it (`check:dist` `nativeInStart`).
import { LocalNotifications } from '@capacitor/local-notifications';
import type { GameStore } from '../core/store.ts';
import '../i18n/areas/notify.ts';
import { t } from '../i18n/index.ts';
import type { NotificationService } from './notifications.ts';
import { deviceStore } from './storage.ts';
import { notifyAdapter, type LocalNotificationsLike } from './notifyAdapter.ts';

// The installed 8.3.1 typings are the check that the adapter's subset matches the plugin.
const plugin: LocalNotificationsLike = LocalNotifications;

export const nativeNotifications = (store: Pick<GameStore, 'getState'>, now: () => number): NotificationService =>
  notifyAdapter(plugin, {
    now,
    channelName: () => t(store.getState().settings.lang, 'ui.notify.channel'),
    storage: deviceStore,
  });
