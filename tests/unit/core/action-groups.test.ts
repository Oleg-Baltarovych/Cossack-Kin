// Lazy action groups (ADR 020, plan M5-08b AC 1): the prestige and nets actions, moved out of `applyAction` into their
// own reducers, leave exactly the states and events the one big `applyAction` left. The digests in the snapshot were
// recorded against the old `applyAction` before the refactor (commit «test(core): record prestige/nets outputs…»);
// they must never be re-recorded by this refactor — a changed digest is a behaviour change. Save v7 (M8-04) only added fields: the digest hashes the v6 view (`v6-view.ts`).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGACY_NODE_IDS } from '../../../src/content/legacy-tree.ts';
import { NETS, TONE_IDS } from '../../../src/content/villages/velykyi-luh.ts';
import type { ActionResult, NetsAction, PrestigeAction } from '../../../src/core/actions.ts';
import { decodeSave } from '../../../src/core/save/decode.ts';
import { validateState } from '../../../src/core/save/gate.ts';
import { MIGRATIONS } from '../../../src/core/save/migrations/index.ts';
import type { GameState } from '../../../src/core/state.ts';
import { applyPrestige } from '../../../src/core/systems/prestige.ts';
import { applyNets } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import { HOUR, bloomed, moved } from './prestige-states.ts';
import { v6View } from './v6-view.ts';

const FIXTURE = 'tests/fixtures/saves/v6-land2.json';

type Action = PrestigeAction | NetsAction;

/** The reducer of the action's group (the digests were recorded through the single `applyAction`). */
const run = (s: GameState, a: Action, now: number): ActionResult =>
  a.type === 'setNets' || a.type === 'haulNets' || a.type === 'haulAllNets'
    ? applyNets(s, a, now)
    : applyPrestige(s, a, now);

const digest = (r: ActionResult): string =>
  createHash('sha256')
    .update(JSON.stringify([v6View(r.state), r.events]))
    .digest('hex')
    .slice(0, 16);

const ACTIONS: readonly Action[] = [
  { type: 'resettle' },
  ...LEGACY_NODE_IDS.map((id): Action => ({ type: 'buyLegacy', id })),
  { type: 'claimTribute' },
  ...Array.from({ length: NETS.maxNets + 1 }, (_, slot) =>
    TONE_IDS.map((tone): Action => ({ type: 'setNets', slot, tone })),
  ).flat(),
  ...Array.from({ length: NETS.maxNets + 1 }, (_, slot): Action => ({ type: 'haulNets', slot })),
];

/** A land-2 game with nets set in its first slots (varied by seed), some of them ready by the case's time. */
function withNets(seed: number): GameState {
  let s = moved(seed, { chest: seed % 3 });
  const n = seed % (NETS.maxNets + 1);
  for (let slot = 0; slot < n; slot++) {
    const tone = TONE_IDS[(seed + slot) % TONE_IDS.length] ?? TONE_IDS[0];
    s = run(s, { type: 'setNets', slot, tone }, s.time.lastSeen + (slot + 1) * 60_000).state;
  }
  return s;
}

function states(): readonly (readonly [string, GameState])[] {
  const out: [string, GameState][] = [];
  for (let seed = 1; seed <= 25; seed++)
    out.push([`bloomed ${String(seed)}`, bloomed(seed, { report: seed % 4 === 0 })]);
  for (let seed = 1; seed <= 25; seed++) out.push([`land2 ${String(seed)}`, withNets(seed)]);
  const fixture = decodeSave(readFileSync(FIXTURE, 'utf8').trim(), MIGRATIONS);
  if (!fixture.ok) throw new Error('test setup: v6-land2 fixture does not load');
  out.push(['fixture v6-land2', fixture.state]);
  return out;
}

describe('prestige and nets reducers (ADR 020)', () => {
  const cases = states();

  it('cover 50 seeded states + the land-2 fixture, with every action accepted somewhere', () => {
    expect(cases).toHaveLength(51);
    const accepted = new Set<string>();
    for (const [, s] of cases)
      for (const a of ACTIONS) {
        const r = run(s, a, s.time.lastSeen + 3 * HOUR);
        if (!r.events.some((e) => e.type === 'ActionRejected')) accepted.add(a.type);
      }
    expect([...accepted].sort()).toEqual(['buyLegacy', 'claimTribute', 'haulNets', 'resettle', 'setNets']);
  });

  it('leave the states and events the single applyAction left (recorded digests)', () => {
    const out: Record<string, string> = {};
    // The digest hashes the v6 view: every result must also pass the v7 gate, or a v7 field could break unseen (review M8-04).
    const refused: string[] = [];
    for (const [name, s] of cases)
      for (const [i, a] of ACTIONS.entries())
        // Three times per action: at the last tick, hours later (nets come in, tribute grows) and a clock set back.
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
