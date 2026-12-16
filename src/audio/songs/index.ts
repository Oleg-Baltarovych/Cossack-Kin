// The songs' loaders (ADR 025): each land's theme is its own lazy chunk, fetched when its music first plays. A song's
// id is its land's id (`content/lands.ts` `VillageId`), its file `songs/<id>.ts`.
import type { Song } from '../song.ts';

export type SongId = 'khortytsia' | 'velykyi-luh';

export const SONGS: Readonly<Record<SongId, () => Promise<Song>>> = {
  khortytsia: () => import('./khortytsia.ts').then((m) => m.KHORTYTSIA),
  'velykyi-luh': () => import('./velykyi-luh.ts').then((m) => m.VELYKYI_LUH),
};

/** The theme of a land (by its id), if the land has one yet. */
export const songOf = (land: string | undefined): SongId | undefined =>
  land !== undefined && Object.hasOwn(SONGS, land) ? (land as SongId) : undefined; // narrowed by hasOwn: a key of SONGS
