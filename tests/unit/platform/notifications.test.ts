// The notification hook (plan M3 §0.1 П6, M3-16; M5-18): after a raid starts, a claim, a net set or hauled, a move, a
// replaced state, a resume or a language change the platform replans every source («timers → text»): `raidAlerts` →
// `raid.0…k-1`, `netAlerts` → `net.0…k-1` (the same id replaces), then it cancels the rest, so there is never a moment
// without the alert. Only future moments are planned. The mock service only remembers the plan; the quiet hours, the
// daily limit and the consent have their own file (notify-plan.test.ts): here the player agreed and it is midday.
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
  type NotificationService,
} from '../../../src/platform/notifications.ts';
import { moved } from '../core/prestige-states.ts';
import { applyRaids } from '../../../src/core/systems/raids-actions.ts';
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
type Host = Pick<GameStore, 'getState' | 'onEvents' | 'subscribe'>;
/** The player's consent, and a zone where `NOW` is midday. */
const AGREED = {
  prefs: { get: () => ({ notify: 'on' as const }), subscribe: () => () => undefined },
  offsetAt: () => 0,
};
/** The raids alone (the M3-16 cases). */
const startRaids = (store: Host, service: NotificationService, t: RaidAlertText, now: () => number) =>
  startNotifications(store, service, [raids(t)], { ...AGREED, now });

/** Lets the service's promise chain run. */
const settle = () => new Promise((r) => setTimeout(r, 0));

/** A service that records its calls in order. */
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
    permission: () => Promise.resolve('prompt'),
    requestPermission: () => Promise.resolve('denied'),
    shown: () => [],
  };
}

const clock = (t = NOW) => {
  const c = { t, now: () => c.t };
  return c;
};

describe('raid notifications (M3-16)', () => {
  it('two raids back within 30 minutes of each other make one entry, at the later return', async () => {
    const store = createStore(withSlots([IDLE, IDLE, IDLE]));
    const service = mockNotifications();
    startRaids(store, service, text, clock().now);
    store.replace(withSlots([running(NOW + 40 * MIN), running(NOW + 60 * MIN), IDLE]));
    await settle();
    expect(service.planned()).toEqual([{ id: 'raid.0', at: NOW + 60 * MIN, title: 'uk back', body: 'squads 2' }]);
  });

  it('returns further apart make one entry each, ids raid.<n> in return order', async () => {
    const store = createStore(withSlots([IDLE, IDLE, IDLE]));
    const service = mockNotifications();
    startRaids(store, service, text, clock().now);
    store.replace(withSlots([running(NOW + 120 * MIN), running(NOW + 30 * MIN), IDLE]));
    await settle();
    expect(service.planned().map((p) => [p.id, p.at])).toEqual([
      ['raid.0', NOW + 30 * MIN],
      ['raid.1', NOW + 120 * MIN],
    ]);
  });

  it('schedules first (the same id replaces), then cancels only the ids left over — never a gap', async () => {
    const store = createStore(withSlots([running(NOW + 30 * MIN), running(NOW + 120 * MIN), IDLE]));
    const service = recorder();
    startRaids(store, service, text, clock().now);
    await settle();
    service.calls.length = 0;
    store.replace(withSlots([running(NOW + 45 * MIN), IDLE, IDLE]));
    await settle();
    expect(service.calls).toEqual([`schedule raid.0 ${String(NOW + 45 * MIN)}`, 'cancel raid.1', 'cancel raid.2']);
  });

  it('a squad back but not yet claimed (or due before now) is not planned', async () => {
    const c = clock(NOW + 10 * MIN);
    const back = (() => {
      const s = withSlots([running(NOW + 5 * MIN), IDLE, IDLE]);
      return createStore(s);
    })();
    back.tick(c.t); // returned, unclaimed
    expect(back.getState().raids.slots[0]?.kind).toBe('returned');
    const service = mockNotifications();
    startRaids(back, service, text, c.now);
    await settle();
    expect(service.planned()).toEqual([]);
    // A loaded save before its first tick: the slot still says running, but its return is in the past.
    const stale = mockNotifications();
    startRaids(createStore(withSlots([running(NOW + 5 * MIN), IDLE, IDLE])), stale, text, c.now);
    await settle();
    expect(stale.planned()).toEqual([]);
  });

  it('plans the loaded state at start; a return alone changes nothing; a claim leaves nothing planned', async () => {
    const store = createStore(withSlots([running(NOW + 5 * MIN), IDLE, IDLE]));
    const service = mockNotifications();
    const c = clock();
    startRaids(store, service, text, c.now);
    await settle();
    expect(service.planned()).toHaveLength(1);
    c.t = NOW + 5 * MIN;
    store.tick(c.t);
    await settle();
    expect(service.planned()).toHaveLength(1);
    expect(store.run((st, at) => applyRaids(st, { type: 'claimRaid', slot: 0 }, at), c.t).map((e) => e.type)).toContain(
      'RaidClaimed',
    );
    await settle();
    expect(service.planned()).toEqual([]);
  });

  it('«Швидше» (M8-06) plans the raid again at its new return', async () => {
    const store = createStore(withSlots([running(NOW + 60 * MIN), IDLE, IDLE]));
    const service = mockNotifications();
    const c = clock();
    startRaids(store, service, text, c.now);
    await settle();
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

  it('replan() (the lifecycle resume) drops what is due by then', async () => {
    const store = createStore(withSlots([running(NOW + 5 * MIN), running(NOW + 90 * MIN), IDLE]));
    const service = mockNotifications();
    const c = clock();
    const plan = startRaids(store, service, text, c.now);
    await settle();
    expect(service.planned()).toHaveLength(2);
    c.t = NOW + 10 * MIN;
    plan.replan();
    await settle();
    expect(service.planned().map((p) => [p.id, p.at])).toEqual([['raid.0', NOW + 90 * MIN]]);
  });

  it('a language change replans in the new language; other settings do not', async () => {
    const store = createStore(withSlots([running(NOW + 30 * MIN), IDLE, IDLE]));
    const service = recorder();
    startRaids(store, service, text, clock().now);
    await settle();
    service.calls.length = 0;
    store.dispatch({ type: 'setSettings', numberFormat: store.getState().settings.numberFormat }, NOW);
    store.tick(NOW + 1000);
    await settle();
    expect(service.calls).toEqual([]);
    const mock = mockNotifications();
    startRaids(store, mock, text, clock().now);
    store.dispatch({ type: 'setSettings', lang: 'en' }, NOW + 1000);
    await settle();
    expect(mock.planned()[0]?.title).toBe('en back');
  });

  it('a clock set back keeps returnAt: the alert stays at the same moment', async () => {
    const store = createStore(withSlots([running(NOW + 60 * MIN), IDLE, IDLE]));
    const service = mockNotifications();
    const c = clock();
    const plan = startRaids(store, service, text, c.now);
    await settle();
    c.t = NOW - 3 * 3600_000;
    store.resume(c.t);
    plan.replan();
    await settle();
    expect(service.planned().map((p) => p.at)).toEqual([NOW + 60 * MIN]);
  });

  it('a throwing text or service never breaks the store’s event delivery', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const store = createStore(withSlots([IDLE, IDLE, IDLE]));
    const boom: RaidAlertText = () => {
      throw new Error('boom');
    };
    startRaids(store, mockNotifications(), boom, clock().now);
    const seen: string[] = [];
    store.onEvents((events) => seen.push(...events.map((e) => e.type)));
    expect(() => {
      store.replace(withSlots([running(NOW + 5 * MIN), IDLE, IDLE]));
    }).not.toThrow();
    expect(seen).toEqual(['StateReplaced']);
    const failing = { ...recorder(), schedule: () => Promise.reject(new Error('plugin')) };
    startRaids(store, failing, text, clock().now);
    await settle();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('after stop nothing is replanned', async () => {
    const store = createStore(withSlots([IDLE, IDLE, IDLE]));
    const service = mockNotifications();
    const plan = startRaids(store, service, text, clock().now);
    store.replace(withSlots([running(NOW + 5 * MIN), IDLE, IDLE]));
    await settle();
    expect(service.planned()).toHaveLength(1);
    plan.stop();
    store.replace(withSlots([IDLE, IDLE, IDLE]));
    store.dispatch({ type: 'setSettings', lang: 'en' }, NOW);
    await settle();
    expect(service.planned()).toHaveLength(1);
  });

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

describe('net notifications (M5-18): the same planner, another source', () => {
  /** Land 2 just entered, with its first net set on the 1-h тоня. */
  function withNet() {
    const s = moved(7);
    const r = applyNets(s, { type: 'setNets', slot: 0, tone: 'h1' }, s.time.lastSeen);
    const slot = netAlerts(r.state)[0];
    if (!slot) throw new Error('test setup: the net was not set');
    return { state: r.state, at: slot.at, now: s.time.lastSeen };
  }

  it('a set net gets one alert at its end, beside the raids; hauling it cancels it', async () => {
    const { state, at, now } = withNet();
    const store = createStore(state);
    const service = recorder();
    const c = clock(now);
    startNotifications(store, service, [raids(text), nets], { ...AGREED, now: c.now });
    await settle();
    // The carried squad on the road keeps its own alert beside the net's.
    expect(service.calls.filter((x) => x.includes(' raid.'))).toEqual([
      `schedule raid.0 ${String(raidAlerts(state)[0]?.at)}`,
      'cancel raid.1',
      'cancel raid.2',
    ]);
    expect(service.calls.filter((x) => x.includes(' net.'))).toEqual([`schedule net.0 ${String(at)}`, 'cancel net.1']);
    // Full: no second alert for the same net (the plan drops what is due), and the haul replans.
    c.t = at;
    store.tick(at);
    service.calls.length = 0;
    expect(store.run((s, n) => applyNets(s, { type: 'haulNets', slot: 0 }, n), at).map((e) => e.type)).toContain(
      'NetsHauled',
    );
    await settle();
    expect(service.calls.filter((x) => x.startsWith('schedule'))).toEqual([]);
    expect(service.calls).toContain('cancel net.0');
  });

  it('setting a net replans (NetsSet) with the text of its source', async () => {
    const s = moved(7);
    const store = createStore(s);
    const service = mockNotifications();
    startNotifications(store, service, [raids(text), nets], {
      ...AGREED,
      now: clock(s.time.lastSeen).now,
    });
    await settle();
    const netPlan = () => service.planned().filter((p) => p.id.startsWith('net.'));
    expect(netPlan()).toEqual([]);
    store.run((x, n) => applyNets(x, { type: 'setNets', slot: 0, tone: 'h2' }, n), s.time.lastSeen);
    await settle();
    expect(netPlan()).toEqual([{ id: 'net.0', at: netAlerts(store.getState())[0]?.at, title: 'net 0', body: '' }]);
  });
});
