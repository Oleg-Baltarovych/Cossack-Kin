// The ad's part of a guest's chip (plan M6-15; SPEC §3.9, §4.3): «▶ 10 хв» on a caught bird's income, «▶ Вдвічі довше»
// on a visitor's buff — a chunk of its own behind the chip (Guests.tsx), which a chip that offers nothing never fetches.
// The chip hears what stands here (`report`): it waits while the ad is on, stays longer with something to press, and
// starts its time anew after a failure. It can go under a show — the visitor's buff over, or idle — so it takes back what
// it said as it goes: a chip told of an ad on screen would wait for it for ever.
import '../../i18n/areas/ads.ts';
import '../../i18n/areas/guests.ts';
import { useCallback, useEffect } from 'react';
import { ADS } from '../../content/monetization.ts';
import type { GameEvent } from '../../core/events.ts';
import type { GameState } from '../../core/state.ts';
import type { Granted } from '../../core/systems/reward.ts';
import { countdownShown } from '../../i18n/index.ts';
import { useAdPreview, usePlace, type Place } from '../adPlace.ts';
import { useText } from '../hooks/useText.ts';
import { AdButton, AdNote, AdScope } from './AdButton.tsx';
import raids from './Raids.module.css';
import styles from './Guests.module.css';

const MS_PER_SEC = 1000;
const SEC_PER_MIN = 60;

/** What the chip knows of its ad. */
export interface AdState {
  /** The button's words while it can be pressed. */
  readonly offer: string | null;
  /** An ad is on screen, this one or another. */
  readonly busy: boolean;
  readonly failed: boolean;
}

const GONE: AdState = { offer: null, busy: false, failed: false };

interface Host {
  readonly slot: number;
  /** Stable. */
  readonly report: (now: AdState) => void;
}

export type GuestAdProps = Host &
  (
    | { readonly guest: 'bird'; /** What the ad added, and the minutes it makes in all. */ readonly onMore: More }
    | { readonly guest: 'visitor' }
  );
type More = (granted: Granted, minutes: number) => void;

function useReport(place: Place, words: string, report: Host['report']): void {
  const text = useText();
  const { busy, failed } = place;
  const offer = place.state.kind === 'ready' ? (place.noAds ? words : text.t('ui.ads.play', { what: words })) : null;
  useEffect(() => {
    report({ offer, busy, failed });
  }, [report, offer, busy, failed]);
  useEffect(
    () => () => {
      report(GONE);
    },
    [report],
  );
}

export function GuestAd(props: GuestAdProps) {
  return props.guest === 'bird' ? <BirdAd {...props} /> : <VisitorAd {...props} />;
}

const BUTTON = [raids.button, raids.second].join(' ');

function BirdAd({ slot, report, onMore }: Host & { readonly onMore: More }) {
  const { t } = useText();
  const place = usePlace('stork', slot);
  const count = ADS.placements.stork.reward.incomeSec / SEC_PER_MIN;
  const words = t('ui.guests.adIncome', { count });
  const instant = t('ui.guests.adIncome.instant', { count });
  useReport(place, place.noAds ? instant : words, report);
  return (
    <AdScope>
      <AdButton
        place={place}
        words={words}
        what={t('ui.guests.adIncome.what', { count })}
        instant={instant}
        className={BUTTON}
        noteClass={styles.note}
        hideCapped
        onGranted={(_from, events) => {
          for (const e of events) if (e.type === 'StorkToppedUp') onMore(e.granted, count);
        }}
      />
      <AdNote className={styles.note} />
    </AdScope>
  );
}

/** How long the doubled buff would last from now, s (preview = grant: core's own offer). */
const doubledLeft = (events: readonly GameEvent[], s: GameState): number | null => {
  for (const e of events)
    if (e.type === 'VisitorBuffDoubled') return countdownShown((e.until - s.time.lastSeen) / MS_PER_SEC);
  return null;
};

function VisitorAd({ slot, report }: Host) {
  const text = useText();
  const place = usePlace('visitor', slot);
  const left = useAdPreview('visitor', slot, useCallback(doubledLeft, [])) ?? 0;
  const words = text.t('ui.guests.adLonger');
  const instant = text.t('ui.guests.adLonger.instant');
  useReport(place, place.noAds ? instant : words, report);
  return (
    <AdScope>
      <AdButton
        place={place}
        words={words}
        what={text.t('ui.guests.adLonger.what', { time: text.dur(left) })}
        instant={instant}
        className={BUTTON}
        noteClass={styles.note}
        hideCapped
      />
      <AdNote className={styles.note} />
    </AdScope>
  );
}
