// Dev/test game presets for screenshots (plan M1-17; M1-19 adds `showcase`). Only reached behind `__CK_DEBUG__`, so
// production drops it. URL values are untrusted: one known key, an allowlist of values, the shared length cap.
//   ?state=fresh|rich|mid|away|showcase — a new game (rich: with 1M ducats, its welcome beat seen), a mid-land farm, that farm back after 9 h away (the return window),
//                     or every plot built to the tier the M-ART scene shows (the e2e world shots use it)
//   ?state=raids      — the «Походи» block (M3-09; kept as the M3-16 preset: one away, one back, one relic): the mid farm whose army found a
//                     relic on 30-min raids (within a time budget), then squad 1 back from a 5-min scouting and squad 2
//                     on a 30-min one (back RAIDS_PRESET.leftMin after the preset's `now`) — all through the real actions
//   ?state=chests     — the chest window (M3-12): the same farm and army, squad 1 back from a 30-min raid that brings a
//                     relic, squad 2 back from a 30-min patrol (real actions; «Забрати все» opens one window for both)
//   ?state=culture    — the «Культура» tab (M4-12): the showcase farm (both branches open), all three heroes come
//                     through their beats (15 raids won by real actions), a few nodes learned and the otaman levelled
//   ?state=tiers&tier=N — every building at visual tier N (0 = empty plots … 6; the Sich tops out at IV, plan M2-05),
//                     locked ones too (the church at I–II: the scene ignores unlock conditions); invalid N: the top tier
//   ?state=luh        — land 2 (M5-14): a floodplain mid game moved from a bloomed Khortytsia — buildings and the Sich
//                     part built, the nets at step 2 with one net ready and one set (real `setNets`)
//   ?state=bloom      — the «Край» tab at the Bloom (M5-15): land 1 with every building at the Bloom's levels, the
//                     storms weathered, ≈ 1.2e13 ducats earned (≈ 55 regalia on a move); its beats seen
//   ?state=moved      — the legacy tree with regalia to spend (M5-16): `bloom` moved on by the real `resettle` — land 2
//                     fresh, ≈ 55 regalia, Khortytsia a land of the kin; land 2's first beat seen
//   ?state=festive    — the M8-14 scene (land from `?land=`): the showcase village with the starter pack and a basket
//                     bought, the land's cosmetic set bought, everything of the land worn, the third raid slot bought;
//                     squads 1–2 back with their chests, squad 3 away and hurried (back ≈ 1 min after `now`), the fair
//                     day running (real `grantPurchase`/`buyCosmetic`/`buySink`/`equipCosmetic`/`adReward` actions)
//   ?state=starter    — the same village (land from `?land=`) with only the starter pack bought and worn
//   ?state=news       — the `daily` village on its 5th game day (M6-15): a news waits (which one: `?seed=`), some
//                     achievements to claim and one claimed
//   ?land=<id>        — the land of `fresh`, `rich`, `tiers`, `festive` and `starter` (M5-14: `state=tiers&land=velykyi-luh`);
//                     others ignore it
//   ?freeze           — the game clock stands still (no loop) at FROZEN_NOW, so numbers and the wind are fixed
//   ?seed=<n>         — the game seed (the same param seeds the cosmetic RNG)
//   ?lang=uk|en       — the starting language
//   ?ui=0             — no DOM UI: world-only screenshots (the e2e helper adds it unless a test asks for ui=1)
import { BLOOM, TIER_LEVELS } from '../../content/economy.ts';
import { COSMETICS } from '../../content/monetization.ts';
import { COSMETIC_SETS } from '../../content/products.ts';
import { applyAny } from '../../core/action-groups.ts';
import type { Action } from '../../core/actions.ts';
import { applyPrestige } from '../../core/systems/prestige.ts';
import { applyNets } from '../../core/systems/village-mechanics/nets-actions.ts';
import { advance } from '../../core/advance.ts';
import { SICH_BUILDINGS } from '../../content/sich.ts';
import { landOf, type VillageId } from '../../content/lands.ts';
import { SICH_BUILDING_IDS } from '../../content/sich.ts';
import { Big } from '../../core/big.ts';
import { withLevels } from '../../core/levels.ts';
import { createInitialState, freshVillage, LANGS, type GameState, type Lang } from '../../core/state.ts';
import { newQuests } from '../../core/systems/quests.ts';
import { dueBeats } from '../../core/systems/story.ts';
import type { GameStore } from '../../core/store.ts';
import { newSeed } from '../../platform/loop.ts';
import type { Saver } from '../../platform/saves.ts';
import type { Transfer, TransferRefusal, TransferResult } from '../../platform/transfer.ts';
import { tier, type BuyMode } from '../../core/economy.ts';
import { bestBuy } from '../../core/hint-selectors.ts';
import { maxCossacks, sichUnlocked } from '../../core/modifiers.ts';
import { visualTiers, type VisualTiers } from '../../core/selectors.ts';
import { applyOffline } from '../../core/offline.ts';
import type { NotifyMode, PlannedNotification } from '../../platform/notifications.ts';
import type { AdsMode } from '../../platform/ads.ts';
import type { StoreMode } from '../../platform/store.ts';
import type { Prefs } from '../../platform/prefs.ts';
import type { Notifier } from '../notifier.ts';
import type { PrefsPatch, PrefsStore } from '../prefs.ts';
import { isDebugMode } from '../../render/debug/modes.ts';
import { MAX_PARAM_LENGTH, parseDebugParams } from '../../render/debug/params.ts';

const OFF_FLAGS: readonly string[] = ['0', 'false'];

export const PRESETS = [
  'fresh',
  'rich',
  'mid',
  'away',
  'showcase',
  'tiers',
  'raids',
  'chests',
  'culture',
  'luh',
  'bloom',
  'moved',
  'daily',
  'return2',
  'news',
  'festive',
  'starter',
] as const;
export type Preset = (typeof PRESETS)[number];

/** `?state=away`: 9 h, over the 8 h offline limit, so the window shows the cap. */
const AWAY_MS = 9 * 3600_000;

/**
 * 2026-06-01 12:10 UTC: the fixed game clock of `?freeze`. Chosen so that seed 1 (every @screens shot) has a breeze —
 * the wind the M-ART frames were judged with (render WIND_STRENGTH.breeze); a pinned test keeps it so.
 */
export const FROZEN_NOW = 1_780_315_800_000;

export interface GameDebug {
  readonly preset: Preset | null;
  readonly frozen: boolean;
  readonly seed: number | null;
  /** false: `?ui=0`. */
  readonly ui: boolean;
  /** `?lang=uk|en`: the starting language (screenshots of a window that covers the settings). */
  readonly lang: Lang | null;
  /** `?tier=N` for `state=tiers`: 0 … the farm's top tier (TIER_LEVELS.farm.length). */
  readonly tier: number;
  /** `?land=<id>` (M5-14): the land of `fresh`, `rich` and `tiers`. */
  readonly land: VillageId;
  /** `?ads=off|ready|fail|dismiss|noads` (M8-07): the web ads mock; `off` (production's) when absent. */
  readonly ads: AdsMode;
  /** `?store=off|ok|pending|fail|refund|kill-before-save|kill-before-finish` (M8-11): the web store mock; `off` when absent. */
  readonly store: StoreMode;
  /** `?notify=off|ask|denied` (M6-12): the notifications' mock; `off` (no word of them, as the web) when absent. */
  readonly notify: NotifyMode;
  /**
   * `?audio=on|off` (M7-03, Q12): load the audio chunk on the first gesture. Default on in development, off in the test
   * build (the e2e never load it unless a spec asks); production has no param and always loads it.
   */
  readonly audio: boolean;
}

const ADS_MODES: readonly AdsMode[] = ['off', 'ready', 'fail', 'dismiss', 'noads', 'privacy'];
const STORE_MODES: readonly StoreMode[] = [
  'off',
  'ok',
  'pending',
  'fail',
  'refund',
  'kill-before-save',
  'kill-before-finish',
];
const NOTIFY_MODES: readonly NotifyMode[] = ['off', 'ask', 'denied'];
const TOP_TIER = TIER_LEVELS.farm.length;
const NO_DEBUG: GameDebug = {
  preset: null,
  frozen: false,
  seed: null,
  ui: true,
  lang: null,
  tier: TOP_TIER,
  land: 'khortytsia',
  ads: 'off',
  store: 'off',
  notify: 'off',
  audio: true,
};

export function parseGameDebug(search: string, mode: string): GameDebug {
  // Second line of defence (the caller is already behind __CK_DEBUG__): a release mode reads nothing.
  if (!isDebugMode(mode)) return NO_DEBUG;
  const render = parseDebugParams(search, mode);
  const query = new URLSearchParams(search);
  const raw = query.get('state');
  const preset = raw !== null && raw.length <= MAX_PARAM_LENGTH ? (PRESETS.find((p) => p === raw) ?? null) : null;
  if (raw !== null && preset === null) console.warn('debug param state=%o is invalid; using a new game', raw);
  const ui = !OFF_FLAGS.includes(query.get('ui') ?? '');
  const lang = LANGS.find((l) => l === query.get('lang')) ?? null;
  // Allowlist of whole tiers 0…top: the raw value is only compared, never parsed.
  const rawTier = query.get('tier');
  const tier = Array.from({ length: TOP_TIER + 1 }, (_, n) => n).find((n) => String(n) === rawTier);
  if (preset === 'tiers' && tier === undefined)
    console.warn('debug param tier=%o is invalid; using the top tier', rawTier);
  return {
    preset,
    frozen: render.freeze !== false,
    seed: render.seed,
    ui,
    lang,
    tier: tier ?? TOP_TIER,
    land: render.land ?? 'khortytsia',
    ads: ADS_MODES.find((m) => m === query.get('ads')) ?? 'off',
    store: STORE_MODES.find((m) => m === query.get('store')) ?? 'off',
    notify: NOTIFY_MODES.find((m) => m === query.get('notify')) ?? 'off',
    audio: query.get('audio') === 'on' || (query.get('audio') !== 'off' && mode !== 'test'),
  };
}

/** Window onto the game for e2e (dev/test builds only; `pnpm check:dist` fails if it reaches dist/). */
export interface GameDebugHandle {
  /** The current state as its save JSON (Big → string), for `validateState` on the test side. */
  readonly state: () => string;
  /**
   * A player action through the store, as the UI would send it (M2-24: claiming a quest before its UI, M2-25). The
   * core still validates it; returns the event types it produced. Only `Action`s reach the store, and none of them grants
   * an ad reward or a purchase (those come from the SDK/billing callbacks, M8), so the hook cannot bypass those gates.
   */
  readonly dispatch: (action: Action) => readonly string[];
  /** The notifications planned now (M3-16, M6-12), in `at` order; none before `prefs.notify` is `on`. */
  readonly notifications: () => readonly PlannedNotification[];
  /** The row core `bestBuy` marks «Найвигідніше» for `mode` now (UI-10: e2e checks the sheet shows that one row). */
  readonly bestBuy: (mode: BuyMode) => string | null;
  /**
   * The device prefs (UI-03, ADR 016): read them, or change them live as the settings page does (UI-12) — specs set
   * the text size this way (the store re-validates the patch; a debug page keeps prefs in memory, a normal page writes
   * `ck.prefs`).
   */
  readonly prefs: { readonly get: () => Prefs; readonly set: (patch: PrefsPatch) => void };
  /**
   * Export / import / reset (UI-05) through the same `platform/transfer.ts` the settings page uses (UI-12; its own
   * instance): the page's saver, so a normal page writes `ck.save_a/b` and a debug preset only memory. Async: the
   * module is a lazy chunk loaded on the first call — it reads saves, and the save code is never in the start (ADR 023).
   */
  readonly transfer: {
    readonly exportText: () => Promise<string>;
    /** The confirmation summary, ducats as their save string (JSON-safe for `page.evaluate`). */
    readonly checkImport: (
      text: string,
    ) => Promise<
      | { readonly ok: true; readonly land: string; readonly ducats: string; readonly lastSeen: number }
      | { readonly ok: false; readonly reason: TransferRefusal }
    >;
    readonly importGame: (text: string) => Promise<TransferResult>;
    readonly resetGame: () => Promise<TransferResult>;
  };
}

declare global {
  interface Window {
    __CK_GAME__?: GameDebugHandle;
  }
}

/** Exposes `store` as `window.__CK_GAME__`; returns the uninstall function. */
export function installGameDebug(
  store: GameStore,
  now: () => number,
  notifier: Promise<Pick<Notifier, 'planned'>> | null,
  prefs: Pick<PrefsStore, 'get' | 'set'>,
  saver: Saver,
  /** The app's language loader (`ui/game.ts` `loadSavedLang`): passed in, so this module never imports `i18n/`. */
  loadLang: (lang: Lang) => Promise<void>,
  /** The land strings' loader (`i18n/lands.ts`), passed in for the same reason. */
  loadLand: (id: VillageId) => Promise<void>,
): () => void {
  // One `import()` for the module (ui.md: `__vite__mapDeps`); one instance, made on the first call.
  let made: Promise<{
    readonly module: typeof import('../../platform/transfer.ts');
    readonly transfer: Transfer;
  }> | null = null;
  const load = () =>
    (made ??= import('../../platform/transfer.ts').then((module) => ({
      module,
      transfer: module.createTransfer({ store, saver, loadLang, loadLand, newSeed, now }),
    })));
  let planned: Notifier['planned'] = () => [];
  notifier?.then(
    (n) => {
      planned = n.planned;
    },
    () => undefined,
  );
  const handle: GameDebugHandle = {
    state: () => JSON.stringify(store.getState()),
    dispatch: (action) => store.run((s, n) => applyAny(s, action, n), now()).map((e) => e.type),
    notifications: () => planned(),
    bestBuy: (mode) => bestBuy(store.getState(), mode),
    prefs: {
      get: () => prefs.get(),
      set: (patch) => {
        prefs.set(patch);
      },
    },
    transfer: {
      exportText: async () => (await load()).module.exportText(store.getState()),
      checkImport: async (text) => {
        const r = (await load()).transfer.checkImport(text);
        return r.ok ? { ok: true, ...r.summary, ducats: r.summary.ducats.toString() } : r;
      },
      importGame: async (text) => (await load()).transfer.importGame(text),
      resetGame: async () => (await load()).transfer.resetGame(),
    },
  };
  window.__CK_GAME__ = handle;
  // Mock analytics (SPEC §13, M5-18): a lazy chunk of its own, so the test build's start scripts do not grow; events
  // before it arrives are not logged (a dev mock). Production has none of it (this module is debug-only).
  let stopAnalytics: (() => void) | null = null;
  let gone = false;
  import('../../platform/analytics.ts')
    .then((a) => {
      if (!gone) stopAnalytics = a.startAnalytics(store, a.devAnalytics());
    })
    .catch((error: unknown) => {
      console.warn('analytics: the mock did not load', error);
    });
  return () => {
    gone = true;
    stopAnalytics?.();
    if (window.__CK_GAME__ === handle) delete window.__CK_GAME__;
  };
}

/**
 * Every plot at the tier the M-ART scene was made at: the potter's khata III (level 25), the windmill; in the Sich the
 * second kurin, cannon and tower and the belfry (Sich tier II = level 10). The church needs every farm building at 25.
 */
/**
 * The host of `showcase` and `tiers` (≥ the 16 the scene shows, plan Q11), held to what the food feeds (M2-30): play
 * never hires past `maxCossacks` (`canHire`), so showcase has 37, tiers I and II 2 and 21.
 */
const SHOWCASE_ARMY = 40;

const fedHost = (s: GameState): GameState => ({ ...s, army: { infantry: Math.min(SHOWCASE_ARMY, maxCossacks(s)) } });

function showcase(s: GameState): GameState {
  const farm = Object.fromEntries(Object.keys(s.village.levels).map((id) => [id, 25]));
  const sich = Object.fromEntries(Object.keys(s.village.sichLevels).map((id) => [id, id === 'cannonry' ? 0 : 10]));
  return fedHost({
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(2.5e9), glory: Big.from(4_200) },
    village: { ...withLevels(s.village, farm), sichLevels: { ...s.village.sichLevels, ...sich } },
  });
}

/**
 * Every building at visual tier `n` (plan M2-05): the level where tier n starts (content TIER_LEVELS), the Sich capped
 * at its top tier. A Sich building the game keeps locked has no level (M2-30: play cannot buy it) — the church below
 * farm level 25, one held back for a later land; the scene shows the church anyway through `tiersIgnoringUnlocks`.
 */
function atTier(s: GameState, n: number): GameState {
  const level = (levels: readonly number[]): number => (n === 0 ? 0 : (levels[Math.min(n, levels.length) - 1] ?? 0));
  const village = withLevels(
    s.village,
    Object.fromEntries(landOf(s.village.id).buildingIds.map((id) => [id, level(TIER_LEVELS.farm)])),
  );
  const facts = { village };
  const sich = Object.fromEntries(
    SICH_BUILDINGS.map((b) => [b.id, sichUnlocked(b, facts) ? level(TIER_LEVELS.sich) : 0]),
  );
  // A full host on the scene (M2-19): the Sich's people at the tier shown — its guards, both fires — as with `showcase`.
  return fedHost({ ...s, village: { ...village, sichLevels: { ...village.sichLevels, ...sich } } });
}

/**
 * `?state=tiers` only: every Sich building of the land at the Sich's tier, even one the game keeps locked and the
 * preset leaves unbuilt (the church before farm level 25). Buildings of a later land stay empty.
 */
export function tiersIgnoringUnlocks(s: GameState): VisualTiers {
  const land = landOf(s.village.id).number;
  const out = { ...visualTiers(s) };
  const sichTier = Math.max(...SICH_BUILDINGS.map((b) => tier(s.village.sichLevels[b.id], TIER_LEVELS.sich)));
  for (const b of SICH_BUILDINGS) {
    const later = b.unlock.kind === 'land' && b.unlock.land > land;
    out[b.id] = later ? 0 : sichTier;
  }
  return out;
}

/**
 * `?state=showcase` only: the M-ART scene as it was judged — the windmill drawn at tier I (its M-ART sprite), though
 * the preset levels it to 25 with the rest of the farm (the church needs that). M2-07 drew the windmill's later tiers.
 */
export function showcaseTiers(s: GameState): VisualTiers {
  const out = visualTiers(s);
  return { ...out, windmill: Math.min(out.windmill, 1) };
}

/** `?state=showcase` only: no cosmetic plot variants (plan M2-10) — the M-ART frames were judged without them. */
export const noVariants = (): null => null;

/** `?state=showcase` only: no visitors (plan M2-21) — the M-ART scene, and the people shots taken on it, stay as judged. */
export const noVisitors = (): null => null;

const MIN_MS = 60_000;
/**
 * `?state=raids`: the army hired up to `infantry` (30-min raids start from 10 power), raids of 30 min until a relic is
 * found (the pity makes it the 4th success at the latest; at chance 0.6 that is well inside `historyMin`), within a
 * time budget that leaves room for the two final starts — then squad 1 sent on a 5-min scouting `backMin` before
 * `now`'s 5 minutes ran out and squad 2 on a 30-min patrol that is back `leftMin` after `now`.
 */
const RAIDS_PRESET = { infantry: 12, historyMin: 12 * 60, backMin: 3, leftMin: 18 } as const;

function withRaids(seed: number, now: number): GameState {
  const m30 = 30 * MIN_MS;
  const m5 = 5 * MIN_MS;
  // The two final starts: squad 2's patrol (back `leftMin` after now), then squad 1's scouting (back `backMin` before).
  const patrolAt = now - m30 + RAIDS_PRESET.leftMin * MIN_MS;
  const scoutAt = now - m5 - RAIDS_PRESET.backMin * MIN_MS;
  let t = now - RAIDS_PRESET.historyMin * MIN_MS;
  let s = presetState('mid', seed, t);
  const step = (action: Action, at: number): void => {
    s = applyAny(s, action, at).state;
  };
  step({ type: 'hire', n: RAIDS_PRESET.infantry - s.army.infantry }, t);
  // 30-min raids on squad 1 until a relic comes, while one more still ends before the final starts (time budget).
  while (s.relics.length === 0 && t + m30 <= patrolAt) {
    step({ type: 'startRaid', slot: 0, tier: 'm30' }, t);
    t += m30;
    step({ type: 'claimRaid', slot: 0 }, t);
  }
  step({ type: 'startRaid', slot: 1, tier: 'm30' }, patrolAt);
  step({ type: 'startRaid', slot: 0, tier: 'm5' }, scoutAt);
  return advance(s, now).state;
}

/**
 * `?state=chests`: 30-min raids on squad 1 until one rolls a relic (the roll is made at the start; the pity makes it
 * the 4th success at the latest) — that one is left unclaimed — then squad 2's patrol; both back by `now`.
 */
function withChests(seed: number, now: number): GameState {
  const m30 = 30 * MIN_MS;
  const lastStart = now - m30 - MIN_MS;
  let t = now - RAIDS_PRESET.historyMin * MIN_MS;
  let s = presetState('mid', seed, t);
  const step = (action: Action, at: number): void => {
    s = applyAny(s, action, at).state;
  };
  step({ type: 'hire', n: RAIDS_PRESET.infantry - s.army.infantry }, t);
  for (; t <= lastStart; t += m30) {
    step({ type: 'startRaid', slot: 0, tier: 'm30' }, t);
    const x = s.raids.slots[0];
    if (x?.kind === 'running' && x.raid.loot.relic !== null) break;
    step({ type: 'claimRaid', slot: 0 }, t + m30);
  }
  step({ type: 'startRaid', slot: 1, tier: 'm30' }, lastStart);
  return advance(s, now).state;
}

/**
 * `?state=culture` (M4-12): the showcase farm (the tavern and the church stand: both branches open; Майдан 10 and
 * шинок 10 brought the otaman and the kobzar), then 5-min scoutings won one after another until the kharakternyk comes
 * (`raidsWon` of his beat), the glory store filled over `fillMin`, and a few purchases through the real actions: the
 * root of each branch, one more rank of «Думи», the otaman three levels
 * (×1 each). The glory left buys the next level of every hero at ×1, not at ×10 (the picker's refusal shows). The kobzar and the kharakternyk stay at level 1.
 */
const CULTURE_PRESET = { fillMin: 6 * 60, raidsMin: 3 * 60, otamanLevels: 3 } as const;

function withCulture(seed: number, now: number): GameState {
  const m5 = 5 * MIN_MS;
  let t = now - (CULTURE_PRESET.fillMin + CULTURE_PRESET.raidsMin) * MIN_MS;
  let s = presetState('showcase', seed, t);
  const step = (action: Action, at: number): void => {
    s = applyAny(s, action, at).state;
  };
  const end = t + CULTURE_PRESET.raidsMin * MIN_MS;
  while (s.heroes.kharakternyk === undefined && t + m5 <= end) {
    step({ type: 'startRaid', slot: 0, tier: 'm5' }, t);
    t += m5;
    step({ type: 'claimRaid', slot: 0 }, t);
  }
  s = advance(s, now).state;
  step({ type: 'buyCulture', id: 'music.dumy' }, now);
  step({ type: 'buyCulture', id: 'customs.vechornytsi' }, now);
  step({ type: 'buyCulture', id: 'music.dumy' }, now);
  for (let i = 0; i < CULTURE_PRESET.otamanLevels; i += 1) step({ type: 'levelHero', id: 'otaman', mode: 1 }, now);
  return s;
}

/**
 * `?state=daily` (M8-08): the showcase village on its 3rd day — the calendar's day 2 taken yesterday, today's waiting;
 * `purchases` buys this morning (the daily quests that count them move); squad 1 back from a 5-min scouting, squad 2
 * on one; the fair built (no fair running). Ads are offered from the game's 2nd day (§4.5), so `?ads=ready` shows every
 * «▶». `?state=return2`: the same game back after `AWAY_MS` — a return window past the first day («▶ ×2»).
 */
export const DAILY_PRESET = { purchases: 30, backMin: 3, leftMin: 3 } as const;

function withDaily(seed: number, now: number): GameState {
  const day = 24 * 60 * MIN_MS;
  const m5 = 5 * MIN_MS;
  let s = presetState('showcase', seed, now - 2 * day - 2 * 60 * MIN_MS);
  const step = (action: Action, at: number): void => {
    const r = applyAny(s, action, at);
    if (r.events.some((e) => e.type === 'ActionRejected')) throw new Error(`state=daily: ${action.type} refused`);
    s = r.state;
  };
  step({ type: 'claimCalendar' }, now - day);
  const shopAt = now - 60 * MIN_MS;
  for (let i = 0; i < DAILY_PRESET.purchases; i += 1) step({ type: 'buyBuilding', id: 'field', mode: 1 }, shopAt);
  step({ type: 'startRaid', slot: 0, tier: 'm5' }, now - m5 - DAILY_PRESET.backMin * MIN_MS);
  step({ type: 'startRaid', slot: 1, tier: 'm5' }, now - m5 + DAILY_PRESET.leftMin * MIN_MS);
  return advance(s, now).state;
}

/**
 * `?state=news` (M6-15): the `daily` village `days` later — past the first day of news, today's waiting — with the facts
 * of a week of play: achievements to claim, under way, and one claimed.
 */
export const NEWS_PRESET = { days: 2, stats: { taps: 640, storks: 4 }, claimed: 'purchases10' } as const;

function withNews(seed: number, now: number): GameState {
  const from = now - NEWS_PRESET.days * 24 * 60 * MIN_MS;
  const s = advance(withDaily(seed, from), now).state;
  const played = { ...s, stats: { ...s.stats, ...NEWS_PRESET.stats } };
  const r = applyAny(played, { type: 'claimAchievement', id: NEWS_PRESET.claimed }, now);
  if (r.events.some((e) => e.type === 'ActionRejected')) throw new Error('state=news: the claim refused');
  return r.state;
}

/**
 * `?state=festive` / `?state=starter` (M8-14): the showcase village of `land` played on for an afternoon. `starter`:
 * the starter pack bought and both its pieces worn. `festive`: also a basket of pysanky, the land's own set and the
 * third raid slot bought; the starter рушник and the land's banner and overlays worn; squads 1–2 back from 5-min
 * scoutings (two chests on the maidan), squad 3 sent `hurryMin + apartMin` before `now` and hurried `hurryMin` before
 * (back ≈ 1 min after `now`, live); the fair day started `fairMin` before `now`. Ads come with `proof: 'rewarded'`, as
 * the platform sends them after the SDK's reward.
 */
export const FESTIVE_PRESET = {
  /** The village is bought and dressed this long before `now`. */
  shopMin: 60,
  /** Squad 1 leaves this long before `now`; squad 2 `apartMin` later (both 5-min scoutings, back before `now`). */
  backMin: 10,
  apartMin: 1,
  fairMin: 5,
  /** Squad 3 is hurried this long before `now`, `apartMin` after it left. */
  hurryMin: 1,
} as const;

/** A purchase token hash of the preset (64 hex, as the platform's SHA-256): `kind` and the seed, zero-padded. */
const presetToken = (kind: number, seed: number): string =>
  `${kind.toString(16)}${(seed >>> 0).toString(16)}`.padStart(64, '0');

function withFestive(preset: 'festive' | 'starter', seed: number, now: number, land: VillageId): GameState {
  const start = now - FESTIVE_PRESET.shopMin * MIN_MS;
  let s = played(showcase(inLand(createInitialState({ seed, now: start }), land)));
  const step = (action: Action, at: number): void => {
    const r = applyAny(s, action, at);
    if (r.events.some((e) => e.type === 'ActionRejected'))
      throw new Error(`state=${preset}: ${action.type} refused (${JSON.stringify(r.events)})`);
    s = r.state;
  };
  step({ type: 'grantPurchase', productId: 'starter', tokenHash: presetToken(1, seed), acknowledged: false }, start);
  step({ type: 'equipCosmetic', slot: 'house', id: 'starter.rushnyk' }, start);
  if (preset === 'starter') {
    step({ type: 'equipCosmetic', slot: 'banner', id: 'starter.banner' }, start);
    return advance(s, now).state;
  }
  step({ type: 'grantPurchase', productId: 'basketL', tokenHash: presetToken(2, seed), acknowledged: false }, start);
  step({ type: 'buyCosmetic', set: land }, start);
  for (const id of COSMETIC_SETS[land].items) step({ type: 'equipCosmetic', slot: COSMETICS[id].slot, id }, start);
  step({ type: 'buySink', id: 'raidSlot' }, start);
  step({ type: 'startRaid', slot: 0, tier: 'm5' }, now - FESTIVE_PRESET.backMin * MIN_MS);
  step({ type: 'startRaid', slot: 1, tier: 'm5' }, now - (FESTIVE_PRESET.backMin - FESTIVE_PRESET.apartMin) * MIN_MS);
  step({ type: 'adReward', placement: 'fair', proof: 'rewarded' }, now - FESTIVE_PRESET.fairMin * MIN_MS);
  const hurryAt = now - FESTIVE_PRESET.hurryMin * MIN_MS;
  step({ type: 'startRaid', slot: 2, tier: 'm5' }, hurryAt - FESTIVE_PRESET.apartMin * MIN_MS);
  step({ type: 'adReward', placement: 'raidHurry', ref: 2, proof: 'rewarded' }, hurryAt);
  return advance(s, now).state;
}

/** `?state=bloom` (M5-15): land 1 at its Bloom (the Bloom's own levels, the land's storm goal), the lifetime it earned. */
export const BLOOM_PRESET = { lifetimeDucats: 1.2e13, ducats: 4e9, glory: 6e4 } as const;

function withBloom(s: GameState): GameState {
  const v = s.village;
  if (v.id !== 'khortytsia') throw new Error('state=bloom: land 1 expected');
  const goal = landOf(v.id).bloomGoal;
  const farm = Object.fromEntries(Object.keys(v.levels).map((id) => [id, BLOOM.farmLevel]));
  const sich = Object.fromEntries(
    SICH_BUILDINGS.map((b) => [b.id, sichUnlocked(b, { village: withLevels(v, farm) }) ? BLOOM.sichLevel : 0]),
  );
  return played(
    fedHost({
      ...s,
      currencies: { ...s.currencies, ducats: Big.from(BLOOM_PRESET.ducats), glory: Big.from(BLOOM_PRESET.glory) },
      village: withLevels(
        {
          ...v,
          sichLevels: { ...v.sichLevels, ...sich },
          lifetimeDucats: Big.from(BLOOM_PRESET.lifetimeDucats),
          mechanic: { ...v.mechanic, stormsSurvived: goal.storms },
        },
        farm,
      ),
    }),
  );
}

/** `?state=moved` (M5-16): the Bloom's game after the real move — what a player holds on entering land 2. */
function withMoved(s: GameState, now: number): GameState {
  const r = applyPrestige(s, { type: 'resettle' }, now);
  if (r.events.some((e) => e.type === 'ActionRejected')) throw new Error('state=moved: resettle refused');
  const m = r.state;
  // The new land's greeting counts as seen: its window would cover the tab the preset is for.
  return { ...m, story: { seen: [...m.story.seen, ...dueBeats(m, m.story.seen).map((b) => b.id)] } };
}

/** Land 2's mid game (`?state=luh`): levels of the floodplain and the island Sich, the catch at step 2. */
export const LUH_PRESET = {
  levels: { hayfield: 32, cattle: 26, bort: 14, smokehouse: 10, reeds: 3, boatyard: 2 },
  sich: { kurins: 3, walls: 2, maidan: 1, special: 1 },
  catchTotal: 40,
  /** The ready net went out this long before `now` (an hour's тоня), the set one this long (four hours'). */
  readyAgoMin: 75,
  setAgoMin: 20,
} as const;

/**
 * `s` moved to `land` for a debug preset (M5-14): the land's fresh village and purse, its chain from the first step,
 * and — past land 1 — Khortytsia among the lands of the kin (bloomed at the move, every building at 50, the Sich at 25).
 */
export function inLand(s: GameState, land: VillageId): GameState {
  if (land === s.village.id) return s;
  const from = landOf(s.village.id);
  const village = freshVillage(land);
  const at = s.time.lastSeen;
  return {
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(landOf(land).start.ducats) },
    village,
    completedVillages: [
      {
        id: from.id,
        levels: from.buildingIds.map(() => 50),
        sichLevels: SICH_BUILDING_IDS.map(() => 25),
        bloomedAt: at,
      },
    ],
    stats: { ...s.stats, resettles: 1 },
    quests: { ...s.quests, chain: newQuests({ village, stats: s.stats }, s.seed, at, s.settings.tzOffsetMin).chain },
  };
}

/** `?state=luh`: land 2's mid game with both nets out — one ready to haul, one set (real `setNets` actions). */
function withLuh(seed: number, now: number): GameState {
  const start = now - LUH_PRESET.readyAgoMin * MIN_MS;
  const s0 = inLand(createInitialState({ seed, now: start }), 'velykyi-luh');
  const v = s0.village;
  if (v.id !== 'velykyi-luh') throw new Error('state=luh: not in land 2');
  let s = played({
    ...s0,
    currencies: { ...s0.currencies, ducats: Big.from(2e6), glory: Big.from(900) },
    village: withLevels(
      {
        ...v,
        sichLevels: { ...v.sichLevels, ...LUH_PRESET.sich },
        mechanic: { ...v.mechanic, catchTotal: LUH_PRESET.catchTotal },
      },
      LUH_PRESET.levels,
    ),
    army: { infantry: 8 },
  });
  const set = (slot: number, tone: 'h1' | 'h4', at: number): void => {
    const r = applyNets(s, { type: 'setNets', slot, tone }, at);
    if (r.events.some((e) => e.type === 'ActionRejected'))
      throw new Error(`state=luh: setNets ${String(slot)} refused`);
    s = r.state;
  };
  set(0, 'h1', start);
  set(1, 'h4', now - LUH_PRESET.setAgoMin * MIN_MS);
  return advance(s, now).state;
}

/** The state of `preset` at `now` with `seed` (`tier`: the visual tier of `state=tiers`; `land`: see `GameDebug`). */
export function presetState(
  preset: Preset,
  seed: number,
  now: number,
  tier = TOP_TIER,
  land: VillageId = 'khortytsia',
): GameState {
  if (preset === 'raids') return withRaids(seed, now);
  if (preset === 'chests') return withChests(seed, now);
  if (preset === 'culture') return withCulture(seed, now);
  if (preset === 'luh') return withLuh(seed, now);
  if (preset === 'away') return applyOffline(presetState('mid', seed, now - AWAY_MS), now).state;
  if (preset === 'daily') return withDaily(seed, now);
  if (preset === 'return2') return applyOffline(withDaily(seed, now - AWAY_MS), now).state;
  if (preset === 'news') return withNews(seed, now);
  if (preset === 'festive' || preset === 'starter') return withFestive(preset, seed, now, land);
  const any = createInitialState({ seed, now });
  const s = preset === 'fresh' || preset === 'rich' || preset === 'tiers' ? inLand(any, land) : any;
  if (preset === 'fresh') return s;
  // Nothing built yet, but a purse for the first buildings (e2e: a purchase puts a building on its empty plot). The
  // welcome beat («Берег Дніпра») counts as seen: its modal (M2-25) would cover the first purchase of every rich shot.
  if (preset === 'rich')
    return earned({
      ...s,
      currencies: { ...s.currencies, ducats: Big.from(1e6), glory: Big.from(1e3) },
      story: { seen: dueBeats(s, s.story.seen).map((b) => b.id) },
    });
  if (preset === 'showcase') return played(showcase(s));
  if (preset === 'bloom') return withBloom(s);
  if (preset === 'moved') return withMoved(withBloom(s), now);
  if (preset === 'tiers') return played(atTier(s, tier));
  return played({
    ...s,
    currencies: { ...s.currencies, ducats: Big.from(48_500), glory: Big.from(140) },
    village: {
      ...withLevels(s.village, { field: 32, garden: 26, apiary: 14, windmill: 10, potter: 3 }),
      sichLevels: { ...s.village.sichLevels, kurins: 3, walls: 2, maidan: 1 },
    },
    army: { infantry: 6 },
  });
}

/**
 * A preset of a game already played (M2-22): its Cossacks counted as hired and the story beats it has reached seen,
 * as the v1 → v2 migration does (levels bought = Σ levels) — the first click must not fire the beats (and their glory) of a past it never had.
 * Its quests start as the v2 → v3 migration starts them (M2-23): the chain on the first step not met yet. M2-30: one
 * purchase per building standing (the fewest that buy its levels), and its ducats earned (`earned`). M4-11: the heroes
 * its hero beats brought, at level 1.
 */
function played(s: GameState): GameState {
  const all = [...Object.values(s.village.levels), ...Object.values(s.village.sichLevels)];
  const stats = {
    ...s.stats,
    hires: s.army.infantry,
    purchases: all.filter((l) => l > 0).length,
    levelsBought: all.reduce((a, b) => a + b, 0),
  };
  const due = dueBeats({ ...s, stats }, s.story.seen);
  // A hero beat seen brings its hero at level 1, as `checkStory` does (M4-11): the save gate wants the opposite too.
  const heroes = { ...s.heroes };
  for (const b of due) if (b.reward?.kind === 'unlock') heroes[b.reward.hero] ??= 1;
  const quests = { ...s.quests, ...newQuests({ ...s, stats }, s.seed, s.time.maxSeen, s.settings.tzOffsetMin) };
  return earned({ ...s, stats, heroes, story: { seen: [...s.story.seen, ...due.map((b) => b.id)] }, quests });
}

/** The purse of a preset as income (M2-30): play only adds ducats through `lifetimeDucats`, past the start money. */
function earned(s: GameState): GameState {
  const income = s.currencies.ducats.sub(landOf(s.village.id).start.ducats);
  const lifetimeDucats = income.gt(s.village.lifetimeDucats) ? income : s.village.lifetimeDucats;
  return { ...s, village: { ...s.village, lifetimeDucats } };
}
