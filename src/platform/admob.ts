// The AdMob adapter (plan M8-07, ADR 021, SPEC §4.3): one rewarded unit for every placement, over the subset of
// `@capacitor-community/admob` it uses (`AdMobLike`, checked against the installed 8.5.x typings in admobNative.ts) —
// so it runs on a fake plugin in unit tests. Lazy: only admobNative.ts imports it, and only on native.
//   privacy  `refreshConsent` (once a session, at launch once consent is allowed): UMP's consent info only — no form,
//            no SDK, no load — so «Конфіденційність реклами» is offered before the first ad (Google: every launch).
//   order    `prepare` → UMP consent info (+ the form when required, at most once a session) → the listeners (once)
//            → `initialize` (once) → `prepareRewardVideoAd`. Nothing for a «Без реклами» owner (the SDK is never
//            started, ADR 010) and nothing in the first session (Q13: no consent form in the onboarding).
//   reward   `rewarded` only when the SDK's reward callback (`onRewardedVideoAdReward`) came during THIS show: after
//            the show resolved (grace `REWARD_GRACE_MS`), or before it rejected with anything — the SDK paid out, so
//            the event, not the promise, is the proof. Otherwise `REWARDED_AD_CANCELLED` (closed early, plugin
//            ≥ 8.3.2) → `dismissed`; anything else → `failed`.
//   closing  8.5.x resolves the show at the reward, while the ad is still on screen: the next load waits for
//            `onRewardedVideoAdDismissed` (or `CLOSE_WAIT_MS`), so no new ad loads under the one being watched; the
//            show's `closed` settles then too (the sound's hush ends at the close, not the reward — M7-11).
import { AD_PLACEMENTS } from '../content/monetization.ts';
import type { GameStore } from '../core/store.ts';
import { adOffer, adRefs, type AdRights } from '../core/systems/ads.ts';
import type { AdResult, AdShow, AdsService } from './ads.ts';

/** UMP's answer; the plugin's enums are these strings. */
export interface ConsentInfo {
  readonly status: string;
  readonly isConsentFormAvailable?: boolean;
  readonly canRequestAds: boolean;
  readonly privacyOptionsRequirementStatus: string;
}

export interface AdMobLike {
  requestConsentInfo(options?: { debugGeography?: number }): Promise<ConsentInfo>;
  showConsentForm(): Promise<ConsentInfo>;
  showPrivacyOptionsForm(): Promise<void>;
  initialize(): Promise<void>;
  addListener(event: string, listener: () => void): Promise<unknown>;
  prepareRewardVideoAd(options: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showRewardVideoAd(): Promise<unknown>;
}

export interface AdMobOptions {
  readonly unitId: string;
  /** Google's test unit (opt-in builds only, `adUnitConfig`): requests are marked as test requests. */
  readonly testing: boolean;
  /** UMP debug geography (EEA = 1) for the device check of the consent form; opt-in builds only. */
  readonly debugGeography?: number;
  readonly rights: () => AdRights;
  /** Q13: false in the first session — no consent form, no SDK before the first return window. */
  readonly consentAllowed: () => boolean;
  readonly now: () => number;
  readonly wait?: (ms: number) => Promise<void>;
}

/** After a failed consent or load, the next try waits this long (ms): no request storm on a bad network. */
export const LOAD_RETRY_MS = 60_000;
/** A show that resolved before its reward callback arrived waits this long for it (ms), then counts as failed. */
export const REWARD_GRACE_MS = 1_000;
/** A shown ad whose dismissal never arrives frees the adapter after this long (ms): never stuck without ads. */
export const CLOSE_WAIT_MS = 120_000;
export const REWARD_EVENT = 'onRewardedVideoAdReward';
export const DISMISSED_EVENT = 'onRewardedVideoAdDismissed';
const CANCELLED = 'REWARDED_AD_CANCELLED';

export interface AdMobAds extends AdsService {
  /** A placement became offerable: load the unit (consent and the SDK first). No-op unless idle. */
  prepare(): void;
  /** Nothing loaded, nothing on the way, nothing on screen. */
  idle(): boolean;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const errorCode = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

export function adMobAds(plugin: AdMobLike, o: AdMobOptions): AdMobAds {
  let phase: 'idle' | 'busy' | 'loaded' | 'showing' | 'closing' = 'idle';
  let started = false;
  let formShown = false;
  let refreshed = false;
  let initialized = false;
  // Each listener registered once for the page; a failed registration alone is tried again.
  const listening = new Map<string, Promise<unknown>>();
  // The current show's dismissal came (it may come before the show's promise settles).
  let dismissed = false;
  let consent: ConsentInfo | null = null;
  let retryAt = 0;
  // The reward callback of the current show; read through `earned()` — the listener sets it across an await.
  let rewarded = false;
  const earned = (): boolean => rewarded;
  let onReward: (() => void) | null = null;
  let onClosed: (() => void) | null = null;
  /** Shows that reached `closing`: the current one's close is the last. */
  let shows = 0;
  const subscribers = new Set<() => void>();
  const set = (p: typeof phase): void => {
    phase = p;
    for (const l of subscribers) l();
  };
  const wait = o.wait ?? sleep;
  const geo = o.debugGeography === undefined ? {} : { debugGeography: o.debugGeography };

  function once(event: string, listener: () => void): Promise<unknown> {
    let p = listening.get(event);
    if (p === undefined) {
      p = plugin.addListener(event, listener).catch((error: unknown) => {
        listening.delete(event);
        throw error;
      });
      listening.set(event, p);
    }
    return p;
  }

  /** The reward and dismissal listeners (a failed `initialize` never registers them again). */
  const listen = (): Promise<unknown> =>
    Promise.all([
      once(REWARD_EVENT, () => {
        if (phase !== 'showing') return;
        rewarded = true;
        onReward?.();
      }),
      once(DISMISSED_EVENT, () => {
        if (phase !== 'showing' && phase !== 'closing') return;
        dismissed = true;
        onClosed?.();
      }),
    ]);

  async function start(): Promise<boolean> {
    if (started) return true;
    let info = await plugin.requestConsentInfo(geo);
    // The form once a session: a player who closed it is not asked again on every retry.
    if (info.status === 'REQUIRED' && info.isConsentFormAvailable === true && !formShown) {
      formShown = true;
      info = await plugin.showConsentForm();
    }
    consent = info;
    if (!info.canRequestAds) return false;
    await listen();
    if (!initialized) await plugin.initialize();
    initialized = true;
    started = true;
    return true;
  }

  // A failed consent, listener, initialize or load: no «▶», the next `prepare` after the retry pause. The error
  // itself is the plugin's (no fill, offline) and changes nothing here; dev builds show it.
  const later = (error?: unknown): void => {
    if (__CK_DEBUG__ && error !== undefined) console.warn('ads: load failed', error);
    retryAt = o.now() + LOAD_RETRY_MS;
    set('idle');
  };

  /** After a shown ad: idle once it is dismissed (or `CLOSE_WAIT_MS` passed); then `off` (the show's `closed`). */
  function close(off: () => void): void {
    if (dismissed) {
      set('idle');
      off();
      return;
    }
    set('closing');
    // This show's own close: a past show's late timer never frees the next ad still on screen.
    const token = ++shows;
    const done = (): void => {
      if (phase === 'closing' && token === shows) {
        onClosed = null;
        set('idle');
      }
      off();
    };
    onClosed = done;
    void wait(CLOSE_WAIT_MS).then(done);
  }

  /** One show of the loaded ad; `off` once it is off the screen. */
  async function show(off: () => void): Promise<AdResult> {
    rewarded = false;
    dismissed = false;
    set('showing');
    let shown = false;
    try {
      await plugin.showRewardVideoAd();
      shown = true;
      if (!earned())
        await Promise.race([
          new Promise<void>((r) => {
            onReward = r;
          }),
          wait(REWARD_GRACE_MS),
        ]);
      return earned() ? 'rewarded' : 'failed';
    } catch (error: unknown) {
      // The reward event came, then the show failed: the SDK paid out — the event is the proof (ADR 021).
      if (earned()) return 'rewarded';
      return errorCode(error) === CANCELLED ? 'dismissed' : 'failed';
    } finally {
      onReward = null;
      rewarded = false;
      // A resolved show may still be on screen (8.5.x resolves at the reward); a rejected one is closed or never was.
      if (shown) close(off);
      else {
        set('idle');
        off();
      }
    }
  }

  return {
    prepare() {
      if (phase !== 'idle' || o.rights().noAds || !o.consentAllowed() || o.now() < retryAt) return;
      set('busy');
      start()
        .then(async (ok) => {
          if (!ok) {
            later();
            return;
          }
          await plugin.prepareRewardVideoAd({ adId: o.unitId, isTesting: o.testing });
          set('loaded');
        })
        .catch(later);
    },
    idle: () => phase === 'idle',
    isReady: () => phase === 'loaded' && !o.rights().noAds,
    showRewarded(): AdShow {
      if (phase !== 'loaded' || o.rights().noAds) return Promise.resolve('failed');
      let off = (): void => undefined;
      const closed = new Promise<void>((r) => {
        off = r;
      });
      return Object.assign(show(off), { closed });
    },
    rights: () => o.rights(),
    refreshConsent() {
      if (refreshed || o.rights().noAds || !o.consentAllowed()) return;
      refreshed = true;
      plugin.requestConsentInfo(geo).then(
        (info) => {
          consent = info;
          set(phase);
        },
        (error: unknown) => {
          // Offline or UMP down: no entry now; `start` asks again before any ad.
          if (__CK_DEBUG__) console.warn('ads: consent info failed', error);
        },
      );
    },
    privacyOptionsRequired: () => consent?.privacyOptionsRequirementStatus === 'REQUIRED',
    async showPrivacyOptions() {
      await plugin.showPrivacyOptionsForm();
      consent = await plugin.requestConsentInfo(geo);
      // Consent withdrawn: drop the loaded ad; nothing loads until `start` passes the consent again.
      if (!consent.canRequestAds) {
        started = false;
        if (phase === 'loaded') set('idle');
        return;
      }
      set(phase);
    },
    subscribe(l) {
      subscribers.add(l);
      return () => subscribers.delete(l);
    },
  };
}

/** How often (ms of game clock) the watcher reads the offers while nothing is loaded. */
export const OFFER_CHECK_MS = 5_000;

/**
 * Preload (plan M8-07): while the adapter is idle and the player has no «Без реклами», read core's offers on store
 * changes, at most every `OFFER_CHECK_MS`; any `ready` placement → `prepare`. Returns the stop function.
 */
export function watchOffers(
  store: Pick<GameStore, 'getState' | 'subscribe'>,
  now: () => number,
  ads: Pick<AdMobAds, 'prepare' | 'idle' | 'rights'>,
): () => void {
  let nextAt = -Infinity;
  const check = (): void => {
    const t = now();
    if (!ads.idle() || t < nextAt) return;
    const rights = ads.rights();
    if (rights.noAds) return;
    nextAt = t + OFFER_CHECK_MS;
    const s = store.getState();
    if (AD_PLACEMENTS.some((p) => adRefs(s, p).some((ref) => adOffer(s, p, ref, t, rights).kind === 'ready')))
      ads.prepare();
  };
  check();
  return store.subscribe(check);
}

/** What the build gives the native ads (`import.meta.env`, read in admobNative.ts). */
export interface AdUnitEnv {
  /** The debug-shell opt-in (`VITE_ADMOB_TEST=1`, or a dev/test build): Google's test unit, test requests. */
  readonly test: boolean;
  /** `VITE_ADMOB_REWARDED_ID`: the real rewarded unit. */
  readonly unit: string | undefined;
  /** `VITE_UMP_DEBUG_GEOGRAPHY` — read only with the opt-in (compiled out without it). */
  readonly geo: string | undefined;
}

export type AdUnitConfig =
  | { readonly kind: 'on'; readonly unitId: string; readonly testing: boolean; readonly debugGeography?: number }
  | { readonly kind: 'off'; readonly reason: string };

/** Google's sample rewarded unit (developers.google.com/admob/android/test-ads): always test ads. */
export const TEST_REWARDED_ID = 'ca-app-pub-3940256099942544/5224354917';
const UNIT_ID = /^ca-app-pub-\d{16}\/\d{10}$/;
/** UMP's `AdmobConsentDebugGeography.EEA`. */
const EEA = 1;

/**
 * Release safety (M8-07 review): test ids and the UMP debug geography only with the explicit opt-in; a build without
 * it needs a real unit id, else no ads at all (never Google's test unit in a release, never an empty id).
 */
export function adUnitConfig(env: AdUnitEnv): AdUnitConfig {
  if (env.test)
    return {
      kind: 'on',
      unitId: TEST_REWARDED_ID,
      testing: true,
      ...(env.geo === 'EEA' ? { debugGeography: EEA } : {}),
    };
  if (env.unit === undefined || env.unit === '') return { kind: 'off', reason: 'VITE_ADMOB_REWARDED_ID is not set' };
  if (env.unit === TEST_REWARDED_ID) return { kind: 'off', reason: 'the test unit without VITE_ADMOB_TEST=1' };
  if (!UNIT_ID.test(env.unit)) return { kind: 'off', reason: 'VITE_ADMOB_REWARDED_ID is not an AdMob unit id' };
  return { kind: 'on', unitId: env.unit, testing: false };
}
