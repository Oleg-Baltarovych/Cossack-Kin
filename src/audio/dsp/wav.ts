// WAV writer for offline renders (M7-05 `pnpm audio:render`). 16-bit integer PCM, not float: every player opens it
// (the owner listens on the phone; 32-bit float WAV fails in some mobile players) at half the size, and the render
// report measures peak/DC/clicks on the float samples before they are written, so quantisation hides nothing.

const HEADER = 44;
const BYTES = 2;
const PCM_FORMAT = 1;
const FMT_CHUNK = 16;

/** A RIFF/WAVE file of one channel (`Float32Array`) or several (interleaved); samples clipped to [-1, 1], NaN refused. */
export function wav(pcm: Float32Array | readonly Float32Array[], sr: number): Uint8Array {
  const chans = pcm instanceof Float32Array ? [pcm] : pcm;
  if (chans.length === 0) throw new RangeError('wav: no channels');
  const frames = chans[0]?.length ?? 0;
  if (chans.some((c) => c.length !== frames)) throw new RangeError('wav: channels differ in length');
  const block = chans.length * BYTES;
  const data = frames * block;
  const out = new Uint8Array(HEADER + data);
  const v = new DataView(out.buffer);
  const text = (at: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i));
  };
  text(0, 'RIFF');
  v.setUint32(4, HEADER - 8 + data, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  v.setUint32(16, FMT_CHUNK, true);
  v.setUint16(20, PCM_FORMAT, true);
  v.setUint16(22, chans.length, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * block, true);
  v.setUint16(32, block, true);
  v.setUint16(34, BYTES * 8, true);
  text(36, 'data');
  v.setUint32(40, data, true);
  let at = HEADER;
  for (let i = 0; i < frames; i++) {
    for (const c of chans) {
      const x = c[i] ?? 0;
      if (Number.isNaN(x)) throw new RangeError(`wav: NaN at frame ${String(i)}`);
      const s = Math.max(-1, Math.min(1, x));
      v.setInt16(at, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
      at += BYTES;
    }
  }
  return out;
}
