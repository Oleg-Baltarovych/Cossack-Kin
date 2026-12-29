// The guests' strings (M6-15): the bird's and the visitor's chips and controls, the visitor buffs, the row's «Товар дня»,
// the holidays and the day's bonuses in the sources window —
// a lazy area's own table, out of the start scripts. Every module that renders one of these keys imports this file
// (`addStrings` at import).
import { addStrings } from '../index.ts';
import en from '../locales/guests.en.json';
import uk from '../locales/guests.uk.json';

addStrings({ uk, en });
