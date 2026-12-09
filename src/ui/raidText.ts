// Raids in words (plans M3-09/11/12), shared by the «Походи» block, the map, the chest and the return window: a
// region's, a relic's and a tier's name (the «загін повернувся» alert: ui/alerts.ts) — start code, so only keys of the start table
// (the lines from the raids area table are in raidLines.ts, M5-02).
import { REGIONS, type RaidTierId, type RegionId } from '../content/raids.ts';
import { RELIC_DEFS, type RelicId } from '../content/relics.ts';
import { raidTier } from '../core/systems/raids.ts';
import type { Text } from './hooks/useText.ts';

const REGION_KEY: ReadonlyMap<RegionId, string> = new Map(
  Object.values(REGIONS).flatMap((list) => list.map((r) => [r.id, r.nameKey] as const)),
);
const RELIC_KEY: ReadonlyMap<RelicId, string> = new Map(RELIC_DEFS.map((r) => [r.id, r.nameKey]));

export const regionName = (text: Text, id: RegionId): string => text.t(REGION_KEY.get(id) ?? id);
export const relicName = (text: Text, id: RelicId): string => text.t(RELIC_KEY.get(id) ?? id);
export const tierName = (text: Text, tier: RaidTierId): string => text.t(raidTier(tier).nameKey);
