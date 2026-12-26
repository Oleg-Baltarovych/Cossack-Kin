// @ts-check
// Sizes the game's frame like a phone. The game scales by whole device pixels and is drawn for 320–400 logical px of
// width (src/render/viewport.ts), so a fixed CSS width breaks at a fractional pixel ratio (Windows at 125 %).
const LOGICAL_W = 360;
const LOGICAL_H = 780;
const MIN_LOGICAL_H = 600;
/** Below 2 the game's text rounds up (src/ui/theme.ts) and the last tab is cut: draw at 2 and show it smaller. */
const MIN_DRAWN = 2;

const main = document.querySelector('main');
const frame = document.querySelector('iframe');
const phone = window.matchMedia('(max-width: 600px)');

function fit() {
  if (!main || !frame) return;
  if (phone.matches) {
    frame.removeAttribute('style');
    return;
  }
  const dpr = window.devicePixelRatio || 1;
  const room = main.clientHeight * dpr;
  const shown = Math.max(1, Math.floor(room / MIN_LOGICAL_H));
  const drawn = Math.max(MIN_DRAWN, shown);
  const height = Math.min(LOGICAL_H, Math.floor(room / shown));
  frame.style.width = `${String((LOGICAL_W * drawn) / dpr)}px`;
  frame.style.height = `${String((height * drawn) / dpr)}px`;
  frame.style.maxHeight = 'none';
  frame.style.transform = `translateX(-50%) scale(${String(shown / drawn)})`;
}

fit();
window.addEventListener('resize', fit);
