// Scene budgets the world shots check (SPEC §12.4 caps the game at 30 draw calls and 300 particles). The world's
// measured budget and its history live with the screenshot matrix (specs/screens.spec.ts); specs that shoot the world
// share these numbers instead of copying them.

/**
 * Draw calls of a world shot (raise only with a reason). 14 for the M0–M2a scene; 17 since M4-15a (owner 2026-11-28):
 * a night frame with light draws the light map first — its pools (1), the lit figures' erase and silhouette batches
 * (2) — measured +3 at night in every zone (the suburb at night 14 → 17), day frames unchanged.
 */
export const MAX_DRAW_CALLS = 17;
/**
 * Draw calls while the weather changes (M6-13, 4 s): +2 for the clouds' cut — an `erase` strip breaks the batch before and
 * after it. Measured in the suburb at night: 17 → 19.
 */
export const MAX_CHANGE_DRAW_CALLS = MAX_DRAW_CALLS + 2;
/** The game's draw-call cap (SPEC §12.4); specs of one scene check the measured MAX_DRAW_CALLS instead. */
export const SPEC_MAX_DRAW_CALLS = 30;
/** Live particles (SPEC §12.4). */
export const PARTICLE_BUDGET = 300;
