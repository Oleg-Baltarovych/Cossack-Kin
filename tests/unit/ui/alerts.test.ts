// The notification sources of the game (ui/alerts.ts, M5-18, M6-12): raids, nets, the calendar and the storehouse, each
// alert in the player's language, and the plan the game makes of them.
import { describe, expect, it } from 'vitest';
import { OFFLINE } from '../../../src/content/economy.ts';
import { NOTIFY } from '../../../src/content/meta-time.ts';
import { advance } from '../../../src/core/advance.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import { calendarAlerts } from '../../../src/core/systems/daily.ts';
import { applyNets } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import { planAlerts } from '../../../src/platform/notifications.ts';
import { ALERTS } from '../../../src/ui/alerts.ts';
import { moved } from '../core/prestige-states.ts';

const T0 = 1_763_400_000_000;
const DAY = 86_400_000;
const HOUR = 3_600_000;
const inEnglish = (s: GameState): GameState => ({ ...s, settings: { ...s.settings, lang: 'en' } });

const textsOf = (state: GameState) =>
  ALERTS.flatMap((s) => s.alerts(state).map((a) => `${s.id}: ${a.title} / ${a.body}`));

describe('ALERTS', () => {
  it('one source for each kind of SPEC §3.9, each with its own id', () => {
    expect(ALERTS.map((s) => s.id).sort()).toEqual([...NOTIFY.priority].sort());
  });

  it('a squad on the road, a net in the water, tomorrow’s reward and the storehouse, in uk and en', () => {
    const s = moved(7);
    const uk = applyNets(s, { type: 'setNets', slot: 0, tone: 'h1' }, s.time.lastSeen).state;
    expect(textsOf(uk)).toEqual([
      'raid: Загін повернувся / Скриня чекає на Січі',
      'net: Сіть 1 повна / Час витягати',
      'calendar: Щоденна нагорода чекає / Писанки дня — у «Календарі»',
      'storage: Комора майже повна / Час забрати зароблене',
    ]);
    expect(textsOf(inEnglish(uk))).toEqual([
      'raid: A squad is back / Its chest waits at the Sich',
      'net: Net 1 is full / Time to haul it in',
      "calendar: Your daily reward is waiting / Today's pysanky are in the Calendar",
      'storage: The storehouse is almost full / Time to collect what you earned',
    ]);
  });
});

describe('«Комора майже повна» (M6-12)', () => {
  const alertAt = (s: GameState) => ALERTS.find((a) => a.id === 'storage')?.alerts(s)[0]?.at;

  it('comes at its share of the offline limit after the player left', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    expect(alertAt(s)).toBe(T0 + OFFLINE.capSec * NOTIFY.storeShare * 1000);
    expect(alertAt(advance(s, T0 + HOUR).state)).toBe(T0 + HOUR + OFFLINE.capSec * NOTIFY.storeShare * 1000);
  });

  it('counts the player’s own limit: a longer one comes later', () => {
    const s = createInitialState({ seed: 1, now: T0 });
    const longer: GameState = { ...s, shop: { ...s.shop, owned: ['offlineHour.1', 'offlineHour.2'] } };
    expect(alertAt(longer)).toBe(T0 + (OFFLINE.capSec + 2 * OFFLINE.shopRankSec) * NOTIFY.storeShare * 1000);
  });
});

describe('the plan of a game left in the evening', () => {
  it('the calendar’s midnight comes at the end of the quiet hours, with the storehouse of the night', () => {
    // Game day 2: the calendar is open.
    const open = advance(createInitialState({ seed: 1, now: T0 }), T0 + DAY).state;
    const midnight = calendarAlerts(open)[0]?.at ?? Number.NaN;
    const evening = midnight - 2 * HOUR;
    const left = advance(open, evening).state;
    const morning = midnight + NOTIFY.quietEnd * HOUR;
    expect(planAlerts(ALERTS, left, evening, [], () => left.settings.tzOffsetMin).map((p) => [p.id, p.at])).toEqual([
      ['calendar.0', morning],
      ['storage.0', morning],
    ]);
  });
});
