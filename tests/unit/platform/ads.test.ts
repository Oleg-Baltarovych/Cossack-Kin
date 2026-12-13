// Rewarded ads on the platform side (plan M8-07, ADR 021, SPEC §4.3, Q13): the AdMob adapter on a fake plugin — UMP
// consent before the SDK starts and before the first load, never in the first session and never for a «Без реклами»
// owner; a reward only on the SDK's reward callback (`REWARDED_AD_CANCELLED` → dismissed, any other failure →
// failed). The scripted web mocks (`?ads=`) and the runtime pick of web vs native.
import { describe, expect, it } from 'vitest';
import { createInitialState } from '../../../src/core/state.ts';
import { createStore } from '../../../src/core/store.ts';
import type { AdRights } from '../../../src/core/systems/ads.ts';
import {
  adMobAds,
  LOAD_RETRY_MS,
  watchOffers,
  type AdMobLike,
  type AdMobOptions,
  type ConsentInfo,
} from '../../../src/platform/admob.ts';
import { appAds, deferredAds, isNative, mockAds, type AdsService } from '../../../src/platform/ads.ts';

const NOW = 1_780_315_800_000;
const REWARD = 'onRewardedVideoAdReward';

const CONSENT_OK: ConsentInfo = {
  status: 'OBTAINED',
  isConsentFormAvailable: true,
  canRequestAds: true,
  privacyOptionsRequirementStatus: 'NOT_REQUIRED',
};

type ShowScript = 'reward' | 'cancel' | 'error' | 'resolveNoReward';

/** A fake `@capacitor-community/admob`: records the calls in order, answers as scripted. */
function fakePlugin(
  opts: {
    consent?: ConsentInfo;
    afterForm?: ConsentInfo;
    load?: 'ok' | 'fail';
    show?: ShowScript;
  } = {},
) {
  const calls: string[] = [];
  const listeners = new Map<string, () => void>();
  const plugin: AdMobLike = {
    requestConsentInfo: () => {
      calls.push('requestConsentInfo');
      return Promise.resolve(opts.consent ?? CONSENT_OK);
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
      return Promise.resolve();
    },
    addListener: (event, fn) => {
      calls.push(`addListener:${event}`);
      listeners.set(event, fn);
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
          listeners.get(REWARD)?.();
          return Promise.resolve({ type: 'coins', amount: 1 });
        case 'cancel':
          return Promise.reject(Object.assign(new Error('dismissed'), { code: 'REWARDED_AD_CANCELLED' }));
        case 'error':
          return Promise.reject(Object.assign(new Error('internal'), { code: '0' }));
        case 'resolveNoReward':
          return Promise.resolve({ type: '', amount: 0 });
      }
    },
  };
  return { plugin, calls };
}

/** Lets the adapter's promise chains run to the end. */
async function settle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function options(over: Partial<AdMobOptions> = {}): AdMobOptions {
  return {
    unitId: 'ca-app-pub-3940256099942544/5224354917',
    testing: true,
    rights: () => ({ noAds: false }),
    consentAllowed: () => true,
    now: () => NOW,
    wait: () => Promise.resolve(),
    ...over,
  };
}

async function loaded(fake: ReturnType<typeof fakePlugin>, over: Partial<AdMobOptions> = {}) {
  const ads = adMobAds(fake.plugin, options(over));
  ads.prepare();
  await settle();
  return ads;
}

describe('AdMobAds: consent before the SDK and the first load (ADR 021, Q13)', () => {
  it('asks UMP first, then starts the SDK, then loads the one rewarded unit', async () => {
    const fake = fakePlugin();
    const ads = await loaded(fake);
    expect(fake.calls.filter((c) => !c.startsWith('addListener'))).toEqual([
      'requestConsentInfo',
      'initialize',
      'prepareRewardVideoAd',
    ]);
    expect(ads.isReady('gift')).toBe(true);
    expect(ads.isReady('return')).toBe(true);
  });

  it('shows the consent form when UMP requires it, before the SDK starts', async () => {
    const fake = fakePlugin({ consent: { ...CONSENT_OK, status: 'REQUIRED', canRequestAds: false } });
    await loaded(fake);
    expect(fake.calls.filter((c) => !c.startsWith('addListener'))).toEqual([
      'requestConsentInfo',
      'showConsentForm',
      'initialize',
      'prepareRewardVideoAd',
    ]);
  });

  it('never starts the SDK nor loads while UMP says ads may not be requested', async () => {
    const no: ConsentInfo = { ...CONSENT_OK, status: 'REQUIRED', canRequestAds: false };
    const fake = fakePlugin({ consent: no, afterForm: no });
    const ads = await loaded(fake);
    expect(fake.calls).not.toContain('initialize');
    expect(fake.calls).not.toContain('prepareRewardVideoAd');
    expect(ads.isReady('gift')).toBe(false);
    expect(await ads.showRewarded('gift')).toBe('failed');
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

  it('a failed load leaves no «▶» and tries again only after the retry pause', async () => {
    let now = NOW;
    const fake = fakePlugin({ load: 'fail' });
    const ads = await loaded(fake, { now: () => now });
    expect(ads.isReady('gift')).toBe(false);
    ads.prepare();
    await settle();
    expect(fake.calls.filter((c) => c === 'prepareRewardVideoAd')).toHaveLength(1);
    now += LOAD_RETRY_MS;
    ads.prepare();
    await settle();
    expect(fake.calls.filter((c) => c === 'prepareRewardVideoAd')).toHaveLength(2);
    // The SDK is started once, whatever the loads do.
    expect(fake.calls.filter((c) => c === 'initialize')).toHaveLength(1);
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

describe('AdMobAds: a reward only on the SDK reward callback', () => {
  it('rewarded: the reward callback came and the show ended', async () => {
    const fake = fakePlugin({ show: 'reward' });
    const ads = await loaded(fake);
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

  it('a show that ends without the reward callback is no reward', async () => {
    const ads = await loaded(fakePlugin({ show: 'resolveNoReward' }));
    expect(await ads.showRewarded('gift')).toBe('failed');
  });

  it('nothing loaded: no show call, failed', async () => {
    const fake = fakePlugin();
    const ads = adMobAds(fake.plugin, options());
    expect(await ads.showRewarded('gift')).toBe('failed');
    expect(fake.calls).not.toContain('showRewardVideoAd');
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

  it('a fresh game (the gift is offerable) asks for a load', () => {
    const store = createStore(createInitialState({ seed: 1, now: NOW }));
    let asked = 0;
    const stop = watchOffers(store, () => NOW, { prepare: () => (asked += 1), idle: () => true, rights: () => NO });
    expect(asked).toBe(1);
    stop();
  });

  it('a loaded ad is not loaded again', () => {
    const store = createStore(createInitialState({ seed: 1, now: NOW }));
    let asked = 0;
    const stop = watchOffers(store, () => NOW, { prepare: () => (asked += 1), idle: () => false, rights: () => NO });
    expect(asked).toBe(0);
    stop();
  });
});

describe('MockAds (web): modes', () => {
  const cache = (): AdRights => ({ noAds: false });

  it('off (web prod, test-build default): no «▶», a show fails, no rights', async () => {
    const ads = mockAds('off', cache);
    expect(ads.isReady('gift')).toBe(false);
    expect(await ads.showRewarded('gift')).toBe('failed');
    expect(ads.rights()).toEqual({ noAds: false });
    expect(ads.privacyOptionsRequired()).toBe(false);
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
