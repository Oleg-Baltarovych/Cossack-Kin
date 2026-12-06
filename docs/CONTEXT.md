# Козацький хутір — Working Context

> Orientation map for AI agents and humans: read this first instead of exploring. Keep it terse (≤ ~20 KB).
> Update it in the same change that alters structure, systems, commands or decisions. Area-specific traps live in
> `.claude/rules/*.md` (load automatically for matching paths); per-task history lives in `docs/plans/` and git.
> Last updated: 2026-12-05 (M5-05: prestige content — `PRESTIGE`, `RESETTLE`, legacy tree, deeper culture ranks; culture/hero glory prices × `gloryScale`).

## 1. Status
- **M4 (Культура і герої) accepted with open items** (qa-lead M4-19, 2026-11-29; owner manual web check #19 still owed). Plan `docs/plans/2026-11-27-m4-culture-heroes.md` (+ `2026-11-28-m4-15a-fire-light-under-figures.md`); M4-01…M4-17, 15a, 16a merged; deferred items in its «Відкладено після M4» table (under M4-18; 19 rows; #1 hero-card absolutes done in `fix/m4-hero-card-absolute`). Built: 2 culture branches × 6 nodes and 3 heroes for glory, `modifierSources` fold + sources window, save v5, Характерник shortens raids at start, relic «Кобза діда», tab «Культура» (lazy chunk), heroes on the scene, night light map (ADR 015), UI skin quick wins (ADR 014), onboarding, M4 e2e + baselines.
- **Balance:** `pnpm balance --check` green — a step of the required «Check, build» on every M4 PR; last local report `reports/balance/2026-11-27` (`--seeds 1…12`): seeds 1/2/3 actions S2+ 13/11/13, Bloom 5/5/5 d, novelty 0; out of gate only seed 4 (one week-1 session without novelty) and seed 9 (storm-start tail). Known gap: the bot values `raidTime`/`relicChance` at 0 (Характерник stays at levels 1–3). The «❌» line in the plan's M4-09 result predates the content tuning commit.
- **M3** accepted with open items (M3-20, 2026-11-25; plan `docs/plans/2026-11-23-m3-army.md`, «Відкладено після M3»); «nightly green twice» (#17) closed in M4-19 (nightly green 27–29.11).
- **M4.5 «Оновлення інтерфейсу» accepted 2026-12-04** (UI-19: qa-lead ACCEPT WITH NOTES, art-director ✅ AC 1; UI-01…UI-17 merged, UI-18 docs; plan `docs/plans/2026-11-29-m4.5-ui-refresh.md`, ADR 014/016/017; as built — SPEC §6.1 «Оболонка M4.5 — збудовано», §6.7, §6.8, §9.4, §9.5, §10.5, §12.4, §14 «Як збудовано»): skin on the `ui-frame` sheet, 2-row HUD + gear, 5 tabs + handle, «Ще» menu with lazy pages, real settings incl. export/import/reset, best-buy and shortfall hints, larger text, always-on raid dot. No save bump, balance byte-identical. Owner decisions 2026-12-04: the «Культура» lock lifts with ANY branch; the section рушник stamp only on a page's/window's first heading (`SectionHeading first`). The owner's manual web check runs in parallel with M5 (notes → separate fixes). **Next: M5** — plan `docs/plans/2026-12-04-m5-lands-prestige.md` (approved 2026-12-04, owner took every default Q1–Q18; 23 tasks; ADR 018 prestige, 019 save v6 — Proposed until M5-01); M5-02 done: prod start scripts 490 914 → 461 932 B (headroom ≈ 29 KB; lazy «Походи» block + chest, area strings, one start chunk); M5-03 done: land registry `content/lands.ts`, building ids per land, no behaviour change (balance byte-identical, start 462 204 B); M5-04 done: land 2 content (`villages/velykyi-luh.ts`, beats, chain, regions, lazy strings `land.velykyi-luh`), not playable until save v6 (balance byte-identical, start 467 168 B); M5-05 done: `content/prestige.ts` (`PRESTIGE`, `RESETTLE` + `RESETTLE_PENDING_V6`), `content/legacy-tree.ts`, `maxRankByLand`, culture/hero prices × `gloryScale`, lazy strings area `prestige` (balance byte-identical, start 467 307 B). Owner's MVP order: M5 → M8 (+ daily calendar/quests from M6), then M7 and the rest of M6.
- **M2** accepted with open items (M2-30, 2026-11-23; plan `docs/plans/2026-11-19-m2-living-village.md`): phone fps for AC M2 3 (steps in plan M2-28 «Результат») and cold start ≤ 3 s are unmeasured. Deferred list: plan M2-29 «Відкладено після M2».
- **Done:** M0 (2026-11-16), M-ART ART-01…21 (2026-11-17), M1 (2026-11-19, plan `docs/plans/2026-11-17-m1-core.md`), M2a (2026-11-20).
- MVP = M0, M-ART, M1–M5, M8 with lands 1–2 (SPEC §14). Repo `Oleg-Baltarovych/Cossack-Kin` is public (since 2026-11-20).
- The early single-HTML prototype is a reference for loop and mood only (its art was rejected — the reason for the art-first plan).

## 2. Repo map
Layout per SPEC §9.1. Root: `package.json` (pnpm 12.21, Node ≥ 24), `pnpm-workspace.yaml` (supply-chain settings only), `tsconfig.{base,app,tools,tests}.json` (solution `tsconfig.json`), `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `eslint.config.js`, `.prettierrc.json`, `.github/` (workflows/ci.yml, dependabot.yml, PR template).
```
src/
  core/      pure deterministic logic: big, rng, state (GameState v5 + validateState), levels (`levelOf`, `LevelsView`), economy, modifiers
             (modifierSources → collectModifiers/steadyModifiers), advance, offline (tick/resume/applyOffline), actions, events, selectors +
             raid-selectors + culture-selectors + hint-selectors + return-selectors (`returnNextView`) (`bestBuy`, `timeToAfford`, `shortfall`; UI/render read path), percent (wholePercent, effectPercent), store, systems/{army,bloom,culture,raids,quests,story,reward,visitors,
             village-mechanics/wind}, save/{checksum,serialize,load,migrations 001–004}
  content/   all numbers and data: lands.ts (registry `LANDS`, `landOf`, `LandDef`, `VillageId`, `BuildingIdOf<L>`/`BuildingId`, `BUILDING_IDS`), economy, pacing, story, quests, rewards, raids, relics, culture, heroes, effects (ranked effect kinds + reduction floors), juice, agents, variants;
             villages/khortytsia.ts (land 1 = registry entry 1, `KHORTYTSIA_BUILDING_IDS`, wind types) + khortytsia.{layout,paths}.ts (zones as ZoneScene → KHORTYTSIA_WORLD, path graph, agents);
             villages/velykyi-luh.ts (land 2: `LUH_BUILDING_IDS`, `NETS`, `WATER`, `TONE_IDS`; M5-04, data only);
             prestige.ts (`PRESTIGE`, `RESETTLE` row per GameState field + `RESETTLE_PENDING_V6`) + legacy-tree.ts (`LEGACY_NODES`, `LEGACY`; M5-05, data only)
  render/    Pixi world: App.ts, atlases.ts, viewport.ts, camera.ts + camera/motion.ts, clock.ts, zones.ts, cull.ts,
             bridge.ts (selectors + events only), scene.ts, screenMap.ts, plotHit.ts, layers/ (8 layers §6.2),
             lightMap.ts (night light RT), atmosphere/ (config, dayCycle, sky, grading LUTs + litGrade filter, nightLights, emissive), fx/ (coins, smoke, construction, outline,
             moonRim), agents/ (graph, sim, driver: villagers, Cossacks, carts, visitors, raid squads), debug/
  ui/        React DOM: App.tsx, theme.ts, hooks/, components/ (Hud, Panel, Rows, QuestStrip, StoryModal, CoinFlight,
             Portrait, TierBanner, Raids + RaidChest (lazy, preloaded: `ui/raidChunks.ts`), RaidMap, Culture, CultureTree, Sources, LazySlot, Icon…; «Ще»: MoreMenu + pages QuestsPage, Treasury, SettingsPage (+ SaveTransfer, ConfirmWindow), AboutPage — lazy chunks),
             prefs.ts (prefs store, `usePrefs`, `startAppPrefs(claim)`), pageWindow.ts (a «Ще» page's window → GameUi host, `usePageWindowCount`), transferHost.ts (saver + boot notice for the settings page), backStack.ts (one Esc/«Назад» stack, `useBackClose(close, open, held)`), motion.ts (`html[data-motion]` = prefs ⊕ system ⊕ `?still`), sheet.ts, storyQueue.ts, cultureTree.ts, scrollNearest.ts, phase.ts, skin.module.css,
             atlasSource.ts + icons.ts (DOM atlases ui/loot/culture/nav/map/people), frames.ts (`FRAME_SPECS`, `applyFrames`) + components/FrameArt.tsx (UI-06 nine-slice layer), debug/FramesPage.tsx (`?frames`), debug/gameDebug.ts (dev/test presets) + debug/loader.ts (the debug chunk, awaited by main.tsx; `debugModules()`)
  platform/  loop.ts (10 Hz), lifecycle.ts (driveGame), storage.ts, saves.ts, prefs.ts (`ck.prefs`, ADR 016), autosave.ts, singleTab.ts (Web Lock),
             chunkReload.ts, notifications.ts (mock until M6/M9), haptics.ts (`navigator.vibrate`), back.ts (web history guard), transfer.ts (export/import/reset; lazy — the settings page and the dev hook only); planned: ads, analytics, Capacitor
  audio/     empty until M7
  i18n/      index.ts (t, formatBig, formatDuration, `loadLang`/`shownLang`/`onLangLoaded`: `uk` eager, `en` a lazy chunk; UI language = `useLang()`; `addStrings` — a lazy page's own table), locales/{uk,en}.json + settings.{uk,en}.json (UI-12, in the settings chunk) + `<area>.{uk,en}.json` registered by `areas/{raids,culture,about,land.velykyi-luh}.ts` in their chunks (M5-02; a land's table — ADR 019, its building/land names stay in the start table)
assets-src/  palettes/master.json (88 colours, 14 ramps) · gen/lib/ (generator library, recipes) ·
             gen/<atlas>/<entity>/ generators (khortytsia, people, sky, ui, loot, culture, nav, map, ui-frame, debug…) · luts/gen.ts
public/      atlases/ and luts/ are generated (`pnpm sprites`, `pnpm luts`), git-ignored, never edited
tools/       build-sprites + lib/sprites, contact-sheet, anim-strip, build-luts, check-dist + lib/dist-leaks,
             lib/{png,csp,vite-atlases}.ts, balance-sim + lib/balance/{sim,report,culture-policy}.ts, capture-save.ts, hello-core.ts
tests/       unit/{core,content,render,tools,ui,i18n,lint,e2e-helpers} · e2e/specs/*.spec.ts ·
             e2e/helpers/{test,world,baseline,pixelGrid,reports,story,budgets}.ts · e2e/__screenshots__/ (Linux
             baselines) · fixtures/saves/v1–v5.json (immutable)
docs/        SPEC.md · SPEC-REVIEW.md · CONTEXT.md · AI-WORKFLOW.md · adr/ · plans/ · art/ (ART-BIBLE, palette, LICENSES)
.claude/     rules/ (area rules) · agents/ · skills/ · hooks/ (guard-paths, core-purity, format)
android/ ios/  Capacitor shells, added at M9 (M0–M8 run as a web build)
```
Commands: see `CLAUDE.md` «Commands» (single source).

## 3. Systems (SPEC §3, milestones §14)
| System | Milestone | Status |
|---|---|---|
| scaffold, integer scale, low-res target, debug params, `@screens`, security baseline, CI | M0 | ✅ |
| atmospheric slice: generators, sky/LUT, light shafts, water, weather, night, quality tiers | M-ART | ✅ `assets-src/gen/`, `src/render/atmosphere/` |
| economy (farm + Sich), kharch/defence, wind, infantry + passive glory, store, `advance`, saves, return window, `pnpm balance` | M1 | ✅ |
| living village: continuous world (3 zones), tiers + construction, camera/zoom, bottom sheet, villagers/Cossacks/carts/visitors, story beats, chain + chores, juice | M2 | ✅ with open items (phone fps, cold start) |
| raids: slots, board, rumours, relics + pity, map, chest, treasury, squad on the scene, notification hook, save v4 | M3 | ✅ with open items — `core/systems/raids.ts`, `core/raid-selectors.ts`, `ui/components/{Raids,RaidMap,RaidChest,Treasury}.tsx`, `render/agents/sim.ts` |
| culture (2 branches), heroes (3), modifier sources, raid time at start, sources window, heroes on the scene, night light map, save v5 | M4 | ✅ accepted (M4-19) — `core/systems/culture.ts` (`buyCulture`, `levelHero`), `core/modifiers.ts` (`modifierSources` → `foldSources`), `core/culture-selectors.ts` (`cultureView`, `heroesView`, `modifierBreakdown`, `sourcesAmount`, `cultureClaimable`, `heroesSceneView`, `firstBuyTarget`), content `culture`/`heroes`/`effects`, `ui/components/{Culture,CultureTree,Sources,SourcesList}.tsx`, `render/lightMap.ts` + `atmosphere/litGrade.ts`, routine `hero` in `render/agents/sim.ts`, bot `tools/lib/balance/culture-policy.ts`; SPEC §3.5 «Як збудовано в M4» |
| UI skin quick wins: `--ui-*` roles, bevels, stitch, plinths, night scrim (ADR 014) | M4 (M4-16a) | ✅ `ui/theme.ts` `UI_ROLES`, `global.css`, `ui/skin.module.css`, `ui/phase.ts` |
| UI refresh: `ui-frame` 9-slice sheet, HUD/tab bar/«Ще» shell, settings, best-buy cues, larger text (ADR 014, 016, 017) | M4.5 | ✅ accepted 2026-12-04 — prefs `platform/prefs.ts` + `ui/prefs.ts`, `ui/motion.ts`; `platform/{haptics,back,transfer}.ts`, `ui/backStack.ts`; `ui/frames.ts` (`FRAME_SPECS`, 8 pieces) + `FrameArt`, `?frames`; `nav` atlas; `Hud.tsx` + lazy `ui/hudFit.ts` / `HudExplain`; core `hint-selectors` (`bestBuy`, `shortfall`, `nearestShort`), `hud-selectors`, `tab-selectors` (`tabMarks`), `return-selectors`; `Panel` (`ModeChip`, `page`), `Rows` + `ShortBy`; lazy `MoreMenu` + `QuestsPage`/`Treasury`/`SettingsPage` (+ `SaveTransfer`, `ConfirmWindow` via `ui/pageWindow.ts`)/`AboutPage`; `WindowChrome.tsx`, `Rushnyk.tsx`; e2e `m45-{flows,a11y,screens}`, `large-text`, `settings`, `hud-chips`, `row-hints`, `more`; unit `dom-atlas-budgets`, `rushnyk-places`, `section-stamp` |
| bloom/prestige, legacy tree, land 2 (Velykyi Luh) | M5 | 🚧 M5-02 start budget, M5-03 land registry (`content/lands.ts`; core/ui/render/bot read `landOf(state.village.id)`), M5-05 prestige content (`RESETTLE`, legacy tree, `maxRankByLand` — core reads them from M5-08; glory prices × `gloryScale`), M5-04 land 2 content (`LandDef<L>` per land via `LandTypes`; `VillageState` holds only lands of the wind until v6 — `SavedLandId`/`VillageBuildingId`; beats fire only in their land; gate takes chain goals and raid regions of the save's land) |
| meta: daily/weekly quests, stork, real notifications, weather/seasons | M6 | — |
| audio | M7 | — |
| ads (AdMob rewarded, UMP) M8a · shop + Play Billing + pysanky sinks M8b | M8 | — |
| polish, en, a11y, Android release | M9 | — |
Legend: — not started · 🚧 in progress · ✅ done.

## 4. Key decisions (details in `docs/adr/README.md`)
- Pixi v8 world in a low-res target (320–400 px) + React DOM UI (001); pure core, one analytic `advance()` (002); Capacitor web-first, no backend (003).
- All pixel art by code: material generators + palette quantization + art-director gate (004); music/ambience synthesized, physical modelling (005).
- Rewarded ads only, UMP, caps in core (006, partly superseded by 010). Shop (010, SPEC §4): pysanky = the one premium currency, ad-free = instant rewards under the same caps, capped convenience + cosmetics, never power; bounds ads ≤ 1.5×, payer ≤ 1.75× (`pnpm balance --profile`); Play Billing via `StoreService`, entitlements re-queried from Play, never trusted from saves.
- Settlement = farm + suburb + Sich with kharch/defence links; lands follow the Host's path Khortytsia → Nova Sich (007).
- Toolchain & supply chain (008): TS ~6.0.3, exact versions, no dependency build scripts, 3-day release age, SHA-pinned CI on ubuntu-26.04, strict CSP, `pnpm security`.
- Pacing & variety (009, SPEC §2.4–2.6): novelty every session in week 1, daily after — measured by `pnpm balance` from `content/pacing.ts`; variety only from seed + time.
- Continuous world (011): one `KHORTYTSIA_WORLD` (1920 px: farm 0–768 → suburb 768–1152 → Sich 1152–1920); tabs follow the camera; 2 integer zoom levels; camera never in `GameState`.
- Raids (012, SPEC §3.4): army power is a snapshot (no losses); outcome rolled once at `startRaid` and stored; `returnAt` is an `advance` breakpoint; `applyOffline` finishes raids to the real `now`; board = pure `raidBoard(seed, day)`; relic pity; manual claim; preview = grant.
- Culture & heroes (013, SPEC §3.5; built in M4): glory currency; permanent ranked nodes, whole tree visible, no respec; branch/hero unlocks derived (tavern 1 → «Музика», church → «Звичаї», beats → hero at level 1; all in land 1); `modifierSources` folded by `collectModifiers` and read by the UI breakdown; raid `returnAt = startedAt + ceil(dur × raidTimeMult)` fixed at start, v5 gate `[ceil(dur × minTimeMult), dur]`; hero-beat triggers only by actions (`raidsWon` counts claims); Чайки not in M4 (M10+); save v5 with sparse `culture`/`heroes` (rank/level 1…max, a saved hero needs its beat seen).
- Night light (015, M4-15a; SPEC §6.2/§6.3): pools = a logical light-map RT inside the grade, `out = mix(grade(c), fire(c), L)`; `L = 0` equals the old `ColorMapFilter` bit for bit (proved on 256 shots); agents lit as a whole via `lightAt` (silhouettes in the map); `?lightprobe` checks the mapping; the map pass costs +3 draw calls at night (pools, figure erase, silhouettes) → world-shot budget `MAX_DRAW_CALLS` 17; `pixi-filters` removed (shader copy in `THIRD_PARTY.md`).
- UI skin (014, SPEC §6.1): «Різьблене дерево й рушник» — oak frame lit top-left, plank panel, sunken cards, raised controls, cross-stitch only in 3 places; crimson = selection/culture, gold = buy/claim only, ochre = headings/levels, green = gains, `crimson 5` + icon = shortage; parchment only for document windows, tiles only for plinths; `ui-frame` sheet separate from the `ui` atlas (M4.5). Quick wins built in M4-16a as `--ui-*` role tokens; sheet and cards stay `wood 0` (`short`/`meta` fail AA on `wood 1`).
- M4.5 as built (SPEC §6.1/§6.8/§12.4/§14): nine-slices drawn by the `FrameArt` layer (plain `border-image` seams at 412@3.5); every DOM sheet a power-of-two PNG (`ui`/`nav` 128×64); HUD exactly 96 logical px at normal text, ≥ 96 at larger (grows only when needed), stacked HUD chips the one 44-pt exception (floor 24 css); best-buy plate brass, quiet (`bestOff`) over an unaffordable price; one `radiogroup` pattern for exclusive choices; prod start scripts ≤ 491 000 B enforced by `check:dist` (461 932 B after M5-02, headroom ≈ 29 KB — new UI goes lazy, strings per area; ui.md).
- Device prefs (016, SPEC §6.8/§9.4): motion, larger text, vibration, volumes in `ck.prefs` (`platform/prefs.ts`, own `v`, parsed as untrusted input → defaults), outside `GameState` — not in the save, export or reset; language/number format stay in `GameState.settings`; debug params never write it; an explicit motion choice beats `prefers-reduced-motion` (CSS keys only on `html[data-motion]`).
- Save slot choice (017, SPEC §9.5; UI-05 reviews): the boot loads the readable slot with the higher write `seq` (the saver continues it), `lastSeen` only on a tie — import and a clock set back break `lastSeen` monotonicity; no save bump.
- Prestige (018, SPEC §3.6; M5 plan Q1–Q18 = defaults, 2026-12-04): `resettle` = `resettlePreview` (carry/reset/credit table `RESETTLE`, one confirm window); regalia `floor(10 × √(lifetime / (scale × regaliaBase)))` with **one** `regaliaBase`, granted only on move; legacy tree 4 ranked nodes (income %, start ducats × `scale`, +1 h offline/rank, «Господар» auto-buy **online only**, toggle `settings.autoBuy`), no respec, no raid-slot node in M5 (decided with M8, Q6); tribute = source `lands` (+2 %/land) + glory pool `min(lastSeen − claimedAt, 24 h)` claimed by action, no breakpoint; glory prices (Sich, culture, heroes) × `land.gloryScale`; culture «deeper ranks» +2 from land 2; after land 2's bloom — beat «Шлях до моря», resettle disabled until land 3 (M10+); «Край» tab opens with the church in land 1, always from land 2; mock analytics `village_bloom`/`village_move`/`legacy_buy`/`tribute_claim` until M9; prod start ceiling may rise to 495 000 B only if M5-02 frees < 12 KB (Q16).
- Lands & save v6 (019, SPEC §3.7/§9.3): `LANDS` registry + `landOf(village.id)`; `village` a union by land id (own building ids, mechanic `wind` | `nets`); land 2 nets: water = pure `(seed, time slot)` like wind (no real seasons), catch and ducats fixed at `setNets` (preview = grant), `until` is an `advance` breakpoint, steps derived from `catchTotal` (30 / 60), bloom = catch 100; v6 adds `legacyTree`, `completedVillages` (with levels), `tribute`, counters; relic pity moves to `claimRaid` in the same bump (Q15); land strings and layout lazy.
- Quests (SPEC §3.10): chain «Наказ кошового» + chores (M2), daily/weekly (M6). Save is v5 (migrations 001–004); v6 planned in M5-06.
- Names: «Козацький хутір» / «Cossack Kin»; applicationId `com.cossackkin.game` (fixed at first Play upload).

## 5. Conventions
- Docs: SPEC and SPEC-REVIEW in Ukrainian; code, identifiers, comments, commits, ADRs, agent/skill files in English. Markdown is hand-formatted (Prettier ignores `*.md`, `docs/`, `.claude/`).
- i18n keys `area.village.entity.field` (e.g. `building.dnipro.mill.name`); `uk` default, `en` second.
- Requirements are referenced by SPEC section (`SPEC §3.4`) and milestone task ID (`M3-04`).
- Plans: one file per milestone or feature in `docs/plans/`; each task's «Результат» note is ≤ 5 lines — what was built, commits, deviations, open items. Detail goes to the PR and git, traps go to `.claude/rules/`.
- PR flow (in force since 2026-11-26): `main` is protected; every task goes branch → PR → required checks → merge commit. Details: `docs/AI-WORKFLOW.md` «Git and PR flow», `/ship`.
- Where a new trap goes: a short imperative line in the `.claude/rules/*.md` whose paths match the files it concerns; only cross-cutting ones in §6 below; a real decision → ADR.

## 6. Cross-cutting gotchas
- **Windows dev machine:** hooks are Node scripts (no bash/jq); Git Bash heredocs with quotes break — use the Write tool or script files. Python writes CRLF in text mode — use `newline=''`, then `pnpm format`.
- **Node and pnpm:** the machine runs Node 26 (CI stays on Node 24, `engines >= 24`); pnpm 12.21.0 is a plain `npm i -g` install on PATH; `corepack enable` fails with EPERM — don't retry. «Agent skills awaiting approval: pixi.js» on install is harmless.
- **Node runs `.ts` directly** (no tsx): tools code is erasable-only, and relative imports in tools/core/content end in `.ts`.
- **Lint escapes:** `local/require-disable-reason` allows only `eslint-disable-next-line <rule> -- <reason>`; a file-wide `/* eslint-disable */` still silences the report about itself — catch it in review.
- **Debug hooks (dev/test only, compiled out of `dist/`):** `window.__CK__` (render: `stats`, `plotAt`, `buildingAt`), `window.__CK_GAME__` (`dispatch(action)`, `notifications()`, `bestBuy(mode)` (UI-10), `prefs.get/set` (specs set the text size); `transfer.exportText/checkImport/importGame/resetGame` — UI-05, on the page's saver; the settings page has its own instance); compile-time `__CK_VERSION__` (package.json version, «Про гру»; vitest `0.0.0-test`); URL params in `CLAUDE.md`, plus `?frames` (UI-06: the `ui-frame` page instead of the game; frames.spec: a functional seam guard on 3 phones + `@screens @frames` review shots), `?lightprobe` (M4-15a: two fully lit light-map px at the frame's bottom corners; light-map.spec) and `stats.lit` (figures lit at night). `document.body.dataset.ready` = `"1"` after the first frame, `"error"` on a failed atlas load.
- **DOM pixel snap (UI-06):** icons (`useDeviceSnap`) and nine-slices (`FrameArt`) share one layout watcher (`ui/hooks/observeLayout.ts`: one ResizeObserver incl. each box itself, `scrollend` captured on the document; reset → read → write over all boxes). `frameSnap` relies on Chromium painting a transformed layer from its css-px-rounded position — measured on emulated DSF only: re-check on Android WebView (M9) and WKWebView (M8). At dpr 3 a `repeat` tile at half-px phase ties nearest sampling (1-device-px jogs): a box with a repeated piece has an even logical width (`repeatFits`; FrameArt warns in dev).
- **Agents and skills** load only when the Claude Code session starts in this folder.
- **CI shape:** push/PR → «Check, build» (typecheck → test → lint → format:check → sprites → build → `pnpm security`), «Secret scan (gitleaks)», «e2e (functional)» (`--grep-invert "@screens|@perf"`, skipped for docs-only changes by the `changes` job). `e2e-full` (7 jobs incl. `@screens`; 412 runs as 2 shards × 1 worker) runs nightly at 02:00 UTC if main changed, and on manual dispatch. Artifact `e2e-reports` (7 days).
- **Culture red dot is derived (M4-07):** a rank-0 node the player deliberately skips keeps «Культура» lit while he can afford it; a persisted `seen` set would be a save change — revisit only if playtests complain.
- **Linux repro:** `pnpm e2e:linux -- <spec> --project 390x844@3 --workers=1` runs Playwright in an `ubuntu:26.04` Docker container (`tools/linux-e2e/`); never writes baselines into the repo.
- **Screenshot baselines (Linux only):** compared only when `process.platform === 'linux'`, under `tests/e2e/__screenshots__/`. Regenerate after an intended visual change: Actions → CI → Run workflow (branch, tick `update_snapshots`) → download every `screenshot-baselines-*` artifact → unzip into `tests/e2e/__screenshots__/` → review the images → commit. With no PNG committed the run uses `--ignore-snapshots`; otherwise missing/different = red.

## 7. SPEC index (`docs/SPEC.md`)
Read only the section you need: `grep -n "^##" docs/SPEC.md`, then read that range.
| § | Line | Topic |
|---|---|---|
| 0 | 14 | instructions for Claude Code (stage gates, core purity, balance, i18n, screenshots, art gate) |
| 1–2 | 27 | vision, names, pillars, micro/macro loop, pacing targets + novelty + free/ads/payer bounds, 2.4 discovery calendar, 2.5 story beats, 2.6 seeded variety |
| 3 | 172 | 3.0 settlement zones, currencies, farm + Sich buildings (tuned land-1 tables), taps/stork, army/raids (M3 model, presentation rules, Q16–Q21, raid time at start M4), culture/heroes (+ M4 model, as built in M4), prestige, lands, offline `advance`/`applyOffline`/`resume` + `ReturnReport`, meta, 3.10 quests |
| 4 | 452 | monetization: principles, 4.1 pysanky, 4.2 shop + sinks + never-sold, 4.3 rewarded placements/caps, 4.4 billing tech, 4.5 onboarding |
| 5 | 540 | art direction: 320–400 px, sizes, palette, font, code-generated art pipeline |
| 6 | 581 | visuals: screen + UI as built through M4.5 (HUD, 5 tabs, «Ще», rows, windows), UI skin (ADR 014), «Оболонка M4.5 — збудовано» (frames, colours, рушник, hints), layers, atmosphere stack + night light map (ADR 015), characters, buildings (tiers, construction), village life (agents, raid squad, heroes), juice (+ vibration, back/Esc stack), a11y (+ prefs, larger text, controls) |
| 7 | 755 | audio: folk instruments via physical modelling, ambience, SFX |
| 8 | 790 | tech stack |
| 9 | 811 | architecture: repo tree, data flow + store + events, key types (GameState v4, v5 + migration chain), platform interfaces (+ `PrefsService`, `Haptics`, `BackButton`), saves (+ export/import, reset — built M4.5), modifiers (+ M4 `modifierSources`) |
| 10–11 | 1060 | UX flows (onboarding incl. `raid1`, «Січ» raids block, «Культура» M4, settings by milestone + M4.5 settings page as built), localization |
| 12 | 1092 | quality: unit, e2e + debug params, balance sim metrics (novelty, profiles, raids bot = `bestBuy`, culture bot M4, S1 cap), performance budgets (+ M4.5 DOM sheets, 491 000 B start ceiling) |
| 13 | 1147 | analytics events (+ IAP, pysanky) |
| 14 | 1156 | roadmap M0 … M10 (+ M4.5 scope/DoD + «Як збудовано») with acceptance criteria; status line; MVP |
| 15–17 | 1203 | release & store (+ billing setup), cultural notes, resolved/open questions |

Art: `docs/art/ART-BIBLE.md` (style source of truth), `docs/art/palette.png`, `assets-src/palettes/master.json`.
