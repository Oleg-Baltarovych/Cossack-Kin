import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { installChunkReload } from './platform/chunkReload.ts';
import { claimTab } from './platform/singleTab.ts';
import { ATLAS_DIR } from './ui/atlasSource.ts';
import { App } from './ui/App.tsx';
import { OtherTab, StartError } from './ui/components/OtherTab.tsx';
import { loadDebug } from './ui/debug/loader.ts';
import { applyFrames } from './ui/frames.ts';
import { initGame } from './ui/game.ts';
import './ui/global.css';
import { trackMotion } from './ui/motion.ts';
import { appPrefs } from './ui/prefs.ts';
import { applyPalette, trackScale } from './ui/theme.ts';

const container = document.getElementById('root');
if (!container) throw new Error('#root element is missing in index.html');

applyPalette(document.documentElement);
// The `ui-frame` nine-slices (UI-06) the HUD, the tab bar and the windows wear: `--frame-<id>` from FRAME_SPECS.
applyFrames(document.documentElement, ATLAS_DIR);

// A page restored from the back/forward cache holds a stale game (and maybe no tab lock): start over from the save.
window.addEventListener('pageshow', (e) => {
  if (e.persisted) window.location.reload();
});

// A stale deploy (old entry, missing lazy chunk) reloads once (M2-04).
installChunkReload();

const root = createRoot(container);

// One tab owns the game (and its save); the save loads once, before React (a StrictMode double mount never reloads it).
async function start(): Promise<void> {
  // Dev/test: the debug chunk (presets, URL params) before anything reads it; production has none.
  const debug = __CK_DEBUG__ ? await loadDebug() : null;
  // Pixel scale and motion before the first render, so the UI never paints unstyled; both live as long as the page.
  // Device prefs (ADR 016) drive the text size (`html[data-text]` + `uiScale`) and «менше руху» (`html[data-motion]` =
  // prefs ⊕ prefers-reduced-motion ⊕ the dev/test `?still`); both follow changes live.
  const prefs = appPrefs();
  trackScale(document.documentElement, window, prefs);
  const params =
    __CK_DEBUG__ && debug ? debug.params.parseDebugParams(window.location.search, import.meta.env.MODE) : null;
  trackMotion(document.documentElement, window, prefs, params?.still ?? false);
  // `?frames`: the ui-frame nine-slice page (UI-06), its own lazy chunk, instead of the game.
  if (__CK_DEBUG__ && params?.frames) {
    const { FramesPage } = await import('./ui/debug/FramesPage.tsx');
    root.render(
      <StrictMode>
        <FramesPage />
      </StrictMode>,
    );
    return;
  }
  const claim = await claimTab();
  const game = claim === 'owner' ? await initGame() : null;
  root.render(<StrictMode>{game ? <App game={game} /> : <OtherTab />}</StrictMode>);
}

start().catch((error: unknown) => {
  console.error('game start failed', error);
  root.render(<StartError />);
});
