# Козацький хутір · Cossack Kin: Idle Village *(В розробці)*

An atmospheric pixel-art idle game for mobile. You revive a Cossack settlement on the Dnipro: grow the household, send Cossacks on raids, learn music and customs, meet the heroes of the Sich, and later move your kin from land to land. The world has living skies, weather, light shafts and a real day–night cycle.

**[▶ Play the web demo](https://oleg-baltarovych.github.io/Cossack-Kin/)** (in development; it opens in Ukrainian, English is in the settings)

> **Status: in development (В розробці).** Milestones M0–M5 and M8 (monetization) are done except their checks on a real device, the M7 audio is built and waits for its device pass, and **M6 (weather, holidays, events)** is in progress. Android comes first, then iOS. A web build is used for development and demos.

<p align="center">
  <img src="tests/e2e/__screenshots__/specs/screens.spec.ts/khortytsia-farm-1300-clear-390x844-3-linux.png" width="200" alt="The farm at noon">
  <img src="tests/e2e/__screenshots__/specs/screens.spec.ts/khortytsia-farm-1930-clear-390x844-3-linux.png" width="200" alt="The farm at dusk">
  <img src="tests/e2e/__screenshots__/specs/screens.spec.ts/khortytsia-sich-2300-clear-390x844-3-linux.png" width="200" alt="The Sich at night, Cossacks by the fire">
  <img src="tests/e2e/__screenshots__/specs/culture-tab.spec.ts/m4-culture-full-390x844-3-linux.png" width="200" alt="The Culture tab: heroes and culture trees">
</p>

<sub>All four are real frames from the game, not mock-ups. They are the Linux screenshot baselines that CI compares on every change (390×844 @3).</sub>

## What is in the game today

- **Village economy (M1):**
  - buildings with levels, milestone multipliers and visual tiers;
  - analytic offline income, so 8 hours away is one exact calculation rather than a simulation;
  - versioned saves with migrations and a backup slot.
- **A living village (M2):**
  - villagers and Cossacks walk a path graph, do chores and visit the tavern;
  - wind turns the mill sails;
  - a story chain and daily quests guide the player.
- **The army (M3):**
  - hire Cossacks, then send squads on raids of 5 minutes to 8 hours from a map of the land;
  - every outcome is rolled once at the start and is shown honestly on the card;
  - loot chests and a relic collection.
- **Culture and heroes (M4):**
  - two culture trees, «Музика» and «Звичаї»;
  - three heroes: the otaman, the Kobzar and the Kharakternyk, who arrive through the story and stand in the world;
  - a «where does this bonus come from» breakdown behind every number.
- **The second land (M5):**
  - the kin resettles from Khortytsia to the Velykyi Luh, with a legacy tree that carries over;
  - a water mechanic of its own: nets, and a level that rises and falls.
- **Fair monetization (M8):** every ad is optional and shows its reward up front, with no forced ads or banners, plus a small shop.
- **Sound (M7):** folk-style music, ambience and effects, synthesised in the browser with no audio files.
- **Atmosphere:**
  - six time-of-day keys with palette-locked colour grading;
  - weather, light shafts and seasons;
  - night windows, torches and fires that light the figures around them.

## Engineering highlights

- **A pure, deterministic core.** `src/core` is plain TypeScript with no DOM, Pixi or clock. Time comes in as `now`, and randomness comes from a seeded RNG stored in the state. Online and offline progress run through the same `advance(state, now)`, and a test checks they give the same result.
- **Content apart from logic.** Every balance number lives in `src/content`. A balance bot replays 60 days on 3 seeds against the design's pacing corridor (`pnpm balance --check`).
- **Big numbers** go through a `Big` wrapper over `break_eternity.js`.
- **Code-generated pixel art.** Procedural generators in `assets-src/gen` produce the sprite atlases. Palette, alpha and size are checked, and two runs must give byte-identical output.
- **Rendering.** PixiJS v8 draws a low-res world target with integer scaling, LUT colour grading and a night light map (ADR 015). React 19 draws the DOM UI on top.
- **The UI and the world stay separate.** The UI reads the store via `useSyncExternalStore` and only dispatches actions. Render only reacts to store events and never mutates game state.
- **Quality gates:**
  - strict TypeScript (`noUncheckedIndexedAccess`) with no `any`;
  - about 4,000 unit tests (Vitest), with test-first core logic;
  - Playwright e2e on 3 phone sizes;
  - screenshot baselines and a pixel-grid check;
  - draw-call and start-bundle budgets;
  - a strict CSP and a guard that no debug code ships;
  - gitleaks and a dependency audit in CI.
- **Documented decisions.** There is a Ukrainian [specification](docs/SPEC.md) and [architecture decision records](docs/adr/README.md). Every milestone has a [plan](docs/plans/) with the result recorded after each task.
- **An AI-assisted team workflow.** Specialised agents (architect, lead developer, code/UI/art reviewers, QA) work through plan → implement → review → verify → accept. Every change goes through a pull request with required checks. See [docs/AI-WORKFLOW.md](docs/AI-WORKFLOW.md).

## Tech stack

TypeScript · Vite · PixiJS v8 · React 19 + CSS Modules · break_eternity.js · Capacitor (Android, iOS) · Vitest · Playwright · ESLint + Prettier · GitHub Actions. There is no backend in v1.

## Run it locally

You need Node ≥ 24 and pnpm 12.21.

```sh
pnpm install
pnpm dev                                  # Vite dev server (generates the atlases first)
pnpm typecheck && pnpm test && pnpm lint  # the checks every change must pass
pnpm build && pnpm check:dist             # production build + dist guard
pnpm build:demo                           # the GitHub Pages demo, built and opened at its sub-path
pnpm e2e                                  # Playwright (first time: pnpm exec playwright install chromium)
pnpm balance --check                      # balance simulation against the pacing corridor
```

Useful dev URL parameters: `?seed=1&time=21:00&state=rich&ui=1`. The full list is in [CLAUDE.md](CLAUDE.md).

## Repository map

```
src/core      pure game logic: state, economy, offline, raids, culture, saves
src/content   all numbers and data (balance, story, quests, raids, culture, lands)
src/render    PixiJS world: layers, atmosphere, agents, camera, light map
src/ui        React DOM UI: HUD, bottom sheet, tabs, windows
assets-src    procedural sprite generators → public/atlases
tools         sprites, LUTs, balance bot, dist checks
tests         unit (Vitest), e2e + screenshot baselines (Playwright)
docs          SPEC, ADRs, milestone plans, art bible, working context
```

## Licence

The source is public for review as part of my portfolio. It is **not open source**: all rights reserved, see [LICENSE](LICENSE).

Third-party code notices: [THIRD_PARTY.md](THIRD_PARTY.md). Art licences: [docs/art/LICENSES.md](docs/art/LICENSES.md).
