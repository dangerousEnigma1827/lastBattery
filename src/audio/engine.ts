// Audio engine: procedural Web Audio (every sound is synthesised here, so it is original and needs
// no files). Buses: music (ambience, stingers) and sfx feed the master gain, then a compressor as a
// safety limiter. The AudioContext is only created after the player's first gesture, so the game
// never plays (or tries to play) sound before the browser allows it.

import { noiseBuffer } from './noise';
import { SOUNDS, type SoundName, type Synth } from './sounds';

export interface AudioSettings {
  /** 0..1 slider positions (mapped to gain as the square, so the travel feels even). */
  readonly master: number;
  readonly music: number;
  readonly sfx: number;
  readonly muted: boolean;
}

export const DEFAULT_AUDIO: AudioSettings = { master: 0.8, music: 0.6, sfx: 0.8, muted: false };
const KEY = 'lastBattery.audio';

export function loadAudioSettings(): AudioSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<AudioSettings> | null;
    if (!v || typeof v !== 'object') return DEFAULT_AUDIO;
    const n = (x: unknown, d: number) => (typeof x === 'number' && x >= 0 && x <= 1 ? x : d);
    return { master: n(v.master, DEFAULT_AUDIO.master), music: n(v.music, DEFAULT_AUDIO.music), sfx: n(v.sfx, DEFAULT_AUDIO.sfx), muted: v.muted === true };
  } catch {
    return DEFAULT_AUDIO;
  }
}

function saveAudioSettings(s: AudioSettings): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* not remembered, still applied */ }
}

/** Slider (0..1) to linear gain: squared, true silence at 0. */
export const sliderGain = (v: number) => Math.max(0, Math.min(1, v)) ** 2;

/** Minimum gap between two plays of the same sound (ms): keeps repeats from stacking into noise. */
const COOLDOWN: Partial<Record<SoundName, number>> = {
  uiMove: 45, mapTick: 40, footstep: 0, replayStep: 60, doorOpen: 120, doorClose: 120, lowBattery: 1500, denied: 250,
};
const MAX_VOICES = 24;

export type Ambience = 'off' | 'menu' | 'ship';
export type Tension = 0 | 1 | 2;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private sfx!: GainNode;
  private settings: AudioSettings = loadAudioSettings();
  private readonly listeners = new Set<() => void>();
  private readonly last = new Map<SoundName, number>();
  private voices = 0;
  private amb: { nodes: AudioNode[]; stop(): void; setRoom(type: string): void; setTension(t: Tension): void } | null = null;
  private ambience: Ambience = 'off';
  private room = '';
  private tension: Tension = 0;
  /** True once the browser has let us start audio (after a user gesture). */
  get unlocked(): boolean { return this.ctx !== null && this.ctx.state === 'running'; }

  getSettings(): AudioSettings { return this.settings; }
  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; }

  setSettings(patch: Partial<AudioSettings>): void {
    this.settings = { ...this.settings, ...patch };
    saveAudioSettings(this.settings);
    this.applyGains();
    for (const l of this.listeners) l();
  }

  /** Call from a user gesture (pointer or key). Creates or resumes the context; safe to call often. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    if (!this.ctx) {
      const ctx = new Ctx({ latencyHint: 'interactive' });
      this.ctx = ctx;
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -14; limiter.knee.value = 8; limiter.ratio.value = 6; limiter.attack.value = 0.004; limiter.release.value = 0.2;
      this.master = ctx.createGain();
      this.music = ctx.createGain();
      this.sfx = ctx.createGain();
      this.music.connect(this.master); this.sfx.connect(this.master);
      this.master.connect(limiter); limiter.connect(ctx.destination);
      this.applyGains(true);
      this.startAmbience();
      for (const l of this.listeners) l();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().then(() => { for (const l of this.listeners) l(); });
  }

  private applyGains(now = false): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, s = this.settings;
    const set = (g: GainNode, v: number) => { g.gain.cancelScheduledValues(t); if (now) g.gain.setValueAtTime(v, t); else g.gain.setTargetAtTime(v, t, 0.05); };
    set(this.master, s.muted ? 0 : sliderGain(s.master) * 0.9); // a little headroom below full scale
    set(this.music, sliderGain(s.music));
    set(this.sfx, sliderGain(s.sfx));
  }

  /** Plays a one-shot sound. Silently does nothing before unlock, when muted, or on cooldown. */
  play(name: SoundName, opts: { pitch?: number; gain?: number } = {}): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || this.settings.muted) return;
    const now = performance.now();
    const cd = COOLDOWN[name] ?? 30;
    if (now - (this.last.get(name) ?? -1e9) < cd) return;
    if (this.voices >= MAX_VOICES) return;
    this.last.set(name, now);
    const synth: Synth = SOUNDS[name];
    const out = ctx.createGain();
    out.gain.value = opts.gain ?? 1;
    out.connect(synth.bus === 'music' ? this.music : this.sfx);
    const dur = synth.play(ctx, out, ctx.currentTime + 0.005, opts.pitch ?? 1);
    this.voices++;
    window.setTimeout(() => { this.voices--; out.disconnect(); }, (dur + 0.2) * 1000);
  }

  /** Background soundscape: off, the quiet menu bed, or the ship (room tone + tension). */
  setAmbience(a: Ambience): void {
    if (a === this.ambience) return;
    this.ambience = a;
    this.startAmbience();
  }
  setRoom(type: string): void { if (type !== this.room) { this.room = type; this.amb?.setRoom(type); } }
  setTension(t: Tension): void { if (t !== this.tension) { this.tension = t; this.amb?.setTension(t); } }

  private startAmbience(): void {
    if (!this.ctx) return;
    this.amb?.stop();
    this.amb = null;
    if (this.ambience === 'off') return;
    this.amb = makeAmbience(this.ctx, this.music, this.ambience);
    this.amb.setRoom(this.room);
    this.amb.setTension(this.tension);
  }
}

/** The ship's background: a low hum, an air-handling hiss, distant machinery and a tension layer. */
function makeAmbience(ctx: AudioContext, out: AudioNode, kind: Exclude<Ambience, 'off'>) {
  const bus = ctx.createGain();
  bus.gain.value = 0;
  bus.gain.setTargetAtTime(kind === 'menu' ? 0.55 : 1, ctx.currentTime, 1.2); // fade in, never a jump
  bus.connect(out);
  const nodes: AudioNode[] = [bus];
  const stops: (() => void)[] = [];

  // Hum: two detuned low oscillators through a gentle low-pass.
  const humFilter = ctx.createBiquadFilter();
  humFilter.type = 'lowpass'; humFilter.frequency.value = 180; humFilter.Q.value = 0.7;
  const humGain = ctx.createGain(); humGain.gain.value = 0.11;
  humFilter.connect(humGain); humGain.connect(bus);
  for (const [f, type] of [[55, 'sawtooth'], [55.4, 'sine'], [110.3, 'sine']] as const) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const g = ctx.createGain(); g.gain.value = type === 'sawtooth' ? 0.35 : 0.5;
    o.connect(g); g.connect(humFilter); o.start();
    stops.push(() => o.stop()); nodes.push(o, g);
  }
  // Slow breathing of the hum.
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
  const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.03;
  lfo.connect(lfoGain); lfoGain.connect(humGain.gain); lfo.start(); stops.push(() => lfo.stop());

  // Air handling: looped brown-ish noise, band-limited.
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer(ctx, 4, true); noise.loop = true;
  const air = ctx.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 520; air.Q.value = 0.4;
  const airGain = ctx.createGain(); airGain.gain.value = kind === 'menu' ? 0.06 : 0.09;
  noise.connect(air); air.connect(airGain); airGain.connect(bus); noise.start();
  stops.push(() => noise.stop());

  // Room tone: one extra voice whose colour depends on the room.
  const roomOsc = ctx.createOscillator(); roomOsc.type = 'triangle'; roomOsc.frequency.value = 82;
  const roomFilter = ctx.createBiquadFilter(); roomFilter.type = 'bandpass'; roomFilter.Q.value = 3; roomFilter.frequency.value = 160;
  const roomGain = ctx.createGain(); roomGain.gain.value = 0;
  roomOsc.connect(roomFilter); roomFilter.connect(roomGain); roomGain.connect(bus); roomOsc.start();
  stops.push(() => roomOsc.stop());

  // Tension: a pulsing low drone (low battery) and a heartbeat (critical), scheduled ahead.
  const tense = ctx.createOscillator(); tense.type = 'sine'; tense.frequency.value = 46;
  const tenseGain = ctx.createGain(); tenseGain.gain.value = 0;
  const pulse = ctx.createOscillator(); pulse.frequency.value = 1.1;
  const pulseDepth = ctx.createGain(); pulseDepth.gain.value = 0;
  pulse.connect(pulseDepth); pulseDepth.connect(tenseGain.gain);
  tense.connect(tenseGain); tenseGain.connect(bus); tense.start(); pulse.start();
  stops.push(() => { tense.stop(); pulse.stop(); });

  let tension: Tension = 0;
  let timer = 0;
  // Distant machinery and, when critical, the heartbeat: a light scheduler (no per-frame work).
  const tick = () => {
    const t = ctx.currentTime;
    if (kind === 'ship' && Math.random() < 0.35) {
      // A far-off clank: band-passed noise plus a quiet metallic ping.
      const src = ctx.createBufferSource(); src.buffer = noiseBuffer(ctx, 0.25, false);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 300 + Math.random() * 500; bp.Q.value = 4;
      const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.25);
      src.connect(bp); bp.connect(g); g.connect(bus); src.start(t); src.stop(t + 0.3);
      const ping = ctx.createOscillator(); ping.type = 'sine'; ping.frequency.value = 1100 + Math.random() * 1400;
      const pg = ctx.createGain(); pg.gain.setValueAtTime(0, t + 0.02); pg.gain.linearRampToValueAtTime(0.012, t + 0.03); pg.gain.exponentialRampToValueAtTime(0.0002, t + 0.9);
      ping.connect(pg); pg.connect(bus); ping.start(t + 0.02); ping.stop(t + 1);
    }
    if (tension === 2) {
      for (const off of [0, 0.24]) {
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(70, t + off); o.frequency.exponentialRampToValueAtTime(38, t + off + 0.18);
        const g = ctx.createGain(); g.gain.setValueAtTime(0, t + off); g.gain.linearRampToValueAtTime(off ? 0.16 : 0.22, t + off + 0.015); g.gain.exponentialRampToValueAtTime(0.0005, t + off + 0.22);
        o.connect(g); g.connect(bus); o.start(t + off); o.stop(t + off + 0.25);
      }
    }
    timer = window.setTimeout(tick, tension === 2 ? 950 : 2600 + Math.random() * 3000);
  };
  timer = window.setTimeout(tick, 1500);
  stops.push(() => clearTimeout(timer));

  const ROOM_TONE: Record<string, [number, number, number]> = {
    // [oscillator Hz, band centre Hz, level]: heavy machinery hums low and loud, clean rooms high and soft.
    engine: [61, 120, 0.09], reactor: [49, 98, 0.1], control: [196, 780, 0.018], comms: [233, 1200, 0.016], lab: [174, 700, 0.016],
    medbay: [220, 880, 0.014], cryoBay: [262, 1600, 0.012], storage: [82, 200, 0.03], cargo: [73, 180, 0.035], crewQuarters: [110, 300, 0.02],
    escapePod: [147, 520, 0.03], '': [82, 160, 0],
  };
  return {
    nodes,
    stop() {
      const t = ctx.currentTime;
      bus.gain.cancelScheduledValues(t); bus.gain.setTargetAtTime(0, t, 0.25);
      window.setTimeout(() => { for (const s of stops) { try { s(); } catch { /* already stopped */ } } bus.disconnect(); }, 1200);
    },
    setRoom(type: string) {
      const [f, c, lvl] = ROOM_TONE[type] ?? ROOM_TONE['']!;
      const t = ctx.currentTime;
      roomOsc.frequency.setTargetAtTime(f, t, 0.4); roomFilter.frequency.setTargetAtTime(c, t, 0.4); roomGain.gain.setTargetAtTime(kind === 'ship' ? lvl : 0, t, 0.6);
      humFilter.frequency.setTargetAtTime(type === 'engine' || type === 'reactor' ? 260 : 180, t, 0.6);
    },
    setTension(t2: Tension) {
      tension = t2;
      const t = ctx.currentTime;
      tenseGain.gain.setTargetAtTime(t2 === 0 ? 0 : t2 === 1 ? 0.05 : 0.08, t, 0.8);
      pulseDepth.gain.setTargetAtTime(t2 === 0 ? 0 : 0.04, t, 0.8);
      pulse.frequency.setTargetAtTime(t2 === 2 ? 1.6 : 1.1, t, 0.8);
      humFilter.frequency.setTargetAtTime(t2 === 2 ? 320 : 180, t, 1);
    },
  };
}

/** The game's single audio engine. */
export const audio = new AudioEngine();
