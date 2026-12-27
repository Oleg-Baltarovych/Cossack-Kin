// The rainbow after the rain (M6-13, SPEC §6.3, plan M6 Q16): an arc of RAINBOW.bands dithered into the painted sky, so it
// costs no draw call and every px stays a palette colour. Pure painter, like skyPaint.ts.
import { rampColor } from '../palette.ts';
import { RAINBOW, SKY_FOV_DEG } from './config.ts';
import { bayer } from './skyPaint.ts';

/** The arc on a w×h sky band (px): its centre lies as far under the horizon as the sun (`sunY`, share) stands over it. */
export function rainbowArc(w: number, h: number, sunY: number): { x: number; y: number; r: number } {
  return {
    x: Math.round(w * RAINBOW.x),
    y: Math.round((h - 1) * (1 + sunY)),
    r: Math.round(((h - 1) * RAINBOW.radiusDeg) / SKY_FOV_DEG),
  };
}

/** Paints the rainbow at `level` (0…1) into `out` (RGBA, opaque). */
export function paintRainbow(out: Uint8Array, w: number, h: number, sun: { readonly y: number }, level: number): void {
  const share = level * RAINBOW.cover;
  if (share <= 0) return;
  const { x: cx, y: cy, r } = rainbowArc(w, h, sun.y);
  const colors = RAINBOW.bands.map(([ramp, index]) => rampColor(ramp, index));
  const inner = r - colors.length * RAINBOW.bandPx;
  for (let y = Math.max(0, cy - r); y < h; y++) {
    const dy = cy - y;
    for (let x = Math.max(0, cx - r); x < Math.min(w, cx + r + 1); x++) {
      const d = Math.hypot(x - cx, dy);
      if (d >= r || d < inner || bayer(x + 3, y + 2) >= share) continue;
      const c = colors[Math.floor((r - d) / RAINBOW.bandPx)];
      if (c === undefined) continue;
      const i = (y * w + x) * 4;
      out[i] = (c >> 16) & 0xff;
      out[i + 1] = (c >> 8) & 0xff;
      out[i + 2] = c & 0xff;
    }
  }
}
