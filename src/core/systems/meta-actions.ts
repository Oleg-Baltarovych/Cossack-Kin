// The meta's actions — a lazy action group (ADR 020, 026; plan M6-08; SPEC §2.6, §3.3): `applyMeta` reduces
// `catchStork` and `tapVisitor` through the one action skeleton (`applyWith`); M6-09 adds the news and the
// achievements. The timetables stay pure functions of (seed, time) (`stork.ts`, `visitors.ts`); the buff's multiplier
// and its breakpoint live in the start (`collectModifiers`, `advance`). Nothing in the start imports this module
// (import-guard test).
//   stork    one catch a slot, only while it flies at the action's time (`lastSeen`): time alone never catches, so an
//            absence catches nothing. The reward is `hashUnit(seed, slot)` against `STORK.pysankaChance` — fixed by
//            the slot, so a reload or a later tap never re-rolls it (the RNG cursor is not touched).
//   visitor  one tap a visit, only a visit render can show (`visibleVisit`: the visitors' hours in the player's zone);
//            a buff of `VISITOR_BUFFS.durationSec` from the tap replaces the running one (buffs never stack, M6-06
//            review); the chumak pays his minutes of steady income at once and leaves the running buff alone.
import { STORK } from '../../content/meta.ts';
import { VISITOR_BUFFS } from '../../content/meta-time.ts';
import { applyWith, type ActionResult, type MetaAction } from '../actions.ts';
import type { GameEvent, RejectReason } from '../events.ts';
import { hashUnit } from '../rng.ts';
import type { GameState } from '../state.ts';
import { earnPysanky, grantReward, playPysanky, type Granted } from './reward.ts';
import { storkAt } from './stork.ts';
import { visibleVisit } from './visitors.ts';

const MS_PER_SEC = 1000;
const SEC_PER_MIN = 60;

type Step = { readonly state: GameState; readonly events: GameEvent[] } | RejectReason;

/** Whether the stork of `slot` pays a pysanka (else income): fixed by (seed, slot), ADR 026. */
export const storkPaysPysanka = (seed: number, slot: number): boolean => hashUnit(seed, slot) < STORK.pysankaChance;

/** `sec` seconds of steady income, credited (a reward in minutes: the steady rate, with its floor). */
export function incomeFor(s: GameState, sec: number): { state: GameState; granted: Granted } {
  return grantReward(s, { kind: 'incomeMinutes', minutes: sec / SEC_PER_MIN });
}

/** Catches the stork of `slot` at `lastSeen`. Refusals: `notFlying` — not in the air now; `caught` — caught already. */
export function catchStork(s: GameState, slot: number): Step {
  const f = storkAt(s.seed, s.time.lastSeen);
  if (f === null || f.slot !== slot) return 'notFlying';
  if (s.stork.slot >= slot) return 'caught';
  let got: { state: GameState; granted: Granted };
  if (storkPaysPysanka(s.seed, slot)) {
    const state = earnPysanky(s, playPysanky(s, STORK.pysanky));
    got = { state, granted: { currency: 'pysanky', amount: state.currencies.pysanky - s.currencies.pysanky } };
  } else got = incomeFor(s, STORK.incomeSec);
  const { state, granted } = got;
  return {
    state: { ...state, stork: { slot }, stats: { ...state.stats, storks: state.stats.storks + 1 } },
    events: [{ type: 'StorkCaught', slot, granted }],
  };
}

/**
 * Taps the visitor of visit slot `slot` at `lastSeen`. Refusals: `notVisiting` — no such visit on screen now;
 * `claimed` — this visit was tapped already. Every tap counts in `visitorBuffs` (the chumak's too).
 */
export function tapVisitor(s: GameState, slot: number): Step {
  const at = s.time.lastSeen;
  const v = visibleVisit(s.seed, at, s.settings.tzOffsetMin);
  if (v === null || v.slot !== slot) return 'notVisiting';
  if (s.visitors.slot >= slot) return 'claimed';
  const tapped: GameState = {
    ...s,
    visitors: { slot },
    stats: { ...s.stats, visitorBuffs: s.stats.visitorBuffs + 1 },
  };
  const buff = VISITOR_BUFFS.buffs[v.visitor];
  if (buff.kind === 'now') {
    const g = grantReward(tapped, buff.reward);
    return {
      state: g.state,
      events: [{ type: 'VisitorTapped', slot, visitor: v.visitor, until: null, granted: g.granted }],
    };
  }
  const until = at + VISITOR_BUFFS.durationSec * MS_PER_SEC;
  return {
    state: { ...tapped, boosts: { ...s.boosts, visitor: { id: v.visitor, until, doubled: false } } },
    events: [{ type: 'VisitorTapped', slot, visitor: v.visitor, until, granted: null }],
  };
}

/** Applies a meta action at `now` (through `applyWith`). */
export function applyMeta(state: GameState, a: MetaAction, now: number): ActionResult {
  return applyWith(state, now, a.type, (s) => {
    switch (a.type) {
      case 'catchStork':
        return catchStork(s, a.slot);
      case 'tapVisitor':
        return tapVisitor(s, a.slot);
    }
  });
}
