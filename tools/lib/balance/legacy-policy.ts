// The bot's legacy-tree policy (plan M5-10, SPEC §12.3 «Краї 1–2 у боті»): with the regalia of a move it buys the rank
// that pays back soonest in DAYS of the land. Regalia have no ducat price, so a rank is measured by the days of the land it
// saves per regalia it costs — what it adds read from the core, never from the content's numbers:
//   income / offline-cap ranks: the change of the steady modifiers through the real `buyLegacy` (`incomeMult`, and the
//     offline cap only up to the bot's longest absence — a cap it cannot reach buys nothing); a land of L days at a pace
//     faster by f takes L × f / (1 + f) days less;
//   «Скриня предків»: the purse it adds (perRank × the land's scale) over the ducats the land's first day earns
//     (`firstDayDucats`, taken from the land before, scaled) — the head start of the early game, capped at the land;
//   «Господар» buys while a session is open, which this measure cannot see (the bot's 7-minute sessions): worth 0 days.
// A rank worth nothing is bought last, and only if nothing better is left (the regalia have no other use in the MVP).
import { LEGACY_NODES, legacyPrice, type LegacyNodeId } from '../../../src/content/legacy-tree.ts';
import { landOf } from '../../../src/content/lands.ts';
import { steadyModifiers } from '../../../src/core/modifiers.ts';
import type { GameState } from '../../../src/core/state.ts';
import { applyPrestige, startPurse } from '../../../src/core/systems/prestige.ts';

export interface LegacyContext {
  /** The days the land at hand is expected to take (the land before's days × the nominal slowdown). */
  readonly landDays: number;
  /** The ducats of the land at hand's first day (the land before's, per unit of its scale, × this land's scale). */
  readonly firstDayDucats: number;
  /** Share of the income that comes while the player is away (the offline cap bears on it). */
  readonly offlineShare: number;
  /** The longest absence of the bot's day (s): a cap beyond it is never reached. */
  readonly gapSec: number;
}

export interface LegacyChoice {
  readonly id: LegacyNodeId;
  readonly price: number;
  /** Regalia per day of the land saved; Infinity for a rank worth nothing to this bot (leftover regalia). */
  readonly paybackRegaliaPerDay: number;
}

/** Days of the land that one more rank of `id` saves on `s`, measured through the core. */
function daysSaved(s: GameState, id: LegacyNodeId, ctx: LegacyContext): number {
  const node = LEGACY_NODES.find((n) => n.id === id);
  if (!node) return 0;
  const after = applyPrestige(s, { type: 'buyLegacy', id }, s.time.lastSeen).state;
  switch (node.effect.kind) {
    case 'income':
    case 'offlineCapSec': {
      const before = steadyModifiers(s);
      const now = steadyModifiers(after);
      const capBefore = Math.min(before.offlineCapSec, ctx.gapSec);
      const capAfter = Math.min(now.offlineCapSec, ctx.gapSec);
      const f = now.incomeMult / before.incomeMult - 1 + (capAfter / capBefore - 1) * ctx.offlineShare;
      return f > 0 ? (ctx.landDays * f) / (1 + f) : 0;
    }
    case 'startDucats': {
      // The purse the rank adds to the land's start, as the core pays it on a move (`startPurse`).
      const land = landOf(s.village.id);
      const purse = startPurse(after, land).toNumber() - startPurse(s, land).toNumber();
      return ctx.firstDayDucats > 0 ? Math.min(ctx.landDays, purse / ctx.firstDayDucats) : 0;
    }
    case 'autoBuy':
      return 0;
  }
}

/** The rank the bot buys now with the regalia of `s`, or null when none is affordable (or all are at their top). */
export function legacyChoice(s: GameState, ctx: LegacyContext): LegacyChoice | null {
  let best: LegacyChoice | null = null;
  for (const n of LEGACY_NODES) {
    const rank = s.legacyTree[n.id] ?? 0;
    if (rank >= n.maxRank) continue;
    const price = legacyPrice(n, rank);
    if (price > s.currencies.regalia) continue;
    const saved = daysSaved(s, n.id, ctx);
    const c = { id: n.id, price, paybackRegaliaPerDay: saved > 0 ? price / saved : Infinity };
    // Lower payback first; among the worthless (Infinity) the cheaper.
    if (!best || c.paybackRegaliaPerDay < best.paybackRegaliaPerDay) best = c;
    else if (c.paybackRegaliaPerDay === best.paybackRegaliaPerDay && c.price < best.price) best = c;
  }
  return best;
}
