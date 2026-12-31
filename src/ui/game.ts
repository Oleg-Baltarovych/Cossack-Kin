// Starting the game (plan M1-13): load the player's save (or start fresh), build the store, pick the clock. Runs once
// in main.tsx before React renders, so a StrictMode double mount never loads twice. Debug presets (dev/test only)
// play in memory: a screenshot state must never be saved over the player's game.
import type { PlotVariants, VisualTiers } from '../core/selectors.ts';
import { createInitialState, type GameState, type Lang } from '../core/state.ts';
import { createStore, type GameStore } from '../core/store.ts';
import { quietSeed } from '../core/systems/village-mechanics/wind.ts';
import { appAds, isNative, nativeBridge, playRights, type AdsMode, type AdsService } from '../platform/ads.ts';
import { newSeed } from '../platform/loop.ts';
import type { NotifyMode } from '../platform/notifications.ts';
import { bootGame, createSaver, type BootNotice, type RefusedBoot, type Saver } from '../platform/saves.ts';
import { memoryStorage, webStorage } from '../platform/storage.ts';
import type { Purchases, StoreMode } from '../platform/store.ts';
import { loadLang } from '../i18n/index.ts';
import { loadLandStrings } from '../i18n/lands.ts';
import { debugModules } from './debug/loader.ts';
import type { Notifier } from './notifier.ts';

export interface Game {
  readonly store: GameStore;
  readonly now: () => number;
  /** false: `?freeze` — the clock stands still, no loop, no autosave. */
  readonly live: boolean;
  /** false: `?ui=0` (world-only screenshots). */
  readonly ui: boolean;
  readonly saver: Saver;
  /**
   * Local notifications (ADR 027), a lazy chunk: the Capacitor adapter on native, the mock's plan in dev/test; null in
   * the web production — nothing could show them, so nothing is planned.
   */
  readonly notifications: Promise<Notifier> | null;
  /** The player can be notified here: the card asks and Settings has the switch (native, or a scripted `?notify=`). */
  readonly notifies: boolean;
  /** Rewarded ads (M8-07): the web mock (`off` in production), the lazy AdMob adapter on native. */
  readonly ads: AdsService;
  /**
   * Play purchases (M8-11): the lazy chunk, fetched once — App asks after the first frame, the settings' «Відновити
   * покупки» on a tap; the first load runs the start check. A failed load is tried again on the next call.
   */
  readonly purchases: () => Promise<Purchases>;
  /**
   * There is a store to check at start: native (Play) or a scripted `?store=` mock. The web build has none — its start
   * never fetches the purchases chunk (nor the `save-gate` chunk it shares content with, ADR 023).
   */
  readonly play: boolean;
  /** What to tell the player about the save (damaged, restored, from a newer game). */
  readonly notice: BootNotice;
  /** Dev/test only (`?state=tiers`): the plots' tiers with unlock conditions ignored. */
  readonly sceneTiers?: (state: GameState) => VisualTiers;
  /** Dev/test only (`?state=showcase`): no cosmetic variants, so the M-ART frames stay as signed off. */
  readonly sceneVariants?: (state: GameState) => PlotVariants | null;
  /** Dev/test only (`?state=showcase`): no visitors (M2-21), so the M-ART frames stay as signed off. */
  readonly sceneVisitors?: (state: GameState) => number | null;
}

/**
 * The game, its saved language's table loaded (en is its own chunk): the first frame is never uk text in an en game.
 * Its land's table too (M5-15), so land 2 never paints a raw key. `null`: the save code did not load (ADR 023, boot
 * state `unavailable`) — no game, nothing written; main.tsx shows the retry screen. `unreadable`: the game refused the
 * save (ADR 024) — no game, nothing written; main.tsx shows «Збереження не відкривається».
 */
export async function initGame(): Promise<Game | RefusedBoot | null> {
  const game = await loadGame();
  if (game && !('kind' in game)) {
    const s = game.store.getState();
    await loadSavedLang(s.settings.lang);
    // A failure is the world's to show: its start waits for the table again, with its retry (App).
    await loadLandStrings(s.village.id).catch(() => undefined);
  }
  return game;
}

/** Waits between background tries of a language table that failed at start (ms); the next start tries anyway. */
export const LANG_RETRY_MS: readonly number[] = [5_000, 30_000, 120_000];

/**
 * Loads the saved language's table. If it fails the UI shows uk (`shownLang`) while the state — and so the save —
 * keeps the player's choice, and the table is tried again in the background; the UI switches when it arrives.
 */
export async function loadSavedLang(
  lang: Lang,
  load: (lang: Lang) => Promise<void> = loadLang,
  retryMs: readonly number[] = LANG_RETRY_MS,
): Promise<void> {
  try {
    await load(lang);
  } catch (error) {
    console.error('language %s failed to load; showing uk and retrying', lang, error);
    const retry = (attempt: number): void => {
      const wait = retryMs[attempt];
      if (wait === undefined) return;
      setTimeout(() => {
        load(lang).catch(() => {
          retry(attempt + 1);
        });
      }, wait);
    };
    retry(0);
  }
}

async function loadGame(): Promise<Game | RefusedBoot | null> {
  // Dev/test: main.tsx loaded the debug chunk before calling this.
  const debug = __CK_DEBUG__ ? debugModules() : null;
  const d = __CK_DEBUG__ && debug ? debug.game.parseGameDebug(window.location.search, import.meta.env.MODE) : null;
  if (__CK_DEBUG__ && debug && d) {
    const { FROZEN_NOW, noVariants, noVisitors, presetState, showcaseTiers, tiersIgnoringUnlocks } = debug.game;
    if (d.preset || d.frozen) {
      const seed = d.seed ?? newSeed();
      const now = d.frozen ? () => FROZEN_NOW : Date.now;
      const base = d.preset
        ? presetState(d.preset, seed, now(), d.tier, d.land)
        : createInitialState({ seed, now: now() });
      const state = d.lang ? { ...base, settings: { ...base.settings, lang: d.lang } } : base;
      const saver = createSaver(memoryStorage(), null);
      const sceneTiers =
        d.preset === 'tiers'
          ? { sceneTiers: tiersIgnoringUnlocks }
          : d.preset === 'showcase'
            ? { sceneTiers: showcaseTiers, sceneVariants: noVariants, sceneVisitors: noVisitors }
            : {};
      const store = createStore(state);
      return {
        store,
        now,
        live: !d.frozen,
        ui: d.ui,
        saver,
        ...alerting(store, now, d.notify),
        notice: 'none',
        ...market(store, saver, now, d.ads, d.store),
        ...sceneTiers,
      };
    }
  }
  const now = Date.now;
  const boot = await bootGame(webStorage(), () => {
    const at = now();
    return createInitialState({ seed: quietSeed(newSeed, at), now: at });
  });
  if (boot === null || 'kind' in boot) return boot;
  const store = createStore(boot.state);
  return {
    store,
    now,
    live: true,
    ui: true,
    saver: boot.saver,
    ...alerting(store, now, d?.notify ?? 'off'),
    notice: boot.notice,
    ...market(store, boot.saver, now, d?.ads ?? 'off', d?.store ?? 'off'),
  };
}

/** The notifications of this page (ADR 027): web vs native at runtime. */
function alerting(store: GameStore, now: () => number, mode: NotifyMode): Pick<Game, 'notifications' | 'notifies'> {
  const native = isNative(nativeBridge());
  return {
    notifications:
      native || __CK_DEBUG__ ? import('./notifier.ts').then((m) => m.startNotifier(store, now, native, mode)) : null,
    notifies: native || (__CK_DEBUG__ && mode !== 'off'),
  };
}

/** Ads and purchases, web vs native at runtime (ADR 021): both read `noAds` from Play's live answer. */
function market(
  store: GameStore,
  saver: Saver,
  now: () => number,
  ads: AdsMode,
  mode: StoreMode,
): Pick<Game, 'ads' | 'purchases' | 'play'> {
  const live = playRights(store);
  const native = isNative(nativeBridge());
  let loading: Promise<Purchases> | undefined;
  const purchases = (): Promise<Purchases> =>
    (loading ??= import('../platform/store.ts').then(async (m) => {
      const p = m.startPurchases({
        store,
        saver,
        now,
        heard: live.heard,
        service: await m.storeService(mode, native),
      });
      p.reconcile().catch((error: unknown) => {
        console.error('the start check of purchases failed', error);
      });
      return p;
    })).catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return {
    ads: appAds(ads, live.rights, nativeBridge(), () =>
      import('../platform/admobNative.ts').then((m) => m.nativeAds(store, now, live.rights)),
    ),
    purchases,
    play: native || mode !== 'off',
  };
}
