// The words of old village life the English news keep in Ukrainian, by the news that names each (plan M6-15). The news
// window explains them in place (`ui.news.term.<term>.{word,text}`, the lazy `news` area); a test reads every English news
// text for a term without its row here.
import type { NewsId } from '../content/news.ts';

export const GLOSSARY = ['toloka', 'obzhynky', 'vechornytsi', 'uzvar', 'lirnyk', 'kurin', 'chumak'] as const;
export type GlossaryTerm = (typeof GLOSSARY)[number];

const TERM_OF: Readonly<Partial<Record<NewsId, GlossaryTerm>>> = {
  harvestToloka: 'toloka',
  obzhynky: 'obzhynky',
  vechornytsi: 'vechornytsi',
  orchard: 'uzvar',
  lirnyk: 'lirnyk',
  kobzarAtWell: 'kurin',
  smithy: 'kurin',
  horseRace: 'kurin',
  chumakCamp: 'chumak',
};

export const termOf = (id: NewsId): GlossaryTerm | undefined => TERM_OF[id];
