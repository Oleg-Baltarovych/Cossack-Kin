// The running game's rewarded ads for the UI (plan M8-08; SPEC §4.3, §9.4; ADR 021): App gives `Game.ads`, the
// placements read it (`ui/adPlace.ts`, lazy). Start code holds only the context and the one lazy chunk of the two
// start-side places (the return window's «▶ ×2» and the fair row): the offers (`core/systems/ads.ts`), the service's
// readiness and the buttons are lazy. A unit test without the context has no ads (every placement hidden).
import { createContext, createElement, useEffect, useState, type ReactElement } from 'react';
import type { AdsService } from '../platform/ads.ts';
import { LazySlot, retryable } from './components/LazySlot.tsx';
import type { AdPlacesProps } from './components/AdButton.tsx';

export const AdsContext = createContext<AdsService | null>(null);

/** The start-side places' chunk (`AdPlaces` in `AdButton.tsx`): the return window and the fair row. */
export const AD_PLACES = retryable<AdPlacesProps>(() =>
  import('./components/AdButton.tsx').then((m) => ({ default: m.AdPlaces })),
);

/**
 * True once the places' chunk is here (fetched by the first host that mounts: the slot then renders at once, never a
 * loading line in a window's buttons — the «▶» comes a moment after the window, Q18). The chunk decides what shows:
 * nothing without ads or «Без реклами».
 */
function usePlacesReady(): boolean {
  const [, loaded] = useState(0);
  const ready = AD_PLACES.loaded() !== null;
  useEffect(() => {
    if (!ready)
      void AD_PLACES.preload().then(() => {
        loaded((n) => n + 1);
      });
  }, [ready]);
  return ready;
}

/** A start-side place (the return window's «▶ ×2», the fair row's line): nothing until its chunk is here. */
export function AdSlot(props: AdPlacesProps): ReactElement | null {
  return usePlacesReady() ? createElement(LazySlot<AdPlacesProps>, { of: AD_PLACES, props }) : null;
}
