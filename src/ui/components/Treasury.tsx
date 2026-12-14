// «Ще › Скарбниця» (plan M3-12, SPEC §3.4, §10.3; §0.1 П5; since UI-11 a lazy page of the «Ще» menu, its title in the
// sheet's head): the relic collection. A found relic shows its picture,
// name, bonus (`{value}` from the core) and a short fact (§16); an unfound one only its silhouette, «Невідома
// реліквія» and where to look — raids from the shortest tier that can find one. When the pity makes the next qualifying
// success certain, one line says «Старі козаки кажуть: реліквія близько» — the same fact the map card shows. Pictures
// are decorative: the words say everything (no state by picture or colour alone).
import '../../i18n/areas/raids.ts';
import type { RelicId } from '../../content/relics.ts';
import { relicHint, relicsView, type RelicHintView, type RelicView } from '../../core/raid-selectors.ts';
import type { GameState } from '../../core/state.ts';
import { raidTier } from '../../core/systems/raids.ts';
import { sameView, useGame } from '../hooks/useGame.ts';
import { useText } from '../hooks/useText.ts';
import type { StartIconId } from '../icons.ts';
import { Icon } from './Icon.tsx';
import styles from './Treasury.module.css';

/** Every relic has its picture and its silhouette in the `loot` atlas (a new relic without them fails to compile). */
const SILHOUETTE: Readonly<Record<RelicId, StartIconId>> = {
  pernach: 'pernach-unknown',
  porokhivnytsia: 'porokhivnytsia-unknown',
  kobza: 'kobza-unknown',
  tulumbas: 'tulumbas-unknown',
  pechatka: 'pechatka-unknown',
};

const selectRelics = (s: GameState): readonly RelicView[] => relicsView(s);
const sameRelics = (a: readonly RelicView[], b: readonly RelicView[]): boolean =>
  a.length === b.length &&
  a.every(
    (x, i) => x.id === b[i]?.id && x.found === b[i].found && x.value === b[i].value && x.fromTier === b[i].fromTier,
  );
const sameHint = (a: RelicHintView | null, b: RelicHintView | null): boolean =>
  a === null || b === null ? a === b : sameView(a, b);

export function Treasury() {
  const text = useText();
  const { t } = text;
  const relics = useGame(selectRelics, sameRelics);
  const hint = useGame(relicHint, sameHint);
  const found = relics.filter((r) => r.found).length;
  // Each silhouette says where to look for that relic (its own shortest tier: «Кобза» only from 1 h, M4-06).
  const where = (r: RelicView): string => t('ui.treasury.hint', { time: text.dur(raidTier(r.fromTier).durationSec) });
  return (
    <section className={styles.treasury} aria-label={t('ui.treasury.title')} data-page="treasury">
      <p className={styles.count}>
        {hint ? t('ui.treasury.count', { found, total: relics.length }) : t('ui.treasury.all')}
      </p>
      <ul className={styles.list} aria-label={t('ui.raids.relics')}>
        {relics.map((r) => (
          <li key={r.id} className={styles.relic} data-found={r.found ? '' : undefined}>
            <span className={styles.niche}>
              <Icon id={r.found ? r.id : SILHOUETTE[r.id]} big />
            </span>
            <div className={styles.text}>
              {r.found ? (
                <>
                  <p className={styles.name}>{t(r.nameKey)}</p>
                  <p>{t(r.textKey, { value: r.value })}</p>
                  <p className={styles.fact}>{t(r.factKey)}</p>
                </>
              ) : (
                <>
                  <p className={styles.unknown}>{t('ui.treasury.unknown')}</p>
                  {hint !== null && <p className={styles.fact}>{where(r)}</p>}
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {hint?.near === true && <p className={styles.near}>{t('ui.map.relicSure')}</p>}
    </section>
  );
}
