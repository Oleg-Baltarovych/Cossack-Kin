// Keeps <html data-phase> (day | dusk | night) and the UI's look (`applyRoles`: the player's «Вигляд», ADR 030)
// in step with the sky. The phase comes from the game clock (10 Hz, frozen under `?freeze`) in the game's zone; `?time=` pins it,
// as it pins the world. Only the phase is selected, so the clock's ticks re-render nothing.
import { useLayoutEffect, useState } from 'react';
import { debugModules } from '../debug/loader.ts';
import { useGame } from '../hooks/useGame.ts';
import { uiPhase } from '../phase.ts';
import { usePrefs } from '../prefs.ts';
import { applyRoles, themeOf } from '../theme.ts';

/** `?time=` in minutes (dev/test; the debug chunk is loaded before the first render), else null. */
function pinnedMinutes(): number | null {
  const debug = __CK_DEBUG__ ? debugModules() : null;
  if (!__CK_DEBUG__ || !debug) return null;
  const { time } = debug.params.parseDebugParams(window.location.search, import.meta.env.MODE);
  return time === null ? null : debug.params.timeToMinutes(time);
}

export function DocumentPhase() {
  const [pinned] = useState(pinnedMinutes);
  const phase = useGame((s) => uiPhase(s.time.lastSeen, s.settings.tzOffsetMin, pinned));
  const { look } = usePrefs();
  // Before the first paint: a dark start never flashes the whitewash.
  useLayoutEffect(() => {
    document.documentElement.dataset.phase = phase;
    applyRoles(document.documentElement, themeOf(look, phase));
  }, [phase, look]);
  return null;
}
