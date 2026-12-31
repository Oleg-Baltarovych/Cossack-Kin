// Root DOM UI: the Pixi world canvas with the HUD and the bottom panel over it (SPEC §6.1). The game was loaded before
// React started (ui/game.ts, main.tsx); here it runs: the loop while the page is visible, autosave, the world.
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
} from 'react';
import { RAID_UI_PRELOAD, SHEET } from '../content/juice.ts';
import { firstBuyTarget, inOnboarding } from '../core/selectors.ts';
import type { GameState } from '../core/state.ts';
import { startAutosave } from '../platform/autosave.ts';
import { webHaptics } from '../platform/haptics.ts';
import { driveGame, startHaptics } from '../platform/lifecycle.ts';
import type { WorldApp } from '../render/index.ts';
import { connectAppBack } from './backStack.ts';
import { BootNotice } from './components/BootNotice.tsx';
import { CoinFlight, type BuildingAt } from './components/CoinFlight.tsx';
import { DocumentLang } from './components/DocumentLang.tsx';
import { DocumentPhase } from './components/DocumentPhase.tsx';
import { Hud } from './components/Hud.tsx';
import { Panel, type Lead, type Reveal, type TabZone } from './components/Panel.tsx';
// The chest is a lazy chunk (M5-02); its sheet stays here, in the start CSS order (ui/raidChunks.ts).
import './components/RaidChest.module.css';
import { LazySlot, retryable } from './components/LazySlot.tsx';
import type { RaidMapProps } from './components/RaidMap.tsx';
import { ReturnModal } from './components/ReturnModal.tsx';
import { SourcesWindow } from './components/Sources.tsx';
import { StoryModal } from './components/StoryModal.tsx';
import { TapFeedback } from './components/TapFeedback.tsx';
import { TierBanner } from './components/TierBanner.tsx';
import { GroundTap } from './components/WorldControls.tsx';
import { WorldError } from './components/WorldError.tsx';
import type { LandViewProps } from './components/LandView.tsx';
import { debugModules } from './debug/loader.ts';
import { loadLandStrings } from '../i18n/lands.ts';
import { AdsContext, GuestSlot, HintSlot } from './adsHost.ts';
import { installAudio } from './audioHost.ts';
import { loadSavedLang, type Game } from './game.ts';
import type { Notifier } from './notifier.ts';
import { GameProvider, useGame, useGameEvent, useGameEvents } from './hooks/useGame.ts';
import { useDialogFocus } from './hooks/useDialogFocus.ts';
import { useWorld, type StartWorld } from './hooks/useWorld.ts';
import { LandViewContext, type ViewedLand } from './landView.ts';
import { endLoading } from './loading.ts';
import { lessMotion, onMotionChange } from './motion.ts';
import { PageWindowContext, usePageWindowCount, type PageWindowHost } from './pageWindow.ts';
import { appPrefs, usePrefs } from './prefs.ts';
import { NOTIFY_CARD, preloadRaidUi, RAID_CHEST } from './raidChunks.ts';
import { chestQueue, EMPTY_CHESTS } from './raidReveal.ts';
import { SourcesContext, type HudTopic } from './sources.ts';
import { EMPTY_QUEUE, shownBeat, storyQueue, type StoryLead } from './storyQueue.ts';
import { TransferHostContext, type TransferHost } from './transferHost.ts';
import styles from './App.module.css';

// The raid map is its own chunk (M4-14): a window never on screen at start, and the start scripts have a budget
// (check:dist, startup.spec). While it loads, or if it failed, an opaque plate stands where it will be.
const RAID_MAP = retryable<RaidMapProps>(() =>
  import('./components/RaidMap.tsx').then((m) => ({ default: m.RaidMap })),
);

// The land view (M5-19): its board and the view the world reads, one lazy chunk.
const landView = () => import('./components/LandView.tsx');
const LAND_VIEW = retryable<LandViewProps>(() => landView().then((m) => ({ default: m.LandView })));

/** The player has claimed a raid's loot at least once: «Сповіщати?» follows his own press, never a squad's return. */
const selectRaidClaimed = (s: GameState): boolean => s.stats.raidsDone > 0;
const selectFirstBuy = (s: GameState): boolean => firstBuyTarget(s) !== null;

export function App({ game }: { game: Game }) {
  const hostRef = useRef<HTMLDivElement>(null);

  // The loop runs while the page is visible; pausing it (hidden, pagehide) saves. The notifications (ADR 027) are planned
  // on that pause and cancelled on the way back; their chunk is asked for at boot, so leaving waits for no import.
  // One pulse per purchase or claim of the player's (UI-04, Q10), while the device pref allows it. Sound (ADR 025): the
  // `audio` chunk loads on the first gesture, if a slider is above 0; it reads the prefs and the store's batches (SFX,
  // M7-10) — one effect with the vibration (fewer start bytes, M7 Δ ≤ 400 B). `game` is made once per page
  // (`main.tsx`), so this runs once; a remount still makes one context (`startAudio` is once per page).
  // Dev/test: `?audio=off|on`.
  useEffect(() => {
    const prefs = appPrefs();
    const stopHaptics = startHaptics(
      game.store,
      webHaptics(navigator, () => prefs.get().vibration),
    );
    const stopAudio =
      __CK_DEBUG__ && debugModules()?.game.parseGameDebug(window.location.search, import.meta.env.MODE).audio === false
        ? undefined
        : installAudio(prefs, game.store);
    return () => {
      stopHaptics();
      stopAudio?.();
    };
  }, [game]);

  useEffect(() => {
    if (!game.live) return undefined;
    const save = (): void => {
      game.saver.save(game.store.getState());
    };
    let alerts: Notifier | undefined;
    let step: 'leave' | 'back' | undefined;
    const notify = (next: typeof step): void => {
      step = next;
      if (next) alerts?.[next]();
    };
    game.notifications?.then(
      (n) => {
        alerts = n;
        notify(step);
      },
      (error: unknown) => {
        console.warn('notifications: not loaded', error);
      },
    );
    const stopLoop = driveGame(game.store, {
      now: game.now,
      onPause: () => {
        save();
        notify('leave');
      },
      onResume: () => {
        notify('back');
      },
    });
    const stopAutosave = startAutosave(game.store, game.saver);
    return () => {
      stopAutosave();
      stopLoop();
      save();
    };
  }, [game]);

  useEffect(
    () =>
      __CK_DEBUG__
        ? debugModules()?.game.installGameDebug(
            game.store,
            game.now,
            game.notifications,
            appPrefs(),
            game.saver,
            loadSavedLang,
            loadLandStrings,
          )
        : undefined,
    [game],
  );

  // The world reads the game through the bridge (render/bridge.ts): events and selectors only. Pixi and the scene are a
  // lazy chunk (M2-04): the HUD and the panel paint first, the world joins when its code and atlases arrive.
  // One world per land (M5-14): a move to another land (`Resettled`, or an imported save of another land) tears the
  // world down — its atlases released — and starts the new land's, which comes up quiet (no `StateReplaced` parade).
  const subscribe = useCallback((listener: () => void) => game.store.subscribe(listener), [game]);
  const land = useSyncExternalStore(subscribe, () => game.store.getState().village.id);
  // A land of the kin on view (M5-19): the same teardown and start as a move, over a view of the game that only reads
  // (ui/landViewGame.ts). The board (LandView.tsx) ends it once the land is no land of the kin (a move, an import).
  const [view, setView] = useState<ViewedLand | null>(null);
  const startWorld = useCallback<StartWorld<WorldApp>>(
    async (host, signal) => {
      // The land's strings before its first frame (M5-15): `data-ready` never comes over raw keys; a failure is the
      // world's, with its retry.
      const strings = loadLandStrings(view?.land ?? game.store.getState().village.id);
      const render = await import('../render/index.ts');
      // A view of a land that is no longer the kin's draws nothing (null): the board is about to end the view.
      const seen = view ? (await landView()).viewGame(game.store, view.land) : game.store;
      await strings;
      return signal.aborted || !seen
        ? null
        : render.startWorld(host, seen, game.sceneTiers, game.sceneVariants, game.sceneVisitors, lessMotion(), signal);
    },
    // `land` and `view` only restart the world: startWorld reads the land from the store (M5-19: or the view).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `land` is a restart trigger, not a value read here
    [game, land, view],
  );
  const { world, failed, retry } = useWorld(hostRef, startWorld);
  // No world: the loading screen gives way to the game and the notice with its retry.
  useEffect(() => {
    if (failed) endLoading();
  }, [failed]);
  // «Менше руху» live (UI-03): the world follows every flip of the page's answer (prefs ⊕ system ⊕ `?still`).
  useEffect(() => {
    if (!world) return;
    world.setLessMotion(lessMotion());
    return onMotionChange(() => {
      world.setLessMotion(lessMotion());
    });
  }, [world]);

  // Play's start check (M8-11) once the world is up (or after the fallback): its chunk never competes with the world's.
  useEffect(() => {
    if (!game.live || !game.play) return undefined;
    const check = (): void => void game.purchases().catch(() => undefined);
    if (world) {
      check();
      return undefined;
    }
    const timer = setTimeout(check, RAID_UI_PRELOAD.fallbackMs);
    return () => {
      clearTimeout(timer);
    };
  }, [game, world]);

  // The settings page's export / import / reset (UI-12) run on the page's saver; «Відновити покупки» on its purchases.
  const transferHost = useMemo<TransferHost>(
    () => ({
      saver: game.saver,
      purchases: game.purchases,
      play: game.play,
      notify: game.notifies ? game.notifications : null,
    }),
    [game],
  );

  return (
    <GameProvider store={game.store} now={game.now}>
      <DocumentLang />
      <DocumentPhase />
      <div ref={hostRef} id="world" />
      {failed && <WorldError onRetry={retry} />}
      {game.ui && (
        <TransferHostContext value={transferHost}>
          <AdsContext value={game.ads}>
            <GameUi world={world} notice={game.notice} view={view} setView={setView} />
          </AdsContext>
        </TransferHostContext>
      )}
    </GameProvider>
  );
}

/**
 * HUD and panel, made inert (no focus, no screen reader) while a window is open — aria-modal alone is not. Windows
 * come one at a time: the save notice, then the return window, then the story beats in their queue (M2-25). The raid
 * map (M3-11) is a window the player opens from a squad's «Обрати похід»: story beats wait while it is open, and the
 * save notice or the return window close it (nothing is lost: the board is the day's, the map opens again). A raid's
 * chest (M3-12) opens on a claim — one window per action, so «Забрати все» is one — after the save notice and the
 * return window, before the story beats (a beat a claim fired waits for the chest). The map is opaque and covers the
 * whole screen, so under it HUD and panel are also hidden (laid out, not painted): at 412@3.5 the screen's last device
 * row is half outside the 915-css viewport and showed the sheet's text through the map's edge (M3 deferred 8).
 * «… — джерела» (M4-14) opens from a tap on a HUD number, the army's power or the offline limit, like the map: beats
 * wait for it, the save notice and the return window close it. The HUD's «Харч» and «Оборона» open the same window
 * with a short explanation (UI-09).
 * «Сповіщати?» (M6-12) comes on its own after every other window, once the first raid's loot is claimed (M6-19); once open it stays — a
 * beat a tick fires waits for the answer.
 * Onboarding (M4-16): a hero beat's «До героя» closes the window and leads the sheet to his card (a Bloom's «До Краю»
 * to «Край», M5-15); a fresh game lights
 * its first purchase's row once, when no window is open (after the welcome scene).
 */
export function GameUi({
  world: shown,
  notice,
  view,
  setView,
}: {
  world: WorldApp | null;
  notice: Game['notice'];
  view?: ViewedLand | null;
  setView?: Dispatch<ViewedLand | null>;
}) {
  // A land on view (M5-19) is only looked at: its world goes to nobody that acts (taps, rows, coins, the camera's tab).
  const world = view ? null : shown;
  const away = useGame((s) => s.returnReport !== null);
  const [noticeOpen, setNoticeOpen] = useState(notice !== 'none');
  // Beats the core fired (online, or several at the end of an absence) wait for their modal here.
  const [queue, toQueue] = useReducer(storyQueue, EMPTY_QUEUE);
  useGameEvent(
    useCallback((e) => {
      if (e.type === 'StoryBeatReached' || e.type === 'StateReplaced') toQueue(e);
    }, []),
  );
  const [chests, toChests] = useReducer(chestQueue, EMPTY_CHESTS);
  useGameEvents(
    useCallback((events) => {
      toChests({ type: 'events', events });
    }, []),
  );
  const [mapSlot, setMapSlot] = useState<number | null>(null);
  const [sources, setSources] = useState<HudTopic | null>(null);
  const closeSources = useCallback(() => {
    setSources(null);
  }, []);
  // A «Ще» page's window (UI-12: import and reset confirmations), portaled into `pageHost` above the inert layer; the
  // return window or the save notice close it (`blocked`). A chest waits for it: a claim needs a press in the inert
  // sheet, so none can come while it is open — gated anyway, so no window ever stacks on it.
  const pageWindows = usePageWindowCount();
  const [pageHost, setPageHost] = useState<HTMLDivElement | null>(null);
  const pageBlocked = away || noticeOpen;
  const pageWindowOpen = pageWindows.open && !pageBlocked;
  const pageWindowHost = useMemo<PageWindowHost>(
    () => ({ host: pageHost, report: pageWindows.report, blocked: pageBlocked, shown: pageWindowOpen }),
    [pageHost, pageWindows.report, pageBlocked, pageWindowOpen],
  );
  const chest = away || noticeOpen || pageWindowOpen ? null : (chests.waiting[0] ?? null);
  useEffect(() => {
    if (away || noticeOpen) setMapSlot(null);
  }, [away, noticeOpen]);
  // A chest over it too: the sources window would come back when the chest closes, stale (M4-14 review).
  useEffect(() => {
    if (away || noticeOpen || chest !== null) setSources(null);
  }, [away, noticeOpen, chest]);
  const closeMap = useCallback(() => {
    setMapSlot(null);
  }, []);
  const mapOpen = mapSlot !== null && !away && !noticeOpen && chest === null;
  const sourcesOpen = sources !== null && !away && !noticeOpen && chest === null && !mapOpen;
  const busy = away || noticeOpen || mapOpen || sourcesOpen || chest !== null || pageWindowOpen;
  // «Сповіщати?» (M6-12), the last in the queue: once the first raid's loot is claimed, until the player answers.
  const { notify: notifier } = useContext(TransferHostContext) ?? {};
  const raidClaimed = useGame(selectRaidClaimed);
  const { notify } = usePrefs();
  const [asked, setAsked] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const asking =
    !!notifier &&
    notify === 'unset' &&
    raidClaimed &&
    !asked &&
    !busy &&
    !view &&
    (askOpen || queue.waiting.length === 0);
  if (asking !== askOpen) setAskOpen(asking);
  const beat = shownBeat(queue, busy || asking);
  const windowOpen = busy || asking || beat !== null;
  useDialogFocus(windowOpen);
  const closeAsk = useCallback(() => {
    setAsked(true);
  }, []);
  const chestKey = chest?.key;
  const closeChest = useCallback(() => {
    if (chestKey !== undefined) toChests({ type: 'close', key: chestKey });
  }, [chestKey]);
  const endView = (): void => {
    setView?.(null);
  };
  // The raid UI's chunks (M5-02): fetched once the world is ready, so they never compete with its code and atlases;
  // without a world (it failed or is slow) after `RAID_UI_PRELOAD.fallbackMs`. A tap before then shows the slot's
  // loading line, then the block.
  useEffect(() => {
    if (shown) {
      void preloadRaidUi();
      return undefined;
    }
    const timer = setTimeout(() => void preloadRaidUi(), RAID_UI_PRELOAD.fallbackMs);
    return () => {
      clearTimeout(timer);
    };
  }, [shown]);
  // Esc and «Назад» close the top window (the stack the windows register on); the browser's Back is guarded only while
  // one is open (UI-04, Q14).
  useEffect(connectAppBack, []);
  // A tap on a building opens its row in the sheet (SPEC §3.3, M2-13); a tap on open ground earns (TapFeedback).
  const [reveal, setReveal] = useState<Reveal | null>(null);
  useEffect(
    () =>
      world?.onTap((tap) => {
        if (tap.building) setReveal({ building: tap.building });
      }),
    [world],
  );
  /** The sheet is up to the HUD: over the guests' chip (M6-15). */
  const [sheetFull, setSheetFull] = useState(false);
  // What the sheet is led to from here (M4-16): a new object per request.
  const [lead, setLead] = useState<Lead | null>(null);
  // A story window's way on: «До героя» (M4-16), «До сітей» (M5-17), or a Bloom's «До Краю» (M5-15) — as a tab press.
  const toStoryLead = useCallback((l: StoryLead) => {
    setLead(l.kind === 'kray' ? { kind: 'tab', tab: 'kray' } : l);
  }, []);
  // The HUD's gear (UI-08): «Ще» › its settings (the «Ще» pages and the settings page come in UI-11/UI-12).
  const toSettings = useCallback(() => {
    setLead({ kind: 'settings' });
  }, []);
  // A HUD explanation's way on (UI-09 review): the window closes, the sheet opens on the tab (a new object per press).
  const toTab = useCallback((tab: TabZone) => {
    setSources(null);
    setLead({ kind: 'tab', tab });
  }, []);
  // The return window's «До Січі» (UI-13): it claimed the return; the sheet opens on «Січ» where the chests wait.
  const toSich = useCallback(() => {
    toTab('sich');
  }, [toTab]);
  // The first purchase, once a session: a beat the same tick fired may still be on its way to its window (its queue
  // and the state render apart), so the lead waits one sheet snap and is dropped if a window opened meanwhile.
  const firstBuy = useGame(selectFirstBuy);
  // The arrow over the first steps (M9-06), under every window.
  const onboarding = useGame(inOnboarding);
  const guided = useRef(false);
  useEffect(() => {
    if (guided.current || windowOpen || !firstBuy) return undefined;
    const timer = setTimeout(() => {
      guided.current = true;
      setLead({ kind: 'firstBuy' });
    }, SHEET.snapMs);
    return () => {
      clearTimeout(timer);
    };
  }, [windowOpen, firstBuy]);
  // The upgrade coins fly to the building where the player sees it (M2-29 D).
  const buildingAt = useCallback<BuildingAt>((b) => world?.buildingOnScreen(b) ?? null, [world]);
  return (
    <div className={styles.ui}>
      <CoinFlight buildingAt={buildingAt}>
        <TapFeedback world={world} />
        <div
          className={styles.layer}
          inert={windowOpen || !!view}
          data-covered={mapOpen ? '' : undefined}
          data-view={view ? '' : undefined}
        >
          <SourcesContext value={setSources}>
            <PageWindowContext value={pageWindowHost}>
              <Hud onSettings={toSettings} />
              {/* The bird and the visitors (M6-15): their chips and controls, inert under a window like the sheet. */}
              {world && <GuestSlot place="guests" world={world} paused={windowOpen} covered={sheetFull} />}
              {/* After the guests: a bird is gone in seconds, the ground waits. */}
              <GroundTap />
              <LandViewContext value={setView}>
                <Panel
                  onZone={(zone) => world?.focusZone(zone)}
                  zoneSource={world?.onZoneChange}
                  zoomed={world}
                  reveal={reveal}
                  onReveal={(building, sheetTop, centre) => world?.reveal(building, sheetTop, centre)}
                  onSelect={(building) => world?.mark(building)}
                  onShow={(building, sheetTop) => world?.show(building, sheetTop) ?? null}
                  onChooseRaid={setMapSlot}
                  lead={lead}
                  onFull={setSheetFull}
                />
              </LandViewContext>
            </PageWindowContext>
          </SourcesContext>
        </div>
        {onboarding && !windowOpen && !view && <HintSlot />}
        <div ref={setPageHost} className={styles.pageWindows} />
        {!view && <TierBanner />}
        {/* A window that opens on its own (a return, a beat) ends the view (`ended`): the player is wanted home. */}
        {view && (
          <div className={styles.viewSlot}>
            <LazySlot of={LAND_VIEW} props={{ ...view, ended: windowOpen, onClose: endView }} onClose={endView} />
          </div>
        )}
        {sourcesOpen && <SourcesWindow topic={sources} onClose={closeSources} onTab={toTab} />}
        {mapOpen && (
          <div className={styles.mapSlot}>
            <LazySlot of={RAID_MAP} props={{ slot: mapSlot, onClose: closeMap }} onClose={closeMap} />
          </div>
        )}
        {/* The save notice first: the return window waits under it, the story beats under both. */}
        {noticeOpen ? (
          <BootNotice
            notice={notice}
            onClose={() => {
              setNoticeOpen(false);
            }}
          />
        ) : (
          <ReturnModal onSich={toSich} />
        )}
        {chest && (
          <div key={chest.key} className={styles.chestSlot}>
            <LazySlot of={RAID_CHEST} props={{ chest, onClose: closeChest }} onClose={closeChest} />
          </div>
        )}
        {asking && (
          <div className={styles.chestSlot}>
            <LazySlot of={NOTIFY_CARD} props={{ notifier, onClose: closeAsk }} onClose={closeAsk} />
          </div>
        )}
        {beat && (
          <StoryModal
            key={beat.key}
            beat={beat}
            onClose={() => {
              toQueue({ type: 'close', key: beat.key });
            }}
            onLead={toStoryLead}
          />
        )}
      </CoinFlight>
    </div>
  );
}
