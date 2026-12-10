// «Крамниця» strings (M8-03; the lazy shop page renders them from M8-12): sinks, Play products, cosmetic sets and
// items — a lazy area's own table, out of the start scripts. Every module that renders one of these keys imports this
// file (`addStrings` at import).
import { addStrings } from '../index.ts';
import en from '../locales/shop.en.json';
import uk from '../locales/shop.uk.json';

addStrings({ uk, en });
