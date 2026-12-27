// The rules of SPEC §3.9 on the notification plan (ADR 027, M6-12): quiet hours move an alert to the morning, at most
// `NOTIFY.perDay` a local day over every source after that move (the ones already shown today count), nothing without
// the player's consent. Times are built from a local clock of a chosen zone, so the tests hold on any machine.
import { describe, expect, it } from 'vitest';
import { NOTIFY, type NotifySource } from '../../../src/content/meta-time.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import {
  mockNotifications,
  planAlerts,
  startNotifications,
  type AlertSource,
  type NotificationService,
} from '../../../src/platform/notifications.ts';

const MIN = 60_000;
/** Kyiv: UTC+2, UTC+3 from 2026-03-29 03:00 to 2026-10-25 04:00 (both changes at 01:00 UTC). */
const SPRING = Date.UTC(2026, 2, 29, 1);
const AUTUMN = Date.UTC(2026, 9, 25, 1);
const kyiv = (ms: number): number => (ms >= SPRING && ms < AUTUMN ? 180 : 120);

/** «2026-06-10 23:30» on a wall clock `offsetMin` ahead of UTC → ms. */
const at = (text: string, offsetMin: number): number => Date.parse(`${text.replace(' ', 'T')}:00Z`) - offsetMin * MIN;
const summer = (text: string): number => at(text, 180);
/** ms → the wall clock of `offset`. */
const clock = (ms: number, offset: (ms: number) => number = kyiv): string =>
  new Date(ms + offset(ms) * MIN).toISOString().slice(0, 16).replace('T', ' ');

const STATE = createInitialState({ seed: 1, now: summer('2026-06-01 12:00') });

const source = (id: NotifySource, ...times: number[]): AlertSource => ({
  id,
  max: 3,
  alerts: () => times.map((t) => ({ at: t, title: id, body: '' })),
});

const plan = (
  sources: readonly AlertSource[],
  { now = summer('2026-06-10 12:00'), shown = [] as readonly number[], offset = kyiv } = {},
): (readonly [string, string])[] =>
  planAlerts(sources, STATE, now, shown, offset).map((p) => [p.id, clock(p.at, offset)] as const);

describe('quiet hours [22:00, 08:00) local → 08:00', () => {
  it.each([
    ['23:30 → the next morning', '2026-06-10 23:30', '2026-06-11 08:00'],
    ['22:00 is quiet already', '2026-06-10 22:00', '2026-06-11 08:00'],
    ['21:59 stays', '2026-06-10 21:59', '2026-06-10 21:59'],
    ['00:00 → the same morning', '2026-06-11 00:00', '2026-06-11 08:00'],
    ['03:00 → the same morning', '2026-06-11 03:00', '2026-06-11 08:00'],
    ['07:59 → the same morning', '2026-06-11 07:59', '2026-06-11 08:00'],
    ['08:00 stays', '2026-06-11 08:00', '2026-06-11 08:00'],
    ['the last night of a month', '2026-06-30 23:30', '2026-07-01 08:00'],
  ])('%s', (_, due, expected) => {
    expect(plan([source('raid', summer(due))])).toEqual([['raid.0', expected]]);
  });

  it('the last night of a year, in a zone behind UTC with half an hour in it', () => {
    const offset = () => -210;
    const now = at('2026-12-31 12:00', -210);
    expect(plan([source('raid', at('2026-12-31 23:30', -210))], { now, offset })).toEqual([
      ['raid.0', '2027-01-01 08:00'],
    ]);
  });

  it('a clock change in the night: 08:00 of the new time, in spring and in autumn', () => {
    const spring = at('2026-03-28 23:30', 120);
    expect(plan([source('raid', spring)], { now: spring - 60 * MIN })).toEqual([['raid.0', '2026-03-29 08:00']]);
    const autumn = at('2026-10-24 23:30', 180);
    expect(plan([source('raid', autumn)], { now: autumn - 60 * MIN })).toEqual([['raid.0', '2026-10-25 08:00']]);
  });

  it('an alert already due is dropped, not moved to the morning', () => {
    const now = summer('2026-06-11 03:30');
    expect(plan([source('raid', summer('2026-06-11 03:00'))], { now })).toEqual([]);
  });
});

describe(`at most ${String(NOTIFY.perDay)} a local day, all sources together`, () => {
  const noon = summer('2026-06-11 12:00');

  it('the priority raids > nets > calendar > storage decides, whatever the order of the sources or the times', () => {
    const all = [
      source('storage', noon - 180 * MIN),
      source('calendar', noon - 120 * MIN),
      source('net', noon - 60 * MIN),
      source('raid', noon),
    ];
    expect(plan(all).map(([id]) => id)).toEqual(['raid.0', 'net.0']);
    expect(plan(all.slice(0, 3)).map(([id]) => id)).toEqual(['net.0', 'calendar.0']);
    expect(plan(all.slice(0, 2)).map(([id]) => id)).toEqual(['calendar.0', 'storage.0']);
  });

  it('counts after the move: an evening alert moved to the morning takes a place of the next day', () => {
    const evening = summer('2026-06-10 23:00');
    const nights = [source('raid', evening), source('net', evening + 30 * MIN), source('calendar', noon)];
    expect(plan(nights)).toEqual([
      ['raid.0', '2026-06-11 08:00'],
      ['net.0', '2026-06-11 08:00'],
    ]);
    // Before the move they are an evening's; today still has both of its places.
    const today = summer('2026-06-10 18:00');
    expect(plan([source('raid', evening), source('net', evening), source('storage', today)]).map(([id]) => id)).toEqual(
      ['raid.0', 'net.0', 'storage.0'],
    );
  });

  it('each day has its own places; the ids of a source stay without a hole', () => {
    const raids = source('raid', noon, noon + 60 * MIN, noon + 1440 * MIN);
    const nets = source('net', noon + 120 * MIN, noon + 1500 * MIN);
    expect(plan([raids, nets])).toEqual([
      ['raid.0', '2026-06-11 12:00'],
      ['raid.1', '2026-06-11 13:00'],
      ['raid.2', '2026-06-12 12:00'],
      ['net.0', '2026-06-12 13:00'],
    ]);
  });

  it('the alerts already shown today take places too; yesterday’s do not', () => {
    const now = summer('2026-06-11 11:00');
    const shown = [summer('2026-06-11 08:00'), summer('2026-06-11 10:00')];
    const next = source('raid', noon, noon + 1440 * MIN);
    expect(plan([next], { now, shown })).toEqual([['raid.0', '2026-06-12 12:00']]);
    expect(plan([next], { now, shown: shown.slice(1) }).map(([id]) => id)).toEqual(['raid.0', 'raid.1']);
    expect(plan([next], { now, shown: shown.map((t) => t - 1440 * MIN) }).map(([id]) => id)).toEqual([
      'raid.0',
      'raid.1',
    ]);
  });
});

describe('the player’s consent (`ck.prefs` `notify`)', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const NOW = summer('2026-06-11 11:00');
  const raid = source('raid', NOW + 60 * MIN);

  function consent(first: 'unset' | 'on' | 'off') {
    let notify = first;
    const listeners = new Set<() => void>();
    return {
      get: () => ({ notify }),
      subscribe: (l: () => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
      set: (next: typeof notify) => {
        notify = next;
        for (const l of listeners) l();
      },
    };
  }

  const yes = () => ({ ...mockNotifications(), permission: () => Promise.resolve('granted' as const) });
  /** The page is on screen, then left. */
  async function away(service: NotificationService, prefs: ReturnType<typeof consent>, sources = [raid]) {
    const plans = startNotifications(createStore(STATE), service, sources, { now: () => NOW, prefs, offsetAt: kyiv });
    plans.back();
    await settle();
    plans.leave();
    await settle();
    return plans;
  }

  it.each(['unset', 'off'] as const)('%s: every id is cancelled, nothing is planned', async (notify) => {
    const mock = yes();
    const cancelled = new Set<string>();
    // `net.9`: an id only an earlier version of the game planned.
    const ids = ['raid.0', 'storage.0', 'net.9'];
    const spy = {
      ...mock,
      ids: () => ids,
      cancel: (id: string) => {
        cancelled.add(id);
        return mock.cancel(id);
      },
    };
    await mock.schedule('net.9', NOW + 5 * MIN, 'an old plan', '');
    await away(spy, consent(notify), [raid, source('storage', NOW + 90 * MIN)]);
    expect(mock.planned()).toEqual([]);
    expect([...cancelled]).toEqual(ids);
  });

  it('two alerts already shown today: nothing more today, tomorrow is free', async () => {
    const service = { ...yes(), shown: () => [NOW - 90 * MIN, NOW - 60 * MIN] };
    const tomorrow = summer('2026-06-12 11:00');
    await away(service, consent('on'), [raid, source('calendar', tomorrow)]);
    expect(service.planned().map((p) => p.at)).toEqual([tomorrow]);
  });

  it('an answer that comes over the hidden page counts: «on» plans, «off» cancels', async () => {
    const service = yes();
    const prefs = consent('unset');
    await away(service, prefs);
    prefs.set('on');
    await settle();
    expect(service.planned().map((p) => p.id)).toEqual(['raid.0']);
    prefs.set('off');
    await settle();
    expect(service.planned()).toEqual([]);
  });

  it('switched off while an alert is still being sent: nothing is left once it is through', async () => {
    const mock = yes();
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const service = {
      ...mock,
      schedule: async (...a: Parameters<typeof mock.schedule>) => {
        await gate;
        await mock.schedule(...a);
      },
    };
    const prefs = consent('on');
    await away(service, prefs);
    prefs.set('off');
    await settle();
    release();
    await settle();
    expect(mock.planned()).toEqual([]);
  });

  it('leaving again changes nothing (idempotent)', async () => {
    const service = yes();
    const plans = await away(service, consent('on'));
    const first = service.planned();
    plans.leave();
    plans.leave();
    await settle();
    expect(first).toHaveLength(1);
    expect(service.planned()).toEqual(first);
  });
});
