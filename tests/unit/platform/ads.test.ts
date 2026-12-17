// Rewarded ads on the platform side (plan M8-07, ADR 021, SPEC §4.3, Q13): the AdMob adapter on a fake plugin — UMP
// consent before the SDK starts and before the first load (the form at most once a session), never in the first
// session and never for a «Без реклами» owner; a reward only on the SDK's reward callback of THIS show
// (`REWARDED_AD_CANCELLED` → dismissed, any other failure → failed); no new load while a shown ad is on screen. The
// offer watcher, the release-safe id resolution, the scripted web mocks (`?ads=`) and the runtime pick of web vs
// native.
import { describe, expect, it, vi } from 'vitest';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import type { AdRights } from '../../../src/core/systems/ads.ts';
import {
  adMobAds,
  adUnitConfig,
  CLOSE_WAIT_MS,
  DISMISSED_EVENT,
  LOAD_RETRY_MS,
  OFFER_CHECK_MS,
  REWARD_EVENT,
  REWARD_GRACE_MS,
  TEST_REWARDED_ID,
  watchOffers,
  type AdMobLike,
  type AdMobOptions,
  type ConsentInfo,
} from '../../../src/platform/admob.ts';
import { appAds, deferredAds, isNative, mockAds, playRights, type AdsService } from '../../../src/platform/ads.ts';

const NOW = 1_780_315_800_000;

const CONSENT_OK: ConsentInfo = {
  status: 'OBTAINED',
  isConsentFormAvailable: true,
  canRequestAds: true,
  privacyOptionsRequirementStatus: 'NOT_REQUIRED',
};
const CONSENT_NO: ConsentInfo = { ...CONSENT_OK, status: 'REQUIRED', canRequestAds: false };

/**
 * `reward`: the reward event, then the show resolves (the ad stays on screen until `emit(DISMISSED_EVENT)`);
 * `rewardThenError`: the event, then a non-cancel rejection; `cancel`/`error`: rejections; `resolveNoReward`: resolves
 * with no event (a late `emit(REWARD_EVENT)` may follow).
 */
type ShowScript = 'reward' | 'rewardDismissed' | 'rewardThenError' | 'cancel' | 'error' | 'resolveNoReward';

/** A fake `@capacitor-community/admob`: records the calls in order, answers as scripted. */
function fakePlugin(
  opts: {
    consent?: ConsentInfo;
    afterForm?: ConsentInfo;
    load?: 'ok' | 'fail';
    show?: ShowScript;
    initFailsOnce?: boolean;
    /** This listener's first registration fails. */
    listenerFailsOnce?: string;
  } = {},
) {
  const calls: string[] = [];
  const listeners = new Map<string, (() => void)[]>();
  const emit = (event: string): void => {
    for (const fn of listeners.get(event) ?? []) fn();
  };
  let initFails = opts.initFailsOnce === true;
  let listenerFails = opts.listenerFailsOnce;
  let consentNow = opts.consent ?? CONSENT_OK;
  const plugin: AdMobLike = {
    requestConsentInfo: () => {
      calls.push('requestConsentInfo');
      return Promise.resolve(consentNow);
    },
    showConsentForm: () => {
      calls.push('showConsentForm');
      return Promise.resolve(opts.afterForm ?? CONSENT_OK);
    },
    showPrivacyOptionsForm: () => {
      calls.push('showPrivacyOptionsForm');
      return Promise.resolve();
    },
    initialize: () => {
      calls.push('initialize');
      if (initFails) {
        initFails = false;
        return Promise.reject(new Error('init'));
      }
      return Promise.resolve();
    },
    addListener: (event, fn) => {
      calls.push(`addListener:${event}`);
      if (event === listenerFails) {
        listenerFails = undefined;
        return Promise.reject(new Error('listener'));
      }
      listeners.set(event, [...(listeners.get(event) ?? []), fn]);
      return Promise.resolve({ remove: () => Promise.resolve() });
    },
    prepareRewardVideoAd: () => {
      calls.push('prepareRewardVideoAd');
      return opts.load === 'fail' ? Promise.reject(new Error('no fill')) : Promise.resolve({ adUnitId: 'x' });
    },
    showRewardVideoAd: () => {
      calls.push('showRewardVideoAd');
      switch (opts.show ?? 'reward') {
        case 'reward':
          emit(REWARD_EVENT);
          return Promise.resolve({ type: 'coins', amount: 1 });
        case 'rewardDismissed':
          emit(REWARD_EVENT);
          emit(DISMISSED_EVENT);
          return Promise.resolve({ type: 'coins', amount: 1 });
        case 'rewardThenError':
          emit(REWARD_EVENT);
          return Promise.reject(Object.assign(new Error('show'), { code: 'REWARDED_AD_SHOW_FAILED' }));
        case 'cancel':
          emit(DISMISSED_EVENT);
          return Promise.reject(Object.assign(new Error('dismissed'), { code: 'REWARDED_AD_CANCELLED' }));
        case 'error':
          return Promise.reject(Object.assign(new Error('internal'), { code: '0' }));
        case 'resolveNoReward':
          return Promise.resolve({ type: '', amount: 0 });
      }
    },
  };
  const setConsent = (info: ConsentInfo): void => {
    consentNow = info;
  };
  return { plugin, calls, emit, setConsent, count: (name: string) => calls.filter((c) => c === name).length };
}

/** Lets the adapter's promise chains run to the end. */
async function settle(): Promise<void> {
  for (let i = 0; i < 30; i += 1) await Promise.resolve();
}

/** A `wait` the test fires by duration. */
function timers() {
  const pending: { ms: number; go: () => void }[] = [];
  return {
    wait: (ms: number) =>
      new Promise<void>((go) => {
        pending.push({ ms, go });
      }),
    fire(ms: number) {
      for (const p of pending.filter((x) => x.ms === ms)) p.go();
    },
  };
}

function options(over: Partial<AdMobOptions> = {}): AdMobOptions {
  return {
    unitId: TEST_REWARDED_ID,
    testing: true,
    rights: () => ({ noAds: false }),
    consentAllowed: () => true,
    now: () => NOW,
    wait: timers().wait,
    ...over,
  };
}

async function loaded(fake: ReturnType<typeof fakePlugin>, over: Partial<AdMobOptions> = {}) {
  const ads = adMobAds(fake.plugin, options(over));
  ads.prepare();
  await settle();
  return ads;
}

const sdkCalls = (calls: readonly string[]): string[] => calls.filter((c) => !c.startsWith('addListener'));

describe('AdMobAds: consent before the SDK and the first load (ADR 021, Q13)', () => {
  it('asks UMP first, then starts the SDK, then loads the one rewarded unit', async () => {
    const fake = fakePlugin();
    const ads = await loaded(fake);
    expect(sdkCalls(fake.calls)).toEqual(['requestConsentInfo', 'initialize', 'prepareRewardVideoAd']);
    expect(ads.isReady('gift')).toBe(true);
    expect(ads.isReady('return')).toBe(true);
  });

  it('shows the consent form when UMP requires it, before the SDK starts', async () => {
    const fake = fakePlugin({ consent: CONSENT_NO });
    await loaded(fake);
    expect(sdkCalls(fake.calls)).toEqual([
      'requestConsentInfo',
      'showConsentForm',
      'initialize',
      'prepareRewardVideoAd',
    ]);
  });

  it('never starts the SDK nor loads while UMP says ads may not be requested', async () => {
    const fake = fakePlugin({ consent: CONSENT_NO, afterForm: CONSENT_NO });
    const ads = await loaded(fake);
    expect(fake.calls).not.toContain('initialize');
    expect(fake.calls).not.toContain('prepareRewardVideoAd');
    expect(ads.isReady('gift')).toBe(false);
    expect(await ads.showRewarded('gift')).toBe('failed');
  });

  it('the consent form at most once a session: a dismissed form is not shown again on a retry', async () => {
    let now = NOW;
    const fake = fakePlugin({ consent: CONSENT_NO, afterForm: CONSENT_NO });
    const ads = await loaded(fake, { now: () => now });
    now += LOAD_RETRY_MS;
    ads.prepare();
    await settle();
    expect(fake.count('requestConsentInfo')).toBe(2);
    expect(fake.count('showConsentForm')).toBe(1);
  });

  it('a «Без реклами» owner never meets the SDK nor the consent form', async () => {
    const fake = fakePlugin();
    const ads = await loaded(fake, { rights: () => ({ noAds: true }) });
    expect(fake.calls).toEqual([]);
    expect(ads.isReady('gift')).toBe(false);
    expect(ads.rights()).toEqual({ noAds: true });
  });

  it('nothing in the first session: no consent form, no SDK before the first return window', async () => {
    let allowed = false;
    const fake = fakePlugin();
    const ads = await loaded(fake, { consentAllowed: () => allowed });
    expect(fake.calls).toEqual([]);
    allowed = true;
    ads.prepare();
    await settle();
    expect(ads.isReady('gift')).toBe(true);
  });

  it('prepare twice while loading: one load', async () => {
    const fake = fakePlugin();
    const ads = adMobAds(fake.plugin, options());
    ads.prepare();
    ads.prepare();
    await settle();
    ads.prepare();
    await settle();
    expect(fake.count('prepareRewardVideoAd')).toBe(1);
  });

  it('a failed load leaves no «▶» and tries again only after the retry pause', async () => {
    let now = NOW;
    const fake = fakePlugin({ load: 'fail' });
    const ads = await loaded(fake, { now: () => now });
    expect(ads.isReady('gift')).toBe(false);
    ads.prepare();
    await settle();
    expect(fake.count('prepareRewardVideoAd')).toBe(1);
    now += LOAD_RETRY_MS;
    ads.prepare();
    await settle();
    expect(fake.count('prepareRewardVideoAd')).toBe(2);
    // The SDK is started once, whatever the loads do.
    expect(fake.count('initialize')).toBe(1);
  });

  it('the listeners are registered once, also across a failed initialize', async () => {
    let now = NOW;
    const fake = fakePlugin({ initFailsOnce: true });
    const ads = await loaded(fake, { now: () => now });
    expect(ads.isReady('gift')).toBe(false);
    now += LOAD_RETRY_MS;
    ads.prepare();
    await settle();
    expect(ads.isReady('gift')).toBe(true);
    expect(fake.count(`addListener:${REWARD_EVENT}`)).toBe(1);
    expect(fake.count(`addListener:${DISMISSED_EVENT}`)).toBe(1);
  });

  it('each listener is registered once: a failed one alone is tried again', async () => {
    let now = NOW;
    const fake = fakePlugin({ listenerFailsOnce: DISMISSED_EVENT });
    const ads = await loaded(fake, { now: () => now });
    expect(ads.isReady('gift')).toBe(false);
    now += LOAD_RETRY_MS;
    ads.prepare();
    await settle();
    expect(ads.isReady('gift')).toBe(true);
    expect(fake.count(`addListener:${REWARD_EVENT}`)).toBe(1);
    expect(fake.count(`addListener:${DISMISSED_EVENT}`)).toBe(2);
  });

  it('consent withdrawn in the privacy options: the loaded ad is dropped, no load until consent allows again', async () => {
    let now = NOW;
    const fake = fakePlugin();
    const ads = await loaded(fake, { now: () => now });
    expect(ads.isReady('gift')).toBe(true);
    fake.setConsent({ ...CONSENT_OK, canRequestAds: false });
    await ads.showPrivacyOptions();
    expect(ads.isReady('gift')).toBe(false);
    expect(await ads.showRewarded('gift')).toBe('failed');
    ads.prepare();
    await settle();
    now += LOAD_RETRY_MS;
    ads.prepare();
    await settle();
    expect(fake.count('prepareRewardVideoAd')).toBe(1);
    fake.setConsent(CONSENT_OK);
    now += LOAD_RETRY_MS;
    ads.prepare();
    await settle();
    expect(fake.count('prepareRewardVideoAd')).toBe(2);
  });

  it('privacy options: required when UMP says so; the form, then the consent is read again', async () => {
    const fake = fakePlugin({ consent: { ...CONSENT_OK, privacyOptionsRequirementStatus: 'REQUIRED' } });
    const ads = await loaded(fake);
    expect(ads.privacyOptionsRequired()).toBe(true);
    await ads.showPrivacyOptions();
    expect(fake.calls.slice(-2)).toEqual(['showPrivacyOptionsForm', 'requestConsentInfo']);
    expect(await loaded(fakePlugin()).then((a) => a.privacyOptionsRequired())).toBe(false);
  });
});

describe('AdMobAds: refreshConsent — UMP consent info for the privacy entry, nothing else (M8-17b)', () => {
  const REQUIRED: ConsentInfo = { ...CONSENT_OK, privacyOptionsRequirementStatus: 'REQUIRED' };

  it('false before any refresh or start', () => {
    const fake = fakePlugin({ consent: REQUIRED });
    const ads = adMobAds(fake.plugin, options());
    expect(ads.privacyOptionsRequired()).toBe(false);
    expect(fake.calls).toEqual([]);
  });

  it('makes privacyOptionsRequired true and tells subscribers — no form, no initialize, no load', async () => {
    const fake = fakePlugin({ consent: { ...REQUIRED, status: 'REQUIRED', isConsentFormAvailable: true } });
    const ads = adMobAds(fake.plugin, options());
    const heard = vi.fn();
    ads.subscribe(heard);
    ads.refreshConsent();
    await settle();
    expect(ads.privacyOptionsRequired()).toBe(true);
    expect(heard).toHaveBeenCalled();
    expect(fake.calls).toEqual(['requestConsentInfo']);
  });

  it('once a session: a second refresh asks UMP nothing', async () => {
    const fake = fakePlugin({ consent: REQUIRED });
    const ads = adMobAds(fake.plugin, options());
    ads.refreshConsent();
    ads.refreshConsent();
    await settle();
    ads.refreshConsent();
    await settle();
    expect(fake.count('requestConsentInfo')).toBe(1);
  });

  it('«Без реклами» or the first session (Q13): no UMP request at all', async () => {
    const fake = fakePlugin({ consent: REQUIRED });
    adMobAds(fake.plugin, options({ rights: () => ({ noAds: true }) })).refreshConsent();
    adMobAds(fake.plugin, options({ consentAllowed: () => false })).refreshConsent();
    await settle();
    expect(fake.calls).toEqual([]);
  });

  it('a failed request (offline) is quiet: no entry, no throw', async () => {
    const fake = fakePlugin({ consent: REQUIRED });
    const plugin: AdMobLike = { ...fake.plugin, requestConsentInfo: () => Promise.reject(new Error('offline')) };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ads = adMobAds(plugin, options());
    ads.refreshConsent();
    await settle();
    expect(ads.privacyOptionsRequired()).toBe(false);
    warn.mockRestore();
  });
});

describe('AdMobAds: a reward only on the SDK reward callback of this show', () => {
  it('rewarded: the reward callback came and the show ended', async () => {
    const ads = await loaded(fakePlugin({ show: 'reward' }));
    expect(await ads.showRewarded('return')).toBe('rewarded');
    // One ad shows once: nothing is ready until the next load.
    expect(ads.isReady('return')).toBe(false);
  });

  it('REWARDED_AD_CANCELLED → dismissed', async () => {
    const ads = await loaded(fakePlugin({ show: 'cancel' }));
    expect(await ads.showRewarded('gift')).toBe('dismissed');
  });

  it('any other failure → failed', async () => {
    const ads = await loaded(fakePlugin({ show: 'error' }));
    expect(await ads.showRewarded('gift')).toBe('failed');
  });

  it('the reward event, then a failure: rewarded (the SDK paid out)', async () => {
    const ads = await loaded(fakePlugin({ show: 'rewardThenError' }));
    expect(await ads.showRewarded('gift')).toBe('rewarded');
  });

  it('a show that ends without the reward callback is no reward (after the grace)', async () => {
    const t = timers();
    const ads = await loaded(fakePlugin({ show: 'resolveNoReward' }), { wait: t.wait });
    const result = ads.showRewarded('gift');
    await settle();
    t.fire(REWARD_GRACE_MS);
    expect(await result).toBe('failed');
  });

  it('the reward event a moment after the show resolved, within the grace: rewarded', async () => {
    const t = timers();
    const fake = fakePlugin({ show: 'resolveNoReward' });
    const ads = await loaded(fake, { wait: t.wait });
    const result = ads.showRewarded('gift');
    await settle();
    fake.emit(REWARD_EVENT);
    expect(await result).toBe('rewarded');
  });

  it('a late reward after a failed show never makes the next no-reward show rewarded', async () => {
    let now = NOW;
    const t = timers();
    const fake = fakePlugin({ show: 'resolveNoReward' });
    const ads = await loaded(fake, { wait: t.wait, now: () => now });
    const first = ads.showRewarded('gift');
    await settle();
    t.fire(REWARD_GRACE_MS);
    expect(await first).toBe('failed');
    fake.emit(REWARD_EVENT);
    fake.emit(DISMISSED_EVENT);
    await settle();
    now += LOAD_RETRY_MS;
    ads.prepare();
    await settle();
    const second = ads.showRewarded('gift');
    await settle();
    t.fire(REWARD_GRACE_MS);
    expect(await second).toBe('failed');
  });

  it('two shows at once: one SDK show, the first is the reward', async () => {
    const fake = fakePlugin({ show: 'reward' });
    const ads = await loaded(fake);
    const [a, b] = await Promise.all([ads.showRewarded('gift'), ads.showRewarded('return')]);
    expect([a, b]).toEqual(['rewarded', 'failed']);
    expect(fake.count('showRewardVideoAd')).toBe(1);
  });

  it('nothing loaded: no show call, failed', async () => {
    const fake = fakePlugin();
    const ads = adMobAds(fake.plugin, options());
    expect(await ads.showRewarded('gift')).toBe('failed');
    expect(fake.calls).not.toContain('showRewardVideoAd');
  });

  it('no new load while the shown ad is still on screen: only after its dismissal', async () => {
    const fake = fakePlugin({ show: 'reward' });
    const ads = await loaded(fake);
    expect(await ads.showRewarded('gift')).toBe('rewarded');
    ads.prepare();
    await settle();
    expect(ads.idle()).toBe(false);
    expect(fake.count('prepareRewardVideoAd')).toBe(1);
    fake.emit(DISMISSED_EVENT);
    ads.prepare();
    await settle();
    expect(fake.count('prepareRewardVideoAd')).toBe(2);
  });

  it('a dismissal that came before the show resolved frees the adapter at once', async () => {
    const fake = fakePlugin({ show: 'rewardDismissed' });
    const ads = await loaded(fake);
    expect(await ads.showRewarded('gift')).toBe('rewarded');
    expect(ads.idle()).toBe(true);
  });

  it('a past show’s close timer never frees the next show’s ad still on screen', async () => {
    // Each wait is its own: the first show's CLOSE_WAIT_MS fires while the second ad is up.
    const pending: (() => void)[] = [];
    const wait = (ms: number): Promise<void> =>
      new Promise<void>((go) => {
        if (ms === CLOSE_WAIT_MS) pending.push(go);
      });
    const fake = fakePlugin({ show: 'reward' });
    const ads = await loaded(fake, { wait });
    expect(await ads.showRewarded('gift')).toBe('rewarded');
    fake.emit(DISMISSED_EVENT); // The first ad closed; its timer is still pending.
    ads.prepare();
    await settle();
    const second = ads.showRewarded('gift');
    let closed = false;
    void second.closed?.then(() => {
      closed = true;
    });
    expect(await second).toBe('rewarded');
    pending[0]?.(); // The first show's stale timer.
    await settle();
    expect(ads.idle()).toBe(false);
    expect(closed).toBe(false);
    fake.emit(DISMISSED_EVENT);
    await settle();
    expect(ads.idle()).toBe(true);
    expect(closed).toBe(true);
  });

  it('a dismissal that never comes frees the adapter after CLOSE_WAIT_MS', async () => {
    const t = timers();
    const fake = fakePlugin({ show: 'reward' });
    const ads = await loaded(fake, { wait: t.wait });
    expect(await ads.showRewarded('gift')).toBe('rewarded');
    expect(ads.idle()).toBe(false);
    t.fire(CLOSE_WAIT_MS);
    await settle();
    expect(ads.idle()).toBe(true);
  });

  it('the show’s `closed` resolves at the dismissal, not at the reward (8.5.x: the end card is still up; M7-11)', async () => {
    const fake = fakePlugin({ show: 'reward' });
    const ads = await loaded(fake);
    const show = ads.showRewarded('gift');
    let closed = false;
    void show.closed?.then(() => {
      closed = true;
    });
    expect(await show).toBe('rewarded');
    await settle();
    expect(closed).toBe(false);
    fake.emit(DISMISSED_EVENT);
    await settle();
    expect(closed).toBe(true);
  });

  it('`closed`: after CLOSE_WAIT_MS with no dismissal; at once for a rejected show or an early dismissal', async () => {
    const t = timers();
    const late = await loaded(fakePlugin({ show: 'reward' }), { wait: t.wait });
    const show = late.showRewarded('gift');
    let closed = false;
    void show.closed?.then(() => {
      closed = true;
    });
    await show;
    await settle();
    expect(closed).toBe(false);
    t.fire(CLOSE_WAIT_MS);
    await settle();
    expect(closed).toBe(true);
    for (const script of ['cancel', 'error', 'rewardDismissed'] as const) {
      const ads = await loaded(fakePlugin({ show: script }));
      const s = ads.showRewarded('gift');
      await s;
      let done = false;
      void s.closed?.then(() => {
        done = true;
      });
      await settle();
      expect(done, script).toBe(true);
    }
  });

  it('readiness changes reach subscribers (the «▶» re-renders)', async () => {
    const fake = fakePlugin();
    const ads = adMobAds(fake.plugin, options());
    let pings = 0;
    const stop = ads.subscribe(() => {
      pings += 1;
    });
    ads.prepare();
    await settle();
    expect(pings).toBeGreaterThan(0);
    stop();
    const before = pings;
    await ads.showRewarded('gift');
    expect(pings).toBe(before);
  });
});

describe('watchOffers: load when a placement becomes offerable', () => {
  const NO: AdRights = { noAds: false };

  function watch(over: { idle?: () => boolean; rights?: () => AdRights; now?: () => number } = {}) {
    const store = createStore(createInitialState({ seed: 1, now: NOW }));
    let asked = 0;
    const stop = watchOffers(store, over.now ?? (() => NOW), {
      prepare: () => {
        asked += 1;
      },
      idle: over.idle ?? (() => true),
      rights: over.rights ?? (() => NO),
    });
    return { store, asked: () => asked, stop };
  }

  it('a fresh game (the gift is offerable) asks for a load', () => {
    const w = watch();
    expect(w.asked()).toBe(1);
    w.stop();
  });

  it('a loaded ad is not loaded again', () => {
    const w = watch({ idle: () => false });
    expect(w.asked()).toBe(0);
    w.stop();
  });

  it('«Без реклами»: never a load', () => {
    const w = watch({ rights: () => ({ noAds: true }) });
    expect(w.asked()).toBe(0);
    w.stop();
  });

  it('reads the offers again on a store change, at most every OFFER_CHECK_MS', () => {
    let now = NOW;
    const w = watch({ now: () => now });
    expect(w.asked()).toBe(1);
    now += OFFER_CHECK_MS - 1;
    w.store.replace({ ...w.store.getState() });
    expect(w.asked()).toBe(1);
    now += 1;
    w.store.replace({ ...w.store.getState() });
    expect(w.asked()).toBe(2);
    w.stop();
    now += OFFER_CHECK_MS;
    w.store.replace({ ...w.store.getState() });
    expect(w.asked()).toBe(2);
  });
});

describe('adUnitConfig: test ids only with the opt-in (release safety)', () => {
  const REAL = 'ca-app-pub-1234567890123456/1234567890';

  it('opt-in: Google test unit, test requests, the debug geography when asked', () => {
    expect(adUnitConfig({ test: true, unit: REAL, geo: 'EEA' })).toEqual({
      kind: 'on',
      unitId: TEST_REWARDED_ID,
      testing: true,
      debugGeography: 1,
    });
    expect(adUnitConfig({ test: true, unit: undefined, geo: undefined })).toEqual({
      kind: 'on',
      unitId: TEST_REWARDED_ID,
      testing: true,
    });
  });

  it('no opt-in: the real unit, no test flag, no debug geography', () => {
    expect(adUnitConfig({ test: false, unit: REAL, geo: 'EEA' })).toEqual({ kind: 'on', unitId: REAL, testing: false });
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['the test unit', TEST_REWARDED_ID],
    ['not a unit id', 'ca-app-pub-123~456'],
  ])('no opt-in and %s: no ads', (_name, unit) => {
    expect(adUnitConfig({ test: false, unit, geo: undefined }).kind).toBe('off');
  });
});

describe('MockAds (web): modes', () => {
  // `mockAds` drops the scripted modes when `__CK_DEBUG__` is false: a compile-time define (vite/vitest `define`),
  // not stubbable here — the production `off` is pinned by `check:dist` (no `?ads=` key) and the build itself.
  const cache = (): AdRights => ({ noAds: false });

  it('off (web prod, test-build default): no «▶», a show fails, no rights', async () => {
    const ads = mockAds('off', cache);
    expect(ads.isReady('gift')).toBe(false);
    expect(await ads.showRewarded('gift')).toBe('failed');
    expect(ads.rights()).toEqual({ noAds: false });
    expect(ads.privacyOptionsRequired()).toBe(false);
  });

  it('privacy (dev/test): the privacy entry is required; refreshConsent and the form do nothing', async () => {
    const ads = mockAds('privacy', cache);
    ads.refreshConsent();
    expect(ads.privacyOptionsRequired()).toBe(true);
    await ads.showPrivacyOptions();
    expect(ads.isReady('gift')).toBe(false);
  });

  it('ready: «▶» and a reward', async () => {
    const ads = mockAds('ready', cache);
    expect(ads.isReady('return')).toBe(true);
    expect(await ads.showRewarded('return')).toBe('rewarded');
  });

  it('fail: «▶» shows but the ad fails', async () => {
    const ads = mockAds('fail', cache);
    expect(ads.isReady('return')).toBe(true);
    expect(await ads.showRewarded('return')).toBe('failed');
  });

  it('noads: the entitlement, no ads', async () => {
    const ads = mockAds('noads', cache);
    expect(ads.rights()).toEqual({ noAds: true });
    expect(ads.isReady('gift')).toBe(false);
    expect(await ads.showRewarded('gift')).toBe('failed');
  });

  it('playRights: the save cache until Play answers, then Play (M8-11)', () => {
    const store = createStore(createInitialState({ seed: 1, now: NOW }));
    const live = playRights(store);
    expect(live.rights()).toEqual({ noAds: false });
    const s = store.getState();
    store.replace({ ...s, purchases: { ...s.purchases, cache: { ...s.purchases.cache, noAds: true } } });
    expect(live.rights()).toEqual({ noAds: true });
    // Play: refunded — the right goes though the cache still says so.
    live.heard(false);
    expect(live.rights()).toEqual({ noAds: false });
  });
});

describe('appAds: web vs native at runtime (ADR 021)', () => {
  const cache = (): AdRights => ({ noAds: false });

  it('no Capacitor bridge: the web mock, the native chunk never loaded', () => {
    let loads = 0;
    const ads = appAds('ready', cache, undefined, () => {
      loads += 1;
      return Promise.reject(new Error('unexpected'));
    });
    expect(isNative(undefined)).toBe(false);
    expect(loads).toBe(0);
    expect(ads.isReady('gift')).toBe(true);
  });

  it('native: the lazy adapter takes over once its chunk is in; nothing ready before', async () => {
    const real: AdsService = { ...mockAds('ready', cache), rights: () => ({ noAds: true }) };
    const bridge = { isNativePlatform: () => true };
    expect(isNative(bridge)).toBe(true);
    const ads = appAds('off', cache, bridge, () => Promise.resolve(real));
    expect(ads.isReady('gift')).toBe(false);
    let pinged = false;
    ads.subscribe(() => {
      pinged = true;
    });
    await settle();
    expect(pinged).toBe(true);
    expect(ads.isReady('gift')).toBe(true);
    expect(ads.rights()).toEqual({ noAds: true });
  });

  it('native chunk that fails to load: no ads, never a throw', async () => {
    const ads = deferredAds(mockAds('off', cache), Promise.reject(new Error('chunk')));
    await settle();
    expect(ads.isReady('gift')).toBe(false);
    expect(await ads.showRewarded('gift')).toBe('failed');
  });
});
