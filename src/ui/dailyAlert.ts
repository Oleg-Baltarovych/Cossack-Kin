// «Щоденна нагорода чекає» (SPEC §3.9; M8-16, on since M6-12): the calendar's notification source. Its timer is local
// 00:00 of the next day with a step to take, so the planner's quiet hours bring it at 08:00. The calendar cycles for
// good (7 steps, then step 0 again): the timer never runs out. Its text is in the start table (the planner is start code).
import { calendarAlerts } from '../core/systems/daily.ts';
import { t } from '../i18n/index.ts';
import { alertSource } from '../platform/notifications.ts';

export const DAILY_ALERT = alertSource('calendar', 1, calendarAlerts, (_, { settings: { lang } }) => ({
  title: t(lang, 'ui.calendar.notify.title'),
  body: t(lang, 'ui.calendar.notify.body'),
}));
