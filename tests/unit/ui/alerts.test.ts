// The notification sources of the game (ui/alerts.ts, M5-18): raids and nets, each alert in the player's language.
// M8-16: «Щоденна нагорода чекає» (ui/dailyAlert.ts) is defined but off until M6 — the planner never schedules it.
import { describe, expect, it } from 'vitest';
import { advance } from '../../../src/core/advance.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { calendarAlerts, calendarClaimable } from '../../../src/core/systems/daily.ts';
import { applyNets } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import { mockNotifications, startNotifications } from '../../../src/platform/notifications.ts';
import { ALERTS } from '../../../src/ui/alerts.ts';
import { DAILY_ALERT } from '../../../src/ui/dailyAlert.ts';
import { moved } from '../core/prestige-states.ts';

const T0 = 1_763_400_000_000;
const DAY = 86_400_000;
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const textsOf = (state: GameState) =>
  ALERTS.flatMap((s) => s.alerts(state).map((a) => `${s.id}: ${a.title} / ${a.body}`));

describe('ALERTS', () => {
  it('a squad on the road and a net in the water, in uk and en; the net names its number', () => {
    const s = moved(7);
    const uk = applyNets(s, { type: 'setNets', slot: 0, tone: 'h1' }, s.time.lastSeen).state;
    expect(textsOf(uk)).toEqual(['raid: Загін повернувся / Скриня чекає на Січі', 'net: Сіть 1 повна / Час витягати']);
    const en = { ...uk, settings: { ...uk.settings, lang: 'en' as const } };
    expect(textsOf(en)).toEqual([
      'raid: A squad is back / Its chest waits at the Sich',
      'net: Net 1 is full / Time to haul it in',
    ]);
  });
});

describe('«Щоденна нагорода чекає» (M8-16): defined, off until M6', () => {
  /** Game day 2: the calendar open, today's step waiting. */
  const open = advance(createInitialState({ seed: 1, now: T0 }), T0 + DAY).state;

  it('the game planner (ALERTS) schedules no daily alert, though the calendar waits', async () => {
    expect(calendarClaimable(open)).toBe(true);
    expect(ALERTS.map((s) => s.id)).toEqual(['raid', 'net']);
    const service = mockNotifications();
    const n = startNotifications(createStore(open), service, ALERTS, () => T0 + DAY);
    await flush();
    expect(service.planned().filter((p) => p.id.startsWith('daily.'))).toEqual([]);
    n.stop();
  });

  it('switched on (M6 adds it to the list), it plans daily.0 at the calendar timer, in uk and en', async () => {
    const at = calendarAlerts(open)[0]?.at;
    expect(DAILY_ALERT.alerts(open)).toEqual([
      { at, title: 'Щоденна нагорода чекає', body: 'Писанки дня — у «Календарі»' },
    ]);
    const en = { ...open, settings: { ...open.settings, lang: 'en' as const } };
    expect(DAILY_ALERT.alerts(en)[0]).toMatchObject({ title: 'Your daily reward is waiting' });
    const service = mockNotifications();
    const n = startNotifications(createStore(open), service, [...ALERTS, DAILY_ALERT], () => T0 + DAY);
    await flush();
    expect(service.planned().map((p) => [p.id, p.at])).toEqual([['daily.0', at]]);
    n.stop();
  });
});
