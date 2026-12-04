// The «Походи» block, the raid map, the chest, «Скарбниця» strings (M5-02): a lazy area's own table, out of the start scripts.
// Every module that renders one of these keys imports this file, so the strings are here before its first render
// (`addStrings` at import); a key the start code shows stays in locales/{uk,en}.json (i18n.test keeps them apart).
import { addStrings } from '../index.ts';
import en from '../locales/raids.en.json';
import uk from '../locales/raids.uk.json';

addStrings({ uk, en });
