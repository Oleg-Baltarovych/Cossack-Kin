// The buff sources as the player reads them (plan M4-14, §0.1 П3, Q15; ADR 013): a source's name and a share's text,
// and the one way to open the «… — джерела» window or a HUD explanation (`SourcesContext`, given by GameUi). Formatting only: the rows and
// their shown values come from core `modifierBreakdown`, the list the economy folds.
import { createContext, useContext } from 'react';
import type { BreakdownSource, ModifierBreakdown } from '../core/culture-selectors.ts';
import type { ModSourceRef } from '../core/modifiers.ts';
import type { Text } from './hooks/useText.ts';
import { relicName } from './raidText.ts';

/** The numbers a tap opens the breakdown of: HUD income, glory, the army's power, the offline limit. */
export const SOURCE_FIELDS = ['incomeMult', 'gloryMult', 'powerMult', 'offlineCapSec'] as const;
export type SourceField = (typeof SOURCE_FIELDS)[number];

/** The HUD numbers that open a short explanation instead (UI-09): derived, no buff sources of their own. */
export const EXPLAIN_TOPICS = ['kharch', 'defence'] as const;
export type ExplainTopic = (typeof EXPLAIN_TOPICS)[number];
/** What the HUD's window shows: a field's sources or an explanation. */
export type HudTopic = SourceField | ExplainTopic;

export const isExplain = (topic: HudTopic): topic is ExplainTopic => topic === 'kharch' || topic === 'defence';

/** Opens the HUD's window on a topic (a no-op outside GameUi: the unit tests of a lone row). */
export const SourcesContext = createContext<(topic: HudTopic) => void>(() => undefined);

export const useOpenSources = (): ((field: SourceField) => void) => useContext(SourcesContext);
/** «Харч», «Оборона» (UI-09): the same window, its body a short explanation. */
export const useOpenExplain = (): ((topic: ExplainTopic) => void) => useContext(SourcesContext);

/** Who gives the share: a building, a relic, a culture node, a hero, the land, the defence, the legacy tree or the lands. */
export function sourceName(text: Text, ref: ModSourceRef): string {
  switch (ref.kind) {
    case 'farm':
      return text.t(`building.${ref.id}.name`);
    case 'sich':
      return text.t(`sich.${ref.id}.name`);
    case 'relic':
      // By the content's key (a land-2 relic's name lives in its land's table, loaded with the land; M5-13).
      return relicName(text, ref.id);
    case 'culture':
      return text.t(`culture.${ref.id}.name`);
    case 'hero':
      return text.t(`hero.${ref.id}.name`);
    case 'land':
      return text.t('ui.sources.land', { land: text.t(`village.${ref.id}.name`) });
    case 'defence':
      return text.t('ui.sources.defence');
    // The node's own name lives in the lazy `prestige` table: the window names the tree (M5-16 may name the node).
    case 'legacy':
      return text.t('ui.sources.legacy');
    case 'lands':
      return text.t('ui.sources.lands');
    case 'shop':
      return text.t('ui.sources.shop');
  }
}

/** «+12,5 %», «-5 %», «+45 хв»: one row's share with its sign (a reducing field takes it away). */
export function shareText(text: Text, b: Pick<ModifierBreakdown, 'unit' | 'reducing'>, shown: number): string {
  if (b.unit === 'seconds') return text.t('ui.sources.plusTime', { value: text.dur(shown) });
  return text.t(b.reducing ? 'ui.sources.minus' : 'ui.sources.plus', { value: text.num(shown) });
}

/** «-5 % · Кобзар»: a source on the line of the number it changes (the raid card's time, a node's price). */
export function sourceLine(text: Text, b: Pick<ModifierBreakdown, 'unit' | 'reducing'>, s: BreakdownSource): string {
  return text.t('ui.sources.line', { share: shareText(text, b, s.shown), name: sourceName(text, s.source) });
}

/** Equal rows (a selector of rows re-renders only when one changes). */
export const sameSources = (a: readonly BreakdownSource[], b: readonly BreakdownSource[]): boolean =>
  a.length === b.length && a.every((x, i) => x.shown === b[i]?.shown && sameRef(x.source, b[i].source));

const sameRef = (a: ModSourceRef, b: ModSourceRef): boolean =>
  a.kind === b.kind && ('id' in a ? 'id' in b && a.id === b.id : true);
