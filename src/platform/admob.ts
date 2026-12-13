// The AdMob adapter (plan M8-07, ADR 021, SPEC §4.3): one rewarded unit for every placement, over the subset of
// `@capacitor-community/admob` it uses (`AdMobLike`, checked against the installed 8.5.x typings in admobNative.ts) —
// so it runs on a fake plugin in unit tests. Lazy: only admobNative.ts imports it, and only on native.
//   order    `prepare` → UMP consent info (+ the form when required) → `initialize` (once) → `prepareRewardVideoAd`.
//            Nothing for a «Без реклами» owner (the SDK is never started, ADR 010) and nothing in the first session
//            (Q13: no consent form in the onboarding) — `consentAllowed`.
//   reward   `rewarded` only when the SDK's reward callback (`onRewardedVideoAdReward`) came during this show and the
//            show ended; `REWARDED_AD_CANCELLED` (closed early, plugin ≥ 8.3.2) → `dismissed`; anything else → `failed`.
import { AD_PLACEMENTS, type AdPlacement } from '../content/monetization.ts';
import type { GameStore } from '../core/store.ts';
import { adOffer, type AdRights } from '../core/systems/ads.ts';
import type { AdResult, AdsService } from './ads.ts';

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
  /** Google's test unit (dev, debug shell): requests are marked as test requests. */
  readonly testing: boolean;
  /** UMP debug geography (EEA = 1) for the device check of the consent form; never in a release. */
  readonly debugGeography?: number;
  readonly rights: () => AdRights;
  /** Q13: false in the first session — no consent form, no SDK before the first return window. */
  readonly consentAllowed: () => boolean;
  readonly now: () => number;
  readonly wait?: (ms: number) => Promise<void>;
}

/** After a failed consent or load, the next try waits this long (ms): no request storm on a bad network. */
export const LOAD_RETRY_MS = 60_000;
/** A show that ended before its reward callback arrived waits this long for it (ms), then counts as failed. */
export const REWARD_GRACE_MS = 1_000;
const REWARD_EVENT = 'onRewardedVideoAdReward';
const CANCELLED = 'REWARDED_AD_CANCELLED';

export interface AdMobAds extends AdsService {
  /** A placement became offerable: load the unit (consent and the SDK first). No-op when loading or loaded. */
  prepare(): void;
  /** Nothing loaded and nothing on the way. */
  idle(): boolean;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function adMobAds(plugin: AdMobLike, o: AdMobOptions): AdMobAds {
  let phase: 'idle' | 'busy' | 'loaded' | 'showing' = 'idle';
  let started = false;
  let consent: ConsentInfo | null = null;
  let retryAt = 0;
  // The reward callback of the current show; read through `earned()` — the listener sets it across the await.
  let rewarded = false;
  const earned = (): boolean => rewarded;
  let onReward: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const set = (p: typeof phase): void => {
    phase = p;
    for (const l of listeners) l();
  };
  const geo = o.debugGeography === undefined ? {} : { debugGeography: o.debugGeography };

  async function start(): Promise<boolean> {
    if (started) return true;
    let info = await plugin.requestConsentInfo(geo);
    if (info.status === 'REQUIRED' && info.isConsentFormAvailable === true) info = await plugin.showConsentForm();
    consent = info;
    if (!info.canRequestAds) return false;
    await plugin.addListener(REWARD_EVENT, () => {
      rewarded = true;
      onReward?.();
    });
    await plugin.initialize();
    started = true;
    return true;
  }

  const later = (): void => {
    retryAt = o.now() + LOAD_RETRY_MS;
    set('idle');
  };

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
    async showRewarded(): Promise<AdResult> {
      if (phase !== 'loaded' || o.rights().noAds) return 'failed';
      set('showing');
      rewarded = false;
      try {
        await plugin.showRewardVideoAd();
        if (!earned())
          await Promise.race([
            new Promise<void>((r) => {
              onReward = r;
            }),
            (o.wait ?? sleep)(REWARD_GRACE_MS),
          ]);
        return earned() ? 'rewarded' : 'failed';
      } catch (error: unknown) {
        const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
        return code === CANCELLED ? 'dismissed' : 'failed';
      } finally {
        onReward = null;
        set('idle');
      }
    },
    rights: () => o.rights(),
    privacyOptionsRequired: () => consent?.privacyOptionsRequirementStatus === 'REQUIRED',
    async showPrivacyOptions() {
      await plugin.showPrivacyOptionsForm();
      consent = await plugin.requestConsentInfo(geo);
      set(phase);
    },
    subscribe(l) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

/** The refs a placement can be offered on: raid slots, the three daily quests, or none. */
function refsOf(state: ReturnType<GameStore['getState']>, p: AdPlacement): readonly (number | undefined)[] {
  if (p === 'raidHurry' || p === 'raidDouble') return state.raids.slots.map((_, i) => i);
  if (p === 'dailyReroll') return state.quests.daily.ids.map((_, i) => i);
  return [undefined];
}

/** How often (ms of game clock) the watcher reads the offers while nothing is loaded. */
export const OFFER_CHECK_MS = 5_000;

/**
 * Preload (plan M8-07): while the adapter is idle, read core's offers at most every `OFFER_CHECK_MS`; any `ready`
 * placement → `prepare`. Returns the stop function.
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
    nextAt = t + OFFER_CHECK_MS;
    const s = store.getState();
    const rights = ads.rights();
    if (AD_PLACEMENTS.some((p) => refsOf(s, p).some((ref) => adOffer(s, p, ref, t, rights).kind === 'ready')))
      ads.prepare();
  };
  check();
  return store.subscribe(check);
}
