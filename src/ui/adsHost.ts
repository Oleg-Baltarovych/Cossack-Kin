// The running game's rewarded ads for the UI (plan M8-08; SPEC §4.3, §9.4; ADR 021): App gives `Game.ads`, the
// placements read it (`ui/adPlace.ts`, lazy). Start code holds only the context and the one lazy chunk of the two
// start-side places (the return window's «▶ ×2» and the fair row): the offers (`core/systems/ads.ts`), the service's
// readiness and the buttons are lazy. A unit test without the context has no ads (every placement hidden).
import { createContext, createElement, useEffect, useSyncExternalStore, type ReactElement } from 'react';
import type { AdsService } from '../platform/ads.ts';
import { retryable, type Retryable } from './components/LazySlot.tsx';
import type { AdPlacesProps } from './components/AdButton.tsx';
import type { GuestPlacesProps } from './components/Guests.tsx';

export const AdsContext = createContext<AdsService | null>(null);

/** The start-side places' chunk (`AdPlaces` in `AdButton.tsx`): the return window and the fair row. */
const AD_PLACES = retryable<AdPlacesProps>(() =>
  import('./components/AdButton.tsx').then((m) => ({ default: m.AdPlaces })),
);

/** The guests of the world and «Товар дня» (M6-15, `GuestPlaces` in `Guests.tsx`): of its own, with no ads in it. */
const GUEST_PLACES = retryable<GuestPlacesProps>(() =>
  import('./components/Guests.tsx').then((m) => ({ default: m.GuestPlaces })),
);

/**
 * A place in the page of something lazy: nothing until its chunk is here (fetched by the first host that mounts), then
 * the component at once, never a loading line in a window's buttons — the «▶» comes a moment after the window, Q18. The
 * chunk decides what shows. One that did not come is asked for again with the host's next render (a tap on a building, a
 * window, a purchase).
 */
export function PlaceSlot<P extends object>({
  of,
  props,
}: {
  readonly of: Retryable<P>;
  readonly props: P;
}): ReactElement | null {
  const Place = useSyncExternalStore(of.onLoad, of.loaded);
  // Loaded, it asks for nothing (`preload`).
  useEffect(() => void of.preload());
  return Place && createElement(Place, props);
}

/** A start-side ad place (the return window's «▶ ×2», the fair row's line). */
export const AdSlot = (props: AdPlacesProps): ReactElement =>
  createElement(PlaceSlot<AdPlacesProps>, { of: AD_PLACES, props });

/** The world's guests, or a row's «Товар дня». */
export const GuestSlot = (props: GuestPlacesProps): ReactElement =>
  createElement(PlaceSlot<GuestPlacesProps>, { of: GUEST_PLACES, props });

/** The onboarding arrow (M9-06): mounted only while the chain stands at its first steps. */
const HINTS = retryable<object>(() => import('./components/Hints.tsx').then((m) => ({ default: m.Hints })));
const NONE = {};
export const HintSlot = (): ReactElement => createElement(PlaceSlot<object>, { of: HINTS, props: NONE });
