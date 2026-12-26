// Lazy action groups, second step (ADR 020 follow-up, plan M8-02 AC): the raid and culture/hero actions, moved out of
// `applyAction` into `applyRaids` / `applyCulture`, leave exactly the states and events the one big `applyAction` left.
// The digests in the snapshot were recorded against the old `applyAction` before the move (commit «test(core): record
// raid/culture outputs…»); they must never be re-recorded by this refactor — a changed digest is a behaviour change. Save v7 (M8-04) only added fields: the digest hashes the v6 view (`v6-view.ts`).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CULTURE_NODE_IDS } from '../../../src/content/culture.ts';
import { HERO_IDS } from '../../../src/content/heroes.ts';
import { RAID_TIER_IDS, RAIDS } from '../../../src/content/raids.ts';
import { applyAny } from '../../../src/core/action-groups.ts';
import type { ActionResult, CultureAction, RaidAction } from '../../../src/core/actions.ts';
import { BUY_MODES } from '../../../src/content/economy.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import type { GameState } from '../../../src/core/state.ts';
import { HOUR, bloomed, moved } from './prestige-states.ts';
import { v6View } from './v6-view.ts';

const SEEDS = 25;
const FIXTURES = ['tests/fixtures/saves/v6.json', 'tests/fixtures/saves/v6-land2.json'];

type Action = RaidAction | CultureAction;

/** The reducer of the action's group via the one dispatcher (the digests were recorded through the single `applyAction`). */
const run = (s: GameState, a: Action, now: number): ActionResult => applyAny(s, a, now);

const digest = (r: ActionResult): string =>
  createHash('sha256')
    .update(JSON.stringify([v6View(r.state), r.events]))
    .digest('hex')
    .slice(0, 16);

const SLOTS = Array.from({ length: RAIDS.maxSlots + 1 }, (_, slot) => slot);

/** The nodes of the recording (M4): ids are append-only, a later node (M6-10) has no digest of the old `applyAction`. */
const RECORDED_NODES = CULTURE_NODE_IDS.slice(0, 12);

const ACTIONS: readonly Action[] = [
  ...SLOTS.flatMap((slot) => RAID_TIER_IDS.map((tier): Action => ({ type: 'startRaid', slot, tier }))),
  ...SLOTS.map((slot): Action => ({ type: 'claimRaid', slot })),
  ...SLOTS.map((slot): Action => ({ type: 'claimRaid', slot, again: true })),
  { type: 'claimAllRaids' },
  ...RECORDED_NODES.map((id): Action => ({ type: 'buyCulture', id })),
  ...HERO_IDS.flatMap((id) => BUY_MODES.map((mode): Action => ({ type: 'levelHero', id, mode }))),
];

function states(): readonly (readonly [string, GameState])[] {
  const out: [string, GameState][] = [];
  for (let seed = 1; seed <= SEEDS; seed++)
    out.push([`bloomed ${String(seed)}`, bloomed(seed, { report: seed % 4 === 0 })]);
  for (let seed = 1; seed <= SEEDS; seed++) out.push([`land2 ${String(seed)}`, moved(seed, { chest: seed % 3 })]);
  for (const path of FIXTURES) {
    const fixture = decodeSave(readFileSync(path, 'utf8').trim(), MIGRATIONS);
    if (!fixture.ok) throw new Error(`test setup: ${path} does not load`);
    out.push([`fixture ${path}`, fixture.state]);
  }
  return out;
}

describe('raid and culture reducers (ADR 020 follow-up, M8-02)', () => {
  const cases = states();

  it('cover 50 seeded states + the v6 fixtures, with every action accepted somewhere', () => {
    // Two seeded families (land 1 bloomed, land 2 after the move) + the fixtures.
    expect(cases).toHaveLength(2 * SEEDS + FIXTURES.length);
    const accepted = new Set<string>();
    for (const [, s] of cases)
      for (const a of ACTIONS) {
        const r = run(s, a, s.time.lastSeen + 3 * HOUR);
        if (!r.events.some((e) => e.type === 'ActionRejected'))
          accepted.add(a.type === 'claimRaid' && a.again === true ? 'claimRaidAgain' : a.type);
      }
    expect([...accepted].sort()).toEqual([
      'buyCulture',
      'claimAllRaids',
      'claimRaid',
      'claimRaidAgain',
      'levelHero',
      'startRaid',
    ]);
  });

  it('leave the states and events the single applyAction left (recorded digests)', () => {
    const out: Record<string, string> = {};
    // The digest hashes the v6 view: every result must also pass the v7 gate, or a v7 field could break unseen (review M8-04).
    const refused: string[] = [];
    for (const [name, s] of cases)
      for (const [i, a] of ACTIONS.entries())
        // Three times per action: at the last tick, hours later (raids come back, glory grows) and a clock set back.
        for (const dt of [0, (1 + (i % 5)) * HOUR, -HOUR]) {
          const key = `${name} | ${JSON.stringify(a)} | ${String(dt / HOUR)}h`;
          const r = run(s, a, s.time.lastSeen + dt);
          out[key] = digest(r);
          const v = validateState(JSON.parse(JSON.stringify(r.state)));
          if (!v.ok) refused.push(`${key}: ${v.error.reason} at ${v.error.path}`);
        }
    expect(refused).toEqual([]);
    expect(out).toMatchSnapshot();
  });
});
