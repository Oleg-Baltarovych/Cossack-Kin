// Story beats (SPEC §2.5; plan §0 «Віхи», M2-22). Triggers are monotone, so a beat is due from the first check at
// which its trigger holds and stays due until it fires: `advance` checks at its end and `applyAction` after an
// accepted action, which is what makes an 8 h absence fire the same beats with the same rewards as the online ticks
// (rewards use steady rates, reward.ts). A beat fires once: `story.seen` records it. The v1 → v2 migration marks the
// beats already due as seen silently (no event, no reward) through `dueBeats` on the raw save's facts; the debug
// presets of a played game do the same (ui/debug/gameDebug.ts).
import { STORY_BEATS, type StoryBeat, type StoryTrigger } from '../../content/story.ts';
import type { GameEvent } from '../events.ts';
import { levelOf } from '../levels.ts';
import type { GameState, Stats } from '../state.ts';
import { bloomStatus, type BloomFacts } from './bloom.ts';
import { grantReward } from './reward.ts';
import { netsStepAt } from './village-mechanics/nets.ts';
import { landOf } from '../../content/lands.ts';

/** What a trigger reads: the land, the lands left behind, the hire and won-raid counters. */
export type StoryFacts = BloomFacts &
  Pick<GameState, 'completedVillages'> & { readonly stats: Pick<Stats, 'hires' | 'raidsWon'> };

export function triggerMet(facts: StoryFacts, t: StoryTrigger): boolean {
  switch (t.kind) {
    case 'start':
      return true;
    case 'building':
      return levelOf(facts.village, t.id) >= t.level;
    case 'sich':
      return facts.village.sichLevels[t.id] >= t.level;
    case 'hired':
      return facts.stats.hires >= t.count;
    case 'raidsWon':
      return facts.stats.raidsWon >= t.count;
    case 'storms':
      return facts.village.mechanic.kind === 'wind' && facts.village.mechanic.stormsSurvived >= t.count;
    // Land 2's nets (M5-07): the catch moves only on the haul (an action), so both are met by an action; a land of the
    // wind has neither (no beat of land 1 asks).
    case 'catch':
      return facts.village.mechanic.kind === 'nets' && facts.village.mechanic.catchTotal >= t.count;
    case 'mechanicStep': {
      const land = landOf(facts.village.id).mechanic;
      const m = facts.village.mechanic;
      return land.kind === 'nets' && m.kind === 'nets' && netsStepAt(land.nets, m.catchTotal).step >= t.step;
    }
    case 'bloom':
      return bloomStatus(facts).reached;
  }
}

/**
 * The beats due and not seen yet, in content order: those of the village's land, and the won-raids beat of a land left
 * behind — its counter is the kin's, so a move before it is met only delays the Характерник (M6-11, owner). No other
 * beat fires outside its land.
 */
export function dueBeats(facts: StoryFacts, seen: readonly string[]): StoryBeat[] {
  const here = (b: StoryBeat): boolean =>
    b.land === facts.village.id ||
    (b.trigger.kind === 'raidsWon' && facts.completedVillages.some((v) => v.id === b.land));
  return STORY_BEATS.filter((b) => !seen.includes(b.id) && here(b) && triggerMet(facts, b.trigger));
}

/**
 * Fires every due beat: marks it seen, grants its reward (a hero: `HeroJoined` after it), emits `StoryBeatReached`. Several beats due at one check (a
 * long absence, a migrated save) fire in content order (STORY_BEATS), not in the order their triggers came true.
 */
export function checkStory(state: GameState): { state: GameState; events: GameEvent[] } {
  const due = dueBeats(state, state.story.seen);
  if (due.length === 0) return { state, events: [] };
  let s = state;
  const events: GameEvent[] = [];
  for (const beat of due) {
    const r = beat.reward;
    const g = r !== null && r.kind !== 'unlock' ? grantReward(s, r) : null;
    s = g ? g.state : s;
    s = { ...s, story: { seen: [...s.story.seen, beat.id] } };
    events.push({ type: 'StoryBeatReached', id: beat.id, granted: g ? g.granted : null });
    // A hero beat brings its hero at level 1 for free (Q6, ADR 013). One already there (a crafted save, the beat unseen)
    // keeps his level and does not join again.
    if (r?.kind === 'unlock' && s.heroes[r.hero] === undefined) {
      s = { ...s, heroes: { ...s.heroes, [r.hero]: 1 } };
      events.push({ type: 'HeroJoined', id: r.hero });
    }
  }
  return { state: s, events };
}
