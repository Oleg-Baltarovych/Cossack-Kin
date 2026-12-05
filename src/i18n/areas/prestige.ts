// «Край» strings for resettling (M5-05, ADR 018): the legacy tree's nodes and the «Залишиться / Почнеться заново» rows
// of `RESETTLE` — a lazy area's own table, out of the start scripts: only the lazy «Край» tab shows them (M5-15).
// Every module that renders one of these keys imports this file (`addStrings` at import).
import { addStrings } from '../index.ts';
import en from '../locales/prestige.en.json';
import uk from '../locales/prestige.uk.json';

addStrings({ uk, en });
