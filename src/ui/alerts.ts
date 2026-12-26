// The notification sources (platform/notifications.ts, M3-16, M5-18, M6-12): each core timer list with its text in the
// player's language. «Загін повернувся» reads the start table; «сіть повна» the land table of the nets (`netAlerts` is
// empty outside such a land, and every way into one waits for its table — i18n/lands.ts). «Щоденна нагорода чекає» is
// `dailyAlert.ts`'s; «Комора майже повна» counts from the state's last moment, so the planner plans again on every pause.
import { RAIDS } from '../content/raids.ts';
import { NETS } from '../content/villages/velykyi-luh.ts';
import { raidAlerts } from '../core/raid-selectors.ts';
import { storageAlerts } from '../core/return-selectors.ts';
import { netAlerts } from '../core/systems/village-mechanics/nets.ts';
import { t } from '../i18n/index.ts';
import { alertSource, type AlertSource } from '../platform/notifications.ts';
import { DAILY_ALERT } from './dailyAlert.ts';

export const ALERTS: readonly AlertSource[] = [
  alertSource('raid', RAIDS.maxSlots, raidAlerts, ({ count }, { settings: { lang } }) => ({
    title: t(lang, 'ui.raids.notify.title', { count }),
    body: t(lang, 'ui.raids.notify.body', { count }),
  })),
  alertSource('net', NETS.maxNets, netAlerts, ({ slot }, { settings: { lang } }) => ({
    title: t(lang, 'ui.nets.notify.title', { n: slot + 1 }),
    body: t(lang, 'ui.nets.notify.body'),
  })),
  DAILY_ALERT,
  alertSource('storage', 1, storageAlerts, (_, { settings: { lang } }) => ({
    title: t(lang, 'ui.storage.notify.title'),
    body: t(lang, 'ui.storage.notify.body'),
  })),
];
