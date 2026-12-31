import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { isNative, nativeBridge } from './platform/ads.ts';
import { useBackButton } from './platform/back.ts';
import { installChunkReload } from './platform/chunkReload.ts';
import { loadSaveGate } from './platform/saves.ts';
import { claimTab } from './platform/singleTab.ts';
import { hasSave, useDeviceStore } from './platform/storage.ts';
import { ATLAS_DIR } from './ui/atlasSource.ts';
import { App } from './ui/App.tsx';
import { OtherTab, SaveCodeError, StartError } from './ui/components/OtherTab.tsx';
import { loadDebug } from './ui/debug/loader.ts';
import { applyFrames } from './ui/frames.ts';
import { initGame } from './ui/game.ts';
import './ui/global.css';
import { endLoading, trackLoading } from './ui/loading.ts';
import './ui/loading.css';
import { trackMotion } from './ui/motion.ts';
import { startAppPrefs } from './ui/prefs.ts';
import { applyPalette, applyRoles, themeOf, trackScale } from './ui/theme.ts';

const container = document.getElementById('root');
if (!container) throw new Error('#root element is missing in index.html');

applyPalette(document.documentElement);
// The рушник's nine-slice (ui/frames.ts): `--frame-<id>` from FRAME_SPECS.
applyFrames(document.documentElement, ATLAS_DIR);

// The loading screen (index.html) stays until the world's first frame; a screen without a world ends it itself.
trackLoading();

// A page restored from the back/forward cache holds a stale game (and maybe no tab lock): start over from the save.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) window.location.reload();
});

// A stale deploy (old entry, missing lazy chunk) reloads once (M2-04).
installChunkReload();

const root = createRoot(container);

// One tab owns the game (and its save); the save loads once, before React (a StrictMode double mount never reloads it).
async function start(): Promise<void> {
  // On the phone the game's storage is read whole before anything asks it (ADR 034); the web has its own at once.
  // Its «Назад» replaces the browser's history guard (M9-04).
  if (isNative(nativeBridge())) {
    const shell = await import('./platform/nativeShell.ts');
    useBackButton(shell.openBackButton());
    useDeviceStore(await shell.openPreferences());
  }
  // A slot exists: fetch the save-reading chunk now, in parallel with the debug load and the tab claim (ADR 023). Its
  // failure is bootGame's to handle (the same promise): here it is only kept from being an unhandled rejection.
  if (hasSave()) loadSaveGate().catch(() => undefined);
  // Dev/test: the debug chunk (presets, URL params) before anything reads it; production has none.
  const debug = __CK_DEBUG__ ? await loadDebug() : null;
  const params =
    __CK_DEBUG__ && debug ? debug.params.parseDebugParams(window.location.search, import.meta.env.MODE) : null;
  // `?frames`: the ui-frame nine-slice page (UI-06) instead of the game — no game, so no tab claim.
  const frames = __CK_DEBUG__ && params?.frames === true;
  const claim = frames ? null : await claimTab();
  // Pixel scale and motion before the first render, so the UI never paints unstyled; both live as long as the page.
  // Device prefs (ADR 016) drive the text size (`html[data-text]` + `uiScale`) and «менше руху» (`html[data-motion]` =
  // prefs ⊕ prefers-reduced-motion ⊕ the dev/test `?still`); both follow changes live. Only the tab that owns the game
  // writes them (a second tab, `OtherTab`, never does — UI-12).
  const prefs = startAppPrefs(claim);
  // The chosen look for every screen without the game's clock («Авто» there is the day's); DocumentPhase takes over.
  applyRoles(document.documentElement, themeOf(prefs.get().look, 'day'));
  trackScale(document.documentElement, window, prefs);
  trackMotion(document.documentElement, window, prefs, params?.still ?? false);
  if (frames) {
    const { FramesPage } = await import('./ui/debug/FramesPage.tsx');
    root.render(
      <StrictMode>
        <FramesPage />
      </StrictMode>,
    );
    return;
  }
  if (claim !== 'owner') {
    root.render(
      <StrictMode>
        <OtherTab />
      </StrictMode>,
    );
    endLoading();
    return;
  }
  const game = await initGame();
  // The game refused the save (ADR 024): its screen is a lazy chunk; if that fails to load too — the retry screen.
  // Either way no game runs and nothing is written.
  const codeError = <SaveCodeError />;
  const view =
    game === null ? (
      codeError
    ) : 'kind' in game ? (
      await import('./ui/components/SaveRefused.tsx').then(
        (m) => <m.SaveRefused refused={game} />,
        () => codeError,
      )
    ) : (
      <App game={game} />
    );
  root.render(<StrictMode>{view}</StrictMode>);
  if (game === null || 'kind' in game) endLoading();
}

start().catch((error: unknown) => {
  console.error('game start failed', error);
  root.render(<StartError />);
  endLoading();
});
