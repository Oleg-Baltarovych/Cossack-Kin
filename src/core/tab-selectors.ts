// The sheet's tab marks (plan M4.5 UI-09; SPEC §6.1 «Оболонка M4.5», §6.7, Q15): the one rule for the red dots on the
// tabs and the «Культура» lock. In the start chunk (the tab bar); the HUD explanations stay in hud-selectors.ts (lazy).
import { CULTURE_BRANCHES, type CultureBranchId } from '../content/culture.ts';
import { cultureClaimable } from './culture-selectors.ts';
import { cultureBranchOpen } from './modifiers.ts';
import { raidClaimable } from './raid-selectors.ts';
import { questClaimable } from './selectors.ts';
import type { GameState } from './state.ts';

export interface TabMarks {
  /** «Січ»: a raid is back — lit always, also while the sheet is open on another tab (SPEC §6.7, M4.5). */
  readonly sich: boolean;
  /** «Культура»: something new to learn — only while the sheet is down. */
  readonly culture: boolean;
  /** «Ще»: a quest to claim — only while the sheet is down. */
  readonly more: boolean;
  /**
   * «Культура» while no branch is open and no rank learned: the branch whose condition the lock names (the tab is still
   * chosen, Q15).
   */
  readonly cultureLock: CultureBranchId | null;
}

/** The red dots on the tabs and the culture lock, at the state's clock. */
export function tabMarks(state: GameState, sheetDown: boolean): TabMarks {
  // Open with any branch, or any rank learned (land 2 before its own unlocks: the ranks keep working — M5-08).
  const anyOpen =
    CULTURE_BRANCHES.some((b) => cultureBranchOpen(b, state)) || Object.values(state.culture).some((r) => r > 0);
  return {
    sich: raidClaimable(state, state.time.lastSeen),
    culture: sheetDown && cultureClaimable(state),
    more: sheetDown && questClaimable(state),
    // None open: the first branch in content order is the one play opens first («Музика», a tavern).
    cultureLock: anyOpen ? null : (CULTURE_BRANCHES[0]?.id ?? null),
  };
}
