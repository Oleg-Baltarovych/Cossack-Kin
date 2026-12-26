// Every player action through the reducer of its group (ADR 020; M8-02) — for callers that may load every group at
// once: the balance bot, the debug chunk (presets, `__CK_GAME__.dispatch`) and tests. Never imported by the start
// chunk (import-guard test): the start's buttons call `applyAction`, a lazy chunk's its own group's reducer.
// Adding a group: a case here, its module in `LAZY_REDUCERS` (tests/unit/core/start-imports.test.ts) and in vite's
// `DEBUG_CHUNK`.
import { applyAction, type Action, type ActionResult } from './actions.ts';
import { applyAds, type AdRights } from './systems/ads.ts';
import { applyCulture } from './systems/culture-actions.ts';
import { applyDaily } from './systems/daily-actions.ts';
import { applyMeta } from './systems/meta-actions.ts';
import { applyPrestige } from './systems/prestige.ts';
import { applyRaids } from './systems/raids-actions.ts';
import { applyShop } from './systems/shop.ts';
import { applyNets } from './systems/village-mechanics/nets-actions.ts';
import type { GameState } from './state.ts';

/** No «Без реклами»: the rights a caller without a store (the bot, debug, tests) passes by default. */
const NO_RIGHTS: AdRights = { noAds: false };

/** Applies any action at `now` through its group's reducer; `rights` — the live entitlements the ad actions check. */
export function applyAny(state: GameState, action: Action, now: number, rights: AdRights = NO_RIGHTS): ActionResult {
  switch (action.type) {
    case 'adReward':
    case 'claimAllRaidsDouble':
      return applyAds(state, action, now, rights);
    case 'startRaid':
    case 'claimRaid':
    case 'claimAllRaids':
      return applyRaids(state, action, now);
    case 'buyCulture':
    case 'levelHero':
      return applyCulture(state, action, now);
    case 'resettle':
    case 'buyLegacy':
    case 'claimTribute':
      return applyPrestige(state, action, now);
    case 'setNets':
    case 'haulNets':
    case 'haulAllNets':
      return applyNets(state, action, now);
    case 'claimCalendar':
    case 'claimDaily':
    case 'claimDailyBonus':
    case 'claimWeekly':
    case 'claimWeeklyChest':
    case 'rerollDaily':
      return applyDaily(state, action, now);
    case 'buySink':
    case 'buyCosmetic':
    case 'equipCosmetic':
    case 'grantPurchase':
    case 'setEntitlements':
      return applyShop(state, action, now);
    case 'catchStork':
    case 'tapVisitor':
    case 'answerNews':
    case 'claimAchievement':
      return applyMeta(state, action, now);
    default:
      return applyAction(state, action, now);
  }
}
