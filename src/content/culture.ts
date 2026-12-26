// The culture tree (SPEC §3.5 «Модель M4»; plan M4 §3, Q2–Q4; ADR 013). Bought with glory, rank by rank: a rank costs
// `base × growth^rank × cultureCostMult` (rank = the ranks already bought; core, M4-05). Nodes are permanent — no
// respec: no choice excludes another and every effect is positive (plan §0.1 П2); they carry over resettling (§3.6).
// The whole tree is shown from the start, locked nodes included. Ids are saved (`culture`, save v5): append only,
// never rename. M4 builds «Музика» and «Звичаї»; «Ремесла» and «Військова справа» come later (SPEC §14).
// Costs and effect sizes: гіпотеза for M4-09 (`pnpm balance`; balance review M4-02: «Музика» bases ×4, «Вечорниці»
// 45 min a rank — the first hypotheses made Music nearly free). Facts: docs/content-sources.md.

import type { RankedEffect } from './effects.ts';
import type { VillageId } from './lands.ts';
import type { StoryTrigger } from './story.ts';

export const CULTURE_BRANCH_IDS = ['music', 'customs'] as const;
export type CultureBranchId = (typeof CULTURE_BRANCH_IDS)[number];

/**
 * When a branch opens for buying: derived, not stored (ADR 013) — a monotone building condition, like a story trigger.
 * Learned ranks count whatever it says (SPEC §3.6: culture is never lost — a new land resets the buildings it names).
 */
export type CultureUnlock = Extract<StoryTrigger, { readonly kind: 'building' | 'sich' }>;

export interface CultureBranch {
  readonly id: CultureBranchId;
  /** Per land: each land names its own building (land 1's tavern stands nowhere in land 2; M5-05). */
  readonly unlock: Readonly<Record<VillageId, CultureUnlock>>;
  readonly nameKey: string;
  /** «Відкриється, коли…» on the locked branch (plan §0.1 П1). */
  readonly unlockKey: string;
}

const CHURCH: CultureUnlock = { kind: 'sich', id: 'church', level: 1 };

export const CULTURE_BRANCHES: readonly CultureBranch[] = [
  // Q5: with the first tavern level (S4–S6); land 2: its tavern, «Шинок на перевозі», level 1 alike.
  {
    id: 'music',
    unlock: {
      khortytsia: { kind: 'building', id: 'tavern', level: 1 },
      'velykyi-luh': { kind: 'building', id: 'ferry', level: 1 },
    },
    ...branchKeys('music'),
  },
  // Q4: the church stands — the trigger of the «Освячення Покрова» beat (content test); every land's Sich has one.
  { id: 'customs', unlock: { khortytsia: CHURCH, 'velykyi-luh': CHURCH }, ...branchKeys('customs') },
];

/**
 * Append only (saved in `culture`). Order: branch by branch, row by row; a node added to a shipped branch stands at the
 * end of the list (M6-10), so `CULTURE_NODES` is filtered by branch wherever a tree is drawn.
 */
export const CULTURE_NODE_IDS = [
  'music.dumy',
  'music.maidan',
  'music.campaign',
  'music.bandura',
  'music.lirnyky',
  'music.great',
  'customs.vechornytsi',
  'customs.toloka',
  'customs.hostyna',
  'customs.obzhynky',
  'customs.kupala',
  'customs.didukh',
  'music.koliadky',
  'music.troisti',
] as const;
export type CultureNodeId = (typeof CULTURE_NODE_IDS)[number];

/**
 * What a node needs before its first rank: nothing (the branch root), any of the listed nodes at rank ≥ 1, or all of
 * them (the top). Only nodes of the row above in the same branch (content test), so there are no cycles.
 */
export type CulturePrereq =
  { readonly kind: 'root' } | { readonly kind: 'anyOf' | 'allOf'; readonly ids: readonly CultureNodeId[] };

export interface CultureNode {
  readonly id: CultureNodeId;
  readonly branch: CultureBranchId;
  /**
   * 1 = the root, 2–3 = two nodes each, 4 = the top (plan §3: 6 nodes a branch); 5 = the branches grown past their top
   * (M6-10, «Музика»: two nodes that need it). Branches need not be equally long.
   */
  readonly row: 1 | 2 | 3 | 4 | 5;
  readonly requires: CulturePrereq;
  /** Ranks 1…maxRank (SPEC §3.5: 1–5). */
  readonly maxRank: number;
  /** Glory price of the first rank (before `cultureCostMult`). */
  readonly base: number;
  /** Price × growth per rank bought. */
  readonly growth: number;
  /** Each rank adds `perRank` to its field (effects.ts). */
  readonly effects: readonly RankedEffect[];
  readonly nameKey: string;
  /** A line of flavour, no numbers: the card shows the effects through `effect.<kind>`. */
  readonly textKey: string;
  /** A short fact (SPEC §16; source in docs/content-sources.md). */
  readonly factKey: string;
}

const MIN = 60; // s per minute
const H = 60 * MIN;
const ROOT: CulturePrereq = { kind: 'root' };

type NodeData = Omit<CultureNode, 'nameKey' | 'textKey' | 'factKey'>;

export const CULTURE_NODES: readonly CultureNode[] = (
  [
    {
      id: 'music.dumy',
      branch: 'music',
      row: 1,
      requires: ROOT,
      maxRank: 5,
      base: 4800,
      growth: 3,
      effects: [{ kind: 'income', perRank: 0.04 }],
    },
    {
      id: 'music.maidan',
      branch: 'music',
      row: 2,
      requires: anyOf('music.dumy'),
      maxRank: 3,
      base: 12800,
      growth: 3,
      effects: [{ kind: 'glory', perRank: 0.08 }],
    },
    {
      id: 'music.campaign',
      branch: 'music',
      row: 2,
      requires: anyOf('music.dumy'),
      maxRank: 3,
      base: 12800,
      growth: 3,
      effects: [{ kind: 'loot', perRank: 0.05 }],
    },
    {
      id: 'music.bandura',
      branch: 'music',
      row: 3,
      requires: anyOf('music.maidan', 'music.campaign'),
      maxRank: 3,
      base: 32000,
      growth: 3,
      effects: [{ kind: 'power', perRank: 0.03 }],
    },
    {
      id: 'music.lirnyky',
      branch: 'music',
      row: 3,
      requires: anyOf('music.maidan', 'music.campaign'),
      maxRank: 3,
      base: 32000,
      growth: 3,
      effects: [{ kind: 'gloryCapSec', perRank: H }],
    },
    {
      id: 'music.great',
      branch: 'music',
      row: 4,
      requires: allOf('music.bandura', 'music.lirnyky'),
      maxRank: 1,
      base: 128000,
      growth: 3,
      effects: [
        { kind: 'income', perRank: 0.1 },
        { kind: 'glory', perRank: 0.1 },
      ],
    },
    {
      id: 'customs.vechornytsi',
      branch: 'customs',
      row: 1,
      requires: ROOT,
      maxRank: 3,
      base: 12000,
      growth: 3,
      effects: [{ kind: 'offlineCapSec', perRank: 60 * MIN }],
    },
    {
      id: 'customs.toloka',
      branch: 'customs',
      row: 2,
      requires: anyOf('customs.vechornytsi'),
      maxRank: 3,
      base: 24000,
      growth: 3,
      effects: [{ kind: 'cost', perRank: 0.05 }],
    },
    {
      id: 'customs.hostyna',
      branch: 'customs',
      row: 2,
      requires: anyOf('customs.vechornytsi'),
      maxRank: 3,
      base: 24000,
      growth: 3,
      effects: [{ kind: 'offline', perRank: 0.05 }],
    },
    {
      id: 'customs.obzhynky',
      branch: 'customs',
      row: 3,
      requires: anyOf('customs.toloka', 'customs.hostyna'),
      maxRank: 3,
      base: 48000,
      growth: 3,
      effects: [{ kind: 'foodIncome', perRank: 0.06 }],
    },
    // The fern flower of the Kupala night legend, which points to a treasure.
    {
      id: 'customs.kupala',
      branch: 'customs',
      row: 3,
      requires: anyOf('customs.toloka', 'customs.hostyna'),
      maxRank: 3,
      base: 48000,
      growth: 3,
      effects: [{ kind: 'relicChance', perRank: 0.1 }],
    },
    {
      id: 'customs.didukh',
      branch: 'customs',
      row: 4,
      requires: allOf('customs.obzhynky', 'customs.kupala'),
      maxRank: 1,
      base: 160000,
      growth: 3,
      effects: [
        { kind: 'offlineCapSec', perRank: 2 * H },
        { kind: 'cost', perRank: 0.05 },
      ],
    },
    // M6-10 (Q11): past the top of «Музика», priced as the top of «Звичаї». Hypotheses for M6-11.
    {
      id: 'music.koliadky',
      branch: 'music',
      row: 5,
      requires: anyOf('music.great'),
      maxRank: 3,
      base: 160000,
      growth: 2,
      effects: [{ kind: 'pysankyMult', perRank: 0.1 }],
    },
    {
      id: 'music.troisti',
      branch: 'music',
      row: 5,
      requires: anyOf('music.great'),
      maxRank: 3,
      base: 160000,
      growth: 2,
      effects: [{ kind: 'fairMult', perRank: 0.08 }],
    },
  ] satisfies readonly NodeData[]
).map((n) => ({
  ...n,
  nameKey: `culture.${n.id}.name`,
  textKey: `culture.${n.id}.text`,
  factKey: `culture.${n.id}.fact`,
}));

/**
 * «Глибші ранги» (SPEC §3.5 «M5», plan Q11): ranks each land adds to every node's `maxRank` — none in land 1, +2 from
 * land 2 on. `buyCulture` holds the current land's max; the save gate the largest of any land (M5-06/M5-08).
 */
export const CULTURE_DEEPER_RANKS: Readonly<Record<VillageId, number>> = { khortytsia: 0, 'velykyi-luh': 2 };

/** The highest rank of `node` learnable in `land`. */
export function maxRankByLand(node: Pick<CultureNode, 'maxRank'>, land: VillageId): number {
  return node.maxRank + CULTURE_DEEPER_RANKS[land];
}

function anyOf(...ids: CultureNodeId[]): CulturePrereq {
  return { kind: 'anyOf', ids };
}

function allOf(...ids: CultureNodeId[]): CulturePrereq {
  return { kind: 'allOf', ids };
}

function branchKeys(id: CultureBranchId): Pick<CultureBranch, 'nameKey' | 'unlockKey'> {
  return { nameKey: `culture.${id}.name`, unlockKey: `culture.${id}.unlock` };
}
