// «Зберегти файлом» on the phone (M9-04): the WebView has no downloads, so the text becomes a file in the app's cache
// and Android's share sheet takes it from there.
import { describe, expect, it } from 'vitest';
import { shareFile, type FilesLike, type ShareLike } from '../../../src/platform/shareFile.ts';

const written: { path: string; data: string }[] = [];
const files: FilesLike = {
  write: (path, data) => {
    written.push({ path, data });
    return Promise.resolve(`file:///cache/${path}`);
  },
};
const sheet = (answer: () => Promise<unknown>) => {
  const shown: (readonly string[])[] = [];
  const share: ShareLike = {
    share: (o) => {
      shown.push(o.files);
      return answer();
    },
  };
  return { share, shown };
};

describe('shareFile', () => {
  it('writes the text and shares that very file', async () => {
    const { share, shown } = sheet(() => Promise.resolve({}));
    expect(await shareFile('SAVE', 'a.txt', files, share)).toBe('shared');
    expect(written.at(-1)).toEqual({ path: 'a.txt', data: 'SAVE' });
    expect(shown).toEqual([['file:///cache/a.txt']]);
  });

  it('a closed sheet is no failure; any other refusal is', async () => {
    const closed = sheet(() => Promise.reject(new Error('Share canceled')));
    expect(await shareFile('SAVE', 'a.txt', files, closed.share)).toBe('cancelled');
    const broken = sheet(() => Promise.reject(new Error('no provider')));
    expect(await shareFile('SAVE', 'a.txt', files, broken.share)).toBe('failed');
  });

  it('a file that cannot be written is a failure and opens no sheet', async () => {
    const { share, shown } = sheet(() => Promise.resolve({}));
    const full: FilesLike = { write: () => Promise.reject(new Error('disk full')) };
    expect(await shareFile('SAVE', 'a.txt', full, share)).toBe('failed');
    expect(shown).toEqual([]);
  });
});
