// «Збереження не відкривається» (ADR 024, plan M8-04b): the boot screen's strings, in its lazy `save-refused` chunk.
// Shown in the start language (uk) like the other boot screens — the save's language is untrusted; en is kept in step.
import { addStrings } from '../index.ts';
import en from '../locales/saveRefused.en.json';
import uk from '../locales/saveRefused.uk.json';

addStrings({ uk, en });
