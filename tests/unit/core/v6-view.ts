// The game state as save v6 held it (plan M8-04): the recorded digests of `action-groups` and `raid-culture-groups`
// hash this view, so the v7 and v9 bumps — new fields only, no rule change — keep proving the reducers unchanged. A
// changed digest after this view is still a behaviour change. (v8 renamed `ads.lastAt` inside `ads`, stripped whole.)
import type { GameState } from '../../../src/core/state.ts';

type Json = Record<string, unknown>;

/** What v7 added to the root, to `quests`, to `stats` and to every raid roll (ADR 022). */
const V7_ROOT = ['daily', 'ads', 'boosts', 'shop', 'purchases'];
/** What v9 added to the root and to `stats` (ADR 026; `boosts.visitor` goes with `boosts`). */
const V9_ROOT = ['stork', 'visitors', 'news', 'achievements'];
const V9_STATS = ['storks', 'newsAnswered', 'visitorBuffs', 'achievementsClaimed'];
const V7_QUESTS = ['daily', 'weekly'];
const V7_STATS = [
  'pysankyEarned',
  'pysankySpent',
  'adsRewarded',
  'calendarClaims',
  'dailyClaims',
  'weeklyClaims',
  'tiersReached',
  'storms',
];

const without = (o: Json, keys: readonly string[]): Json =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

/** `state` in its v6 JSON form: version 6, without the v7–v9 fields. */
export function v6View(state: GameState): Json {
  const j = JSON.parse(JSON.stringify(state)) as Json;
  const raids = j['raids'] as { slots: Json[] };
  return {
    ...without(j, [...V7_ROOT, ...V9_ROOT]),
    version: 6,
    stats: without(j['stats'] as Json, [...V7_STATS, ...V9_STATS]),
    quests: without(j['quests'] as Json, V7_QUESTS),
    raids: {
      ...raids,
      slots: raids.slots.map((x) =>
        x['kind'] === 'idle' ? x : { ...x, raid: without(x['raid'] as Json, ['hurries']) },
      ),
    },
  };
}
