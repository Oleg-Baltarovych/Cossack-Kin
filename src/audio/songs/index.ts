// The songs' loaders (ADR 025): each land's theme is its own lazy chunk, fetched when its music first plays.
import type { Song } from '../song.ts';

export type SongId = 'khortytsia';

export const SONGS: Readonly<Record<SongId, () => Promise<Song>>> = {
  khortytsia: () => import('./khortytsia.ts').then((m) => m.KHORTYTSIA),
};
