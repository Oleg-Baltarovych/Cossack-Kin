// Save v8 → v9 (plan M6-06; SPEC §9.3; ADR 026). One bump for the M6 meta; every new field starts empty:
//   stork.slot = visitors.slot = −1   — nothing caught, no visit tapped
//   boosts.visitor = null             — no buff running (the fair kept as it is)
//   news = { n: 0, day: −1 }          — no news answered: the first waits for its game day
//   achievements = []                 — none claimed (the next build offers those already reached)
//   stats += storks, newsAnswered, visitorBuffs, achievementsClaimed = 0
// Everything else is carried as it is. It reads the raw payload: a malformed one throws, and `migrate` turns that
// into a refused save.
import type { Migration } from '../migrate.ts';

type Obj = Record<string, unknown>;

function obj(value: unknown, what: string): Obj {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`v8: ${what}`);
  // Checked just above: a non-null, non-array object; its keys are read as unknown.
  return value as Obj;
}

export const V8_TO_V9: Migration = {
  from: 8,
  to: 9,
  run(raw) {
    const root = obj(raw, 'root');
    if (root['version'] !== 8) throw new Error('v8: version');
    const boosts = obj(root['boosts'], 'boosts');
    const stats = obj(root['stats'], 'stats');
    return {
      ...root,
      version: 9,
      boosts: { ...boosts, visitor: null },
      stats: { ...stats, storks: 0, newsAnswered: 0, visitorBuffs: 0, achievementsClaimed: 0 },
      stork: { slot: -1 },
      visitors: { slot: -1 },
      news: { n: 0, day: -1 },
      achievements: [],
    };
  },
};
