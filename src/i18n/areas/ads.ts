// Rewarded-ad strings (M8-08): the «▶» buttons, their reasons and the «Реклама недоступна» line, the fair row's line,
// «Дарунок» — a lazy area's own table, out of the start scripts. Every module that renders one of these keys imports
// this file (`addStrings` at import).
import { addStrings } from '../index.ts';
import en from '../locales/ads.en.json';
import uk from '../locales/ads.uk.json';

addStrings({ uk, en });
