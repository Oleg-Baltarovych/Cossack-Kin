// «Родове дерево» — the legacy tree (SPEC §3.6 «Модель M5»; ADR 018; plan M5-05, Q5, Q6). Bought with regalia, rank
// by rank: a rank costs `legacyPrice(node, rank)` = ⌈base × growth^rank⌉ whole regalia (rank = the ranks already
// bought). No prerequisites, the whole tree is shown, no respec. Ids are saved (`legacyTree`, save v6): append only, never rename.
// No «+1 raid slot» node in M5 (Q6). Costs and effect sizes: гіпотеза for M5-10 (≈ 50 regalia from land 1's Bloom).
import type { EffectKind } from './effects.ts';

const H = 3600; // s per hour

/** Append only (saved in `legacyTree`). */
export const LEGACY_NODE_IDS = ['glory', 'chest', 'harbor', 'steward'] as const;
export type LegacyNodeId = (typeof LEGACY_NODE_IDS)[number];

/**
 * Each node's top rank — a plain table on its own so the save gate (start chunk) reads the bounds without the tree's
 * rows, which only the lazy tree UI and the M5-08 actions need.
 */
export const LEGACY_MAX_RANK: { readonly [K in LegacyNodeId]: number } = { glory: 10, chest: 5, harbor: 1, steward: 3 };

export type LegacyEffect =
  /** A modifier share or cap, like a culture rank: a source of kind `legacy` in `modifierSources` (M5-08). */
  | { readonly kind: Extract<EffectKind, 'income' | 'offlineCapSec'>; readonly perRank: number }
  /** «Скриня предків»: the new land begins with `perRank × rank × land.scale` more ducats (at `resettle`). */
  | { readonly kind: 'startDucats'; readonly perRank: number }
  /**
   * «Господар»: one level of the cheapest farm building every `everySec[rank − 1]` s, only while the game is open (a
   * store step, never `advance`: offline stays analytic, ADR 002), with a switch (`settings.autoBuy`, v6).
   */
  | { readonly kind: 'autoBuy'; readonly everySec: readonly number[] };

export interface LegacyNode {
  readonly id: LegacyNodeId;
  readonly maxRank: number;
  /** Regalia for the first rank. */
  readonly base: number;
  /** Price × growth per rank bought. */
  readonly growth: number;
  readonly effect: LegacyEffect;
  readonly nameKey: string;
  /** A line of flavour, no numbers (the card shows the effect). */
  readonly textKey: string;
}

type NodeData = Omit<LegacyNode, 'nameKey' | 'textKey'>;

export const LEGACY_NODES: readonly LegacyNode[] = /* @__PURE__ */ (
  [
    // «Слава роду»: +10 % of all income a rank.
    { id: 'glory', maxRank: LEGACY_MAX_RANK.glory, base: 10, growth: 1.5, effect: { kind: 'income', perRank: 0.1 } },
    // «Скриня предків»: +100 × land.scale ducats a rank at the move — ten times land 2's start purse (10 × scale).
    { id: 'chest', maxRank: LEGACY_MAX_RANK.chest, base: 5, growth: 2, effect: { kind: 'startDucats', perRank: 100 } },
    // «Тиха пристань»: +1 h of the offline cap. One rank: land 2 already reaches 23 h of the 24 h ceiling with its
    // passive and the deeper culture ranks (plan M5-05 «Вхід з M5-04»; content test).
    {
      id: 'harbor',
      maxRank: LEGACY_MAX_RANK.harbor,
      base: 15,
      growth: 2,
      effect: { kind: 'offlineCapSec', perRank: H },
    },
    // «Господар»: auto-buy, faster each rank.
    {
      id: 'steward',
      maxRank: LEGACY_MAX_RANK.steward,
      base: 20,
      growth: 2,
      effect: { kind: 'autoBuy', everySec: [60, 30, 15] },
    },
  ] satisfies readonly NodeData[]
).map((n) => ({ ...n, nameKey: `legacy.${n.id}.name`, textKey: `legacy.${n.id}.text` }));

/** Regalia for rank `rank` → `rank + 1` of `node`: whole regalia, rounded up. */
export function legacyPrice(node: Pick<LegacyNode, 'base' | 'growth'>, rank: number): number {
  return Math.ceil(node.base * node.growth ** rank);
}
