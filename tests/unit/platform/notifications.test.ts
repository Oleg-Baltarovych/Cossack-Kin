// The notification planner (ADR 027; plan M3-16, M5-18, M6-12): alerts are for the player who is away. Leaving the page
// plans every source («timers → text»): `raidAlerts` → `raid.0…k-1`, `netAlerts` → `net.0…k-1`; coming back cancels
// all. The calls go out in the turn of the leaving; runs never overlap; one failed call stops no other; without the
// system's permission nothing is planned. The rules of the plan itself and the consent have their own file
// (notify-plan.test.ts): here the player agreed and it is midday.
import { describe, expect, it, vi } from 'vitest';
import { RAIDS } from '../../../src/content/raids.ts';
import { NETS } from '../../../src/content/villages/velykyi-luh.ts';
import { Big } from '../../../src/core/big.ts';
import { raidAlerts, type RaidAlert } from '../../../src/core/raid-selectors.ts';
import { createInitialState, type GameState } from '../../../src/core/state.ts';
import type { RaidSlot } from '../../../src/core/systems/raids.ts';
import { createStore, type GameStore } from '../../../src/core/store.ts';
import { netAlerts, type NetAlert } from '../../../src/core/systems/village-mechanics/nets.ts';
import { applyNets } from '../../../src/core/systems/village-mechanics/nets-actions.ts';
import {
  alertSource,
  mockNotifications,
  startNotifications,
  type NotificationPermission,
  type NotificationService,
} from '../../../src/platform/notifications.ts';
import { moved } from '../core/prestige-states.ts';
import { applyAds } from '../../../src/core/systems/ads.ts';

const NOW = 1_780_315_800_000;
const MIN = 60_000;
const IDLE: RaidSlot = { kind: 'idle' };

const running = (returnAt: number): RaidSlot => ({
  kind: 'running',
  raid: {
    region: 'porohy',
    tier: 'm30',
    startedAt: returnAt - 30 * MIN,
    returnAt,
    success: true,
    rumor: false,
    hurries: 0,
    loot: { ducats: Big.from(10), glory: Big.from(1), pysanky: 0, relic: null },
  },
});

const withSlots = (slots: readonly RaidSlot[], now = NOW): GameState => {
  const s = createInitialState({ seed: 1, now });
  return { ...s, army: { infantry: 5 }, raids: { ...s.raids, slots } };
};

type RaidAlertText = (alert: RaidAlert, state: GameState) => { title: string; body: string };
const text: RaidAlertText = (alert, state) => ({
  title: `${state.settings.lang} back`,
  body: `squads ${String(alert.count)}`,
});

const raids = (t: RaidAlertText) => alertSource('raid', RAIDS.maxSlots, raidAlerts, t);
const nets = alertSource('net', NETS.maxNets, netAlerts, (a: NetAlert) => ({
  title: `net ${String(a.slot)}`,
  body: '',
}));
type Host = Pick<GameStore, 'getState' | 'onEvents'>;
/** The player's consent, and a zone where `NOW` is midday. */
const AGREED = {
  prefs: { get: () => ({ notify: 'on' as const }), subscribe: () => () => undefined },
  offsetAt: () => 0,
};
/** The raids alone (the M3-16 cases), the page on screen. */
const startRaids = (store: Host, service: NotificationService, t: RaidAlertText, now: () => number) =>
  startNotifications(store, service, [raids(t)], { ...AGREED, now });

/** Lets the service's promise chain run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

/** The mock of a phone that said yes. */
const granted = () => ({ ...mockNotifications(), permission: () => Promise.resolve('granted' as const) });

/** A service that records its calls in order; `raid.0…2` may be scheduled. */
function recorder(): NotificationService & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    schedule: (id, at) => {
      calls.push(`schedule ${id} ${String(at)}`);
      return Promise.resolve();
    },
    cancel: (id) => {
      calls.push(`cancel ${id}`);
      return Promise.resolve();
    },
    ids: () => ['raid.0', 'raid.1', 'raid.2'],
    permission: () => Promise.resolve('granted'),
    requestPermission: () => Promise.resolve('granted'),
    shown: () => [],
  };
}

/** Boot on screen, then the player leaves; the plan is made. */
async function left(store: Host, service: NotificationService, now: () => number, t = text) {
  const plan = startRaids(store, service, t, now);
  plan.back();
  await settle();
  plan.leave();
  await settle();
  return plan;
}

const clock = (t = NOW) => {
  const c = { t, now: () => c.t };
  return c;
};

describe('the plan of the raids', () => {
  it('two raids back within 30 minutes of each other make one entry, at the later return', async () => {
    const service = granted();
    const store = createStore(withSlots([running(NOW + 40 * MIN), running(NOW + 60 * MIN), IDLE]));
    await left(store, service, clock().now);
    expect(service.planned()).toEqual([{ id: 'raid.0', at: NOW + 60 * MIN, title: 'uk back', body: 'squads 2' }]);
  });

  it('returns further apart make one entry each, ids raid.<n> in return order', async () => {
    const service = granted();
    await left(createStore(withSlots([running(NOW + 120 * MIN), running(NOW + 30 * MIN), IDLE])), service, clock().now);
    expect(service.planned().map((p) => [p.id, p.at])).toEqual([
      ['raid.0', NOW + 30 * MIN],
      ['raid.1', NOW + 120 * MIN],
    ]);
  });

  it('a squad back but not yet claimed (or due before now) is not planned', async () => {
    const c = clock(NOW + 10 * MIN);
    const back = createStore(withSlots([running(NOW + 5 * MIN), IDLE, IDLE]));
    back.tick(c.t); // returned, unclaimed
    expect(back.getState().raids.slots[0]?.kind).toBe('returned');
    const service = granted();
    await left(back, service, c.now);
    expect(service.planned()).toEqual([]);
    // The slot still says running, but its return is in the past.
    const stale = granted();
    await left(createStore(withSlots([running(NOW + 5 * MIN), IDLE, IDLE])), stale, c.now);
    expect(stale.planned()).toEqual([]);
  });

  it('is in the player’s language of the moment of leaving', async () => {
    const store = createStore(withSlots([running(NOW + 30 * MIN), IDLE, IDLE]));
    const service = granted();
    const plan = startRaids(store, service, text, clock().now);
    plan.back();
    await settle();
    store.dispatch({ type: 'setSettings', lang: 'en' }, NOW);
    plan.leave();
    await settle();
    expect(service.planned()[0]?.title).toBe('en back');
  });
});

describe('only for the player who is away', () => {
  it('on screen nothing is ever scheduled, and what an earlier session left is cancelled', async () => {
    const store = createStore(withSlots([running(NOW + 30 * MIN), IDLE, IDLE]));
    const service = recorder();
    startRaids(store, service, text, clock().now).back();
    await settle();
    expect(service.calls).toEqual(['cancel raid.0', 'cancel raid.1', 'cancel raid.2']);
    service.calls.length = 0;
    store.replace(withSlots([running(NOW + 5 * MIN), IDLE, IDLE]));
    await settle();
    expect(service.calls).toEqual([]);
  });

  it('leaving sends its calls before it returns (the app may be gone after it); coming back cancels all', async () => {
    const store = createStore(withSlots([running(NOW + 30 * MIN), IDLE, IDLE]));
    const service = recorder();
    const plan = startRaids(store, service, text, clock().now);
    plan.back();
    await settle();
    service.calls.length = 0;
    plan.leave();
    expect(service.calls).toEqual([`schedule raid.0 ${String(NOW + 30 * MIN)}`, 'cancel raid.1', 'cancel raid.2']);
    await settle();
    service.calls.length = 0;
    plan.back();
    expect(service.calls).toEqual(['cancel raid.0', 'cancel raid.1', 'cancel raid.2']);
  });

  it('a page left before it knew the permission asks, then plans', async () => {
    const service = granted();
    startRaids(createStore(withSlots([running(NOW + 30 * MIN), IDLE, IDLE])), service, text, clock().now).leave();
    await settle();
    expect(service.planned()).toHaveLength(1);
  });

  it('«Швидше» granted over the hidden page (the ad’s own screen) moves the alert to the new return', async () => {
    const store = createStore(withSlots([running(NOW + 60 * MIN), IDLE, IDLE]));
    const service = granted();
    const c = clock();
    await left(store, service, c.now);
    const events = store.run(
      (st, at) =>
        applyAds(st, { type: 'adReward', placement: 'raidHurry', ref: 0, proof: 'rewarded' }, at, { noAds: false }),
      c.t,
    );
    const hurried = events.find((e) => e.type === 'RaidHurried');
    expect(hurried?.type === 'RaidHurried' && hurried.returnAt).toBeLessThan(NOW + 60 * MIN);
    await settle();
    expect(service.planned().map((p) => p.at)).toEqual([hurried?.type === 'RaidHurried' ? hurried.returnAt : -1]);
  });
});

describe('the system’s permission', () => {
  it.each(['prompt', 'denied'] as const)('«%s»: nothing is scheduled, every id is cancelled', async (permission) => {
    const service = { ...recorder(), permission: () => Promise.resolve(permission) };
    await left(createStore(withSlots([running(NOW + 30 * MIN), IDLE, IDLE])), service, clock().now);
    expect(service.calls.filter((x) => x.startsWith('schedule'))).toEqual([]);
    expect(new Set(service.calls)).toEqual(new Set(['cancel raid.0', 'cancel raid.1', 'cancel raid.2']));
  });

  it('is read again on every return: taken away, then given back', async () => {
    let permission: NotificationPermission = 'granted';
    const service = { ...mockNotifications(), permission: () => Promise.resolve(permission) };
    const plan = await left(createStore(withSlots([running(NOW + 30 * MIN), IDLE, IDLE])), service, clock().now);
    expect(service.planned()).toHaveLength(1);
    for (const [next, count] of [
      ['prompt', 0],
      ['granted', 1],
    ] as const) {
      permission = next;
      plan.back();
      await settle();
      plan.leave();
      await settle();
      expect(service.planned()).toHaveLength(count);
    }
  });

  it('no answer: nothing is scheduled now, and the next leaving asks again', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let answers = 0;
    const service = {
      ...mockNotifications(),
      permission: () => (answers++ < 2 ? Promise.reject(new Error('bridge')) : Promise.resolve('granted' as const)),
    };
    const plan = await left(createStore(withSlots([running(NOW + 30 * MIN), IDLE, IDLE])), service, clock().now);
    expect(service.planned()).toEqual([]);
    expect(warn).toHaveBeenCalled();
    plan.leave();
    await settle();
    expect(service.planned()).toHaveLength(1);
    warn.mockRestore();
  });
});

describe('failures and calls in flight', () => {
  it('one refused schedule skips neither the other alerts nor the cancels', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const base = recorder();
    const service: typeof base = {
      ...base,
      schedule: (id, at, title, body) =>
        id === 'raid.0' ? Promise.reject(new Error('plugin')) : base.schedule(id, at, title, body),
    };
    const store = createStore(withSlots([running(NOW + 30 * MIN), running(NOW + 120 * MIN), IDLE]));
    const plan = startRaids(store, service, text, clock().now);
    plan.back();
    await settle();
    service.calls.length = 0;
    plan.leave();
    await settle();
    expect(service.calls).toEqual([`schedule raid.1 ${String(NOW + 120 * MIN)}`, 'cancel raid.2']);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('a return while the plan is still being sent waits for it, then cancels it', async () => {
    const mock = granted();
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const service = {
      ...mock,
      schedule: async (...a: Parameters<typeof mock.schedule>) => {
        // The first call fails at once: the slow one must still hold the next run.
        if (a[0] === 'raid.0') throw new Error('plugin');
        await gate;
        await mock.schedule(...a);
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = createStore(withSlots([running(NOW + 30 * MIN), running(NOW + 120 * MIN), IDLE]));
    const plan = await left(store, service, clock().now);
    plan.back();
    await settle();
    release();
    await settle();
    expect(mock.planned()).toEqual([]);
    warn.mockRestore();
  });

  it('a throwing text never breaks the store’s event delivery', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = createStore(withSlots([running(NOW + 5 * MIN), IDLE, IDLE]));
    await left(store, granted(), clock().now, () => {
      throw new Error('boom');
    });
    const seen: string[] = [];
    store.onEvents((events) => seen.push(...events.map((e) => e.type)));
    expect(() => {
      store.replace(withSlots([running(NOW + 6 * MIN), IDLE, IDLE]));
    }).not.toThrow();
    expect(seen).toEqual(['StateReplaced']);
    await settle();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('the mock', () => {
  it.each([
    ['off', 'prompt', 'denied'],
    ['ask', 'prompt', 'granted'],
    ['denied', 'denied', 'denied'],
  ] as const)('the mock «%s»: permission «%s», a request «%s», then it stays', async (mode, before, after) => {
    const service = mockNotifications(mode);
    expect(await service.permission()).toBe(before);
    expect(await service.requestPermission()).toBe(after);
    expect(await service.permission()).toBe(after);
  });
});

describe('net alerts (M5-18): the same planner, another source', () => {
  it('a set net gets one alert at its end, beside the raids', async () => {
    const s = moved(7);
    const r = applyNets(s, { type: 'setNets', slot: 0, tone: 'h1' }, s.time.lastSeen);
    const at = netAlerts(r.state)[0]?.at;
    if (at === undefined) throw new Error('test setup: the net was not set');
    const service = granted();
    const c = clock(s.time.lastSeen);
    const plan = startNotifications(createStore(r.state), service, [raids(text), nets], { ...AGREED, now: c.now });
    plan.leave();
    await settle();
    // The carried squad on the road keeps its own alert beside the net's.
    expect(service.planned().find((p) => p.id === 'raid.0')?.at).toBe(raidAlerts(r.state)[0]?.at);
    expect(service.planned().filter((p) => p.id.startsWith('net.'))).toEqual([
      { id: 'net.0', at, title: 'net 0', body: '' },
    ]);
  });
});
