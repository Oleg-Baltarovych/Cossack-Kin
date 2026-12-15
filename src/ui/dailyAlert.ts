// «Щоденна нагорода чекає» (SPEC §3.9; plan M8 §0, M8-16): the calendar's notification source, defined for M6 and
// switched OFF — it is not in `ALERTS` (ui/alerts.ts), so the planner never schedules it and no start script carries
// it. M6 switches it on with the permission, the ≤ 2-a-day limit and the quiet hours: then it joins `ALERTS`, and its
// text keys move to the start table (the planner is start code; these sit in the lazy `daily` area table now).
import { calendarAlerts } from '../core/systems/daily.ts';
import '../i18n/areas/daily.ts';
import { t } from '../i18n/index.ts';
import { alertSource } from '../platform/notifications.ts';

export const DAILY_ALERT = alertSource('daily', 1, calendarAlerts, (_, { settings: { lang } }) => ({
  title: t(lang, 'ui.calendar.notify.title'),
  body: t(lang, 'ui.calendar.notify.body'),
}));
