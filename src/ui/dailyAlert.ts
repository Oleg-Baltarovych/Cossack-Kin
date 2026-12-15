// «Щоденна нагорода чекає» (SPEC §3.9; plan M8 §0, M8-16): the calendar's notification source, defined for M6 and
// switched OFF — it is not in `ALERTS` (ui/alerts.ts), so the planner never schedules it and no start script carries
// it. Switching it on in M6 is four changes, not one line: (1) shift the timer out of the quiet hours (it is local
// 00:00 now); (2) plan only after the player's opt-in; (3) a global ≤ 2 notifications a day across every source — the
// planner has none today, only each source's `max`; (4) move its text keys to the start table (the planner is start
// code; they sit in the lazy `daily` area table now). The calendar cycles for good (7 steps, then step 0 again), so
// the timer never runs out.
import { calendarAlerts } from '../core/systems/daily.ts';
import '../i18n/areas/daily.ts';
import { t } from '../i18n/index.ts';
import { alertSource } from '../platform/notifications.ts';

export const DAILY_ALERT = alertSource('daily', 1, calendarAlerts, (_, { settings: { lang } }) => ({
  title: t(lang, 'ui.calendar.notify.title'),
  body: t(lang, 'ui.calendar.notify.body'),
}));
