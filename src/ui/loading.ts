// The loading screen (plan M9-20): index.html's own markup, so it stands before any script — the icon's mill, its sails
// turning, where Android's start screen has just shown it (styles.xml), and the game's name (one in every language).
// It goes at the world's first frame (`body[data-ready]`), or when the page shows a screen that has no world. Once
// gone it is out of the page: a move to another land never brings it back.
import { lessMotion } from './motion.ts';

/** Takes the loading screen away: a short fade, at once under «менше руху». */
export function endLoading(doc: Document = document): void {
  const screen = doc.getElementById('loading');
  if (!screen) return;
  if (lessMotion(doc)) {
    screen.remove();
    return;
  }
  screen.addEventListener('transitionend', () => {
    screen.remove();
  });
  screen.dataset['done'] = '';
}

/** Ends the loading screen once the world says it is ready (or failed). */
export function trackLoading(doc: Document = document): void {
  const seen = new MutationObserver(() => {
    if (doc.body.dataset['ready'] === undefined) return;
    seen.disconnect();
    endLoading(doc);
  });
  seen.observe(doc.body, { attributes: true, attributeFilter: ['data-ready'] });
}
