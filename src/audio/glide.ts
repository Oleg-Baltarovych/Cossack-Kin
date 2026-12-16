// Gain changes that never jump (AC 4, rules/audio.md): each param's last line is tracked, so a glide anchors at the
// value the param has now. The manager (buses, master) and the music's mood (`mood.ts`) glide through it.
import { ramp } from './dsp/envelope.ts';
import type { ParamLike } from './manager.ts';

/** A param's last automation: a line from (t0, from) to (t1, to), flat after. */
interface Line {
  readonly from: number;
  readonly to: number;
  readonly t0: number;
  readonly t1: number;
}

const valueAt = (l: Line, t: number): number =>
  t >= l.t1 ? l.to : t <= l.t0 ? l.from : l.from + ((l.to - l.from) * (t - l.t0)) / (l.t1 - l.t0);

export interface Glider {
  /** Sets a param before anything sounds through it (a new node). */
  readonly preset: (p: ParamLike, v: number) => void;
  /** Glides `p` from its value now to `to` (a ramp of at least MIX.minRampMs). */
  readonly glide: (p: ParamLike, to: number, ms: number) => void;
  /** Where `p`'s last ramp ends (s; 0 if none). */
  readonly endOf: (p: ParamLike) => number;
}

/** Never `param.value` as the anchor: what it reads mid-automation differs between engines. */
export function createGlider(now: () => number): Glider {
  const lines = new Map<ParamLike, Line>();
  return {
    preset: (p, v) => {
      p.value = v;
      lines.set(p, { from: v, to: v, t0: 0, t1: 0 });
    },
    glide: (p, to, ms) => {
      const t = now();
      const line = lines.get(p);
      const from = line ? valueAt(line, t) : p.value;
      const r = ramp(from, to, ms);
      const t1 = t + r.ms / 1000;
      p.cancelScheduledValues(t);
      p.setValueAtTime(from, t);
      p.linearRampToValueAtTime(to, t1);
      lines.set(p, { from, to, t0: t, t1 });
    },
    endOf: (p) => lines.get(p)?.t1 ?? 0,
  };
}
