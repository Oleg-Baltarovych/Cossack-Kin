# Козацький хутір — Working Context

> Orientation map for AI agents and humans: read this first instead of exploring. Keep it terse (≤ 20 KB).
> Update it in the same change that alters structure, systems, commands or decisions. Area-specific traps live in
> `.claude/rules/*.md` (load automatically for matching paths); per-task history lives in `docs/plans/` and git.
> Last updated: 2026-12-16 (M7-07).

## 1. Status
- **M5 accepted (M5-23)** pending the owner's web check (also M4.5's) and phone fps/cold start; deferred: «Відкладено після M5» (M5 plan).
- **Budgets:** prod start 473 163 B after M7-07 (`save-gate` 23 294, `audio` 17 391 ≤ 19 391, songs `khortytsia` 3 283 ≤ 4 283, `velykyi-luh` 3 149 ≤ 4 149; `playStore` 163 KB native only); save code lazy (ceiling `SAVE_GATE_CEILING_BYTES` 24 817); ceiling 491 000, aim ≤ 487 000; M7 Δ ≤ 400 (used 398). `pnpm balance --check` **green** (M8-09 retune); ads ≤ 1.25×, payer ≤ 1.43× free (gate 1.75); 60 d ≈ 3.3–3.8 s CPU/profile (free/ads/payer). Land-2 days session-quantized (±0.5 d); bot blind spots: SPEC §12.3.
- **Earlier:** M0–M4.5 done/accepted (open: M2-29 phone fps + cold start, M3-20, M4-19).
- **M8 accepted (M8-21, 2026-12-15)** except device ACs 2/4/5/12 (M8-17: owner's Play/AdMob setup); plan `docs/plans/2026-12-10-m8-monetization.md` (ADR 021–024, save v8).
- **M7 (audio) in progress:** plan `docs/plans/2026-12-15-m7-audio.md` (01–07 done, M7-07 listening pending; G1 passed 2026-12-16); then M6 rest. MVP = M0, M-ART, M1–M5, M8 with lands 1–2 (SPEC §14). Repo `Oleg-Baltarovych/Cossack-Kin` is public.

## 2. Repo map
Layout per SPEC §9.1. Root: `package.json` (pnpm 12.21, Node ≥ 24), `capacitor.config.ts` (`com.cossackkin.game`, `webDir` dist), `.env.example` (native ad ids), `pnpm-workspace.yaml` (supply-chain settings), `tsconfig.{base,app,tools,tests}.json`, `vite.config.ts` (`START_CHUNK`, `__debug` group), `vitest.config.ts`, `playwright.config.ts`, `eslint.config.js`, `.github/`.
```
src/
  core/      pure logic: big, rng, state (GameState v8; gate in save/gate.ts), levels, economy, modifiers (modifierSources → fold),
             advance, offline (tick/resume/applyOffline), actions (`applyWith`, `applyAction`), auto-buy («Господар», run by store),
             events, store (`run`, `dispatch`, `onEvents(events, byPlayer)`), selectors + raid/culture/hint/hud/tab/return-selectors,
             lazy kray-selectors + land-view, percent, systems/{army,bloom,culture,prestige,raids,quests,story,reward,visitors,
             village-mechanics/{wind,nets,nets-actions}, raids-actions, culture-actions, daily (picks, `weekAt`), day-roll (start), daily-actions + spend (lazy `applyDaily`), ads (lazy `applyAds`, `AdRights`), shop (lazy `applyShop`, `sinkOffer`)}, daily-selectors (lazy views), action-groups (applyAny: bot/debug/tests), save/{checksum, encode (start: saver), export (lazy: export format), gate+decode+load+migrate (`save-gate` chunk), migrations 001–006 (`save-migrations` chunk)}
  content/   all numbers: lands.ts (`LANDS`, `landOf`, `nextLand`, `BuildingIdOf<L>`), economy, pacing, story, quests, rewards, raids,
             relics (per land), culture, heroes, effects, juice, agents, variants, prestige.ts (`PRESTIGE`, `RESETTLE`, `KRAY_OPENS`),
             legacy-tree.ts, monetization.ts (`ADS`, `CALENDAR`, `SINKS`, `PRODUCTS` — no prices, `COSMETICS`; M8); villages/khortytsia.{ts,layout,paths} (land 1), villages/velykyi-luh.{ts,layout,far} (land 2: `NETS`,
             `WATER`; layout lazy via `render/world.ts`)
  render/    Pixi world: App.ts, world.ts (`worldOf`/`buildWorld`, sheet cache by URL), atlases, viewport, camera, clock, zones, cull,
             bridge.ts (selectors + events only), scene, screenMap, plotHit, layers/ (§6.2), lightMap, atmosphere/, fx/, agents/, debug/
  ui/        React DOM: App.tsx (+ GameUi), Hud (+ lazy hudFit/HudExplain), Panel (5 tabs + sheet), Rows, QuestStrip, StoryModal, windows;
             lazy chunks: Raids + RaidChest (`raidChunks.ts`, preloaded), RaidMap, Culture/CultureTree, Sources, MoreMenu + pages,
             Kray + KrayLegacy, Nets, LandView (`landView.ts`); frames.ts + FrameArt, icons/atlasSource, prefs, backStack, motion,
             pageWindow, alerts.ts (`AlertSource`s: raids, nets; daily in `dailyAlert.ts`, off until M6), resettleRows.ts (lazy), debug/{gameDebug,loader}
  platform/  loop (10 Hz), lifecycle (driveGame), storage, saves, prefs (`ck.prefs`, ADR 016), autosave (`IMPORTANT`), singleTab,
             chunkReload, notifications (mock; one planner over `AlertSource`s), haptics (`byPlayer` only), analytics (mock, lazy,
             debug only), back, transfer + refusedSave (lazy), ads (`AdsService`, `MockAds`, runtime web/native pick),
             admob + admobNative (lazy, native only: UMP → init → load, offer watcher), store (lazy: `StoreService`,
             MockStore `?store=`, grant → save → finish, `reconcile`) + playStore (lazy, native only)
  audio/     lazy chunk: audio.ts (entry; `ui/audioHost.ts` loads it on the 1st gesture), manager (buses, limiter, pause, hush),
             mix, config.ts, song + scheduler + noteCache, voices (flute/drone/bubon, reverb), mood (day/night level + reverb), songs/<land>.ts (lazy chunk each),
             debug.ts (`__CK_AUDIO__`, dev/test), dsp/ (pure: noise, KS, ramp, IR, perc, wav, metrics)
  i18n/      index.ts (t, formatBig, formatDuration, `loadLang`, `addStrings`), lands.ts (`loadLandStrings`), locales/{uk,en}.json,
             settings.*, area tables `<area>.{uk,en}.json` via areas/{raids,culture,about,prestige,land.velykyi-luh,daily,shop}.ts
assets-src/  palettes/master.json (+ land palettes `<land>.json`) · gen/lib (recipes, `sich-material.ts`) · gen/<atlas>/ generators
             (khortytsia, velykyi-luh, people, sky, ui, loot, culture, nav, map, ui-frame, shop, debug) · luts/gen.ts
public/      atlases/, luts/ — generated, git-ignored, never edited
tools/       build-sprites, contact-sheet, anim-strip, land-preview (`sprites:land`), cosmetics-preview, build-luts, check-dist, balance-sim +
             lib/balance/{sim,report (+ payer, pysanky sections),culture-policy,legacy-policy,monetization-policy (+ payerPurchases),seeds}, capture-save (`--land2`, `--shop`), linux-e2e/, hello-core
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
| meta: achievements, stork, real notifications, weather/seasons, news, visitors (calendar/quests → M8) | M6 | — |
| audio | M7 | 🚧 ADR 025: manager, loader, scheduler, voices, Khortytsia + Velykyi Luh themes + night (M7-06/07; night from `<html data-phase>`, theme from `#world[data-land]` (`render/landClaim.ts`) at start — temporary, M7-09 removes both for `soundScene()`) |
| daily calendar + daily/weekly quests · ads (AdMob rewarded, UMP) M8a · shop + Play Billing + pysanky sinks M8b · save v7 · Android debug shell | M8 | 🚧 M8-01…19: `content/monetization.ts`, save v7/v8; `systems/{day-roll,daily,spend,ads,shop}`; `platform/{ads,admob*,store,playStore}`, `android/`; `ui/{adsHost,adPlace}`, `Daily`, `ShopPage` |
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
- **Prestige (018, built M5):** `resettle` = `resettlePreview` over `RESETTLE`; regalia only on the move; legacy tree 4 ranked nodes («Господар» — store-run auto-buy, online only); tribute = source `lands` + a glory pool claimed by action; glory prices × `land.gloryScale`; land 2's Bloom → `noNextLand` until land 3 (M10+); «Край» opens with the church in land 1; no raid-slot node (Q6).
- **Lands & save v6 (019, built M5):** `village` a union by land id (own building ids, mechanic `wind` | `nets`); completed lands = the lands before the current one; nets: water = pure `(seed, 30-min slot)`, catch and ducats fixed at `setNets`, `until` a breakpoint, catch moves only on the haul; land strings and layout lazy.
- **Lazy action groups (020, built M5-08b):** `applyWith(state, now, type, act)`; `applyAction` (start), `applyPrestige`/`Nets`/`Raids`/`Culture` lazy; `store.run(apply, now)`; lazy UI imports its group's reducer, bot/debug/tests use `applyAny` (`core/action-groups.ts`); no registry; import-guard test.
- **Ads & billing (021, M8):** Capacitor 8, AdMob 8.x, cdv-purchase 13.20 (PBL 9); native adapters lazy, web prod mocks `off`; UMP before first load (not S1, not `noAds`); `reconcile()`: unfinished purchases → grant → awaited save → finish, then entitlements; ads' `noAds` = Play's answer (cache only without one); prices only from Play. **Save v7 (022):** calendar, daily/weekly (count goals, carry), sparse ad caps, `fairUntil` (outside `steadyModifiers`), shop, purchases cache, `RaidRoll.hurries`; no «+1 raid slot» legacy node ever. **v8:** `ads.at` per placement. **Save decode in boot chunks (023):** gate + decode + `chooseSave` → `save-gate`, migrations → `save-migrations`, loaded only with a non-empty slot; core sync (`chain` arg); chunk failure → `unavailable`, never fresh. **Refused save (024):** kept in `ck.save_refused_*` (one `_prev`), never overwritten; no readable slot → lazy «Збереження не відкривається».
- Audio (025, refines 005): JS Karplus–Strong note cache + live nodes; lazy `audio` chunk on 1st gesture; read-only.
- Quests (SPEC §3.10): chain «Наказ кошового» + chores (M2); daily/weekly + 7-day calendar (M8-05): the day/week rolls over only in `advance`/`applyOffline` (monotone, bases at the period start), picks need the system ready and room left (tiers, ranks, hero levels), claims/views lazy (`applyDaily`). Ads (M8-06): offer = grant (one `place` step); `noAds` proof vs the platform's live rights, never the save cache. Shop (M8-10/12): a token hash grants once; slot 3 and offline ranks (source `shop`, fold ≤ 24 h, the sources row «Стеля») read `shop.owned`; «Дарунок» lives in «Крамниця»; web (no store): one line there, no «Покупки» in Settings; starter reminder on the menu entry after the first move, once a session. Names: «Козацький хутір» / «Cossack Kin»; applicationId `com.cossackkin.game`.

## 5. Conventions
- Docs: SPEC and SPEC-REVIEW in Ukrainian; code, identifiers, comments, commits, ADRs, agent/skill files in English. Markdown is hand-formatted (Prettier ignores `*.md`, `docs/`, `.claude/`).
- i18n keys `area.village.entity.field`; `uk` default, `en` second. Requirements are referenced by SPEC section and task ID (`M5-07`).
- Plans: one file per milestone or feature in `docs/plans/`; a task's «Результат» ≤ 5 lines (built, commits, deviations, open items). Detail goes to the PR and git, traps to `.claude/rules/`.
- PR flow: `main` is protected; branch → PR → required checks → merge commit (`docs/AI-WORKFLOW.md`, `/ship`).
- New trap → a short imperative line in the `.claude/rules/*.md` matching its files; only cross-cutting ones in §6; a real decision → ADR.

## 6. Cross-cutting gotchas
- **Windows dev machine:** hooks are Node scripts; Git Bash heredocs with quotes break — use Write or script files. Python writes CRLF in text mode — use `newline=''`, then `pnpm format`.
- **Node and pnpm:** Node 26 locally (CI 24); pnpm via `npm i -g`; `corepack enable` fails with EPERM — don't retry. Node runs `.ts` directly: erasable-only tools code, relative imports end in `.ts`.
- **Lint escapes:** only `eslint-disable-next-line <rule> -- <reason>`; a file-wide `/* eslint-disable */` silences the report about itself — catch it in review.
- **Debug hooks (dev/test only, compiled out of `dist/`):** `window.__CK__` (render: `stats`, `land`, `plotAt`, `buildingAt`, `atlases()`), `window.__CK_GAME__` (`dispatch` — any `Action`, routed to its group; `notifications()`, `bestBuy(mode)`, `prefs.get/set`, `transfer.*`); `__CK_VERSION__`. Params beyond `CLAUDE.md`: `?noswatch`, `?land=<village>` (no-game shots), `?water=low|mid|high|flood`, `state=luh` (land 2, two nets, tribute piled), `state=bloom`, `state=tiers&tier=N&land=velykyi-luh`, `?frames`, `?lightprobe`. `document.body.dataset.ready` = `"1"` after the first frame, `"error"` on a failed atlas load.
- **DOM pixel snap (UI-06):** `frameSnap` is measured on emulated DSF only — re-check on Android WebView (M9) and WKWebView (rest: ui.md).
- **Cold start (ADR 023, opt-in):** `PERF=1 COLD_LABEL=<label> pnpm e2e --grep "cold start" --project 390x844@3 --workers=1` → `reports/perf/<date>/cold-start.md`. Laptop runs drift ×1.3 between sessions: compare builds only interleaved in one session.
- **Audio (M7-05…07):** `pnpm audio:render [--check] [--build] [--song khortytsia|velykyi-luh] [--tag x]` — offline render (each theme day + night) of `dist-test/` (stale → refused) → `reports/audio/<date>/`; gate peak ≤ −1 dBFS, DC ≤ 0.001, click ≤ `CLICK` (pluck onsets masked; stem unmasked). `PERF=1 pnpm e2e --grep @audio-perf --project 390x844@3 --workers=1` (one theme: `"@audio-perf.*Velykyi"`) → `reports/perf/<date>/audio[-velykyi-luh].md`.
- **Android shell (M8-07):** `pnpm build && pnpm exec cap sync android`, then `cd android && ./gradlew assembleDebug` (JDK 21 + SDK 36). AdMob app id: Gradle `-PadmobAppId` (a release task fails without a well-formed one; debug = Google's test id). Debug shell: `VITE_ADMOB_TEST=1 pnpm build` (test unit; `VITE_UMP_DEBUG_GEOGRAPHY=EEA` for consent); a release needs `VITE_ADMOB_REWARDED_ID` in `.env.production.local`, else no ads; markers `__CK_ADS_TEST__` (test ads) and `__CK_POLICY_TODO__` (placeholder `PRIVACY_POLICY_URL`, `content/links.ts`) fail `pnpm check:dist --release` and the Android release tasks. Web: `?ads=off|ready|fail|noads|privacy`, `?store=off|ok|pending|fail|refund|kill-before-save|kill-before-finish` (dev/test; Play's record kept in `sessionStorage`: a reload = a restart, unfinished purchases redelivered); `state=daily` (every offer ready, day 2) / `state=return2` (its return window); `state=festive|starter&land=` (M8-14). `?audio=on|off` (M7-03): test build default off, dev on.
- **CI shape:** push/PR → «Check, build» (typecheck → test → lint → format:check → sprites → build → `pnpm security`), gitleaks, «e2e (functional)» (no `@screens|@perf`; not for docs-only). `e2e-full` (7 jobs, 412 in 2 shards) nightly if main changed, and on dispatch.
- **Culture/«Край» dots are derived** (UI memory): a persisted `seen` would be a save change.
- **Screenshot baselines (Linux only)** in `tests/e2e/__screenshots__/`. Regenerate: CI → Run workflow (branch, `update_snapshots`) → download all `screenshot-baselines-*` → per file take the copy that differs from `main` (not `HEAD`); never copy artifacts over each other (each shard has the whole folder, M5-15); two shards differ → stop, review. No PNG committed → `--ignore-snapshots`.

## 7. SPEC index (`docs/SPEC.md`)
Read only the section you need: `grep -n "^##" docs/SPEC.md`, then read that range.
| § | Line | Topic |
|---|---|---|
| 0 | 15 | instructions for Claude Code (stage gates, core purity, balance, i18n, screenshots, art gate) |
| 1–2 | 28 | vision, pillars, loops, pacing + novelty + bounds, 2.4 discovery calendar (land 2 in M5), 2.5 story beats (+ Bloom beats), 2.6 seeded variety |
| 3 | 178 | zones, currencies, buildings, taps, army/raids (+ relics per land), culture/heroes, 3.6 prestige (M5 model + «Як збудовано в M5»), 3.7 lands + nets/water (+ as built), offline + `ReturnReport`, meta, 3.10 quests |
| 4 | 501 | monetization: principles, pysanky, shop + sinks, rewarded placements/caps, billing, onboarding (+ M8 as built) |
| 5 | 599 | art direction: 320–400 px, sizes, palette, font, code-generated art |
| 6 | 640 | visuals: screen + UI as built through M5 (HUD + over-limit, tabs, «Край», «Сіті», land view, gold rule), skin, layers, atmosphere, characters, buildings, village life, juice, a11y |
| 7 | 817 | audio |
| 8 | 858 | tech stack |
| 9 | 879 | architecture: repo tree, data flow + store + events (+ M5/M8 actions, `byPlayer`), GameState v3–v8 + migrations, platform interfaces, saves, modifiers |
| 10–11 | 1172 | UX flows (onboarding, tabs incl. «Край» as built in M5, settings), localization |
| 12 | 1208 | quality: tests, e2e, balance sim (+ lands 1–2 bot, profiles), performance budgets (start after M8, land-2 world) |
| 13 | 1271 | analytics events (+ mock M5/M8) |
| 14 | 1282 | roadmap M0 … M10 (+ M4.5 DoD, M5 row) with acceptance criteria; status 2026-12-15; MVP |
| 15–17 | 1337 | release & store, cultural notes, questions |

Art: `docs/art/ART-BIBLE.md` (style source of truth), `docs/art/palette.png`, `assets-src/palettes/master.json`.
