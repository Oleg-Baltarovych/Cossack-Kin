// Save v7 → v8 (plan M8-06b; SPEC §9.3, §4.3; ADR 022 amendment 1). The ad ledger's one shared time becomes a time
// per placement, so the gift's 2 h run from the last gift, not from the last ad of any kind:
//   ads.at = lastAt > 0 ? { gift: lastAt } : {}   — `max(at)` = `lastAt` (the shared 30 s unchanged); a migrated
//                                                   gift waits no less than under v7's rule (never looser)
// Everything else is carried as it is. It reads the raw payload: a malformed one throws, and `migrate` turns that
// into a refused save.
import type { Migration } from '../migrate.ts';

type Obj = Record<string, unknown>;

function obj(value: unknown, what: string): Obj {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`v7: ${what}`);
  // Checked just above: a non-null, non-array object; its keys are read as unknown.
  return value as Obj;
}

export const V7_TO_V8: Migration = {
  from: 7,
  to: 8,
  run(raw) {
    const root = obj(raw, 'root');
    if (root['version'] !== 7) throw new Error('v7: version');
    const { lastAt, ...ads } = obj(root['ads'], 'ads');
    if (typeof lastAt !== 'number' || !Number.isFinite(lastAt)) throw new Error('v7: ads.lastAt');
    return { ...root, version: 8, ads: { ...ads, at: lastAt > 0 ? { gift: lastAt } : {} } };
  },
};
