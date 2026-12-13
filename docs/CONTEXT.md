# Козацький хутір — Working Context

> Orientation map for AI agents and humans: read this first instead of exploring. Keep it terse (≤ 20 KB).
> Update it in the same change that alters structure, systems, commands or decisions. Area-specific traps live in
> `.claude/rules/*.md` (load automatically for matching paths); per-task history lives in `docs/plans/` and git.
> Last updated: 2026-12-13 (M8-09 bot side: daily claims, free sinks, `--profile ads`; retune pending).

## 1. Status
- **M5 (Краї і престиж) accepted (M5-23, qa-lead 2026-12-10)** with one condition: the owner's manual web check (also M4.5's) and the phone fps/cold-start check. Plan `docs/plans/2026-12-04-m5-lands-prestige.md` (deferred items: «Відкладено після M5», under M5-22). Built: see §3.
- **Budgets:** prod start 471 449 B after M8-10 (`save-gate` 23 211, `save-migrations` 6 716, lazy `admobNative` 17.9 KB, `AdButton` 6.7 KB); save code lazy since M8-04 (gate ceiling `SAVE_GATE_CEILING_BYTES` 24 817); ceiling 491 000, M8 target ≤ 487 000. `pnpm balance --check` **red since M8-09's bot (17 gated rows, retune pending)** — free seeds 1/2/3: land 1 4.5/4.5/5 d, land 2 5.5/6.5/6.5 d, slot 3 day 17/never/17, pysanky ≈ 15/day; ads ≤ 1.25× free; 60 days ≈ 3.1 s CPU per profile (`--profile free --no-daily --no-sinks` = the pre-M8 run, metrics.csv byte for byte). Land-2 days are session-quantized (±0.5 d); bot blind spots in SPEC §12.3.
- **Earlier:** M0–M4.5 done/accepted (open: M2-29 phone fps + cold start, M3-20, M4-19).
- **M8 🚧 (monetization + daily calendar/daily+weekly quests from M6):** plan `docs/plans/2026-12-10-m8-monetization.md` approved 2026-12-10 (Q1–Q18 defaults; Android debug shell in M8); M8-01…06 merged (SPEC, ADR 021–024, lazy raid/culture, content, save v7, refused save, daily/weekly, ads core); M8-06b save v8 (`ads.at`, ADR 022 am. 1); M8-07 Capacitor 8.6.3 + AdMob 8.5.1, `android/` debug shell, `AdsService`; M8-08 UI M8a; M8-10 shop core on `feat/m8-10-shop-core` (before M8-09: the bot needs the sinks). Then M7 and the rest of M6.
- **Order (owner's MVP):** M8, then M7 and the rest of M6. MVP = M0, M-ART, M1–M5, M8 with lands 1–2 (SPEC §14). Repo `Oleg-Baltarovych/Cossack-Kin` is public.

## 2. Repo map
Layout per SPEC §9.1. Root: `package.json` (pnpm 12.21, Node ≥ 24), `capacitor.config.ts` (`com.cossackkin.game`, `webDir` dist), `.env.example` (native ad ids), `pnpm-workspace.yaml` (supply-chain settings), `tsconfig.{base,app,tools,tests}.json`, `vite.config.ts` (`START_CHUNK`, `__debug` group), `vitest.config.ts`, `playwright.config.ts`, `eslint.config.js`, `.github/`.
```
src/
  core/      pure logic: big, rng, state (GameState v8; gate in save/gate.ts), levels, economy, modifiers (modifierSources → fold),
             advance, offline (tick/resume/applyOffline), actions (`applyWith`, `applyAction`), auto-buy («Господар», run by store),
             events, store (`run`, `dispatch`, `onEvents(events, byPlayer)`), selectors + raid/culture/hint/hud/tab/return-selectors,
             lazy kray-selectors + land-view, percent, systems/{army,bloom,culture,prestige,raids,quests,story,reward,visitors,
             village-mechanics/{wind,nets,nets-actions}, raids-actions, culture-actions, daily (picks, `weekAt`, «Ще» dot), day-roll (start: roll-over in advance), daily-actions + spend (lazy: `applyDaily`, `spendPysanky`), ads (lazy: `adOffer`, `applyAds` with the platform's `AdRights`), shop (lazy: `applyShop`, `sinkOffer`)}, daily-selectors (lazy views), action-groups (applyAny: bot/debug/tests), save/{checksum, encode (start: saver), export (lazy: export format), gate+decode+load+migrate (`save-gate` chunk), migrations 001–006 (`save-migrations` chunk)}
  content/   all numbers: lands.ts (`LANDS`, `landOf`, `nextLand`, `BuildingIdOf<L>`), economy, pacing, story, quests, rewards, raids,
             relics (per land), culture, heroes, effects, juice, agents, variants, prestige.ts (`PRESTIGE`, `RESETTLE`, `KRAY_OPENS`),
             legacy-tree.ts, monetization.ts (`ADS`, `CALENDAR`, `SINKS`, `PRODUCTS` — no prices, `COSMETICS`; M8); villages/khortytsia.{ts,layout,paths} (land 1), villages/velykyi-luh.{ts,layout,far} (land 2: `NETS`,
             `WATER`; layout lazy via `render/world.ts`)
  render/    Pixi world: App.ts, world.ts (`worldOf`/`buildWorld`, sheet cache by URL), atlases, viewport, camera, clock, zones, cull,
             bridge.ts (selectors + events only), scene, screenMap, plotHit, layers/ (§6.2), lightMap, atmosphere/, fx/, agents/, debug/
  ui/        React DOM: App.tsx (+ GameUi), Hud (+ lazy hudFit/HudExplain), Panel (5 tabs + sheet), Rows, QuestStrip, StoryModal, windows;
             lazy chunks: Raids + RaidChest (`raidChunks.ts`, preloaded), RaidMap, Culture/CultureTree, Sources, MoreMenu + pages,
             Kray + KrayLegacy, Nets, LandView (`landView.ts`); frames.ts + FrameArt, icons/atlasSource, prefs, backStack, motion,
             pageWindow, alerts.ts (`AlertSource`s: raids, nets), resettleRows.ts (lazy), debug/{gameDebug,loader}
  platform/  loop (10 Hz), lifecycle (driveGame), storage, saves, prefs (`ck.prefs`, ADR 016), autosave (`IMPORTANT`), singleTab,
             chunkReload, notifications (mock; one planner over `AlertSource`s), haptics (`byPlayer` only), analytics (mock, lazy,
             debug only), back, transfer + refusedSave (lazy), ads (`AdsService`, `MockAds`, runtime web/native pick),
             admob + admobNative (lazy, native only: UMP → init → load, offer watcher)
  audio/     empty until M7
  i18n/      index.ts (t, formatBig, formatDuration, `loadLang`, `addStrings`), lands.ts (`loadLandStrings`), locales/{uk,en}.json,
             settings.*, area tables `<area>.{uk,en}.json` via areas/{raids,culture,about,prestige,land.velykyi-luh,daily,shop}.ts
assets-src/  palettes/master.json (+ land palettes `<land>.json`) · gen/lib (recipes, `sich-material.ts`) · gen/<atlas>/ generators
             (khortytsia, velykyi-luh, people, sky, ui, loot, culture, nav, map, ui-frame, debug) · luts/gen.ts
public/      atlases/, luts/ — generated, git-ignored, never edited
tools/       build-sprites, contact-sheet, anim-strip, land-preview (`sprites:land`), build-luts, check-dist, balance-sim +
             lib/balance/{sim,report,culture-policy,legacy-policy,monetization-policy,seeds}, capture-save (`--land2`, `--shop`), linux-e2e/, hello-core
tests/       unit/{core,content,render,tools,ui,i18n,lint,e2e-helpers} · e2e/specs · e2e/helpers · e2e/__screenshots__ (Linux) ·
             fixtures/saves/v1–v8.json + v6-land2, v8-shop (immutable) · fixtures/golden
docs/        SPEC.md · SPEC-REVIEW.md · CONTEXT.md · AI-WORKFLOW.md · adr/ · plans/ · art/ (ART-BIBLE, palette, LICENSES)
.claude/     rules/ · agents/ · skills/ · hooks/ (guard-paths, core-purity, format)
android/     Capacitor 8 shell (debug, M8-07; generated by `cap add`, stock .gitignore); release in M9 · ios/ after Android
```
Commands: see `CLAUDE.md` «Commands» (single source).

## 3. Systems (SPEC §3, milestones §14)
| System | Milestone | Status |
|---|---|---|
| scaffold, integer scale, low-res target, debug params, `@screens`, security baseline, CI | M0 | ✅ |
| atmospheric slice: generators, sky/LUT, shafts, water, weather, night, quality tiers | M-ART | ✅ `assets-src/gen/`, `render/atmosphere/` |
| economy (farm + Sich), kharch/defence, wind, infantry + passive glory, store, `advance`, saves, return window, `pnpm balance` | M1 | ✅ |
| living village: continuous world, tiers + construction, camera/zoom, sheet, agents, story beats, chain + chores, juice | M2 | ✅ open items (phone fps, cold start) |
| raids: slots, board, rumours, relics + pity, map, chest, treasury, squad on the scene, save v4 | M3 | ✅ open items — `systems/raids.ts`, `raid-selectors.ts`, `Raids/RaidMap/RaidChest/Treasury` |
| culture (2 branches), 3 heroes, `modifierSources`, sources window, heroes on the scene, night light map, save v5 | M4 | ✅ — `systems/culture.ts`, `culture-selectors.ts`, `Culture/CultureTree/Sources`, `render/lightMap.ts`; SPEC §3.5 |
| UI skin + refresh: `ui-frame` sheet, 2-row HUD, 5 tabs, «Ще» pages, settings, best-buy hints, larger text | M4/M4.5 | ✅ — `ui/theme.ts`, `frames.ts` + `FrameArt`, `hint-selectors`, `tab-selectors`; SPEC §6.1 |
| lands & prestige: land 2, Bloom, resettle, regalia, legacy tree, save v6, «Край», «Сіті», land view | M5 | ✅ M5-23 — `content/lands.ts`, `systems/{prestige,bloom}.ts`, `village-mechanics/nets*`, `kray-selectors.ts`, `ui/components/{Kray,KrayLegacy,Nets,LandView}.tsx`; SPEC §3.6/§3.7 «Як збудовано в M5» |
| meta: achievements, stork, real notifications, weather/seasons, news, visitors (daily calendar/quests moved to M8) | M6 | — |
| audio | M7 | — |
| daily calendar + daily/weekly quests · ads (AdMob rewarded, UMP) M8a · shop + Play Billing + pysanky sinks M8b · save v7 · Android debug shell | M8 | 🚧 M8-01…04b done — `content/monetization.ts`, pools + `CALENDAR` in `quests.ts`, save v7/v8 (migrations 006/007, save code lazy ADR 023/024); M8-05 core: `systems/{day-roll,daily,daily-actions,spend}.ts`, `daily-selectors.ts`; M8-06 ads core: `systems/ads.ts`, fair day (`fairMultAt`, `advance` cut); M8-07 `platform/{ads,admob,admobNative}.ts`, `android/`; M8-08 `ui/{adsHost,adPlace}.ts`, `components/{AdButton,Daily}.tsx`; M8-10 `systems/shop.ts` |
| polish, en, a11y, Android release | M9 | — |
Legend: — not started · 🚧 in progress · ✅ done.

## 4. Key decisions (details in `docs/adr/README.md`)
- Pixi v8 world in a low-res target + React DOM UI (001); pure core, one analytic `advance()` (002); Capacitor web-first, no backend (003); art by code + art-director gate (004); synthesized audio (005).
- Rewarded ads only, caps in core (006/010); shop (010, SPEC §4): pysanky the one premium currency, ad-free = instant rewards under the same caps, never power, bounds ads ≤ 1.5×, payer ≤ 1.75×, entitlements from Play only.
- Settlement = farm + suburb + Sich; lands follow the Host's path Khortytsia → Nova Sich (007). Supply chain (008): exact versions, no dependency build scripts, 3-day release age, SHA-pinned CI, strict CSP.
- Pacing & variety (009, SPEC §2.4–2.6): novelty every session in week 1, daily after — measured by `pnpm balance`; variety only from seed + time.
- Continuous world (011): one world per land (`worldOf(land)`; a land change restarts the render app), 1920 px, zones as x-ranges; tabs follow the camera; 2 integer zooms; camera never in `GameState`.
- Raids (012, SPEC §3.4): power snapshot; outcome rolled at `startRaid`; `returnAt` an `advance` breakpoint; preview = grant; relics append-only and per land, pity moves on the claim (v6), threshold per current land.
- Culture & heroes (013, SPEC §3.5): glory currency, ranked nodes, no respec, derived unlocks; `modifierSources` folded by `collectModifiers` and read by the UI breakdown; raid time fixed at start.
- UI skin (014, SPEC §6.1): oak + рушник; crimson = selection, gold = buy/claim now only, ochre = headings, green = gains, `crimson 5` + icon = shortage; parchment for documents. Night light map inside the grade (015). Device prefs in `ck.prefs`, outside the save (016). Save slot = higher write `seq` (017).
- **Prestige (018, built M5):** `resettle` = `resettlePreview` walking `RESETTLE` (`carry`/`grow`/`reset`/`credit`); regalia granted only on the move; legacy tree 4 ranked nodes («Господар» — store-run auto-buy, online only); tribute = source `lands` + a glory pool claimed by action; glory prices × `land.gloryScale`; land 2's Bloom → `noNextLand` until land 3 (M10+); «Край» opens with the church in land 1; no raid-slot node (Q6).
- **Lands & save v6 (019, built M5):** `village` a union by land id (own building ids, mechanic `wind` | `nets`); completed lands = the lands before the current one; nets: water = pure `(seed, 30-min slot)`, catch and ducats fixed at `setNets`, `until` a breakpoint, catch moves only on the haul; land strings and layout lazy.
- **Lazy action groups (020, built M5-08b):** one skeleton `applyWith(state, now, type, act)`; `applyAction` (start), `applyPrestige`/`applyNets`/`applyRaids`/`applyCulture` (M8-02) outside the start; `store.run(apply, now)`; lazy UI imports its group's reducer, bot/debug/tests use `applyAny` (`core/action-groups.ts`); no registry; import-guard test.
- **Ads & billing (021, M8):** Capacitor 8, AdMob 8.x, cdv-purchase 13.20 (PBL 9); native adapters lazy, web prod mocks `off`; UMP before first load (not S1, not `noAds`); grant → awaited save → finish, idempotent by token hash; entitlements from Play at each start; prices only from Play. **Save v7 (022):** calendar, daily/weekly (count goals, carry), sparse ad caps, `fairUntil` (outside `steadyModifiers`), shop, purchases cache, `RaidRoll.hurries`; no «+1 raid slot» legacy node ever. **v8 (022 am. 1):** `ads.at` per placement — 30 s from `max(at)`, the gift's 2 h from `at.gift`. **Save decode in a boot chunk (023, accepted 2026-12-11):** gate + decode + `chooseSave` → `save-gate`, migrations → `save-migrations`, loaded by `bootGame` only with a non-empty slot; core sync (`chain` arg); chunk failure → `unavailable`, never fresh. **Refused save (024, M8-04b):** a whole-checksum save the gate/migration refuses is not damage — kept in `ck.save_refused_*` (one `_prev` level), never written over; no readable slot → lazy «Збереження не відкривається»; a copy that cannot be kept → saving off; Settings «Відкладене збереження».
- Quests (SPEC §3.10): chain «Наказ кошового» + chores (M2); daily/weekly + 7-day calendar (M8-05): the day/week rolls over only in `advance`/`applyOffline` (monotone, bases at the period start), picks need the system ready and room left (tiers, ranks, hero levels), claims/views lazy (`applyDaily`). Ads (M8-06): offer = grant (one `place` step); `noAds` proof vs the platform's live rights, never the save cache. Shop (M8-10): a token hash grants once; slot 3 and offline ranks (source `shop`, fold ≤ 24 h) read `shop.owned`. Names: «Козацький хутір» / «Cossack Kin»; applicationId `com.cossackkin.game`.

## 5. Conventions
- Docs: SPEC and SPEC-REVIEW in Ukrainian; code, identifiers, comments, commits, ADRs, agent/skill files in English. Markdown is hand-formatted (Prettier ignores `*.md`, `docs/`, `.claude/`).
- i18n keys `area.village.entity.field`; `uk` default, `en` second. Requirements are referenced by SPEC section and task ID (`M5-07`).
- Plans: one file per milestone or feature in `docs/plans/`; a task's «Результат» ≤ 5 lines (built, commits, deviations, open items). Detail goes to the PR and git, traps to `.claude/rules/`.
- PR flow: `main` is protected; branch → PR → required checks → merge commit (`docs/AI-WORKFLOW.md`, `/ship`).
- New trap → a short imperative line in the `.claude/rules/*.md` matching its files; only cross-cutting ones in §6; a real decision → ADR.

## 6. Cross-cutting gotchas
- **Windows dev machine:** hooks are Node scripts (no bash/jq); Git Bash heredocs with quotes break — use the Write tool or script files. Python writes CRLF in text mode — use `newline=''`, then `pnpm format`.
- **Node and pnpm:** Node 26 locally (CI 24); pnpm via `npm i -g`; `corepack enable` fails with EPERM — don't retry. Node runs `.ts` directly: erasable-only tools code, relative imports end in `.ts`.
- **Lint escapes:** only `eslint-disable-next-line <rule> -- <reason>`; a file-wide `/* eslint-disable */` silences the report about itself — catch it in review.
- **`?freeze` ignores saves** (a frozen game is fresh/preset): reload/save flows use `page.clock.setFixedTime` + a save built in Node (`presetState`/`encodeSave`), seeded once (sessionStorage guard).
- **Debug hooks (dev/test only, compiled out of `dist/`):** `window.__CK__` (render: `stats`, `land`, `plotAt`, `buildingAt`, `atlases()`), `window.__CK_GAME__` (`dispatch` — any `Action`, routed to its group; `notifications()`, `bestBuy(mode)`, `prefs.get/set`, `transfer.*`); `__CK_VERSION__`. Params beyond `CLAUDE.md`: `?noswatch`, `?land=<village>` (no-game shots), `?water=low|mid|high|flood`, `state=luh` (land 2, two nets, tribute piled), `state=bloom`, `state=tiers&tier=N&land=velykyi-luh`, `?frames`, `?lightprobe`. `document.body.dataset.ready` = `"1"` after the first frame, `"error"` on a failed atlas load.
- **DOM pixel snap (UI-06):** icons and nine-slices share one layout watcher (`ui/hooks/observeLayout.ts`). `frameSnap` is measured on emulated DSF only — re-check on Android WebView (M9) and WKWebView. A box with a repeated piece has an even logical width (`repeatFits`).
- **Cold start (ADR 023, opt-in):** `PERF=1 COLD_LABEL=<label> pnpm e2e --grep "cold start" --project 390x844@3 --workers=1` → `reports/perf/<date>/cold-start.md`. Laptop runs drift ×1.3 between sessions: compare builds only interleaved in one session.
- **Android shell (M8-07):** `pnpm build && pnpm exec cap sync android`, then `cd android && ./gradlew assembleDebug` (JDK 21 + SDK 36). AdMob app id: Gradle `-PadmobAppId` (a release task fails without a well-formed one; debug = Google's test id). Debug shell: `VITE_ADMOB_TEST=1 pnpm build` (Google's test unit; `VITE_UMP_DEBUG_GEOGRAPHY=EEA` for the consent check); a release needs `VITE_ADMOB_REWARDED_ID` in `.env.production.local`, else no ads; the opt-in's marker `__CK_ADS_TEST__` fails `pnpm check:dist --release` and the Android release tasks (`.env.example`). Web: `?ads=off|ready|fail|noads` (dev/test); `state=daily` (every offer ready, day 2) / `state=return2` (its return window).
- **CI shape:** push/PR → «Check, build» (typecheck → test → lint → format:check → sprites → build → `pnpm security`), «Secret scan (gitleaks)», «e2e (functional)» (no `@screens|@perf`; skipped for docs-only). `e2e-full` (7 jobs incl. `@screens`; 412 as 2 shards) nightly at 02:00 UTC if main changed, and on dispatch. Artifact `e2e-reports` (7 days).
- **Culture and «Край» dots are derived** (UI memory for «Край»): a persisted `seen` would be a save change.
- **Screenshot baselines (Linux only):** compared only on Linux, under `tests/e2e/__screenshots__/`. Regenerate: Actions → CI → Run workflow (branch, `update_snapshots`) → download every `screenshot-baselines-*` artifact → per file take the one copy that differs from the branch's base (`main`, not `HEAD`); never copy the artifacts over each other in turn (each shard holds the whole folder, M5-15); stop if two shards differ → review → commit. With no PNG committed the run uses `--ignore-snapshots`.

## 7. SPEC index (`docs/SPEC.md`)
Read only the section you need: `grep -n "^##" docs/SPEC.md`, then read that range.
| § | Line | Topic |
|---|---|---|
| 0 | 15 | instructions for Claude Code (stage gates, core purity, balance, i18n, screenshots, art gate) |
| 1–2 | 28 | vision, pillars, loops, pacing + novelty + bounds, 2.4 discovery calendar (land 2 in M5), 2.5 story beats (+ Bloom beats), 2.6 seeded variety |
| 3 | 177 | zones, currencies, buildings, taps, army/raids (+ relics per land), culture/heroes, 3.6 prestige (M5 model + «Як збудовано в M5»), 3.7 lands + nets/water (+ as built), offline + `ReturnReport`, meta, 3.10 quests |
| 4 | 500 | monetization: principles, pysanky, shop + sinks, rewarded placements/caps, billing, onboarding |
| 5 | 588 | art direction: 320–400 px, sizes, palette, font, code-generated art |
| 6 | 629 | visuals: screen + UI as built through M5 (HUD + over-limit, tabs, «Край», «Сіті», land view, gold rule), skin, layers, atmosphere, characters, buildings, village life, juice, a11y |
| 7 | 806 | audio |
| 8 | 841 | tech stack |
| 9 | 862 | architecture: repo tree, data flow + store + events (+ M5 actions, `byPlayer`), GameState v3–v6 + migrations, platform interfaces, saves, modifiers |
| 10–11 | 1133 | UX flows (onboarding, tabs incl. «Край» as built in M5, settings), localization |
| 12 | 1167 | quality: tests, e2e, balance sim (+ lands 1–2 bot, blind spots), performance budgets (start after M5, land-2 world) |
| 13 | 1226 | analytics events (+ mock M5) |
| 14 | 1237 | roadmap M0 … M10 (+ M4.5 DoD, M5 row) with acceptance criteria; status 2026-12-10; MVP |
| 15–17 | 1286 | release & store, cultural notes, questions |

Art: `docs/art/ART-BIBLE.md` (style source of truth), `docs/art/palette.png`, `assets-src/palettes/master.json`.
