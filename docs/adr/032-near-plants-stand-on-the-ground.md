# 032. The near plants stand on the ground; the meadow is composed, not strewn

- Status: Accepted (owner feedback 2026-12-30)
- Date: 2026-12-30
- Amends: SPEC §6.2 (layer 5 at parallax 1.2), [031](031-world-day-an-hour-season-a-week.md) (the flowering steppe). ADR 011's world and zones stay.

## Context
- Layer 5 (tall grass, reeds, sunflowers, mallows) moved 1.2 times as fast as the ground, as things between the viewer and the farm do. That holds only when nothing lies below them. Since the sheet folds away, the ground goes on for 250 rows under the clumps, and on a pan they slid over it.
- The meadow of ADR 031 strewed small tufts, dry tussocks and flower specks evenly. The owner still found the bottom of the village poor: it read as noise.

## Decision
- The foreground layer scrolls with the ground (parallax 1). It stays a layer of its own: it draws over people and thins out over them. Its x is the world's.
- The steppe tiles are a quiet green sward. Flowers stand on it in a few drifts placed by hand (`bloomDrift`): overlapping patches of one kind with plain high grass at the ends.
- An orchard of five cherries and lone oaks give the bottom of the world its shape. They are the trees the game has, so they bloom, redden and stand bare with the seasons.

## Consequences
- Depth on a pan comes from the sky, the clouds and the far planes only.
- No falling leaves from the steppe's oaks: the budget of 40 stays with the trees seen over the sheet.
- The dry-steppe rules of the winter and spring sheets are gone with the straw they were for; the kurgan keeps its own.
