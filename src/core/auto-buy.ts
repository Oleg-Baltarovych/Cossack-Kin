// «Господар» (SPEC §3.6 «Модель M5»; ADR 018; plan M5-08, Q5): one level of the land's cheapest building every
// `everySec[rank − 1]` s, only while the game is open and `settings.autoBuy` is on. A store step, never `advance`: the
// offline stays analytic (ADR 002), and an absence buys nothing. The buy is the player's own `buyBuilding` ×1 — same
// events, story and quests.
import { FARM } from '../content/economy.ts';
import { landOf } from '../content/lands.ts';
import { LEGACY_NODES } from '../content/legacy-tree.ts';
import { applyAction, type ActionResult } from './actions.ts';
import type { Big } from './big.ts';
import { cost } from './economy.ts';
import { levelOf } from './levels.ts';
import { collectModifiers, costMultOf } from './modifiers.ts';
import type { GameState } from './state.ts';

const MS_PER_SEC = 1000;

/** The cadence of «Господар» (ms), or null while it does not buy (no rank, or switched off). */
export function autoBuyEveryMs(state: GameState): number | null {
  if (!state.settings.autoBuy) return null;
  for (const n of LEGACY_NODES) {
    const rank = state.legacyTree[n.id] ?? 0;
    const sec = n.effect.kind === 'autoBuy' && rank > 0 ? n.effect.everySec[rank - 1] : undefined;
    if (sec !== undefined) return sec * MS_PER_SEC;
  }
  return null;
}

/**
 * One auto-buy at `now`: the cheapest next level of the land if affordable (never a dearer one instead), else null —
 * also when the buy would be refused (the store commits only a real purchase). Priced at `lastSeen`, where
 * `buyBuilding` acts (a clock behind never prices at an earlier moment).
 */
export function autoBuyStep(state: GameState, now: number): ActionResult | null {
  if (autoBuyEveryMs(state) === null) return null;
  const land = landOf(state.village.id);
  const mods = collectModifiers(state, state.time.lastSeen);
  let id = null;
  let price: Big | null = null;
  for (const b of land.buildings) {
    const level = levelOf(state.village, b.id);
    if (level >= FARM.levelMax) continue;
    const p = cost(b, level, land.scale, costMultOf(mods, b.id));
    if (price === null || p.lt(price)) [id, price] = [b.id, p];
  }
  if (id === null || price === null || state.currencies.ducats.lt(price)) return null;
  const r = applyAction(state, { type: 'buyBuilding', id, mode: 1 }, now);
  return r.events.some((e) => e.type === 'ActionRejected') ? null : r;
}
