// Save v5 → v6 (plan M5-06, §0, Q5, Q7, Q15; SPEC §9.3, §9.5; ADR 018, 019). The village opens to every land:
//   village                  = unchanged — a v5 game is in Khortytsia (land 1), already the union member of its land
//   legacyTree               = {} — no tree before v6
//   completedVillages        = [] — no land left behind yet
//   tribute.claimedAt        = time.lastSeen — no land of the kin pays anything yet; the pool starts at the load
//   settings.autoBuy         = START.autoBuy (on: «Господар» acts only once learned)
//   stats.resettles, legacyRanks, netsSet, netsHauled = 0; stats.regaliaEarned = the regalia held (0 in any v5 game:
//                              nothing gave them before v6 — so the v6 bound «held ≤ earned» never refuses an old save)
//   raids                    = unchanged: the pity carries over as it is (from v6 it moves on the claim, Q15), raids
//                              on the road keep their roll (success, loot) and come back as rolled. Accepted (Q15): a v5
//                              raid on the road already moved the pity at its start, and its v6 claim moves it again —
//                              player-favourable, rare, and `claimedPity`'s cap keeps the gate's bound (save-v6 test)
// It reads the raw payload: a malformed one throws, and `migrate` turns that into a refused save. Whatever else is
// wrong is validateState's to catch after the chain.
import { START } from '../../../content/economy.ts';
import type { Migration } from '../migrate.ts';

type Obj = Record<string, unknown>;

function obj(value: unknown, what: string): Obj {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`v5: ${what}`);
  // Checked just above: a non-null, non-array object; its keys are read as unknown.
  return value as Obj;
}

export const V5_TO_V6: Migration = {
  from: 5,
  to: 6,
  run(raw) {
    const root = obj(raw, 'root');
    // The envelope says v5; a payload that is not v5 (crafted, or another shape in an old envelope) is refused.
    if (root['version'] !== 5) throw new Error('v5: version');
    const lastSeen = obj(root['time'], 'time')['lastSeen'];
    if (typeof lastSeen !== 'number') throw new Error('v5: time.lastSeen');
    const regalia = obj(root['currencies'], 'currencies')['regalia'];
    return {
      ...root,
      version: 6,
      stats: {
        ...obj(root['stats'], 'stats'),
        resettles: 0,
        regaliaEarned: regalia,
        legacyRanks: 0,
        netsSet: 0,
        netsHauled: 0,
      },
      settings: { ...obj(root['settings'], 'settings'), autoBuy: START.autoBuy },
      legacyTree: {},
      completedVillages: [],
      tribute: { claimedAt: lastSeen },
    };
  },
};
