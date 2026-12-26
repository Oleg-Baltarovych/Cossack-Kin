// Which icon of the `culture` sheet stands for a node or a branch. Apart from `icons.ts` (the start chunk): only the lazy
// «Культура» tree draws them (M6-10).
import type { CultureBranchId, CultureNodeId } from '../content/culture.ts';
import type { CultureIconId } from './icons.ts';

/** The icon of a culture node or branch (exhaustive: a new node fails to compile until it has its icon). */
export const CULTURE_ICON: Readonly<Record<CultureNodeId | CultureBranchId, CultureIconId>> = {
  'music.dumy': 'music-dumy',
  'music.maidan': 'music-maidan',
  'music.campaign': 'music-campaign',
  'music.bandura': 'music-bandura',
  'music.lirnyky': 'music-lirnyky',
  'music.great': 'music-great',
  'customs.vechornytsi': 'customs-vechornytsi',
  'customs.toloka': 'customs-toloka',
  'customs.hostyna': 'customs-hostyna',
  'customs.obzhynky': 'customs-obzhynky',
  'customs.kupala': 'customs-kupala',
  'customs.didukh': 'customs-didukh',
  'music.koliadky': 'music-koliadky',
  'music.troisti': 'music-troisti',
  music: 'music',
  customs: 'customs',
};
