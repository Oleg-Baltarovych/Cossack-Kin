---
paths:
  - "assets-src/**"
  - "tools/build-sprites.ts"
  - "docs/art/**"
---
# Art pipeline rules — SPEC §5, docs/art/

- Source of style: `docs/art/` (art bible, palette, references). A sprite that contradicts it is wrong even if it "looks fine".
- Sources, all ending in the same Pixi spritesheet format: `.aseprite` (hand/commissioned) → `aseprite -b --sheet --data`; code-generated sprites (`assets-src/gen/*.ts` procedural generators, `.px` masks only for tiny items); licensed packs recolored to our palette.
- Light from top-left; colored dark outline (never `#000`); hue-shifted ramps (cooler shadows, warmer lights); no pillow shading; textures (thatch, planks, plaster, grass) instead of flat fills.
- Sizes and grid per the art bible; pivot at feet/base for Y-sorting; frame names `<entity>/<anim>/<nn>`.
- Building tiers and village variants are assembled from modular parts (base + roof + add-ons) where possible — less art, more variety.
- Night: an emissive mask (windows, forge, fire) next to the sprite instead of a separate night sprite.
- Third-party assets: commercial use allowed, license kept, entry in `docs/art/LICENSES.md` (source, author, license, URL, what changed). Unknown license = do not use.
- AI-generated images are references/drafts only unless the user approves a specific tool and its license; final sprites are cleaned up to the palette and grid.
- Never edit `public/atlases/` — run `pnpm sprites`. Check atlas size limits after each build.
- After a sprite change run `/art-review` for the affected scene.

## Generator contract (`assets-src/gen/lib/types.ts`)
- Frame names `<entity>[.<variant>][@emissive|@shadow]/<anim>/<nn>`; one namespace over all game atlases (`pnpm sprites` rejects duplicates; generator ids unique too).
- Determinism: RNG per frame seeded from `<atlas>:<frame name>` (golden test). In generator and LUT output use only + − × ÷, `Math.round`, `Math.sqrt` — no `**`, `Math.pow`, trig, `exp`, `cbrt` (engine-dependent last bits).
- Soft alpha only in `SOFT_ALPHA_ATLASES` (`fx`). Anything drawn into a graded container over the sky stays opaque or binary alpha (the grade filter un-premultiplies only).
- Recipe parts compose with `{ light: false, occlusion: false }`. A second `compose` into the same buffer turns `outline` off and reuses only shades the base has. Declare `Material` members as function properties, not methods (`unbound-method`).
- Pivots/anchors on whole px (`anchors.test.ts`): a half-px anchor is a texel tie the atlas packing decides.
- Companion layers (`@emissive`, `@shadow`) apply to every variant and frames are not trimmed: put lights in add-ons, not in a tier base.
- A CSS `border-image` source is a `standalone` generator (one frame → `public/atlases/<atlas>.png` only, no JSON, not in index.json). `<land>-thumbs` (the building cards' pictures) is another standalone image: cells of the game's own frames (`gen/lib/thumbs.ts`, ids in `src/ui/thumbs.ts`), cropped so the building fills the cell — look at the sheet after a building's art changes. `intro` (M9-05) is a third: whole pictures composed of the game's own frames through `gen/lib/picture.ts`. `ui-frame` pieces: a stretched axis is uniform along its length; a repeated tile has equal joins; never repeat both axes (a half-px tile phase at dpr 3 jogs a device px) unless the box keeps the tile's length (the рушник's height) — `gen-ui-frame.test.ts`. Since ADR 029 the рушник is the only piece. Review sheet: `pnpm sprites:sheet --group ui-frame` → `reports/sprites/ui-frame-sheet.png`.

## Budgets and palette
- Prop budget 16 colours / 4 ramps (`pnpm sprites:sheet` flags above); building bases are judged against 24 / 6 (busy bases: `composeOutlined(…, { drop: 1 })`). The brama and gate use 7 ramps (owner exception, tested). People tools use only ramps the outfit already has (≤ 6 per frame).
- `people` atlas is at the 2048-px width cap: new frames grow it in height. Moving a frame between atlases can flip a nearest-sampling texel tie under non-integer scale — re-check squashed sprites (`low-cloud.test.ts`).
- A DOM icon sheet of 7–9 icons packs 56×56 (12: 113×37 in a 128×64 PNG; up to 18: 113×56) (shelf packer, min width 64, near-square): never promise a one-row size like 160×40 without changing the shared packer.
- Ground texture never uses thatch 4 / gold 4 (the golden curve keeps them bright: «confetti»; flecks = thatch 3). Night: suburb roofs keep thatch ≤ 4; white cloth/whitewash night half-tone = plaster remap `[1,1,1,2,3,4,4]`.
- The farm's river band covers rows above 26: tall farm sprites (mill hub, sails) must stay under it (gen-farm test renders every sail frame).
- Every people generator uses `PEOPLE_SELECTIVE` (warm contour). A kazan stands beside a fire, never over it (post-grade flames hide it).
- Light (white/grey) hair goes on the head, never around it: a pale lock along the crown and down the nape reads as a halo (M4-11). Heroes carry no glow ramps (gold/sky) and no `@emissive` — tested.
- Sky: dither fractions in quarters only; the lightest chain colour is reserved for the sun/moon disc; night ground constraints are unit-tested (`luts.test.ts`). A season gets a LUT of its own only where no tint works (ADR 028: `1930-winter`, cool greys only); no other palette colour may move in it.

- Land colours live in `assets-src/palettes/<land>.json` (`{ atlas, ramps }`), never in `master.json`: a master change moves the LUT snap, the DOM theme and the start bundle. A land ramp works only in its own atlas (`extendPalette`; elsewhere it is an unknown ramp).
- Far planes are CPU-painted in the sky colours (`landscapePaint`, a new `FarPlane` kind), never sprites: a sprite plane goes through the LUT and loses the aerial perspective.
- Land-2 yards compose through `composeYard` (≤ 6 ramps: plaster, thatch, wood, ink, silt, crimson): no stone or earth in a yard prop (fish are plaster/thatch+wood), cloth goes in `bare` (an outline adds 2 dark crimsons → over 24 colours); `gen-luh-buildings.test.ts` holds the budget.
- A tile laid in a ground row keeps stalks and tufts below its top row: a blade cut by the edge shows as a flat cut under the tile above (`gen-luh.test.ts`).
- A prop's flood frames (`wet` anim) come from `wade` on the composed buffer (after the outline, so the cut gets no dark rim); its water-5 ripple counts toward the 4-ramp prop budget — drown a foot-only ramp (`plavni`: grass) to stay inside it.
- Shop cosmetics are overlays, never a redrawn tier (M8-13): a hook's per-tier offset comes from a generator function, is copied into the layout table (`TAVERN_RUSHNYKY`, …) and worn only through the `CosmeticArt` descriptor (`*_COSMETIC_ART`) — `gen-cosmetics.test` holds them equal, every hook on an opaque px of its host (or its own stake), no piece over the host's `@emissive` (lit windows draw over anything at night: a рушник's swag stops at the frame's head row) and a рушник wholly on the wall; a banner cosmetic keeps `banner`'s canvas, anchor and 4 wind frames. A small gold emblem on a waving cloth rides ONE column's wave and must stay on the cloth in every frame; no stars on red (a state flag at game scale). Look at `pnpm sprites:cosmetics`.
- Tile variants that meet any neighbour differ only mid-tile: fade the variant's own noise to the base at the tile's edges (`island-shore-b/-c`: `tent(x)`), never a different seed edge to edge.
- Season sheets (`gen/<land>-<season>/index.ts` exports a list, ADR 028): a season frame is `seasonal(host, …)` — the host's own generator and seed, then palette indices; same size and anchor. Changing a summer generator changes its season twins: look at them all. Straw on the sward is thatch 1–3, never a roof's 4, and a crown is never thatch. Snow on things is plaster 3–6 (6 = lit rim only), on the ground stone 4–6; roofs keep ≥ 5 bare rows over the eave (the only dark line between snow and a white wall at night). Ground patterns are lens masks shared at the side edges: per-tile noise draws the tile grid; trodden earth is a noise lattice whose points on the tile edges are one set for all variants (`TRODDEN`): grey trodden snow, dark earth only in the cores — whole patches of earth print a pattern. The same variant can come up four times in a row: no big shape of its own on a tile that lies in one row (`SHORE`). Dark patches show the grid sooner than snow: flat streaks ≤ 3 rows, none over a sibling variant's, the shared side streak ≤ 10 px (`dryMask`; recurrence at 64 px ≤ 0.3, `gen-mild-seasons.test.ts`). Land 2's water px stay the summer ones (`overWater`).

## Checks
- `pnpm sprites:sheet <id>` / `pnpm sprites:strip <id>` to look; `pnpm sprites` prints SHA-256 per file — two runs must match.
- Before merging any art task run the whole `@screens` matrix (or dispatch it in CI), not only the new task's shots: sprites have broken older checks on main.
- A sheet only the DOM reads is in `DOM_ATLASES` (`tools/lib/sprites/atlas.ts`): its PNG keeps power-of-two sides. Measured, not explained: with the frames fixed the PNG height alone decided whether a ×3 icon split a glyph row (56/60/72/80/96 split, 64/128 whole; width and frame shifts no effect; some other non-POT heights passed). A new DOM sheet joins the list; dom-sheets.spec guards every icon sheet at dpr 3 and 3.5.
- A land's Sich reuses land 1's Sich generators through a `SichMaterial` (`gen/lib/sich-material.ts`: `KHORTYTSIA_SICH`, `LUH_SICH`): a change to a shared generator keeps `KHORTYTSIA_SICH` output byte for byte (state the khortytsia atlas sha in the PR); a new land adds a material, never a fork.
- The raid map (`map` atlas) is one sheet for every land: a land's Sich mark is the `raid-home` sprite at `RAID_MAP.home[land]`; clearing scenery near one land's mark moves land 1's map too (baseline update, M5-17); gen-map checks every land's board and the flags' tap boxes.
