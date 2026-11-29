import { beforeEach, describe, expect, it } from 'vitest';
import { AudioEngine, DEFAULT_AUDIO, loadAudioSettings, sliderGain } from './engine';
import { SOUNDS, type SoundName } from './sounds';

/** A recording stand-in for the Web Audio graph (node has no audio device). */
class FakeParam {
  value = 0;
  readonly events: { kind: string; v: number; t: number }[] = [];
  setValueAtTime(v: number, t: number) { this.events.push({ kind: 'set', v, t }); return this; }
  linearRampToValueAtTime(v: number, t: number) { this.events.push({ kind: 'lin', v, t }); return this; }
  exponentialRampToValueAtTime(v: number, t: number) { this.events.push({ kind: 'exp', v, t }); return this; }
  setTargetAtTime(v: number, t: number) { this.events.push({ kind: 'target', v, t }); return this; }
  cancelScheduledValues() { return this; }
}
class FakeNode {
  gain = new FakeParam(); frequency = new FakeParam(); detune = new FakeParam(); Q = new FakeParam();
  threshold = new FakeParam(); knee = new FakeParam(); ratio = new FakeParam(); attack = new FakeParam(); release = new FakeParam();
  type = ''; buffer: unknown = null; loop = false;
  starts: number[] = []; stops: number[] = [];
  connect(n: unknown) { return n; } disconnect() {}
  start(t = 0) { this.starts.push(t); } stop(t = 0) { this.stops.push(t); }
}
class FakeCtx {
  currentTime = 10; sampleRate = 8000; state = 'running'; destination = new FakeNode();
  readonly made: FakeNode[] = [];
  private mk() { const n = new FakeNode(); this.made.push(n); return n; }
  createOscillator() { return this.mk(); } createGain() { return this.mk(); } createBiquadFilter() { return this.mk(); }
  createBufferSource() { return this.mk(); } createDynamicsCompressor() { return this.mk(); }
  createBuffer(_c: number, len: number) { return { getChannelData: () => new Float32Array(len) }; }
  resume() { return Promise.resolve(); }
}

describe('sound library: every sound is soft-edged and bounded', () => {
  for (const name of Object.keys(SOUNDS) as SoundName[]) {
    it(name, () => {
      const ctx = new FakeCtx();
      const out = new FakeNode();
      const t = 10;
      const dur = SOUNDS[name].play(ctx as unknown as AudioContext, out as unknown as AudioNode, t, 1);
      expect(dur).toBeGreaterThan(0);
      let lastStop = t;
      for (const n of ctx.made) {
        for (const s of n.starts) expect(s).toBeGreaterThanOrEqual(t); // nothing scheduled in the past
        for (const s of n.stops) lastStop = Math.max(lastStop, s);
        const ev = n.gain.events;
        if (!ev.length) continue;
        // Envelopes start from silence, rise over >= 2 ms, and never exceed a gentle peak.
        expect(ev[0]!.kind).toBe('set');
        expect(ev[0]!.v).toBe(0);
        const peak = Math.max(...ev.map((e) => e.v));
        expect(peak, `${name} peak`).toBeLessThanOrEqual(0.15);
        const rise = ev.find((e) => e.kind === 'lin');
        if (rise) expect(rise.t - ev[0]!.t, `${name} attack`).toBeGreaterThanOrEqual(0.002);
        // ...and end near silence (exponential decay), so voices never cut off with a click.
        expect(ev[ev.length - 1]!.v).toBeLessThanOrEqual(0.001);
      }
      // The reported length covers everything the sound schedules.
      expect(t + dur + 0.1).toBeGreaterThanOrEqual(lastStop);
    });
  }
});

describe('audio engine', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); }, clear: () => store.clear(), key: () => null, length: 0,
    } as Storage;
  });

  it('maps sliders to gain as the square (even feel), with true silence at 0', () => {
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(0.5)).toBe(0.25);
    expect(sliderGain(1)).toBe(1);
    expect(sliderGain(3)).toBe(1);
  });

  it('remembers settings, and ignores corrupted ones', () => {
    const e = new AudioEngine();
    e.setSettings({ master: 0.3, muted: true });
    expect(loadAudioSettings()).toEqual({ ...DEFAULT_AUDIO, master: 0.3, muted: true });
    store.set('lastBattery.audio', '{"master": 7, "music": "loud", "muted": "yes"}');
    expect(loadAudioSettings()).toEqual(DEFAULT_AUDIO);
    store.set('lastBattery.audio', 'not json');
    expect(loadAudioSettings()).toEqual(DEFAULT_AUDIO);
  });

  it('never plays before the first user gesture (no context exists), and never throws', () => {
    const e = new AudioEngine();
    expect(e.unlocked).toBe(false);
    for (const name of Object.keys(SOUNDS) as SoundName[]) expect(() => e.play(name)).not.toThrow();
    expect(() => { e.setAmbience('ship'); e.setRoom('engine'); e.setTension(2); }).not.toThrow();
    expect(e.unlocked).toBe(false);
  });

  it('notifies listeners when settings change (the settings screen stays in sync)', () => {
    const e = new AudioEngine();
    let n = 0;
    const off = e.subscribe(() => n++);
    e.setSettings({ sfx: 0.4 });
    off();
    e.setSettings({ sfx: 0.5 });
    expect(n).toBe(1);
    expect(e.getSettings().sfx).toBe(0.5);
  });
});
