// Noise buffers for the synthesised sounds (white for hiss, brown for rumble), cached by length.

const noiseCache = new Map<string, AudioBuffer>();
/** White or brown noise, cached per length. */
export function noiseBuffer(ctx: BaseAudioContext, seconds: number, brown: boolean): AudioBuffer {
  const key = `${seconds}|${brown}|${ctx.sampleRate}`;
  let b = noiseCache.get(key);
  if (b) return b;
  b = ctx.createBuffer(1, Math.max(1, Math.floor(seconds * ctx.sampleRate)), ctx.sampleRate);
  const d = b.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
  }
  noiseCache.set(key, b);
  return b;
}
