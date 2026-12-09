// The notification sources of the game (ui/alerts.ts, M5-18): raids and nets, each alert in the player's language.
import { describe, expect, it } from 'vitest';
import type { GameState } from '../../../src/core/state.ts';
import { applyNets } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import { ALERTS } from '../../../src/ui/alerts.ts';
import { moved } from '../core/prestige-states.ts';

const textsOf = (state: GameState) =>
  ALERTS.flatMap((s) => s.alerts(state).map((a) => `${s.id}: ${a.title} / ${a.body}`));

describe('ALERTS', () => {
  it('a squad on the road and a net in the water, in uk and en; the net names its number', () => {
    const s = moved(7);
    const uk = applyNets(s, { type: 'setNets', slot: 0, tone: 'h1' }, s.time.lastSeen).state;
    expect(textsOf(uk)).toEqual([
      'raid: Загін повернувся / Скриня чекає на Січі',
      'net: Сіть 1 повна / Улов чекає на тоні — час витягати',
    ]);
    const en = { ...uk, settings: { ...uk.settings, lang: 'en' as const } };
    expect(textsOf(en)).toEqual([
      'raid: A squad is back / Its chest waits at the Sich',
      'net: Net 1 is full / The catch is waiting — time to haul it in',
    ]);
  });
});
