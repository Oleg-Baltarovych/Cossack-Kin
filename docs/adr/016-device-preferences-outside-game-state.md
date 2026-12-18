# 016. Device preferences live outside GameState

- Status: Accepted (owner 2026-11-29; plan `docs/plans/2026-11-29-m4.5-ui-refresh.md`, Q1)
- Date: 2026-11-29

## Context
- M4.5 ships real settings (SPEC §10.5, §6.8): «менше руху», «більший текст», vibration, music and SFX volumes, plus save export/import and reset (§9.5).
- `GameState.settings` holds `lang`, `numberFormat`, `tzOffsetMin` (v3+). Any new field there is a save bump + migration + fixture (rules/save.md), and it would travel with an exported save.
- Motion, text size and vibration are about the device and the person holding it, not the game: a save moved to another phone must not switch on larger text there; a reset must not undo an accessibility choice.
- The DOM already keys reduced motion off `html[data-motion]`; render has a `setLessMotion` setter; `uiScale` is a pure function of the viewport.

## Decision
- A separate, versioned record in the platform layer: `src/platform/prefs.ts`, key `ck.prefs`, shape `{ v: 1, motion: 'system' | 'less' | 'full', text: 'normal' | 'large', vibration: boolean, music: 0…10, sfx: 0…10 }`.
- `PrefsService { load(): Prefs; save(p: Prefs): void }`: web = `localStorage` (synchronous, read before the first frame so the UI scale is right at once); memory = tests and debug presets; Capacitor Preferences in M9.
- Parsed as untrusted input: size limit, exact keys, enums and bounds, no `__proto__`; anything wrong → defaults, never a throw, never a blocked boot. A newer `v` → defaults in memory, not overwritten; a record over the size limit is treated the same (it is never parsed, so it may be a newer one) (UI-03 review).
- The key set is exact on purpose (untrusted input): **any new key bumps `v`** — an additive key at the same `v` reads as damaged and is replaced with the defaults on the next change.
- M9 (Capacitor Preferences is async), decided now: **hydrate at boot** — `PrefsService.init(): Promise<void>` awaited in `main.tsx` `start()` next to `initGame()` (before the first render; palette/scale/motion apply right after it), `load()` stays synchronous afterwards. Rejected: keeping prefs in WebView `localStorage` on device — workable for low-value settings, but it splits device data over two stores and the OS may clear WebView storage alone. `Preferences.clear()` would wipe the saves too: a reset/import removes specific keys only, never `clear()`.
- Not part of the save, the export, or a reset. Language and number format stay in `GameState.settings`.
- Debug URL params (`?still`, `?state=`, `?freeze`) overlay prefs in memory and never write them.
- One reader in the UI (`ui/prefs.ts`, external store + `usePrefs`) drives the effects: `html[data-motion]` (an explicit choice beats `prefers-reduced-motion`; CSS keys only on the attribute), `html[data-text]` + `uiScale(…, text)`, `world.setLessMotion`, the haptics gate. Core never sees prefs.

## Alternatives considered
- Fields in `GameState.settings` — a v6 bump for non-game data; travels with exports and resets.
- Separate keys per pref — no single version, no atomic write, harder to validate.
- Read prefs only from the system (`prefers-reduced-motion`, OS font size) — the pixel font needs whole device-px steps, and the player must be able to override the system.

## Consequences
- Positive: no save change in M4.5; exports stay pure game data; accessibility choices survive resets and imports.
- Negative / trade-offs: a second persisted record with its own parser and tests; a cleared browser storage loses both together anyway.
- Follow-ups: Capacitor Preferences adapter (M9); notification opt-in (M6) joins `ck.prefs` with a `v` bump of its own — **decided 2026-12-18 (ADR 027):** `ck.prefs` v2 adds `notify: 'unset' | 'on' | 'off'`, a v1 record migrates with `notify: 'unset'` (not reset to defaults); SPEC §6.8, §9.4, §9.5, §10.5, §14 updated in UI-01; CONTEXT §4 line added.
