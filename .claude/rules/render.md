---
paths:
  - "src/render/**"
---
# Render rules (PixiJS v8) — SPEC §5, §6, §12.4, docs/art/

- Render the world into a low-resolution render target (logical size) and upscale with integer scale + nearest filtering. Filters run at logical resolution (cheap, pixel-consistent). Smooth camera = sub-pixel offset applied only in the upscale pass.
- Sprites at integer positions (`roundPixels`), nearest scale mode; non-integer scaling only for deliberate squash/stretch tweens.
- Render never mutates `GameState`. It subscribes to store events via `bridge.ts` and reads snapshots. Cosmetic randomness may use `Math.random`.
- Layers per SPEC §6.2 (sky → clouds → far → mid → ground (Y-sorted) → foreground → fx → light), one module each in `layers/`.
- Atmosphere is code: time-of-day color grading via LUT (not only a darkening matrix), light shafts, fog, cloud shadows, water reflection, wind sway, emissive night masks. Every effect has a quality tier (low/med/high) and respects "less motion".
- Budgets (SPEC §12.4): draw calls ≤ 30, particles ≤ 300 (prefer shader rain/snow over particles), villagers ≤ 25, one atlas per village ≤ 2048² + shared atlas. Check the debug overlay before and after a change.
- No `pixi-filters` dependency since M4-15a: a filter is Pixi's own or ours (`Filter` + `GlProgram`, GLSL in the WebGL1 dialect); copied third-party shader code goes into `THIRD_PARTY.md`. Check APIs in the installed typings, not memory.
- Destroy what you create (textures, filters, tickers) on scene change; no leaks across village switches.
- Debug URL params (`?time=`, `?weather=`, `?season=`, `?seed=`, `?freeze`) make every screenshot reproducible — keep them working.
- Visual changes are verified with `/art-review` screenshots (day + night), not by reading code.

## Pipeline
- `import 'pixi.js/unsafe-eval'` stays at the top of `App.ts` and `Assets.setPreferences({ preferWorkers: false })` in `atlases.ts`: without either the scene never reaches `data-ready` under the strict CSP.
- Ticker order: debug begin (HIGH) → world → worldRT (NORMAL) → stage render (LOW) → debug end + `data-ready` (UTILITY).
- worldRT = ceil(device/scale) + 1 (not logicalW + 1), `dynamic: true` so the upscale sprite follows `resize`; Pixi creates the canvas (StrictMode double mount destroys the first app safely). `computeViewport` floors device px (rounding up dropped a device row); 401–639 device px → logical < 320 by design (400 cap).
- `camera.split` rounds camX·scale to whole device px; the remainder moves the whole upscale sprite (sky included) by design. The camera stays fractional and is never in `GameState`.
- Closer zoom is a window of the normal worldRT (scale + 1): culling, water, shafts and draw calls stay the normal level's. Pinch flips instantly (a fractional scale breaks the grid).
- The sky is not graded; graded content sits in one `LitGradeFilter` container (`atmosphere/litGrade.ts`, pixi-filters' `ColorMapFilter` maths (MIT, `THIRD_PARTY.md`) + fire LUT + light map; `uLit` 0 by day skips the map read); emissive and the dev swatch are post-grade. The grade un-premultiplies but never re-multiplies: keep graded content over the sky opaque or binary alpha (smoke has no sprite `alpha`).
- Pixi compiles filter GLSL in the WebGL1 dialect (no `#version 300 es`): no `texelFetch`/`textureSize`; a failed compile silently drops the filtered container (black frame) — check the console. The grade reads the light map at `floor(vTextureCoord · uInputSize.xy + uOutputFrame.xy)` (`?lightprobe`, light-map.spec).
- `BufferImageSource` from a `Uint8Array` defaults to `bgra8unorm` — pass `format: 'rgba8unorm'`. The grade's LUT sources are owned by `createGrading` (destroyed there). LUTs decode via `createImageBitmap(…, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })` + OffscreenCanvas (CSP-safe, byte-exact).
- Weather (M6-13, `atmosphere/weather.ts`): the core decides it, `skyScene` turns it into a look (winter's rain = snow, a gale in the rain = thunder), and `LayerFrame.sky.mix` is each look's share. Never branch on one weather in a layer: scale by the share, exact at 0 and 1 (a settled weather is byte-identical to a world opened in it). `loadLuts()` loads both sets.
- Fade over the sky by dither (`dissolve`), never by alpha: clouds are cut by an `erase` strip on the sky's grid (+2 draw calls for the 4 s: the suburb at night 17 → 19). Lightning and the rainbow are painted into the sky's own pixels (0 draw calls); lightning is flat stages by colour (`flashSky.ts`), never a dither of two skies. Keep a strike at ≤ 3 flashes a second and none under «менше руху».
- During a change ask `frame.mayPaint()` before painting or creating anything for the incoming weather (one layer a frame), and step a paused clock in small steps, not one jump.
- The CPU painters (sky, planes, haze) repaint in one frame every game minute (33–99 ms at CPU ×4, M6-13): resolve keys, chains and per-size noise once per paint, never per px.
- Test build: weather and season are pinned to clear summer; `?weather=live` / `?season=live` ask for the game's. To shoot a live change, `clock.setSystemTime` past it and dispatch a `tap` (`m6-weather.spec.ts`): the game's own tick falls at a moment that varies with the load.
- The moon-rim filter is GLSL only — add a WGSL program if WebGPU is enabled.
- Pixi batches several atlases per draw call (interleaving 2 atlases measured +0). Each outline mark costs +4 draw calls, the moon bevel +3, a boat on screen +2.
- Release atlases on world teardown and on a failed start (`unloadAtlases`). A world loads its land's `LAND_ATLASES` (`render/world.ts`; + debug in dev/test); land 2 also loads land 1's atlas for shared pieces (coins, smoke, scaffolds, khata, Sich ground) — moving them would change land 1's atlas bytes. Sheets are counted by URL (`createSheetCache`): never `Assets.unload` a sheet directly, two worlds can overlap during a land change. DOM-only atlases (`map`, `loot`, `culture`, `ui`) need nothing here.

## World and scene
- Read the world's layout from `worldOf(land)` (`LandWorld`), never a land's `*_WORLD` directly: land 1 stays in the render chunk, other lands' layouts are lazy chunks. A land change restarts the whole app (UI keys `useWorld` on `village.id`); the bridge ignores a state of another land. Cull off-view sprites with `renderable` (`cull.ts`), never `visible` — plots own `visible`. Particle claims are world-wide worst cases.
- The water mirror (water.ts) overdraws everything in its river rows: land 2 keeps a fixed 12-row mirror and shows the level with tiles (`{water}` in the tile stem, `flood` rows); never grow the mirror with the water. A flood tile is an overlay with transparent dry px: lay it over the row's own ground tile, never instead of it (the clear colour shows through). Keep `tileFrame`'s hash and land 1's variant lists as they are (land 1's ground picks).
- Layers with parallax < 1 and the cloud-shadow tiles are world-phased; a world change can legitimately move far-plane pixels.
- «Менше руху» is live (UI-03): layers, fx and post-grade take `lessMotion: LessMotion` (a getter) and read it per frame; a budget derived from it (sparks, dust, fireflies, splashes) re-applies when the value flips — never capture the boolean at creation.
- Light-pool flicker seeds count by prop index: inserting props before an existing one shifts night shots — re-check night @screens after any insert. Smoke seeds use the mouth's world x.
- Build fx: every layer reads the `shown` scene from `BuildFx.present`, never `scene`; `build.world`/`build.top` need the camera offset each frame. Build timing is real ms, so `?freeze` shots step with `clock.runFor`.
- A texture cut from an atlas frame (`new Texture({ source, frame })`) has no `defaultAnchor`: offset it by the frame's anchor yourself, or it sits off its anchored neighbours (land 2's bank strip end sat 4 px low). Mirrored sprites (`scale.x = -1`) span x − w…x for culling.
- `createCoinFx` takes each frame's own anchor (`defaultAnchor`), never 0.5. Client ↔ ground mapping only through `screenMap.ts`.
- Framing: horizon = `horizonRow(viewH, FRAMING)`; `FRAMING.windowTop` is measured — if the HUD height changes, re-measure (framing.spec) and re-check `clouds.test`.
- Layers read the horizon from `LayerSize.horizon` (App's `horizonAt` = `horizonY(viewH)` − the world's lift, M5-21 Б3: a land on view at night), never call `horizonY` themselves — else a lifted world splits along the horizon.
- A prop with `flood: 'wade'` needs `<sprite>/wet/NN` frames (same count as `idle`, generator `wade`); at the flood it shows them and no shadow, `flood: 'under'` hides it. Land 2's flood props are tagged by `inFlood` in the layout, not by hand.
- Land 2's nets: Ground picks `luh-net.<look>` by the slot's kind (`NET_LOOK`: idle → empty, set → set, ready → catch) from core state, never by time; a set net keeps the water of its own start (the core fixed its catch then) — never draw a flood catch the core did not grant. The full net's gold float is a 2×2 gold 4/5 block in the frame, not a prop: it has no `@emissive` (no night glow; M9).
- Conditional scene pieces (M8-14, `render/pieces.ts`: worn cosmetics, fair garlands) are built from the `CosmeticArt` descriptors and the layout's tier tables, appended AFTER the layout props and hidden unless their condition holds (`pieceShown`) — a world with none worn stays byte-identical (prop order, light seeds). A banner cosmetic swaps the land's own banner, named once per land (`LandWorld.banner` = `KHORTYTSIA_BANNER`/`LUH_BANNER`) — a `CosmeticArt` never names what it replaces; the fair crowd is existing villagers (`ZoneScene.fair.crowd`), never new spawns.
- Smoke, pennants and boats: chimney mouth `smoke { dx, lift }` is read off the frame (`gen-life.test.ts`); boats carry their own rain film; carts are never mirrored (direction baked per variant); the bearer's cloth flies right (facing −1 → x = 1 − dx).

## Agents
- Poses = f(seed, pool ticks, context history); fixed 60 Hz ticks, mulberry32 per agent. The frame path allocates nothing per tick (`stepInPlace`); `stepAgents`/`agentPoses` are pure copies for tests. A broken graph or a bad spawn throws at creation.
- Feed scene inputs (raids, villagers, cossacks, visitors, carts) through the bridge + `AgentContext`. Raid squads follow `store.onEvents` (the batch), never per-event `onEvent`: a change with `StateReplaced`, or a return with `OfflineApplied`, snaps instead of animating.
- `assignCrews` runs in `stepInPlace` AND in the driver before its zero-tick early-out (else a new scaffold starts with no crew for a frame).
- Halt spots of the raid squad sit clear of the drill block and the cannon: moving maidan props needs a new look at `sich.raid.*`. Review raid shots with `state=chests` (`state=raids` has too small a squad).
- The work-done cue is a `glint` star, never the coin (nothing from the economy); none under `?freeze`.
- New spawns go at the END of the land's agent list: an agent's id is its spawn index and seeds its walk — an insert moves every later agent in old baselines. Heroes (`routine: 'hero'`) follow `ctx.heroes` (absent = none, so no-game shots stay put); a hero is live only when the bridge saw his `HeroJoined` without an absence.
- Night light is a light map inside the grade (ADR 015, `render/lightMap.ts`), never a sprite over the scene: a new light is a `NightLight` (pool/spill in the map, `lightAt` for the figures), not a sprite in layer 7. A figure takes one level at its feet (silhouette in the map); look at the zoomed night shot at 390 and 412 after moving a fire or a seat.
