// Keeps <html data-phase> (day | dusk | night) in step with the sky (M4-16a): the window scrim turns cool at dusk and
// at night. The phase comes from the game clock (10 Hz, frozen under `?freeze`) in the game's zone; `?time=` pins it,
// as it pins the world. Only the phase is selected, so the clock's ticks re-render nothing.
import { useLayoutEffect, useState } from 'react';
import { debugModules } from '../debug/loader.ts';
import { useGame } from '../hooks/useGame.ts';
import { uiPhase } from '../phase.ts';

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
  // Before the first paint: a night start never flashes the day scrim.
  useLayoutEffect(() => {
    document.documentElement.dataset.phase = phase;
  }, [phase]);
  return null;
}
