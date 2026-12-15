---
paths:
  - "tests/**"
  - "**/*.{test,spec}.{ts,tsx}"
---
# Testing rules — SPEC §12

- Unit (Vitest) for `src/core` and `src/content` integrity: economy edge levels (0, 9/10, 24/25, 99/100), modifiers, offline equivalence (`applyOffline(dt)` ≈ integrated `tick()` within 0.1%), clock rollback → 0, forward jump → cap, prestige carry/reset, raids with fixed seed, save migrations from fixtures. Core coverage ≥ 90%.
- Big numbers: compare with a relative-tolerance helper, never `toBe` on floats.
- Time: pass `now` explicitly to core; fake timers only for platform/UI code.
- UI: Testing Library, query by role/label. Render code is checked by screenshots, not unit tests (except pure helpers: camera math, integer scale, path graph).
- E2E (Playwright, 390×844, Chromium with WebGL enabled): onboarding → first raid; reload → return window with the correct amount (fake clock); screenshot matrix per village × day/night via `?freeze&seed=&time=`. No `waitForTimeout`; role-based locators for DOM UI.
- A test must fail when the behaviour breaks. Assert outputs and events, not implementation calls. Delete tests that pass against an empty implementation.
- Test data via builders (`makeState({ ... })`); seeded randomness only.
- Never hard-code a balance number in a test (a retune breaks it): read it from the row / content.

## Unit specifics
- `tests/unit/core/__snapshots__/action-groups.test.ts.snap` holds digests (state + events) recorded against the single pre-ADR-020 `applyAction`: a changed digest is a behaviour change — never `vitest -u` it in a refactor; only a deliberate prestige/nets rule change re-records it (say so in the commit). The same holds for `raid-culture-groups.test.ts.snap` (raid and culture/hero actions, M8-02) and the daily/weekly golden schedule in `daily.test.ts.snap` (pinned again by `SCHEDULE_HASH`: re-record only for a deliberate pick-rule change, named in the commit). Both hash `v6View(state)` (`tests/unit/core/v6-view.ts`): a save bump that only adds fields strips them there, never re-records.
- A UI test that records what a lazy block sends wraps the store's `run` (lazy groups never go through `dispatch`) and reads the result's events (`RaidStarted`, `RaidClaimed`), not the opaque reducer closure.
- Economy tests mark all of their land's beats seen in their builders (`LAND1_BEAT_IDS`, `tests/unit/core/land1.ts`; save v6 refuses a beat of a land not lived in); a new debug preset joins `tests/unit/ui/debug-presets.test.ts` via `PRESETS` (every preset must be a state play can reach). A preset past a move (`state=moved`) keeps the earlier land's beats and carried army: the test checks the beats of the current land only (`beat.land`) and lets the army exceed the food only by what the move carried.
- jsdom: React listens for `webkitAnimationEnd` — dispatch both `animationend` names; `checkVisibility` is missing; fake timers also fake rAF + `performance` (count frames with `vi.getTimerCount()`).
- `tests/unit/lint/core-purity.test.ts` lints a virtual `src/core/…` path, so it applies `disableTypeChecked`; ESLint core-purity rules mirror `.claude/hooks/core-purity.mjs` — change both.
- A hero in a test: mark his beat seen (all of his land's beats, `LAND1_BEAT_IDS`) and store his level, as a save after his beat would; to see him arrive, leave his beat unseen and meet its trigger with an action.
- A lazy chunk renders after the DOM atlas fetch settles: a test that checks icons by `data-icon` stubs `fetch` with a never-settling promise (a rejected one leaves no icon element at all).
- Content/tool tests read frame names from generator metadata (`frameNames`), never from `public/atlases/` (CI runs tests before `pnpm sprites`).

## E2E harness
- Import `test`/`expect` only from `tests/e2e/helpers/test.ts` (ESLint `imports[test-fixture]`): it paces frames on the GPU and drains it on teardown. Default `frames: 'native'`; a paused clock draws one moment until `runFor`, then wait one rAF. Specs that step frames with `runFor` opt in with `test.use({ frames: 'clock' })`. Recheck the fixture on every Playwright upgrade (it relies on the clock assigning `window.requestAnimationFrame`, pinned 1.65.1).
- WebGL: keep `--use-angle=swiftshader --enable-unsafe-swiftshader`; never `--disable-gpu`. Assert a WebGL context + `__CK__.stats.drawCalls` before any pixel check.
- E2E serves a `--mode test` build from `dist-test/` on :4317 with `reuseExistingServer`: kill a leftover `vite preview` after source changes, or it serves stale atlases.
- `gotoReady` appends `ui=0` unless the URL has `ui=`; UI tests pass `ui=1`. `waitReady` allows 20 s; `body[data-ready="error"]` fails at once.
- `?freeze` freezes the render clock and the game clock (`FROZEN_NOW`, no loop). Fixed clock + new game: `advance` returns early for now ≤ lastSeen, so step the clock once after `waitReady` (progress.spec `newGame`); zone-dependent specs pin `test.use({ timezoneId: 'UTC' })` like CI.
- A hidden tab is an absence: `page.clock.install` + override `document.visibilityState` + dispatch `visibilitychange`; `clock.pauseAt` before coming back so later ticks do not move `lastSeen`.
- `?state=` presets are memory-only (cannot survive a reload): for reload/return flows or late chain steps, build the save with the core in Node (`createInitialState` + `applyAction`/`advance`, `encodeSave`) and seed `ck.save_a` once (raids.spec, quest-target.spec).
- Playwright loads `ui/debug/gameDebug.ts` in Node even for `import type {}`: it must not import `i18n/` (locale JSON needs an import attribute) — pass what it needs in from `App.tsx`. A module only debug code imports — and every lazy action-group reducer the debug `dispatch` routes to — must join `DEBUG_CHUNK` in `vite.config.ts`, or it gets its own chunk that startup.spec holds back (no HUD). A content module such a reducer reads that the save chunks also take (`content/monetization.ts`) joins `DEBUG_CHUNK` too, or the debug chunk imports `save-gate` and a fresh test boot fetches it (startup.spec).
- Purchase reload flows (`?store=`): the mock Play lives in the tab (`keptPlay`, `sessionStorage` `ck.debug.mockPlay`), so a reload is a restart — prove redelivery by reading that record (unfinished → finished), not only the slot. A failed save write (not a kill) = `page.evaluate` making `localStorage` `ck.save_*` `setItem` throw (gone with the reload); never block the record key (m8-flows). A torn/hung write (the real kill) is only the unit `storage.hang` model (`store.test.ts`).
- A save built in Node must pass the gate's cross-checks (grown `raidsDone` needs `raidsSent`): a refused seed shows «Збереження не відкривається» and `waitReady` times out — run `validateState` on it first.
- Actions without UI: `window.__CK_GAME__.dispatch(action)` (dev/test only). Taps are capped per second — under `setFixedTime` step the clock to tap more.
- A new game shows «Берег Дніпра» on its first tick: close it (`helpers/story.ts`). A spec that claims a raid must close the chest window.
- Half sheet: a click on a row below the visible part hangs at «stable» — open the sheet fully first. Finish the sheet's CSS transition before a shot. Status queries: scope to the region (two `role=status` live regions exist).
- World taps must hit open ground (`__CK__.plotAt` null), else the sheet opens. Camera: poll `__CK__.buildingAt(b)` non-null, then wait for `cameraSettled` (same `stats.cam` ≥ 3 frames) before reading or shooting; read the horizon from `horizonY`, never a ratio.
- Touch on a fake clock: drag via CDP `Input.dispatchTouchEvent`; Chrome delivers moves only at its next real frame — poll each move with `requestRealFrame` (camera.spec) before `runFor`; advance ≥ 3 frames (`SETTLE_MS`) before reading the camera.
- A paused clock (`pauseAt`, hidden-tab flows) also holds React's Suspense commit (a timer): a lazy chunk («Культура», «Ще» menu/pages) stays at «Завантаження…» — `clock.resume()` (or `runFor`) before opening one.
- Live scenes that depend on wall time (builders ≈ 25 s, glints) need `clock.install` without `?freeze`.
- Measure clipping by rendered extents (text `Range` rects, icon boxes) against the box with half a device px of tolerance, never `scrollWidth > clientWidth` on fractional boxes (both are whole px: a 103.28-px price read 104 > 103 on Linux, UI-15); a `Range` over a run with a fallback glyph returns one rect per font fragment, not per line.
- Linux-only failures (CI is ubuntu-26.04: glyphs on whole css px, font fallback): reproduce with `pnpm e2e:linux -- <spec> --project 390x844@3 --workers=1` (Docker; `tools/linux-e2e/`); it compares committed Linux baselines but never writes any into the repo — CI `update_snapshots` stays their only source. Run a new spec there before merging.
- Timeouts under load are usually SwiftShader contention: re-run with `--workers=1|2` before calling it real. Locally run the functional e2e + only the task's own `@screens`, `--workers=1`.

## Screenshots and baselines
- Real shots only via `pnpm e2e --grep @screens` (viewport emulation); headless Edge/Chrome `--screenshot` lays out at ≈ 480 css px and crops.
- `expectBaseline(page, name, mask?)` (`helpers/baseline.ts`): `toHaveScreenshot` only on Linux; elsewhere the frame goes to `reports/screens/<date>/baseline-<name>-<project>.png` — hash across local runs to check stability. It waits for `cameraSettled`.
- Every baseline pins clock (`setFixedTime` or a paused stepped clock), seed, `?freeze`, and `?still` where the UI animates. A live scene (no `?freeze`, e.g. the raid squad at the gate) is a baseline only via `gotoReadyPaused` (`install` + `pauseAt` BEFORE the load; the render clock starts at `performance.now()` when the world is made, so a clock running during the load moves every agent) and `expectBaseline(…, { pausedClock: true })` (a standing clock draws no frames, so no `cameraSettled`); then move it only with `runFor`. Never `runFor(0)` to load: Pixi's `Spritesheet.parse` nests `setTimeout(0)`, which the clock files 1 ms ahead.
- Pixel grid (`helpers/pixelGrid.ts`): no colour edge inside a `scale×scale` block, column phase from `split(cam).fracDevicePx`; it covers floor(css × dpr) px only (412@3.5 has a blended last row). PNGs via `tools/lib/png.ts` (no PNG dependency).
- Scene-wide checks are scoped: «never black» only on dark keys; «sky on palette» only above the clouds and where `shaftLevel` is 0 (full band: `sky-palette.test.ts`).
- A Playwright element screenshot inside the sheet's scroller captures only what is on screen: shoot a long tab as page shots, scrolling the scroller a screenful at a time (M5-16).
- Before merging an art/render task run its `@screens` and look at them; for a wide visual change dispatch the full CI matrix on the branch. Review-only shots go in a temporary `@screens @<tag>` spec, deleted before merge; dir helper `helpers/reports.ts`. Pixel guards that assert (seams, palette, grid — frames.spec) are permanent functional tests on the 3 phones; only their review shots sit behind `@screens`.
- Perf: `PERF=1 pnpm e2e --grep "settlement drag" --workers=1` → `reports/perf/<date>/m2.md`; `PROFILE=1` adds a `.cpuprofile` (build unminified into `dist-test` and start the preview first). Compare rows of one run (laptop runs vary ×2).
