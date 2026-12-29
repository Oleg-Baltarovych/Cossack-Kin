# 027. Local notifications: Capacitor plugin in a native chunk, consent, shared cap, quiet hours

- Status: Accepted (owner, 2026-12-18: M6 plan Q9 = default; SPEC §3.9, §9.4)
- Date: 2026-12-18
- Builds on: [003](003-capacitor-web-first.md), [012](012-raids-model.md), [016](016-device-preferences-outside-game-state.md), [021](021-ads-billing-adapters-and-entitlements.md)

## Context
- SPEC §3.9 promises «Козаки повернулися», «Комора майже повна», «Щоденна нагорода чекає» — only with the player's consent, ≤ 2 a day; §14 M6: «сповіщення приходять на Android».
- M3/M5/M8 built one planner (`startNotifications` over `AlertSource`s: raids, nets; the calendar source defined but off) and a mock `NotificationService`. The planner caps each source by its own `max` only; there are no quiet hours and no consent.
- Android 13+ asks a runtime permission (`POST_NOTIFICATIONS`); after two refusals the system stops asking. Play reserves exact alarms (`SCHEDULE_EXACT_ALARM`, `USE_EXACT_ALARM`) for alarm/calendar apps.

## Decision
- **Plugin:** `@capacitor/local-notifications` 8.3.1 (official, MIT, peer `@capacitor/core >= 8`, no install scripts; 9.x is for Capacitor 9). Imported only by `platform/localNotifications.ts`, loaded by `import()` on native (`check:dist` `nativeInStart`). Int ids through an append-only table; inexact scheduling with `allowWhileIdle`; an adapter-owned channel; no exact-alarm permission in the merged manifest (`tools:node="remove"` if the plugin declares one).
- **Planner (start code), three changes:** quiet hours — an alert in [22:00, 08:00) local moves to 08:00 (`NOTIFY` in content); one shared cap ≤ 2 per local day after the move, by source priority raids > nets > calendar > storage, the rest not planned; consent — without it every id is cancelled and nothing is planned. Sources: raids, nets, the calendar (`ui/dailyAlert.ts` joins `ALERTS`, its keys move to the start table) and a new «Комора майже повна» (`lastSeen + offline cap × share`).
- **Consent:** `ck.prefs` v2 adds `notify: 'unset' | 'on' | 'off'` (ADR 016: a new key bumps `v`; v1 reads as `unset`). An in-game card after the first claimed raid (M6-19) asks first; only «Так» opens the system prompt; a refusal or «Ні» → `off`; a switch in Settings, with an explanation when the system permission is denied.
- **Device gate:** the owner checks consent, quiet hours, the cap, Doze delivery, tap → game, reboot (M6-18).

## As built (M6-12)
- **The planner is a lazy chunk** (`ui/notifier.ts`: planner, sources, mock), not start code as decided above: in the start it cost ≈ 2.8 KB against the task's 900 B. Native and dev/test load it at boot; the web production build never does.
- **Alerts only for absence.** On screen nothing stays scheduled: the plan is made when the page is hidden and all is cancelled at boot and on every return (an alarm set on screen rang during play and used up the day's cap). The permission is read on screen, so leaving sends its calls in the same turn and waits for nothing; the bridge runs them in order. While hidden a store event (an ad's reward, a purchase) or a changed consent plans again. Runs never overlap; one failed call stops no other. Cost: an app killed while on screen (a crash) leaves no alerts.
- **Planned only with consent and the system's `granted`**: a permission taken away reads as `prompt`. A cancel covers every id of the int table, retired ones too.
- **The day's cap counts what was already shown** (this ADR was silent): the adapter keeps `[id, at]` of its schedules in `ck.notify` (device only, 2 days); a planned alert whose time has passed counts as shown, one cancelled before its time does not. An alert already due is dropped, not moved.
- Local time is the device's own zone at the alert's moment (DST-safe), not `tzOffsetMin`.
- 8.3.1 traps: a notification is exact by default (`isExactNotification: false` is required, else the «Alarms & reminders» settings open); `schedule` opens the system prompt by itself (the planner reads the permission first); its manifest declares `SCHEDULE_EXACT_ALARM` (removed in ours). It adds its own channel «Default». After a reboot it sets the alerts still ahead again and skips a one-shot whose time passed while the phone was off (`LocalNotificationRestoreReceiver.kt`: `isTriggered()` → `continue`; the «15 s after boot» branch below it is for repeating ones): such an alert never comes, yet it counts in its day's cap.

## Alternatives considered
- System prompt at first start — §3.9 and Play guidance; a refused prompt is hard to undo.
- Cap per source only — up to 2 × sources a day; breaks §3.9.
- Dropping alerts in quiet hours — a raid back at 03:00 would never be announced.
- Consent in `GameState.settings` — device data in the save and the export (ADR 016).
- Exact alarms — Play policy; minutes late are fine for an idle game.

## Consequences
- Positive: one planner, all limits testable in Node; the plugin never reaches the web build or the start.
- Negative / trade-offs: a new dependency and permission (Data safety: none collected); OEM background killers may delay alerts; prefs v2 migration.
- Follow-ups: iOS after Android; Capacitor Preferences for `ck.prefs` (M9); `platform.md` lines (M6-20).
