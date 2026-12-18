// Meta strings (M6-04; rendered from M6-15): achievement names and lines, holiday banners, visitor buffs — a lazy
// area's own table, out of the start scripts. Every module that renders one of these keys imports this file
// (`addStrings` at import).
import { addStrings } from '../index.ts';
import en from '../locales/meta.en.json';
import uk from '../locales/meta.uk.json';

addStrings({ uk, en });
