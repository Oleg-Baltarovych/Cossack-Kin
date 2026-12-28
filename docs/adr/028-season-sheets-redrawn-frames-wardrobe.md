# 028. Seasons on the scene: lazy sheets of redrawn frames, worn through one wardrobe

- Status: Accepted (2026-12-27, M6-14: the coordinator's brief allows one lazy sheet per land and season; the frame format is the lead developer's choice)
- Date: 2026-12-27
- Builds on: [003](003-render-pipeline-low-res-target.md), [026](026-meta-time-functions-temporary-multipliers-save-v9.md)

## Context
- The core gives a season (`seasonAt`, only a look). Winter has to reach every roof, wall, tree, ground tile and shore of two lands; autumn and spring follow.
- Clear summer must stay byte-identical, with no season code run and nothing more loaded; the atlases of the lands are not repacked. Prod start aims at +0 B, draw calls at most +2.
- The brief proposed snow caps as sibling sprites over the hosts. Hosts sway, pop, wade in the flood, stand in scaffolding and swap tiers: every such path would have to move the cap too.
- Land 2's water is a mechanic: it never freezes and its px may not change.

## Decision
- **Sheets:** `<land atlas>-<season>` (`khortytsia-winter`, `velykyi-luh-winter`), generated beside the summer atlases, ≤ 2048×1024, loaded in parallel with them and only while the season lasts. Land 2 loads both. One that fails to load means summer; never `data-ready="error"`.
- **Frames:** `winter-<summer frame>` is the summer frame run through its own generator with the same seed, then turned by palette indices (`gen/lib/recipes-season.ts`: `snowCap`, `snowGround`, `freezeWater`, `bareLimbs`). Same size, anchor and count. A host without a winter frame keeps the summer one; `@shadow`/`@emissive` too. No new LUT but one (below).
- **Tiles with water in land 2:** `winter-over-<tile>` is snow with every water px cut out, laid over the untouched summer tile.
- **Wardrobe** (`render/season.ts`): the scene asks for textures by the summer name and gets one texture per name for the world's life; `dress(sheets, shown)` re-points them all and has every sprite under the given roots read its texture again, so a season turns in one frame at midnight and no layer knows of frames. What else changes (hidden plants, closed work, smoke, shadows, ground light, ice) is data in the season's `SeasonLook`.
- **Light:** the ground, not the things on it, is tinted by the sky key (`SeasonLook.ground.light`): the LUTs were made for grass. Snow at night would outshine the windows; by day it needs none.
- **One LUT (2026-12-28, lifts the brief's «no new LUTs» for this file only):** `public/luts/1930-winter.png`, winter's golden hour. The golden LUT sinks mid-tones into brown, and no tint under it gives cool snow (0.45 of blue was mud). `snowLut` (`assets-src/luts/gen.ts`) copies it and changes the cool greys alone, 88 of 4096 lattice colours: lavender in the shade, warm on a drift. It loads with the season (`SeasonLook.luts`), stands in the clear set for the golden key, so the hour and the weather blend it as any other, and one that fails to load costs only itself. The rain set needs none: its golden hour is grey.

## Alternatives considered
- Cap sprites over the hosts — +1 sprite per host, a second copy of every sway/pop/wade/scaffold path, caps coming loose.
- Winter frames in the lands' atlases — a repack (summer bytes change, texel ties flip) and winter's memory paid all year.
- A LUT per season — cannot tell a roof from a wall, or snow from whitewash; four more LUT sets.
- Rebuilding the world at the season's turn — a visible restart at midnight.
- `dynamic` textures, which sprites follow by themselves — Pixi's `Sprite.destroy` never stops listening, so every tile laid anew stayed in memory for the world's life.

## Consequences
- Positive: +0 B at start, no draw call per cap, ≤ +2 in a scene; autumn and spring are a sheet and a `SeasonLook` each.
- Negative / trade-offs: a changed summer generator changes its winter twin, so both need a look (`gen-winter.test.ts` holds size, anchor, water and gilt). About 190 KB PNG and 255 KB JSON more in the package per season; about 6 MB of texture memory per sheet while it is worn; world start ≈ 85 ms later at CPU ×4.
- A look that needs another silhouette (a bare tree) is its own drawing in the season's generator, inside the host's frame size.
