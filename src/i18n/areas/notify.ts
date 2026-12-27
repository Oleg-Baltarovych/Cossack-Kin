// The notifications' question and the Android channel's name (M6-12, ADR 027): the card behind the raid chest's chunk and
// the native adapter. The alerts' own texts are in the start table (ui/alerts.ts). Every module that renders one of
// these keys imports this file (`addStrings` at import).
import { addStrings } from '../index.ts';
import en from '../locales/notify.en.json';
import uk from '../locales/notify.uk.json';

addStrings({ uk, en });
