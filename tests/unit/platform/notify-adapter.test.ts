// The native notification adapter (ADR 027, M6-12) over a fake `@capacitor/local-notifications` that behaves as its 8.3.1
// Android sources do: `schedule` without a permission opens the system prompt, a past `at` fires at once. The int ids are
// for good, everything is inexact, and what was shown today survives a restart of the app.
import { describe, expect, it } from 'vitest';
import {
  INT_IDS,
  NOTIFY_LOG_KEY,
  notifyAdapter,
  type LocalNotificationsLike,
} from '../../../src/platform/notifyAdapter.ts';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import { startNotifications, type AlertSource } from '../../../src/platform/notifications.ts';
import { ALERTS } from '../../../src/ui/alerts.ts';

const NOW = Date.UTC(2026, 5, 11, 12);
const MIN = 60_000;
type Sent = Parameters<LocalNotificationsLike['schedule']>[0]['notifications'][number];

/** An alert an earlier session left with the system. */
const sent = (id: number): Sent => ({
  id,
  title: '',
  body: '',
  channelId: 'village',
  isExactNotification: false,
  schedule: { at: new Date(NOW + MIN), allowWhileIdle: true },
});

function phone({ display = 'granted', answer = 'granted', stored = null as string | null, refuses = false } = {}) {
  const p = {
    now: NOW,
    prompts: 0,
    pending: new Map<number, Sent>(),
    cleared: [] as number[],
    channels: new Map<string, string>(),
    name: 'Хутір',
    stored,
  };
  const ask = (): void => {
    p.prompts++;
    display = answer;
  };
  const plugin: LocalNotificationsLike = {
    schedule: ({ notifications }) => {
      if (refuses) return Promise.reject(new Error('refused'));
      if (display !== 'granted') ask();
      for (const n of notifications) p.pending.set(n.id, n);
      return Promise.resolve();
    },
    cancel: ({ notifications }) => {
      for (const { id } of notifications) p.pending.delete(id);
      return Promise.resolve();
    },
    removeDeliveredNotificationsById: ({ ids }) => {
      p.cleared.push(...ids);
      return Promise.resolve();
    },
    createChannel: ({ id, name }) => {
      p.channels.set(id, name);
      return Promise.resolve();
    },
    checkPermissions: () => Promise.resolve({ display }),
    requestPermissions: () => {
      ask();
      return Promise.resolve({ display });
    },
  };
  /** The service of a fresh app start on this phone. */
  const start = () =>
    notifyAdapter(plugin, {
      now: () => p.now,
      channelName: () => p.name,
      storage: () => ({
        getItem: (k) => (k === NOTIFY_LOG_KEY ? p.stored : null),
        setItem: (_, v) => {
          p.stored = v;
        },
      }),
    });
  return Object.assign(p, { start });
}

describe('int ids', () => {
  it('as shipped: a number is never changed or reused, only added', () => {
    expect(INT_IDS).toMatchObject({
      'raid.0': 1,
      'raid.1': 2,
      'raid.2': 3,
      'net.0': 4,
      'net.1': 5,
      'calendar.0': 6,
      'storage.0': 7,
    });
    expect(new Set(Object.values(INT_IDS)).size).toBe(Object.keys(INT_IDS).length);
  });

  it('every id the game can plan has its number', () => {
    const ids = ALERTS.flatMap(({ id, max }) => Array.from({ length: max }, (_, n) => `${id}.${String(n)}`));
    expect(ids.filter((id) => INT_IDS[id] === undefined)).toEqual([]);
  });

  it('an unknown id is refused, not guessed', async () => {
    await expect(
      phone()
        .start()
        .schedule('raid.99', NOW + MIN, '', ''),
    ).rejects.toThrow('raid.99');
  });
});

describe('scheduling', () => {
  it('inexact, through Doze, in the game’s own channel; a new language renames the channel', async () => {
    const p = phone();
    const s = p.start();
    await s.schedule('net.1', NOW + MIN, 'Сіть повна', 'Час витягати');
    expect(p.pending.get(5)).toEqual({
      id: 5,
      title: 'Сіть повна',
      body: 'Час витягати',
      channelId: 'village',
      isExactNotification: false,
      schedule: { at: new Date(NOW + MIN), allowWhileIdle: true },
    });
    expect([...p.channels]).toEqual([['village', 'Хутір']]);
    p.name = 'Village';
    await s.schedule('net.1', NOW + MIN, 'Net 2 is full', '');
    expect([...p.channels]).toEqual([['village', 'Village']]);
    expect(p.pending.size).toBe(1);
  });

  it('the channel and the alert are sent before `schedule` returns, in that order', () => {
    const p = phone();
    void p.start().schedule('raid.0', NOW + MIN, '', '');
    expect([...p.channels.keys()]).toEqual(['village']);
    expect(p.pending.size).toBe(1);
  });

  it('a refused alert is reported and never counts as shown', async () => {
    const p = phone({ refuses: true });
    const s = p.start();
    await expect(s.schedule('raid.0', NOW + MIN, '', '')).rejects.toThrow('refused');
    p.now = NOW + 2 * MIN;
    expect(s.shown()).toEqual([]);
  });

  it('a time already gone is not sent (the plugin would show it at once)', async () => {
    const p = phone();
    await p.start().schedule('raid.0', NOW, '', '');
    expect(p.pending.size).toBe(0);
  });

  it('cancel takes the plan and clears a shown one from the shade', async () => {
    const p = phone();
    const s = p.start();
    await s.schedule('raid.0', NOW + MIN, '', '');
    await s.cancel('raid.0');
    expect(p.pending.size).toBe(0);
    expect(p.cleared).toEqual([1]);
  });
});

describe('with the planner', () => {
  const settle = () => new Promise((r) => setTimeout(r, 0));
  const soon: AlertSource = {
    id: 'raid',
    max: 3,
    alerts: () => [
      { at: NOW + MIN, title: '', body: '' },
      { at: NOW + 60 * MIN, title: '', body: '' },
    ],
  };
  const planner = (p: ReturnType<typeof phone>, service = p.start()) =>
    startNotifications(createStore(createInitialState({ seed: 1, now: NOW })), service, [soon], {
      now: () => p.now,
      prefs: { get: () => ({ notify: 'on' }), subscribe: () => () => undefined },
      offsetAt: () => 0,
    });

  it('coming back: what is ahead was cancelled, not shown; what is past keeps its place in the day', async () => {
    const p = phone();
    const service = p.start();
    const plans = planner(p, service);
    plans.back();
    await settle();
    plans.leave();
    await settle();
    expect([...p.pending.keys()]).toEqual([1, 2]);
    p.now = NOW + 2 * MIN;
    plans.back();
    await settle();
    expect(p.pending.size).toBe(0);
    p.now = NOW + 90 * MIN;
    expect(service.shown()).toEqual([NOW + MIN]);
  });

  it('the permission taken away: every id is cancelled, a retired one too, and the log ahead is gone', async () => {
    const p = phone({ display: 'prompt', stored: JSON.stringify([['net.1', NOW + MIN]]) });
    p.pending.set(5, sent(5));
    const service = p.start();
    const plans = planner(p, service);
    plans.leave();
    await settle();
    expect(p.pending.size).toBe(0);
    expect(p.prompts).toBe(0);
    expect(p.stored).toBe('[]');
  });
});

describe('permission', () => {
  it.each([
    ['granted', 'granted'],
    ['denied', 'denied'],
    ['prompt', 'prompt'],
    ['prompt-with-rationale', 'prompt'],
  ])('the plugin’s «%s» reads «%s»', async (display, expected) => {
    expect(await phone({ display }).start().permission()).toBe(expected);
  });

  it('a request gives the player’s answer; a dismissed prompt is a refusal', async () => {
    expect(await phone({ display: 'prompt' }).start().requestPermission()).toBe('granted');
    expect(await phone({ display: 'prompt', answer: 'prompt' }).start().requestPermission()).toBe('denied');
  });
});

describe('what was shown (the day’s limit counts it)', () => {
  it('a plan whose time came counts, also after a restart, a cancel and a new plan of the same id', async () => {
    const p = phone();
    const s = p.start();
    await s.schedule('raid.0', NOW + MIN, '', '');
    expect(s.shown()).toEqual([]);
    p.now = NOW + 2 * MIN;
    const again = p.start();
    expect(again.shown()).toEqual([NOW + MIN]);
    await again.cancel('raid.0');
    await again.schedule('raid.0', NOW + 10 * MIN, '', '');
    expect(again.shown()).toEqual([NOW + MIN]);
  });

  it('a plan cancelled or moved before its time does not count', async () => {
    const p = phone();
    const s = p.start();
    await s.schedule('raid.0', NOW + MIN, '', '');
    await s.schedule('net.0', NOW + MIN, '', '');
    await s.schedule('raid.0', NOW + 3 * MIN, '', '');
    await s.cancel('net.0');
    p.now = NOW + 5 * MIN;
    expect(s.shown()).toEqual([NOW + 3 * MIN]);
  });

  it('old entries go; a damaged record is an empty one', async () => {
    const old = NOW - 3 * 24 * 60 * MIN;
    const p = phone({ stored: JSON.stringify([['raid.0', old]]) });
    await p.start().cancel('net.0');
    expect(p.stored).toBe('[]');
    for (const stored of ['{oops', '{}', '[1,["raid.0"],["raid.0","x"],[2,3]]', 'null'])
      expect(phone({ stored }).start().shown()).toEqual([]);
  });
});
