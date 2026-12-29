// The sheet's tab marks (plan M4.5 UI-09; SPEC §6.1 «Оболонка M4.5», §6.7, Q15): the one rule for the red dots on the
// tabs and the «Культура» lock. In the start chunk (the tab bar); the HUD explanations stay in hud-selectors.ts (lazy).
import { CULTURE_BRANCHES, type CultureBranchId } from '../content/culture.ts';
import { cultureClaimable } from './culture-selectors.ts';
import { cultureBranchOpen, steadyModifiers } from './modifiers.ts';
import { raidClaimable } from './raid-selectors.ts';
import { questClaimable } from './selectors.ts';
import type { GameState } from './state.ts';
import { gloryRate } from './systems/army.ts';
import { bloomStatus } from './systems/bloom.ts';
import { newsWaiting, periodsClaimable } from './systems/daily.ts';
import { landOf, nextLand } from '../content/lands.ts';
import { LEGACY_NODES, legacyPrice } from '../content/legacy-tree.ts';
import { KRAY_OPENS, PRESTIGE } from '../content/prestige.ts';

export interface TabMarks {
  /** «Січ»: a raid is back — lit always, also while the sheet is open on another tab (SPEC §6.7, M4.5). */
  readonly sich: boolean;
  /** «Культура»: something new to learn — only while the sheet is down. */
  readonly culture: boolean;
  /**
   * «Край»: something to do there — the Bloom with a land to move on to, the tribute piled up for an hour, a legacy
   * node never bought that the regalia buy (SPEC §6.1 «Край у M5»; M5-09) — only while the sheet is down.
   */
  readonly kray: boolean;
  /**
   * Why «Край» would light, a bit per reason (0: none), whatever the sheet: the UI keeps the dot off for the reasons the
   * player already saw on the tab and lights it again only for a new one (M5-15, memory only).
   */
  readonly krayWhy: number;
  /** «Край» is shut (Q10): `KRAY_OPENS.land` before its church; every other land always open. */
  readonly krayLock: boolean;
  /** «Ще»: a quest, the calendar or a daily/weekly reward to claim (M8-05), a news waiting for its answer (M6-15) — only while the
   * sheet is down. An achievement to claim marks its own entry, not the tab (SPEC §3.9). */
  readonly more: boolean;
  /**
   * «Культура» while no branch is open and no rank learned: the branch whose condition the lock names (the tab is still
   * chosen, Q15).
   */
  readonly cultureLock: CultureBranchId | null;
}

/** «Край» dot reasons (`TabMarks.krayWhy`): the Bloom with a land to move on to; the tribute piled up. */
export const KRAY_BLOOM_BIT = 1;
export const KRAY_TRIBUTE_BIT = 2;
/** The legacy node `i` never bought that the regalia buy: `KRAY_NODE_BIT << i`, one bit each above the two (a test
 * keeps them under 31). */
export const KRAY_NODE_BIT = 4;

/**
 * The «Край» dot's reasons from cheap state facts (the tab's views are lazy, ADR 020). Each goes out with its action:
 * the move (no Bloom in the new land), «Забрати» (the pool starts again), the node's first rank.
 */
function krayWhy(s: GameState): number {
  let why = nextLand(landOf(s.village.id)) !== null && bloomStatus(s).reached ? KRAY_BLOOM_BIT : 0;
  // The pool is a share of the glory income: with none (no army) there is nothing to claim.
  if (
    s.completedVillages.length > 0 &&
    s.time.lastSeen - s.tribute.claimedAt >= PRESTIGE.tributeMarkSec * 1000 &&
    gloryRate(s, steadyModifiers(s)).gt(0)
  )
    why |= KRAY_TRIBUTE_BIT;
  LEGACY_NODES.forEach((n, i) => {
    if ((s.legacyTree[n.id] ?? 0) === 0 && legacyPrice(n, 0) <= s.currencies.regalia) why |= KRAY_NODE_BIT << i;
  });
  return why;
}

/** The red dots on the tabs and the culture lock, at the state's clock. */
export function tabMarks(state: GameState, sheetDown: boolean): TabMarks {
  // Open with any branch, or any rank learned (land 2 before its own unlocks: the ranks keep working — M5-08).
  const anyOpen =
    CULTURE_BRANCHES.some((b) => cultureBranchOpen(b, state)) || Object.values(state.culture).some((r) => r > 0);
  const why = krayWhy(state);
  const krayLock = state.village.id === KRAY_OPENS.land && state.village.sichLevels[KRAY_OPENS.id] < KRAY_OPENS.level;
  return {
    sich: raidClaimable(state, state.time.lastSeen),
    culture: sheetDown && cultureClaimable(state),
    kray: sheetDown && !krayLock && why !== 0,
    krayWhy: why,
    krayLock,
    more: sheetDown && (questClaimable(state) || periodsClaimable(state) || newsWaiting(state)),
    // None open: the first branch in content order is the one play opens first («Музика», a tavern).
    cultureLock: anyOpen ? null : (CULTURE_BRANCHES[0]?.id ?? null),
  };
}
