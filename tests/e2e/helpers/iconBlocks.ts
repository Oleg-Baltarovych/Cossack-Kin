// Device-px blocks of a DOM icon (plan M2-14, UI-09): every icon px must be a solid `scale × scale` block of device
// px — no blur, no split row or column. Shared by hud.spec (the HUD's own icons) and dom-sheets.spec (every DOM sheet).
import type { RgbaImage } from '../../../tools/lib/png.ts';

/**
 * Device px that differ from their block's first px, with blocks of `scale` starting at (phaseX, phaseY). The outer
 * ring of blocks is left out: at 3.5 dpr the icon box sits at a fractional device position (layout rounds to 1/64 css
 * px), so its edge row/column is blended with the panel — a known residual (plan M2-14 «Після рев'ю»). The interior,
 * where a scaling seam would show, must be whole blocks.
 */
export function splitBlocks(img: RgbaImage, scale: number, phaseX: number, phaseY: number): number {
  const px = new Uint32Array(img.data.buffer, img.data.byteOffset, img.data.byteLength / 4);
  let bad = 0;
  for (let y = phaseY + scale; y + 2 * scale <= img.height; y += scale)
    for (let x = phaseX + scale; x + 2 * scale <= img.width; x += scale) {
      const first = px[y * img.width + x];
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) if (px[(y + dy) * img.width + x + dx] !== first) bad += 1;
    }
  return bad;
}

/** The fewest split device px over every block phase (an element crop may start a device px before or after). */
export function bestSplit(img: RgbaImage, scale: number): number {
  return Math.min(
    ...Array.from({ length: scale * scale }, (_, k) => splitBlocks(img, scale, k % scale, Math.floor(k / scale))),
  );
}

/** The device px of `img` under a CSS box given in device px (outer edges rounded out, clamped to the image). */
export function crop(img: RgbaImage, x: number, y: number, w: number, h: number): RgbaImage {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(img.width, Math.ceil(x + w));
  const y1 = Math.min(img.height, Math.ceil(y + h));
  const data = new Uint8Array((x1 - x0) * (y1 - y0) * 4);
  for (let row = y0; row < y1; row++)
    data.set(img.data.subarray((row * img.width + x0) * 4, (row * img.width + x1) * 4), (row - y0) * (x1 - x0) * 4);
  return { width: x1 - x0, height: y1 - y0, data };
}
