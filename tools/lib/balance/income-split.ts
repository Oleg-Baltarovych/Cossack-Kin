// How much of the bot's passive income the temporary multipliers give (plan M6-11, SPEC §12.3; report only). Sampled
// through the core's own multipliers: the rate in force against the same rate with one of them taken out, over time.
import { landOf, type BuildingId } from '../../../src/content/lands.ts';
import { WEATHER } from '../../../src/content/meta-time.ts';
import {
  buildingMultOf,
  collectModifiers,
  dealMultAt,
  fairMultAt,
  farmIncomeRate,
  holidayMultAt,
  steadyModifiers,
  visitorMultAt,
  weatherMultAt,
  type Modifiers,
} from '../../../src/core/modifiers.ts';
import type { GameState } from '../../../src/core/state.ts';
import { gloryRate } from '../../../src/core/systems/army.ts';

const MS = 1000;
const SLOT_MS = WEATHER.slotSec * MS;

/** Passive income and glory over the sampled time, and the part each temporary multiplier added to them. */
export interface IncomeSplit {
  ducats: number;
  weather: number;
  deal: number;
  buff: number;
  fair: number;
  glory: number;
  gloryBuff: number;
  holiday: number;
}

export const emptySplit = (): IncomeSplit => ({
  ducats: 0,
  weather: 0,
  deal: 0,
  buff: 0,
  fair: 0,
  glory: 0,
  gloryBuff: 0,
  holiday: 0,
});

/** Adds `sec` seconds of `s` at time `at` to `into`, its rates × `scale` (the offline multiplier). */
function sample(into: IncomeSplit, s: GameState, at: number, sec: number, scale: number): void {
  const mods = collectModifiers(s, at);
  const rate = (m: Modifiers): number => farmIncomeRate(s, m).toNumber();
  const all = rate(mods);
  const without = (mult: (id: BuildingId) => number): number => {
    const buildingMult: Partial<Record<BuildingId, number>> = {};
    for (const id of landOf(s.village.id).buildingIds) buildingMult[id] = buildingMultOf(mods, id) / mult(id);
    return rate({ ...mods, buildingMult });
  };
  const off = (mult: number): number => all * (1 - 1 / mult) * sec * scale;
  into.ducats += all * sec * scale;
  into.weather += (all - without((id) => weatherMultAt(s, at, id))) * sec * scale;
  into.deal += (all - without((id) => dealMultAt(s, at, id))) * sec * scale;
  into.buff += off(visitorMultAt(s, at, 'incomeMult'));
  into.fair += off(fairMultAt(s, at, mods));
  const glory = gloryRate(s, mods).toNumber() * sec * scale;
  into.glory += glory;
  into.gloryBuff += glory * (1 - 1 / visitorMultAt(s, at, 'gloryMult'));
  into.holiday += glory * (1 - 1 / holidayMultAt(s, at, 'gloryMult'));
}

/** The absence that ends at `to`, as `applyOffline` counts it: up to the cap, × the offline multiplier, by weather slot. */
export function sampleAway(into: IncomeSplit, s: GameState, to: number): void {
  const mods = steadyModifiers(s);
  const scale = mods.offlineMult;
  const from = s.time.lastSeen;
  const end = Math.min(to, from + mods.offlineCapSec * MS);
  for (let t = from; t < end;) {
    const next = Math.min(end, (Math.floor(t / SLOT_MS) + 1) * SLOT_MS);
    sample(into, s, t, (next - t) / MS, scale);
    t = next;
  }
}

/** `sec` seconds of an open session, sampled at `s`'s time. */
export function sampleOnline(into: IncomeSplit, s: GameState, sec: number): void {
  sample(into, s, s.time.lastSeen, sec, 1);
}
