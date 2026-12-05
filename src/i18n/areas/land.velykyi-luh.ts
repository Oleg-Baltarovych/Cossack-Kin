// Land 2 «Великий Луг» strings (M5-04, ADR 019): the land's buildings, its Sich special, beats, chain, raid regions,
// water, тоні and glossary — a lazy area's own table, out of the start scripts. The boot loads it before the first
// frame when the save is in land 2, and the Bloom of land 1 prefetches it (M5-14/M5-15). Every module that renders
// one of these keys imports this file (`addStrings` at import); the land's name stays in locales/{uk,en}.json.
import { addStrings } from '../index.ts';
import en from '../locales/land.velykyi-luh.en.json';
import uk from '../locales/land.velykyi-luh.uk.json';

addStrings({ uk, en });
