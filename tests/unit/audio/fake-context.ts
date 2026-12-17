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
  private written: number;
  readonly name: string;
  private readonly ctx: FakeContext;

  constructor(name: string, ctx: FakeContext, initial: number) {
    this.name = name;
    this.ctx = ctx;
    this.base = initial;
    this.written = initial;
  }

  /**
   * Like the engines (C4): the last `.value` write, stale while automation runs — code that anchors a ramp on it
   * jumps. Tests read the sounding value with `valueAt(ctx.currentTime)`.
   */
  get value(): number {
    return this.written;
  }

  set value(v: number) {
    if (this.ctx.sounding) this.lateWrites += 1;
    this.written = v;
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
  state: AudioContextState | 'interrupted';
  /** How `suspend()` answers: at once, held until `settleSuspend`, or refused. */
  suspendMode: 'now' | 'hold' | 'reject' = 'now';
  /** How `resume()` answers: at once, or refused (no user activation yet). */
  resumeMode: 'now' | 'reject' = 'now';
  private held: (() => void)[] = [];
  readonly destination = new FakeNode('destination');
  readonly gains: FakeGain[] = [];
  readonly compressors: FakeCompressor[] = [];
  /** Calls in order: `suspend`, `resume`, `ramp <param> <from>→<to>`. */
  readonly log: string[] = [];
  /** True once anything was scheduled to sound (the first ramp): later `.value` writes are jumps. */
  sounding = false;
  private waits: { at: number; done: () => void }[] = [];
  private clockMs = 0;

  constructor(state: AudioContextState | 'interrupted' = 'running') {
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
    if (this.suspendMode === 'reject') return Promise.reject(new Error('suspend refused'));
    if (this.suspendMode === 'hold')
      return new Promise((done) => {
        this.held.push(() => {
          this.state = 'suspended';
          done();
        });
      });
    this.state = 'suspended';
    return Promise.resolve();
  }

  /** Settles the held suspends (the engine's answer arrives). */
  async settleSuspend(): Promise<void> {
    for (const settle of this.held.splice(0)) settle();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }

  resume(): Promise<void> {
    this.log.push('resume');
    if (this.resumeMode === 'reject') return Promise.reject(new Error('no user activation'));
    // The engine runs state changes in call order: a resume after a held suspend settles after it.
    if (this.held.length > 0)
      return new Promise((done) => {
        this.held.push(() => {
          this.state = 'running';
          done();
        });
      });
    this.state = 'running';
    return Promise.resolve();
  }

  /** The manager's timer: resolves when `advance` passes its time. */
  readonly wait = (ms: number): Promise<void> =>
    new Promise((done) => {
      this.waits.push({ at: this.clockMs + ms, done });
    });

  /**
   * Moves the wall clock (timers) and, while running, the context clock by `ms`, then lets due timers run. `wall: false`
   * = background timers throttled (only the audio clock moves); `audio: false` = the audio clock lags the timers.
   */
  async advance(ms: number, { wall = true, audio = true }: { wall?: boolean; audio?: boolean } = {}): Promise<void> {
    if (wall) this.clockMs += ms;
    if (audio && this.state === 'running') this.currentTime += ms / 1000;
    const due = this.waits.filter((w) => w.at <= this.clockMs);
    this.waits = this.waits.filter((w) => w.at > this.clockMs);
    for (const w of due) w.done();
    for (let i = 0; i < 5; i++) await Promise.resolve();
  }
}

/** An oscillator (M7-08: the drone): its params, and when it was started and stopped. */
export class FakeOscillator extends FakeNode {
  readonly frequency: FakeParam;
  readonly detune: FakeParam;
  type = 'sine';
  started: number | null = null;
  stops: number[] = [];
  onended: (() => void) | null = null;
  private readonly ctx: FakeContext;
  constructor(ctx: FakeContext) {
    super('osc');
    this.ctx = ctx;
    this.frequency = new FakeParam('frequency', ctx, 440);
    this.detune = new FakeParam('detune', ctx, 0);
  }
  start(t = 0): void {
    this.started = t;
  }
  /** No time: now (the clock's time is recorded). */
  stop(t?: number): void {
    this.stops.push(t ?? this.ctx.currentTime);
  }
}

export class FakeBiquad extends FakeNode {
  readonly frequency: FakeParam;
  readonly Q: FakeParam;
  type = 'lowpass';
  constructor(ctx: FakeContext) {
    super('biquad');
    this.frequency = new FakeParam('frequency', ctx, 350);
    this.Q = new FakeParam('Q', ctx, 1);
  }
}

export class FakePanner extends FakeNode {
  readonly pan: FakeParam;
  constructor(ctx: FakeContext) {
    super('panner');
    this.pan = new FakeParam('pan', ctx, 0);
  }
}

/** The fake context with the nodes of the music's live voices (drone path: oscillators, lowpass, panner). */
export class FakeMusicContext extends FakeContext {
  readonly oscillators: FakeOscillator[] = [];
  readonly biquads: FakeBiquad[] = [];
  createOscillator(): FakeOscillator {
    const o = new FakeOscillator(this);
    this.oscillators.push(o);
    return o;
  }
  createBiquadFilter(): FakeBiquad {
    const b = new FakeBiquad(this);
    this.biquads.push(b);
    return b;
  }
  createStereoPanner(): FakePanner {
    return new FakePanner(this);
  }
}

/** A buffer (M7-09): its length and rate, the samples kept. */
export class FakeBuffer {
  readonly data: Float32Array;
  readonly sampleRate: number;
  constructor(length: number, sampleRate: number) {
    this.data = new Float32Array(length);
    this.sampleRate = sampleRate;
  }
  get duration(): number {
    return this.data.length / this.sampleRate;
  }
  getChannelData(): Float32Array {
    return this.data;
  }
}

/** A buffer source (M7-09: the ambience's noise chains and grains): when it starts and stops. */
export class FakeBufferSource extends FakeNode {
  buffer: FakeBuffer | null = null;
  loop = false;
  readonly playbackRate: FakeParam;
  started: number | null = null;
  stops: number[] = [];
  constructor(ctx: FakeContext) {
    super('source');
    this.playbackRate = new FakeParam('playbackRate', ctx, 1);
  }
  start(t = 0): void {
    this.started = t;
  }
  stop(t = 0): void {
    this.stops.push(t);
  }
  addEventListener(): void {
    // `ended` never fires in the fake: the code under test must not depend on it for its bounds.
  }
}

/** The fake context with the ambience's nodes too (buffer sources, buffers, a sample rate). */
export class FakeAmbienceContext extends FakeMusicContext {
  readonly sampleRate = 48_000;
  readonly sources: FakeBufferSource[] = [];
  createBufferSource(): FakeBufferSource {
    const s = new FakeBufferSource(this);
    this.sources.push(s);
    return s;
  }
  createBuffer(_channels: number, length: number, sampleRate: number): FakeBuffer {
    return new FakeBuffer(length, sampleRate);
  }
}
