// A fake `AudioContext` for the manager's tests (M7-03): gain params record their automation, so a test can check that
// a sounding param never jumps (every `setValueAtTime` only anchors the value the param already has) and that every
// change is a ramp of at least `MIX.minRampMs`. Time moves only through `advance` (the context clock and the manager's
// injected `wait` together).
import type { ContextLike, GainLike, NodeLike, ParamLike } from '../../../src/audio/manager.ts';

type Point = { readonly kind: 'set' | 'ramp'; readonly v: number; readonly t: number };

export interface Recorded {
  readonly name: string;
  /** setValueAtTime calls whose value differs from the param's value at that time (a click on a sounding node). */
  readonly jumps: { v: number; was: number; t: number }[];
  /** Every ramp: start, end, value at start, target. */
  readonly ramps: { t0: number; t1: number; from: number; to: number }[];
  /** `.value` writes made after the context started to sound. */
  readonly lateWrites: number;
  valueAt(t: number): number;
}

export class FakeParam implements ParamLike, Recorded {
  readonly jumps: { v: number; was: number; t: number }[] = [];
  readonly ramps: { t0: number; t1: number; from: number; to: number }[] = [];
  lateWrites = 0;
  private points: Point[] = [];
  private base: number;
  private held: { t: number; v: number } | null = null;
  readonly name: string;
  private readonly ctx: FakeContext;

  constructor(name: string, ctx: FakeContext, initial: number) {
    this.name = name;
    this.ctx = ctx;
    this.base = initial;
  }

  get value(): number {
    return this.valueAt(this.ctx.currentTime);
  }

  set value(v: number) {
    if (this.ctx.sounding) this.lateWrites += 1;
    this.base = v;
    this.points = [];
  }

  valueAt(t: number): number {
    let v0 = this.base;
    let t0 = 0;
    for (const p of this.points) {
      if (p.t <= t) {
        v0 = p.v;
        t0 = p.t;
        continue;
      }
      return p.kind === 'ramp' ? v0 + ((p.v - v0) * (t - t0)) / (p.t - t0) : v0;
    }
    return v0;
  }

  cancelScheduledValues(t: number): this {
    // A cancel drops the events at ≥ t (an ended ramp's end too): the anchor that follows is judged against the value
    // the param had just before the cancel, which is what was sounding.
    this.held = { t, v: this.valueAt(t) };
    this.points = this.points.filter((p) => p.t < t);
    return this;
  }

  setValueAtTime(v: number, t: number): this {
    const was = this.held?.t === t ? this.held.v : this.valueAt(t);
    this.held = null;
    if (Math.abs(was - v) > 1e-9) this.jumps.push({ v, was, t });
    this.points.push({ kind: 'set', v, t });
    this.points.sort((a, b) => a.t - b.t);
    return this;
  }

  linearRampToValueAtTime(v: number, t: number): this {
    const last = this.points.filter((p) => p.t <= t).at(-1);
    const t0 = last?.t ?? 0;
    this.ramps.push({ t0, t1: t, from: last?.v ?? this.base, to: v });
    this.points.push({ kind: 'ramp', v, t });
    this.points.sort((a, b) => a.t - b.t);
    return this;
  }
}

export class FakeNode implements NodeLike {
  readonly outputs = new Set<NodeLike>();
  readonly name: string;
  constructor(name: string) {
    this.name = name;
  }
  connect(to: NodeLike): NodeLike {
    this.outputs.add(to);
    return to;
  }
  disconnect(): void {
    this.outputs.clear();
  }
}

export class FakeGain extends FakeNode implements GainLike {
  readonly gain: FakeParam;
  constructor(name: string, ctx: FakeContext) {
    super(name);
    this.gain = new FakeParam(name, ctx, 1);
  }
}

export class FakeCompressor extends FakeNode {
  readonly threshold: FakeParam;
  readonly knee: FakeParam;
  readonly ratio: FakeParam;
  readonly attack: FakeParam;
  readonly release: FakeParam;
  constructor(ctx: FakeContext) {
    super('limiter');
    this.threshold = new FakeParam('threshold', ctx, -24);
    this.knee = new FakeParam('knee', ctx, 30);
    this.ratio = new FakeParam('ratio', ctx, 12);
    this.attack = new FakeParam('attack', ctx, 0.003);
    this.release = new FakeParam('release', ctx, 0.25);
  }
}

export class FakeContext implements ContextLike<FakeGain> {
  currentTime = 0;
  state: AudioContextState;
  readonly destination = new FakeNode('destination');
  readonly gains: FakeGain[] = [];
  readonly compressors: FakeCompressor[] = [];
  /** Calls in order: `suspend`, `resume`, `ramp <param> <from>→<to>`. */
  readonly log: string[] = [];
  /** True once anything was scheduled to sound (the first ramp): later `.value` writes are jumps. */
  sounding = false;
  private waits: { at: number; done: () => void }[] = [];
  private clockMs = 0;

  constructor(state: AudioContextState = 'running') {
    this.state = state;
  }

  createGain(): FakeGain {
    const g = new FakeGain(`gain${String(this.gains.length)}`, this);
    const ramp = g.gain.linearRampToValueAtTime.bind(g.gain);
    g.gain.linearRampToValueAtTime = (v: number, t: number) => {
      this.sounding = true;
      this.log.push(`ramp ${g.name} →${String(v)}`);
      return ramp(v, t);
    };
    this.gains.push(g);
    return g;
  }

  createDynamicsCompressor(): FakeCompressor {
    const c = new FakeCompressor(this);
    this.compressors.push(c);
    return c;
  }

  suspend(): Promise<void> {
    this.log.push('suspend');
    this.state = 'suspended';
    return Promise.resolve();
  }

  resume(): Promise<void> {
    this.log.push('resume');
    this.state = 'running';
    return Promise.resolve();
  }

  /** The manager's timer: resolves when `advance` passes its time. */
  readonly wait = (ms: number): Promise<void> =>
    new Promise((done) => {
      this.waits.push({ at: this.clockMs + ms, done });
    });

  /** Moves the wall clock (and, while running, the context clock) by `ms`, then lets due timers run. */
  async advance(ms: number): Promise<void> {
    this.clockMs += ms;
    if (this.state === 'running') this.currentTime += ms / 1000;
    const due = this.waits.filter((w) => w.at <= this.clockMs);
    this.waits = this.waits.filter((w) => w.at > this.clockMs);
    for (const w of due) w.done();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
}
