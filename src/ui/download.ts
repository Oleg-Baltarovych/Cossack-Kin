// A text file handed to the player (UI-12; ADR 024). In the browser: a blob link with `download` — allowed by the strict
// CSP, no file-system picker API. On the phone the WebView has no downloads: the system's share sheet (M9-04). Only lazy
// chunks import it (the settings page, the refused-save screen).
import { isNative, nativeBridge } from '../platform/ads.ts';
import type { Shared } from '../platform/shareFile.ts';

/** How long the download's blob URL lives (ms): long enough for the browser to start the download. */
const BLOB_LIFE_MS = 60_000;

/** What became of the file: the browser took it (`downloaded`), or what the share sheet said. */
export type FileResult = 'downloaded' | Shared;

/** Gives `text` to the player as a `.txt` named `name`. In the browser it starts in the press's own turn. */
export async function saveTextFile(text: string, name: string): Promise<FileResult> {
  if (!isNative(nativeBridge())) return downloadText(text, name) ? 'downloaded' : 'failed';
  try {
    return await (await import('../platform/nativeShare.ts')).shareText(text, name);
  } catch {
    return 'failed';
  }
}

/** Hands `text` to the browser as a download; false when the browser would not. */
function downloadText(text: string, name: string): boolean {
  try {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, BLOB_LIFE_MS);
    return true;
  } catch {
    return false;
  }
}
