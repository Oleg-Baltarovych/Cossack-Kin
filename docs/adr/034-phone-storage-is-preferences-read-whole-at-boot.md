# 034. The phone's storage is Capacitor Preferences, read whole at boot

- Status: Accepted (plan M9, 2026-12-30)
- Date: 2026-12-30
- Implements the M9 follow-ups of [016](016-device-preferences-outside-game-state.md) and [017](017-save-slot-choice-by-write-seq.md).

## Context
- In the Android shell the save, the kept copies, the prefs and the notifications' log lived in the WebView's localStorage, which the system may clear apart from the app's data.
- Preferences (SharedPreferences) is asynchronous. The game reads its prefs before the first frame, writes a save on `pagehide`, and copies or removes slots in an order that matters.
- ADR 017 expected one serialized write queue. A queue that waits for each answer would hold back the last save of a page that is being left: the answer to the write before it may never come.

## Decision
- `openStore(plugin)` reads every `ck.*` key once, before anything else in `main.tsx`, into memory. The same `KeyValue` the web has is served from there, so the saver, the prefs, the refused copies and the log keep one code path (`deviceStore()`).
- A write goes to the plugin in the caller's turn. The bridge runs plugin calls one by one in the order they were sent (one HandlerThread, Capacitor 8.6.3), and that is the queue.
- What a write returns settles with the disk's answer; a save, a purchase and «Почати заново» count only then. A refused write puts the memory back to what the disk holds.
- A storage that cannot be read throws on every touch, like a blocked localStorage: the game plays unsaved and writes nothing.
- Android's backup takes `CapacitorStorage.xml` alone.

## Consequences
- No progress moves from an old APK by itself: nothing was released on localStorage, and every debug APK is signed anew, so it is uninstalled first and the save goes by export and import. Code for the move would never have run.
- The web build pays for the choice of the store only; the plugin is a lazy, native-only chunk (`nativeInStart`).

## Alternatives
- Asynchronous storage through every caller: a second code path for prefs, copies and the reset, tested apart.
- Saves as files: atomic renames are not in the plugin, and two slots with checksums already cover a torn write.
