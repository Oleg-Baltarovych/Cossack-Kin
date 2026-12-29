// «Вісті дня» strings (M6-05; rendered from M6-15): every news item's title, text and answers, the window's words and its glossary — a lazy area's own
// table, out of the start scripts. Every module that renders one of these keys imports this file (`addStrings` at
// import).
import { addStrings } from '../index.ts';
import en from '../locales/news.en.json';
import uk from '../locales/news.uk.json';

addStrings({ uk, en });
