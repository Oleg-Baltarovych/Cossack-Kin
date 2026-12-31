// Binds Capacitor Filesystem and Share to «Зберегти файлом» (M9-04). A lazy chunk: ui/download.ts asks for it only on
// native, at the press.
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { shareFile, type FilesLike, type Shared } from './shareFile.ts';

const files: FilesLike = {
  async write(path, data) {
    const { uri } = await Filesystem.writeFile({ path, data, directory: Directory.Cache, encoding: Encoding.UTF8 });
    return uri;
  },
};

export const shareText = (text: string, name: string): Promise<Shared> => shareFile(text, name, files, Share);
