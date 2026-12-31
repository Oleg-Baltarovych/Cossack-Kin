// A text file on the phone (M9-04, ADR 024): the WebView has no downloads, so the text is written to the app's cache
// and handed to Android's share sheet — the player sends it to Drive, Files or a chat. The cache is the system's to
// empty; the same name is written over.
// Lazy: only nativeShare.ts imports it, and only on native.

/** Writes a text file where the share sheet may read it; answers with its `file://` address. */
export interface FilesLike {
  write(path: string, data: string): Promise<string>;
}

/** The subset of `@capacitor/share` used here (checked against the installed typings in nativeShare.ts). */
export interface ShareLike {
  share(options: { title: string; dialogTitle: string; files: string[] }): Promise<unknown>;
}

/** `cancelled`: the sheet closed. An app that took the file may read as this too (Android's answer), so say nothing. */
export type Shared = 'shared' | 'cancelled' | 'failed';

/** The plugin's words for a closed sheet (`SharePlugin.java`, 8.0.4). */
const CANCELLED = 'Share canceled';

export async function shareFile(text: string, name: string, files: FilesLike, share: ShareLike): Promise<Shared> {
  try {
    const uri = await files.write(name, text);
    await share.share({ title: name, dialogTitle: name, files: [uri] });
    return 'shared';
  } catch (error) {
    return error instanceof Error && error.message === CANCELLED ? 'cancelled' : 'failed';
  }
}
