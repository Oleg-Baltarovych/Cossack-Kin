// Daily and weekly quest titles (M8-03; the «Календар» and the quests' daily/weekly sections render them from M8-08):
// a lazy area's own table, out of the start scripts. Every module that renders one of these keys imports this file
// (`addStrings` at import).
import { addStrings } from '../index.ts';
import en from '../locales/daily.en.json';
import uk from '../locales/daily.uk.json';

addStrings({ uk, en });
