# Козацький хутір (Cossack Kin: Idle Village)

Atmospheric pixel-art idle game for mobile (Android first, then iOS; web build for dev and demo). Solo developer, portfolio-grade.
Source of truth: `docs/SPEC.md` (Ukrainian) + `docs/adr/`. Open findings and pending decisions: `docs/SPEC-REVIEW.md`. Read only the section you need.

## Orientation (read this before exploring)
1. `docs/CONTEXT.md` — status, repo map, system status, decisions, gotchas, SPEC section index. Read it first; it replaces broad exploration.
2. Need a spec detail? Pick the section from the index in `docs/CONTEXT.md` §7, then `grep -n "^##" docs/SPEC.md` and read only that range.
3. Area rules load automatically from `.claude/rules/` when you touch matching files. Do not duplicate them here.
4. At the end of every task that changes structure, systems, commands or decisions — update `docs/CONTEXT.md` (keep it terse).

## Stack (fixed by SPEC §8; verify current versions at scaffold, never from memory)
pnpm · Vite · TypeScript strict (`noUncheckedIndexedAccess`) · PixiJS v8 (world) · React 19 + CSS Modules (DOM UI over the canvas) ·
own store + `useSyncExternalStore` · `break_eternity.js` behind `Big` · Capacitor (Android/iOS) · Vitest · Playwright (390×844) · ESLint + Prettier.
No backend in v1.

## Commands
> pnpm 12.21 on PATH (corepack not used). Node 24 runs `tools/*.ts` directly (no tsx).
- `pnpm dev` — Vite dev server (web build)
- `pnpm typecheck && pnpm test && pnpm lint` — must be green before reporting a task done (typecheck covers app, tools and tests projects)
- `pnpm format` / `pnpm format:check` — Prettier (code only; markdown/docs are not reformatted)
- `pnpm sprites:strip <id…>` — ×8 animation strips (one row per variant/anim, with shadow, on grass) → `reports/sprites/<id>-anim.png`
- `pnpm sprites:land [<building>…]` — land-2 composition board (water levels × 13:00/19:30/23:00, far planes, graded ground) → `reports/sprites/velykyi-luh-world.png`, and the buildings by tier at 13:00/23:00 (emissive post-grade) → `velykyi-luh-buildings-{farm,suburb}-{1300,2300}.png` (with ids: only those, `-<ids>-`)
- `pnpm sprites:cosmetics` — every shop cosmetic overlay on every building tier at 13:00/23:00 → `reports/sprites/cosmetics-{khortytsia,velykyi-luh}-{1300,2300}.png`
- `pnpm audio:render [--check] [--build] [--ci] [--sfx] [--tag <name>]` — offline render of the real audio graph (test build, debug `__CK_AUDIO__`) → `reports/audio/<date>/<song>-<variant>[-<tag>].wav` + report; `--check` gates peak ≤ −1 dBFS, DC, clicks (masked full mix + unmasked stem), loop seam; `--build` rebuilds `dist-test/` first (it refuses a stale one); `--ci` = the CI subset (a theme loop, a switch, rain, the SFX burst; CI runs `--check --ci` in «Check, build»); `--sfx` = only the sounds: each alone (`sfx-<id>`), the burst, the `moment-<name>` scenes (not with `--ci`). `PERF=1 pnpm e2e --grep @audio-perf --workers=1` — gates: audio tick p95 ≤ 4 ms (CPU ×1), `renderCapacity` median ≤ 0.15 (CPU ×4); max/mean are information; plus fps with/without sound and the worst scene → `reports/perf/<date>/audio.md`
- `pnpm icon` — the app's icon from its drawing (`assets-src/icon/mill.ts`) → `android/app/src/main/res/mipmap-*/ic_launcher*.png` + `public/icon.png`; commit them (`app-icon.test.ts` fails when they no longer match the drawing)
- `pnpm sprites` — run every generator in `assets-src/gen/**/index.ts` → `public/atlases/<atlas>.png|json` (Pixi Spritesheet; palette/alpha/size checks; prints SHA-256 per file, two runs must match). `pnpm dev` and `pnpm build` run it first
- `pnpm build` — production build into `dist/` (strict CSP meta injected); then `pnpm check:dist` — fails if debug code (`freeze` param, `window.__CK__`, overlay), `eval(`/`new Function(` or source maps leaked into `dist/`, or `dist/index.html` lacks the exact strict CSP
- `pnpm security` — `pnpm audit --prod --audit-level high` + `pnpm check:dist` (run after `pnpm build`)
- Dev/test URL params: `?seed=1&freeze[=sec]&time=HH:MM&weather=&season=&zone=&quality=&overlay&cam=<logical px>&zoom=1&still&wind=calm|breeze|storm&guests=on|off` (`still` = «менше руху»; `wind` pins sails/sway/smoke over the game's wind; `weather=live`, `season=live` = the game's own, the default except in the test build, which pins clear summer — M6-13; `guests=on|off` = birds, visitors' signs, the deal's pennant and row mark, and the holiday banner, on by default except in the test build — M6-15) (`render/debug/params.ts`); game presets `state=fresh|rich|mid|away|showcase|raids` (`raids`: squad 1 back, squad 2 on the road, a relic — M3-09), `state=culture` (all 3 heroes come by play, both branch roots learned, otaman level 4 — M4-12) `state=moved` (land 2 just entered by the real move, ≈ 55 regalia — M5-16), `state=daily` / `state=return2` (every M8 ad offer ready on game day 2 / its return window; with `?ads=ready|noads|dismiss`, `dismiss` = the ad is closed before its reward, nothing granted — M8-08), `state=news` (the `daily` village on game day 5: a news waiting, `?seed=` picks which; achievements to claim and one claimed — M6-15), `?notify=off|ask|denied` (mock notifications: the soft card and the Settings switch; default `off` hides both — M6-12) and `state=tiers&tier=N` (every building of the land at visual tier N, 0–6, unlocks ignored in the scene; Sich capped at IV) (`ui/debug/gameDebug.ts`, memory only); `document.body.dataset.ready === "1"` after atlases loaded and the first frame
- `pnpm exec vitest run tests/unit/render` — run a subset of unit tests
- `pnpm e2e` — Playwright (builds `--mode test` into `dist-test/`, serves it on :4317); `pnpm e2e --grep @screens` — M0 screenshot matrix (3 phones) → `reports/screens/<date>/`; first time: `pnpm exec playwright install chromium`
- `pnpm e2e:linux -- <playwright args>` — the same e2e in a `ubuntu:26.04` Docker container (CI's OS; reproduces Linux-only font/glyph failures); never writes baselines into the repo; needs Docker; `tools/linux-e2e/README.md`
- `PERF=1 pnpm e2e --grep @perf --workers=1` — light-shaft tier measurements (CPU ×4 throttle, live animation) → `reports/perf/<date>/rays.md` and the ART-18 tier table `quality.md` (fps, CPU ms, draw calls, particles); opt-in, not in CI. On battery Windows throttles the CPU: run e2e plugged in (or `--workers=1`)
- `AUDIT=1 pnpm e2e --grep @audit --project "390x844@3" --workers=1` — optional UI audit tour (day + night, every DOM state) → `reports/screens/<date>/ui-audit/`; opt-in, not in CI
- CI: `.github/workflows/ci.yml` runs the check sequence + functional e2e (no `@screens`/`@perf`) + gitleaks on a PR; a push to main reruns the checks only if its tree differs from the PR's, and deploys the demo. `.github/workflows/screens.yml` runs the `@screens` matrix on manual dispatch and the full e2e weekly (if main changed); Linux screenshot baselines via its dispatch with `update_snapshots` (procedure in `docs/CONTEXT.md` §6)
- `pnpm balance --check` — balance simulation through lands 1–2 (seeds 1…12 by default or `--seeds 1,2,3`; the gate is the median over the seeds; `--start-date YYYY-MM-DD`, default 2026-03-02 with no holiday: without it `--check` also holds free's corridor at a Koliada start, 2026-12-24; payback bot claims quests, the calendar and daily/weekly sets, resettles, sets nets, plays the stork, visitors, news and achievements; profiles `--profile free,ads,payer` (default all: free spends pysanky on the sinks by Q6, ads watches every placement at its limit, payer adds the starter set + basket M monthly and spends every pysanka; gates ads ≤ free / 1.5, payer ≤ free / 1.75 per land); `--land1`/`--legacy`/`--no-steward`/`--no-waited`/`--no-daily`/`--no-sinks`/`--no-meta` levers) against the SPEC §2.3/§2.4 corridor + 60-day CPU budget (10 s) per profile → `reports/balance/<date>/report.md`; run after any `src/content/` or core formula change

## Non-negotiable rules
- If a task conflicts with the SPEC — stop and ask. Behaviour/architecture changes go into `docs/SPEC.md` + an ADR (`/adr`).
- Stay inside the task scope and the current milestone (SPEC §14). No new dependency without stating why (in the commit/PR body).
- `src/core/` is pure, deterministic TypeScript: no DOM, Pixi, React, Capacitor, `Date.now()`, `Math.random()`. Time comes in as `now`, randomness from the seeded RNG in state.
- Every balance number lives in `src/content/`. No magic numbers in logic. Content change → run `pnpm balance` and put the summary in the PR.
- Render and audio only react to store events; they never mutate game state. Economy is analytic, visuals are cosmetic.
- All player-facing text via i18n keys (`uk` default, `en` second). No string concatenation for plurals.
- Ads: a reward is granted only after the SDK `rewarded` callback, or at once while the player owns «Без реклами» (`noAds`, ADR 010). No forced ads, banners or interstitials — ever. Purchases: granted once, only through Play Billing (SPEC §4).
- No `any`, `@ts-ignore`, `as unknown as`, or non-null `!` without a one-line justification comment.
- Never read or edit `.env*` (except `.env.example`), keystores or signing configs. Never edit `public/atlases/` (generated) or committed save fixtures.

## Engineering principles
- Core logic: write the failing test first and see it fail for the expected reason. Skip test-first for wiring, Pixi scene composition, styling.
- Tests assert observable behaviour through public APIs. A test that would pass if every function returned nothing is deleted.
- Make illegal states unrepresentable (discriminated unions for raid/building/weather states).
- Smallest change that solves the problem; prefer deleting to adding; redesign instead of bolting on.
- Bugs: reproduce with a test, fix the cause. A guard that only hides the crash is not a fix.
- Visual work is verified by looking at it: screenshots in 390×844 (day + night), judged against `docs/art/` references, not by reading code.

## Git
- Branches `feat/*`, `fix/*`, `art/*`, `chore/*`, `docs/*`, `test/*` from `main`; Conventional Commits; one logical change per commit/PR, referencing the milestone task ID / SPEC section.
- `main` is protected: no direct pushes; merge commits only. Per task: branch → commit → push → `gh pr create` (what / why / verification / balance) → required checks green («Check, build», «Secret scan (gitleaks)», «e2e (functional)»; docs-only skips e2e) → `gh pr merge N --merge`. A change that can move pixels runs the full `@screens` matrix first (`gh workflow run screens.yml --ref <branch>`). Procedure: `/ship`.
- Local commits on a task branch are fine. Never push, merge, force-push, rebase, or delete files/branches without the user's explicit approval in this session (the permission rules in `.claude/settings.json` mirror this).

## Team & workflow (details: `docs/AI-WORKFLOW.md`)
- `architect` designs (plans in `docs/plans/`, ADRs, SPEC/CONTEXT) — never code. `lead-developer` implements approved plans.
- `test-writer` writes tests. Read-only reviewers: `code-reviewer`, `ui-reviewer`, `art-director`, `platform-reviewer`. `balance-designer` tunes `src/content/` with `pnpm balance`. `qa-lead` gives final acceptance. E2E: `playwright-test-{planner,generator,healer}`.
- Flow commands: `/feature` (plan → approve → implement → review → verify → accept) · `/plan` · `/implement` · `/review` · `/verify` · `/ship` · `/bugfix` · `/e2e` · `/art-review` · `/release-check` (pre-release only) · `/sync-context`.
- Procedures: `/sprite`, `/new-village`, `/balance`, `/save-migration`, `/adr`.
- Non-trivial work (new system, save schema change, new village, render pipeline change) goes through a plan first. Small fixes may skip the architect.
