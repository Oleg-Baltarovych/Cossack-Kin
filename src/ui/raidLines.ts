// Raid lines from the raids area table (M5-02): «Дозор — Самара» and what a claim brought. Only the lazy raid UI (the
// «Походи» block, the map, the chest) calls them, so they live apart from the start-side raidText.ts and bring the
// area's strings with them.
import '../i18n/areas/raids.ts';
import type { RaidTierId, RegionId } from '../content/raids.ts';
import type { RelicId } from '../content/relics.ts';
import type { RaidGranted } from '../core/events.ts';
import type { Text } from './hooks/useText.ts';
import { regionName, relicName, tierName } from './raidText.ts';
import { grantedText } from './rewards.ts';

/** «Дозор — Самара». */
export const raidWhere = (text: Text, tier: RaidTierId, region: RegionId): string =>
  text.t('ui.raids.where', { tier: tierName(text, tier), region: regionName(text, region) });

/** What a claim brought, in words: «+500 дук., +50 слави, реліквія «Пернач»» (only what is there). */
export function lootText(text: Text, granted: RaidGranted, relic: RelicId | null): string {
  const { ducats, glory, pysanky } = granted;
  return [
    ...(ducats.gt(0) ? [grantedText(text, { currency: 'ducats', amount: ducats })] : []),
    ...(glory.gt(0) ? [grantedText(text, { currency: 'glory', amount: glory })] : []),
    ...(pysanky > 0 ? [grantedText(text, { currency: 'pysanky', amount: pysanky })] : []),
    ...(relic !== null ? [text.t('ui.raids.saidRelic', { name: relicName(text, relic) })] : []),
  ].join(text.t('ui.raids.listSep'));
}
