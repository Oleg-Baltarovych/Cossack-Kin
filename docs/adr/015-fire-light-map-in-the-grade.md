# 015. Night light as a light map inside the grade, not an overlay over the figures

- Status: Accepted, built in M4-15a (owner 2026-11-28: one «fire» LUT for every key; `MAX_DRAW_CALLS` 14 → 17 at night; task M4-15a)
- Date: 2026-11-28
- Amends: ADR 001 (atmosphere pipeline: «one blended `ColorMapFilter` LUT», light pools in the ungraded light layer)

## Context
- Since ART-16 the warm pools of fires, windows, torches and the beacon are alpha-blended sprites in the ungraded light layer (SPEC §6.2 layer 7), drawn over everything graded, agents included.
- At night their Bayer dither of `gold 2` × 0.6 replaces sprite pixels: a mid-grey figure in a pool's core dissolves into an outline (Характерник, M4-15), and outside the core the night LUT leaves skin cold blue («skull» face at `sich.fire.w`). M4-15 worked around it by seating heroes on the sparse edge; every later land with fires would meet it again.
- Pixel-art light must keep each pixel's own value and change only its ramp (ART-BIBLE §3: warmer lights, cooler shadows); the grade is already a LUT remap of every graded pixel (ADR 001).

## Decision
- Night lights become a **light map**: a logical-size render target (level in alpha, 1/8 steps, nearest), drawn before the world only while pools are on. Ground pools keep their dithered textures and flicker; overlaps combine with `max`.
- The world grade becomes our own **`LitGradeFilter`** (GLSL, replaces pixi-filters `ColorMapFilter`): the same 16³ LUT lookup with the same un-premultiply, plus a second LUT «under fire» (`FIRE_GRADE` → `pnpm luts` → `fire.png`) and the light map: `out = mix(grade(c), fire(c), L)`. With `L = 0` the output equals the old filter bit for bit.
- **Agents are lit as a whole:** one level per figure from a pure `lightAt` at its feet (no dither), written into the light map as a silhouette (`erase`, then `normal` at the level's alpha). A figure never carries the pool's dither.
- Flames, sparks, window masks and outlines stay post-grade; the moon rim stays pre-grade; haze, rain, shafts and fireflies stay in the light layer. Same on every quality tier.

## Alternatives considered
- **Pools on the ground layer, inside the graded container:** the night LUT then cools and darkens the amber; figures are still not lit.
- **Two graded containers (ground, then pools ungraded, then graded props and agents):** a second full-screen grade pass, still no light on the figures.
- **Per-agent `tint`:** a multiply before the grade can only darken, and the night LUT pulls it back to blue.
- **A per-pixel light map for agents too:** simplest, keeps values, but leaves a one-step dither on faces at band edges — kept as the low-tier fallback only.

## Consequences
- Every night frame with a pool moves (2100/2300 baselines); day and dawn frames are byte-identical (checked by the full `@screens` matrix in the PR that swaps the filter).
- +≤ 3 draw calls and one small RT pass at night; two more texture reads per logical pixel in the existing grade pass.
- The `pixi-filters` dependency is removed (its last user was `ColorMapFilter`; the lookup is copied under MIT, `THIRD_PARTY.md`).
- The grade filter is ours to maintain (a WGSL program is needed when WebGPU is enabled, like `moonRim`).
- New lights in later lands only add entries to the light list; nobody can be erased by a pool again.
