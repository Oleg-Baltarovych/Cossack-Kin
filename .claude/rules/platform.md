---
paths:
  - "src/platform/**"
  - "capacitor.config.ts"
  - "android/**"
  - "ios/**"
---
# Platform rules (Capacitor, ads, storage, notifications) — SPEC §4, §9.4, §9.5, §15

- Core and UI depend on interfaces (`AdsService`, `StorageService`, `NotificationService`, `Analytics`, `PrefsService`, `Haptics`, `BackButton`), never on Capacitor plugins directly. Each has a web/mock implementation.
- Ads: rewarded only. Reward only on the `rewarded` result (or instantly with an active `noAds` entitlement, ADR 010); `dismissed`/`failed` give nothing and show "Реклама недоступна". Google UMP consent before the first ad request; daily caps per placement (SPEC §4) enforced in core.
- Analytics: only the events from SPEC §13, no personal data, respects consent. Event names are a typed union.
- Notifications: only after the player opts in; ≤ 2 per day; cancel/reschedule on resume.
- Lifecycle: `pause` → save; `resume` → `applyOffline` → return window.
- Storage: two rotating save slots + checksum (SPEC §9.5); each slot write is atomic.
- Verify plugin APIs and Capacitor-version compatibility from installed typings / official docs (context7), not memory.
- Never commit or read keystores, `key.properties`, `.env*`. Real AdMob ids come from build config; test ids in dev.
- Store/policy-facing changes (ads, analytics, notifications, permissions, data collected) → `platform-reviewer`.

## As built
- A hidden tab is an absence: `driveGame` stops the loop while hidden/pagehide (throttled background timers would otherwise count as online time — no caps, no return window).
- `createLoop.start` goes through `resume`, so a loaded save resumes like a return; it writes the device zone via `setSettings({ tzOffsetMin })` when it differs.
- The saver always writes the slot that was NOT just loaded/written; a «newer» save disables saving. Debug `?state=` presets and `?freeze` play in memory and never touch `ck.save_a/b`. One tab runs the game (Web Lock `cossack-kin-game`).
- Autosave listens to `store.onEvents` (one write per commit, `byPlayer` or not) and writes at once after `RaidStarted`/`RaidClaimed`/`StateReplaced`.
- Device prefs are written only by the tab that owns the game: main.tsx claims the tab first, then hands the claim itself to `startAppPrefs(claim)` (only `'owner'` writes; app-prefs.test) (a second tab, `OtherTab`, or `?frames` keep them in memory); `appPrefs()` without main.tsx (unit tests) is memory defaults.
- Settings page transfer (UI-12): export file = an `<a download>` blob link (CSP-safe, no `showSaveFilePicker`); the clipboard may be missing or denied → a line, never a throw; a file over `IMPORT_MAX_CHARS` is refused (`tooLarge`) before `file.text()`, the paste field's `maxLength` is that bound + 1 (a longer paste still reads «too large»); one `Transfer` per saver (`busy` outlives the page).
- Import/reset (UI-05, `transfer.ts`): decode only through `importSave` (never a hand parse); `loadLang` before `store.replace`; `resume` the imported state (clock gates) before replacing; the write is the saver's own (`writeNow` shares autosave's write of the same state object — never `save` twice). Reset erases the game keys first (`StorageService.erase`, never `clear()`). Import/reset run one at a time (`busy`) and read the clock after their awaits. Nothing here touches `ck.prefs`.
- Notification plan (`startNotifications`, one planner for every `AlertSource` in `ui/alerts.ts` — raids, nets; a new alert kind is a new source, never a second planner): per source schedule `<id>.0…k-1` first (same id replaces), then cancel leftover ids up to its `max` (never a gap), serialised in one promise chain, only `at > now()`. Replan on a raid start/claim, a net set/haul, `StateReplaced`, a language change, every resume and once at boot. A source's text keys stay in the start table (`uk.json`): the planner is start code. The whole replan is in try/catch — never throw into store delivery.
- M6 adapter: int ids via a stable table, inexact scheduling only (no `SCHEDULE_EXACT_ALARM`), adapter-owned channel (plan M3 «Відкладено після M3»).
- Mock analytics (M5-18): dev/test only, loaded by `installGameDebug` as its own lazy chunk — never import it statically from start code or put it in `__debug` (the test build's start scripts sit ≈ 2 KB under 500 KB: +1.7 KB failed startup.spec). A module-level `new Map(…)` survives tree-shaking even in a dead `__CK_DEBUG__` branch's import: compute lookups inside functions.
- Stale deploy: `chunkReload.ts` reloads once per tab session on `vite:preloadError`.
- Haptics (UI-04): only `startHaptics` (lifecycle.ts) pulses — one per `onEvents` batch with `byPlayer` (M5-18: a tick's «Господар» buys never pulse) by `hapticOf`: never with `StateReplaced`; an absence alone earns nothing, and the `ReturnClaimed` an action's own absence tick credits is no claim (M5-21 #1); `webHaptics` skips before `userActivation.hasBeenActive` (Chrome logs an intervention otherwise, e.g. on `__CK_GAME__.dispatch`).
- Web back (UI-04, `back.ts`): the guard entry is pushed/dropped in a microtask (a chest closing as its beat opens keeps one guard); our own `history.back()` fires a `popstate` that is not a back press (`dropping`). Boot on an old guard (reload with a window open) steps back off it — Chromium keeps that step same-document (back.spec). Chrome may skip a guard pushed without user activation (a window that opened on its own before any tap) on its Back button; the Capacitor `backButton` (M9) has no such limit.
- Web back safety valve: stop waiting for our step's `popstate` only once history is off every guard (`DROP_WAIT_MS` or the next `guard(true)`); never adopt the guard history still stands on — a slow step's late `popstate` would then close a window (it did, under load, in the unit suite). `pushState` stays in try/catch (Safari rate limit): unarmed → the next `guard()` retries. Forward onto our guard adopts it (and drops it if nothing is open).
- M9 async storage (UI-05 review): a saver epoch + one serialized write queue; `erase` awaits writes in flight (`await last?.done`) and drops writes of an old epoch; pause autosave around a reset; test with a deferred storage. `seq` must stay monotone — the boot trusts it first (ADR 017).
- M9 back on Capacitor: `guard(on)` adds/removes the `backButton` listener (empty stack → Android's default, to the background; a listener that is always on makes Back dead — Play quality); replace the `appBackButton()` factory; predictive back (Android 13+). Haptics: `VIBRATE` in the merged manifest, `@capacitor/haptics` impact/notification (check 12 ms on a device), `Haptics.available` from the plugin. Settings transfer: the blob link and the clipboard become `@capacitor/share|filesystem|clipboard`; `claimTab` must yield `owner` when Locks refuse (iframe, itch demo) or prefs never persist.
- An action the player cannot redo after a closed tab (a move, a legacy rank, the tribute, a net set or hauled, a raid start/claim) emits an event in autosave's `IMPORTANT` set — add a new one there with its test (`autosave.test.ts`).
