# Art brief M6-14: seasons on the scene

Verdict on today's winter: ❌ snow falls on a July farm.
Indices are zero-based, 0 = darkest. LUT values were read from `public/luts`. Sheet sizes, layout coordinates and particle sums are my estimates; check them. I viewed no autumn or spring frames, because none exist.

## 0. Conflicts and rulings

| Conflict | Ruling |
|---|---|
| "Crown LUT shift" (SPEC §6.3, plan). A LUT grades everything, including green skirts and zhupans. | **No new LUTs.** Remap palette indices in the generators. |
| "Cherry blossom overlays": the scene has no cherry tree. | Add a `cherry` prop in spring, autumn and winter. Summer stays without it (byte for byte). Ask the owner about a summer cherry later. |
| "Frozen backwater": land 1 has no backwater. | Ice = a shelf along the Dnipro bank, the bay at the river's Sich end, and the moat/ditch. |
| "Sheaves in autumn": `sheaves` already stand in summer from field IV. | Leave summer. Autumn shows them from tier I. |
| §8.2: night ground is darker than the horizon. Snow breaks this. | Tint the ground tiles at night (§1). Don't touch the LUT. |
| "Summer byte for byte" against the 128-px rain tile and softer fog shadows. | Applies to **clear** summer. The rain, storm and fog baselines move once. |
| SPEC §12.4: one atlas per land. | Allow one extra lazy season sheet per land, and note it in SPEC. |
| The stork mechanic runs all year. | Not this task. M6-15 needs an owner decision on the winter bird. |

## 1. Winter (Dec–Feb)

**Idea:** thin, wind-blown steppe snow with dry grass and earth showing. It is authentic, and it keeps the warmth.

**Value order by day:** cap rim > caps and walls > ground > ice.

| Element | Change |
|---|---|
| Grass, meadow, luh, sedge, island tiles | grass 2 → **stone 5**. grass 1 → stone 4, keeping 40 % of the dashes, the rest stone 5. Tufts: 30 % → thatch 2/1, the rest stone 5. Flecks → stone 5. Add drift lenses 10–24 × 2–4 px in stone 6, ≈ 30 % cover, fading out at tile edges. |
| Steppe | Base → stone 5. Keep 40 % of the dry dashes (thatch 1–2). |
| Road, path | Lit earth 4–5 → stone 5. Ruts stay earth 1–2: a dark line leading the eye. |
| Maidan | Trampled: 55 % snow patches (stone 5/4), 45 % earth 2–3. Trails and yards stay bare earth. |
| Val, rampart | Crest stone 6/5, slope 50 % streaked, plank walk swept. |
| Field | Stubble ≤ 3 px (thatch 1–2) in snowed furrows. The tier reads by width and depth. Hide `sheaves`; keep cart and scarecrow, capped. |
| Garden | Snow on bed tops, earth fronts visible, bare poles, capped cellar. No crops, marigolds, sunflowers or pumpkins. |
| Apiary, bort | No flowers or bees. Hives capped. |
| Hayfield, reeds, plavni | Stacks capped. Sward and reeds → thatch 2/3 + reed 1, tips plaster 5. |
| Oak, willows, bort trees | Bare: trunk plus 5–7 forked limbs, 2 → 1 px, wood 1–2. Plaster 5 on upper sides of limbs ≥ 2 px. Willow keeps ≈ ⅓ of its strands in thatch 2. Same canvas and 5 sway frames. |
| Hidden | `mallows`, `flowers.*`, `pumpkins`, `sorrel`, `kovyla`, `luh-flora.iris`, `plant.sunflowers`, `plant.mallows`, both bees, fireflies, river boats |
| `plant.grass`, `plant.reeds` | Grass at half height, thatch 1–2. Reeds all dry, cattails tipped plaster 5. |
| Stork nest | Bird removed, heap capped. |
| Far planes | Plateau, kurgan and isle tops: 1–2 px one sky-chain step lighter. No `foliage` clusters on groves. |

**Snow caps** (all roofs, towers, domes, palisade, fences, stalls, well, stacks, logs, cannon):
- **Shape:** always inside the host's silhouette, so outline and tap boxes stay put.
- **Depth from the top edge:** flat run ≥ 3 px → 3 px; 45° → 2 px; steeper → 1 px, broken 2-on-1-off.
- **Large roofs:** snow continues down 55–60 % of the slope in strands with a 2–3 px period, lower edge ragged ±2 px.
- **Leave the last 4 rows above the eave bare.** At night plaster 5 roof and plaster 5 wall both become `#80a6c8`; only the dark eave separates them.
- **Colour:** plaster 5 on the lit left, plaster 4 on the right slope, plaster 6 as a 1-px rim on the top-left edge only, plaster 3 as the bottom row.
- **Palisade:** 2 px on each stake tip, 1 px on the lashing. **Tyn:** 1–2 px on the top weave and on jugs.
- **Domes:** left shoulder only, 2 px. Crosses, gilt, banners, sails, windows and рушники stay clean.
- **Chimneys:** mouth bare, with a 2-px melted ring.

**Ice, land 1 only:**
- Nearest 7 of the 26 river rows, widening to all 26 over the last 160 px before the Sich bank. Far edge ragged ±2 px.
- Base water 5; snow patches stone 5 (35 %); cracks water 6, 1 px; lip plaster 4; the open-water row under it water 2.
- Moat and ditch fully iced, same colours.
- Land 2: every water pixel stays identical, floods included. Only banks and reeds change.

**Smoke:** puffs per chimney 4/6/8 → 6/9/12, `rise` 30 → 40, `life` 7 → 9. Fireflies are off, which should pay for it; assert the ≤ 300 claim in the test.

**Light:**
- **Night:** multiply the `tiles` and `decals` containers by stone 5 at the night key, half strength at dusk, none by day. Snow then lands near `#394c7a`, close to the horizon and well below the walls. Windows stay brightest.
- **Shadows:** `@shadow` alpha 0.6 in clear winter, × 0.45 in snowfall.
- **Snowfall:** flakes are plaster 6, so ground must not average above stone 5. No puddles or wet film.
- **Fog:** same art; the bank covers it.

**People:**
- **Must:** close `work-field` and `work-apiary` spots (no scything in snow). Draw `divchyna.a/b` with `selianka.b/c` frames (no flower wreaths), same agent ids.
- **Should:** replace the бриль on `selianyn` a–d, `chumak` and the `viz` driver with a sheepskin hat: 8 × 4 px, wood 0–1, 1-px wood 3 left rim.
- **Leave:** headscarves, свити, shirted Cossacks at drill (жупани are a could).

## 2. Autumn (Sep–Nov)

| Element | Change |
|---|---|
| Oak, bort | Steps wood 0/1/2/3, rim gold 1, specks gold 2: russet, never roof-yellow |
| Willow | grass 2, thatch 2, thatch 3, grass 5; rim grass 6. Land 2 willow: only grass px → thatch 3; `reed` stays. |
| Ground | Keep grass 2/1. Tufts → thatch 2/3 (never thatch 4). Thatch 1 lenses, 25 % cover. Litter ellipse 40 × 8 px under trees: thatch 3, gold 1, wood 3. |
| Field | All stubble; `sheaves` from tier I |
| Garden | Cabbages and pumpkins stay; beans and sunflowers dry (thatch 2) |
| Near plants | No mallows. Sunflowers bowed and dry (earth 1–2, thatch 2). |
| Life | Empty stork nest; no fireflies; bees stay; close `work-field` at the field, keep it in the garden |

**Falling leaves:**
- ≤ 40 on the whole world: low 0, med 20, high 40.
- 2×1 / 1×2 px, opaque, thatch 3 / gold 1 / wood 4.
- Born inside oak and willow crowns, fall 14 px/s, sway 3 px, drift with the wind.
- Drawn in graded `Fx`, as a pure function of seconds. None in the treeless Sich, in rain, or under «менше руху».

## 3. Spring (Mar–May)

- **Cherry:** 40×44, 5 sway frames, trunk wood 1–2, crown 28–32 px wide. Blossom plaster 5/4, shade plaster 3, rim plaster 6, 8 % skin 4 specks, gaps showing grass 3. Autumn: crimson 2 + wood 3. Winter: bare.
- **Spots to verify:** farm (172, 98) and (372, 239); suburb (244, 96); land 2 farm (60, 98). None in the Sich.
- **Ground:** tufts one step lighter (max grass 6), 3 flecks per tile in plaster 5 / sky 7.
- **Willow:** steps grass 3/4/5, rim grass 6. Oak as summer.
- **Field:** `sprout` for tiers I–II, `green` ≤ 5 px for III–VI. Garden: seedlings only. `work-field` closed at the field.
- **Hidden:** sunflowers, mallows, pumpkins, fireflies.
- **Stork:** on the nest; show the mill's nest for every seed if its spot is clear.

**Summer:** no season sheet loaded, no code path taken.

## 4. How to build it

1. **`assets-src/gen/lib/recipes-season.ts`**: `snowCap(buffer, roof)`, `remap(buffer, table)`, `bareTree`. Caps need one number per roof (its eave row), kept in a table by frame stem.
2. **Derived frames:** in `tools/build-sprites.ts`, run the host generator **with the host frame's own RNG seed**, then post-process. Another seed gives a different silhouette. Names must be unique: `winter-khata.t1/idle/00`, `winter-oak/idle/00`.
3. **Real generator parameters** (a remap is not enough): `field`, `garden`, `apiary`, `hayfield`, `stork-nest`, tree crowns in `recipes-plants.ts`, `plant`.
4. **Sheets:** `<land>-winter`, `-autumn`, `-spring`. Estimate: winter ≈ 2048×512–640 each, autumn and spring ≈ 2048×256. Load only the current season's; land 2 also loads land 1's. Leave existing atlases untouched, since repacking can flip texels.
5. **Render:**
   - Lazy `season` chunk; aim for 0 start bytes (about 1 050 B of M6's allowance is left).
   - `Ground.ts` and `Foreground.ts` swap textures through a frame resolver.
   - No cap sprites: the host's whole frame is redrawn with its snow (`winter-<host frame>`, same size and anchor) and worn instead of the summer one, so the cap cannot come loose in a sway, a pop, a wade or scaffolding (ADR 028; accepted by the art director, 2026-12-27).
   - Ice goes where `boats.ts` draws (after the mirror).
   - Also touched: `landscapePaint.ts`, `fx/smoke.ts`.
6. **If a sheet fails to load, show summer**; never `data-ready="error"`. A midnight season change swaps in one frame once loaded.
7. **Draw calls:** expect +0–1 (multi-atlas batching measured +0; boats are gone). Reject above +2.
8. **Weather fixes:** `RAIN.tile` 128 with counts far 80, near 36. `FOG_SHADOWS.alpha` 0.6, scaled by the fog share.

## 5. Authenticity

- Snow cover in the lower Dnipro steppe is thin, with thaws; deep Carpathian drifts would be wrong.
- Rye and wheat are cut in July, so autumn means stubble, stooks, cabbages and pumpkins.
- Storks arrive in late March and leave by early September. Whole-season granularity is acceptable.
- Oaks turn russet; willows turn yellow late.
- No decorated fir trees. Koliada props belong to M10.

## 6. Priority

- **Must (winter, both lands):** ground, caps, bare trees, hidden summer plants, field/garden/apiary, land 1 ice, night tint, closed work spots, girls' swap, smoke, rain tile, fog shadows.
- **Should:** autumn; then spring with cherry; sheepskin hats; far-plane snow.
- **Could:** жупани for Cossacks, hauled-out boats, fallen petals, summer cherry.

## 7. Acceptance

**Shots, 390×844:**
- Land 1: 4 seasons × 13:00/23:00 × 3 zones (24).
- Land 2: winter × 13:00/23:00 × 3 zones, plus winter flood; autumn and spring at 13:00.
- Snowfall: farm and Sich × 13:00/23:00, both lands. Winter fog 13:00; winter 19:30 farm.
- `state=tiers` 1 and 6 in winter, 3 zones.
- Contact sheet: every cap on its host, 13:00/23:00.

**I reject if:**

| Shot | Reason |
|---|---|
| Winter 13:00 | Any green or flower left; khata walls melt into the ground at phone size; caps look like a white outline or a flat lid; tiers can't be told apart |
| Winter 23:00 | Ground brighter than walls or clearly brighter than the horizon; roof and wall fuse; windows not the brightest |
| Snowfall | Flakes vanish over the ground; caps vanish against the sky; tile grid visible |
| Winter Sich | Palisade reads as a white bar; crosses or корогва covered; maidan an empty white sheet |
| Land 2 winter | Any ice, or any changed water pixel |
| Autumn | Oak the colour of thatch; orange confetti at 19:30; skirts or zhupans recoloured |
| Spring | Cherry reads as a cloud or a snowy tree; ripe wheat; sunflowers |
| Summer | One changed pixel in clear weather |
| Any | Off-palette colour, a cap detached during sway, pop or construction, > 30 draw calls, > 300 particles |

**Keep:** the snowfall sky and flake density, the warm window pools on the ground, and the straw roofs as the scene's main warm colour. Snow must never cover them fully.
