// A text file handed to the browser (UI-12; ADR 024): a blob link with `download` — allowed by the strict CSP, no
// file-system picker API. Only lazy chunks import it (the settings page, the refused-save screen); M9: native Share.

/** How long the download's blob URL lives (ms): long enough for the browser to start the download. */
const BLOB_LIFE_MS = 60_000;

/** Hands `text` to the browser as a `.txt` download named `name`; false when the browser would not. */
export function downloadText(text: string, name: string): boolean {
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
