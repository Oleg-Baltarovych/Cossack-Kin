// The culture and hero actions — a lazy action group (ADR 020 follow-up, M8-02): `applyCulture` reduces `buyCulture`
// / `levelHero` through the one action skeleton (`applyWith`). Prices, prerequisites and `learnableNode` /
// `levellableHero` (the chores read them) stay in culture.ts (start chunk); nothing in the start chunk imports this
// module (import-guard test). `CultureBought` / `HeroLevelled` come only from these actions (time never buys).
import { CULTURE_NODES, maxRankByLand, type CultureNodeId } from '../../content/culture.ts';
import { HEROES, type HeroId } from '../../content/heroes.ts';
import { landOf } from '../../content/lands.ts';
import { applyWith, type ActionResult, type CultureAction } from '../actions.ts';
import { buyCount, type BuyMode } from '../economy.ts';
import type { RejectReason } from '../events.ts';
import { collectModifiers, cultureNodeOpen, heroLevel } from '../modifiers.ts';
import type { GameState } from '../state.ts';
import { culturePrereqMet, culturePrice, heroPrice } from './culture.ts';

/** Applies a culture or hero action at `now` (through `applyWith`). */
export function applyCulture(state: GameState, action: CultureAction, now: number): ActionResult {
  return applyWith(state, now, action.type, (s) => {
    switch (action.type) {
      case 'buyCulture':
        return buyCulture(s, action.id);
      case 'levelHero':
        return levelHero(s, action.id, action.mode);
    }
  });
}

/** One rank of `id`, at the price of the moment (`lastSeen`: a lirnyk's buff lowers it, M6-08). */
export function buyCulture(s: GameState, id: CultureNodeId): ActionResult | RejectReason {
  const node = CULTURE_NODES.find((n) => n.id === id);
  if (!node || !cultureNodeOpen(node, s)) return 'locked';
  const rank = s.culture[id] ?? 0;
  // The current land's top rank (Q11: deeper ranks from land 2; the save gate takes the deepest of any land).
  if (rank >= maxRankByLand(node, s.village.id)) return 'max';
  if (!culturePrereqMet(node, s)) return 'prereq';
  const price = culturePrice(
    node,
    rank,
    landOf(s.village.id).gloryScale,
    collectModifiers(s, s.time.lastSeen).cultureCostMult,
  );
  if (s.currencies.glory.lt(price)) return 'glory';
  const to = rank + 1;
  return {
    state: {
      ...s,
      currencies: { ...s.currencies, glory: s.currencies.glory.sub(price) },
      culture: { ...s.culture, [id]: to },
      stats: { ...s.stats, cultureRanks: s.stats.cultureRanks + 1 },
    },
    events: [{ type: 'CultureBought', id, from: rank, to }],
  };
}

/** Levels of hero `id` by the picker `mode` (×n: exactly n or the rest to the cap, all affordable; max: what pays). */
export function levelHero(s: GameState, id: HeroId, mode: BuyMode): ActionResult | RejectReason {
  const hero = HEROES.find((h) => h.id === id);
  const level = heroLevel(id, s);
  if (!hero || level === 0) return 'locked';
  if (level >= hero.levelMax) return 'max';
  const gloryScale = landOf(s.village.id).gloryScale;
  const n = buyCount(hero, level, s.currencies.glory, gloryScale, hero.levelMax, mode);
  if (n === 0) return 'glory';
  const to = level + n;
  return {
    state: {
      ...s,
      currencies: { ...s.currencies, glory: s.currencies.glory.sub(heroPrice(hero, level, n, gloryScale)) },
      heroes: { ...s.heroes, [id]: to },
      stats: { ...s.stats, heroLevels: s.stats.heroLevels + n },
    },
    events: [{ type: 'HeroLevelled', id, from: level, to }],
  };
}
