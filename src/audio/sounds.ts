// The game's sound library, synthesised (no samples): each sound is a small recipe of tones and
// filtered noise with soft attacks and exponential decays (no clicks, no sudden spikes). The palette
// matches the art: warm, rounded, a little analogue. Ship sounds are low and soft; interface sounds
// are short, gentle ticks; only the big moments (rescue, launch, defeat) are allowed to be rich.

import { noiseBuffer } from './noise';

export interface Synth {
  readonly bus: 'sfx' | 'music';
  /** Schedules the sound at time t; returns its length in seconds. */
  play(ctx: AudioContext, out: AudioNode, t: number, pitch: number): number;
}

interface ToneOpts { f: number; to?: number; type?: OscillatorType; dur: number; attack?: number; gain: number; detune?: number; at?: number }
function tone(ctx: AudioContext, out: AudioNode, t: number, o: ToneOpts): void {
  const s = t + (o.at ?? 0);
  const osc = ctx.createOscillator();
  osc.type = o.type ?? 'sine';
  osc.frequency.setValueAtTime(o.f, s);
  if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, s + o.dur);
  if (o.detune) osc.detune.value = o.detune;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, s);
  g.gain.linearRampToValueAtTime(o.gain, s + (o.attack ?? 0.006));
  g.gain.exponentialRampToValueAtTime(0.0001, s + o.dur);
  osc.connect(g); g.connect(out);
  osc.start(s); osc.stop(s + o.dur + 0.02);
}

interface NoiseOpts { dur: number; filter?: BiquadFilterType; f: number; to?: number; q?: number; gain: number; attack?: number; at?: number; brown?: boolean }
function hiss(ctx: AudioContext, out: AudioNode, t: number, o: NoiseOpts): void {
  const s = t + (o.at ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, Math.max(0.05, o.dur + 0.05), o.brown ?? false);
  const f = ctx.createBiquadFilter();
  f.type = o.filter ?? 'bandpass'; f.Q.value = o.q ?? 1;
  f.frequency.setValueAtTime(o.f, s);
  if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, s + o.dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, s);
  g.gain.linearRampToValueAtTime(o.gain, s + (o.attack ?? 0.01));
  g.gain.exponentialRampToValueAtTime(0.0001, s + o.dur);
  src.connect(f); f.connect(g); g.connect(out);
  src.start(s); src.stop(s + o.dur + 0.05);
}

const NOTE = (semitones: number, base = 261.63) => base * 2 ** (semitones / 12);

export const SOUNDS = {
  // ---- Interface: short, soft, consistent.
  uiMove: { bus: 'sfx', play(ctx, out, t, p) { tone(ctx, out, t, { f: 1320 * p, type: 'sine', dur: 0.05, gain: 0.05, attack: 0.003 }); return 0.06; } },
  uiSelect: { bus: 'sfx', play(ctx, out, t, p) {
    tone(ctx, out, t, { f: 660 * p, type: 'triangle', dur: 0.09, gain: 0.09 });
    tone(ctx, out, t, { f: 990 * p, type: 'triangle', dur: 0.12, gain: 0.08, at: 0.05 });
    return 0.2;
  } },
  uiBack: { bus: 'sfx', play(ctx, out, t, p) {
    tone(ctx, out, t, { f: 880 * p, type: 'triangle', dur: 0.08, gain: 0.07 });
    tone(ctx, out, t, { f: 587 * p, type: 'triangle', dur: 0.12, gain: 0.07, at: 0.05 });
    return 0.2;
  } },
  toggle: { bus: 'sfx', play(ctx, out, t, p) { tone(ctx, out, t, { f: 520 * p, to: 780 * p, type: 'square', dur: 0.07, gain: 0.03 }); hiss(ctx, out, t, { dur: 0.04, f: 3000, q: 2, gain: 0.04 }); return 0.1; } },
  // Terminals (ship map, debrief): a CRT powering on / off.
  terminalOn: { bus: 'sfx', play(ctx, out, t) {
    hiss(ctx, out, t, { dur: 0.18, f: 2400, to: 5200, q: 1.5, gain: 0.06 });
    tone(ctx, out, t, { f: 180, to: 760, type: 'sine', dur: 0.22, gain: 0.07, attack: 0.02 });
    tone(ctx, out, t, { f: 15600, type: 'sine', dur: 0.4, gain: 0.006, at: 0.05 });
    return 0.45;
  } },
  terminalOff: { bus: 'sfx', play(ctx, out, t) {
    tone(ctx, out, t, { f: 700, to: 120, type: 'sine', dur: 0.18, gain: 0.06 });
    hiss(ctx, out, t, { dur: 0.12, f: 3800, to: 900, q: 1.5, gain: 0.04 });
    return 0.25;
  } },
  mapTick: { bus: 'sfx', play(ctx, out, t, p) { tone(ctx, out, t, { f: 1760 * p, type: 'square', dur: 0.03, gain: 0.018, attack: 0.002 }); return 0.04; } },
  pause: { bus: 'sfx', play(ctx, out, t) {
    hiss(ctx, out, t, { dur: 0.32, filter: 'lowpass', f: 2400, to: 300, gain: 0.07, brown: true });
    tone(ctx, out, t, { f: 392, to: 196, type: 'triangle', dur: 0.3, gain: 0.06 });
    return 0.35;
  } },
  resume: { bus: 'sfx', play(ctx, out, t) {
    hiss(ctx, out, t, { dur: 0.28, filter: 'lowpass', f: 300, to: 2400, gain: 0.06, brown: true });
    tone(ctx, out, t, { f: 196, to: 392, type: 'triangle', dur: 0.26, gain: 0.06 });
    return 0.3;
  } },

  // ---- The ship.
  footstep: { bus: 'sfx', play(ctx, out, t, p) {
    hiss(ctx, out, t, { dur: 0.06, f: 900 * p, q: 1.2, gain: 0.05, attack: 0.002 });
    tone(ctx, out, t, { f: 120 * p, to: 70, type: 'sine', dur: 0.06, gain: 0.05, attack: 0.002 });
    return 0.08;
  } },
  doorOpen: { bus: 'sfx', play(ctx, out, t) {
    hiss(ctx, out, t, { dur: 0.32, f: 500, to: 1900, q: 0.9, gain: 0.05, attack: 0.03 });
    tone(ctx, out, t, { f: 95, type: 'sine', dur: 0.12, gain: 0.05, at: 0.24 });
    return 0.4;
  } },
  doorClose: { bus: 'sfx', play(ctx, out, t) {
    hiss(ctx, out, t, { dur: 0.28, f: 1900, to: 500, q: 0.9, gain: 0.045, attack: 0.02 });
    tone(ctx, out, t, { f: 82, type: 'sine', dur: 0.14, gain: 0.07, at: 0.22 });
    hiss(ctx, out, t, { dur: 0.05, f: 2600, q: 3, gain: 0.03, at: 0.22 });
    return 0.4;
  } },
  // Battery spent on entering a room: a short, two-step "charge drawn" chirp.
  roomEnter: { bus: 'sfx', play(ctx, out, t) {
    tone(ctx, out, t, { f: NOTE(16), type: 'triangle', dur: 0.12, gain: 0.08 });
    tone(ctx, out, t, { f: NOTE(12), type: 'triangle', dur: 0.2, gain: 0.08, at: 0.08 });
    hiss(ctx, out, t, { dur: 0.08, f: 5000, q: 2, gain: 0.02, at: 0.08 });
    return 0.3;
  } },
  // The rescue beam: a rising shimmer, then a warm bell chord.
  rescue: { bus: 'sfx', play(ctx, out, t) {
    for (const [d, g] of [[-9, 0.03], [0, 0.04], [7, 0.03]] as const) tone(ctx, out, t, { f: 330, to: 1320, type: 'sine', dur: 0.62, gain: g, detune: d * 10, attack: 0.15 });
    hiss(ctx, out, t, { dur: 0.6, f: 3000, to: 8000, q: 2, gain: 0.025, attack: 0.2 });
    for (const [i, n] of [0, 4, 7, 12].entries()) tone(ctx, out, t, { f: NOTE(n + 12), type: 'triangle', dur: 1.1, gain: 0.07 - i * 0.008, at: 0.55 + i * 0.05, attack: 0.008 });
    return 1.8;
  } },
  // Milestones: stepping into the escape pod room, and rescuing the last astronaut aboard.
  podReady: { bus: 'sfx', play(ctx, out, t) {
    tone(ctx, out, t, { f: NOTE(16), type: 'triangle', dur: 0.12, gain: 0.07 });
    tone(ctx, out, t, { f: NOTE(12), type: 'triangle', dur: 0.16, gain: 0.07, at: 0.08 });
    for (const [i, n] of [7, 12, 19].entries()) tone(ctx, out, t, { f: NOTE(n + 12), type: 'sine', dur: 0.7, gain: 0.05, at: 0.3 + i * 0.09, attack: 0.02 });
    return 1.25;
  } },
  allSaved: { bus: 'sfx', play(ctx, out, t) {
    for (const [d, g] of [[-9, 0.03], [0, 0.04], [7, 0.03]] as const) tone(ctx, out, t, { f: 330, to: 1320, type: 'sine', dur: 0.62, gain: g, detune: d * 10, attack: 0.15 });
    for (const [i, n] of [0, 4, 7, 12, 16, 19, 24].entries()) tone(ctx, out, t, { f: NOTE(n + 12), type: 'triangle', dur: 1.3, gain: 0.055, at: 0.55 + i * 0.07 });
    return 2.3;
  } },
  denied: { bus: 'sfx', play(ctx, out, t) {
    tone(ctx, out, t, { f: 147, type: 'square', dur: 0.16, gain: 0.035 });
    tone(ctx, out, t, { f: 139, type: 'square', dur: 0.16, gain: 0.035, at: 0.0 });
    return 0.2;
  } },
  lowBattery: { bus: 'sfx', play(ctx, out, t) {
    tone(ctx, out, t, { f: 880, type: 'triangle', dur: 0.16, gain: 0.07 });
    tone(ctx, out, t, { f: 660, type: 'triangle', dur: 0.24, gain: 0.07, at: 0.18 });
    return 0.45;
  } },
  podLost: { bus: 'sfx', play(ctx, out, t) {
    for (const at of [0, 0.55]) tone(ctx, out, t, { f: 620, to: 330, type: 'sawtooth', dur: 0.45, gain: 0.035, at, attack: 0.03 });
    tone(ctx, out, t, { f: 55, type: 'sine', dur: 1.2, gain: 0.08, attack: 0.1 });
    return 1.25;
  } },

  // ---- Progression.
  missionStart: { bus: 'music', play(ctx, out, t) {
    hiss(ctx, out, t, { dur: 0.7, filter: 'lowpass', f: 400, to: 3000, gain: 0.08, attack: 0.1, brown: true }); // airlock
    tone(ctx, out, t, { f: 70, type: 'sine', dur: 0.25, gain: 0.12, at: 0.05 }); // clunk
    for (const [i, n] of [0, 7, 12, 16].entries()) tone(ctx, out, t, { f: NOTE(n - 12), type: 'triangle', dur: 2.2, gain: 0.05, at: 0.35 + i * 0.12, attack: 0.25 });
    return 2.95; // last chord note: 0.35 + 3 x 0.12 + 2.2
  } },
  victory: { bus: 'music', play(ctx, out, t) {
    hiss(ctx, out, t, { dur: 2.2, filter: 'lowpass', f: 200, to: 1800, gain: 0.12, attack: 0.4, brown: true }); // launch rumble
    tone(ctx, out, t, { f: 41, to: 82, type: 'sine', dur: 2.2, gain: 0.12, attack: 0.3 });
    for (const [i, n] of [0, 4, 7, 12, 16, 19, 24].entries()) tone(ctx, out, t, { f: NOTE(n), type: 'triangle', dur: 1.6, gain: 0.06, at: 0.6 + i * 0.11 });
    for (const n of [0, 4, 7]) tone(ctx, out, t, { f: NOTE(n + 12), type: 'sine', dur: 2.6, gain: 0.04, at: 1.4, attack: 0.3 });
    return 4.2;
  } },
  defeat: { bus: 'music', play(ctx, out, t) {
    tone(ctx, out, t, { f: 440, to: 55, type: 'sawtooth', dur: 1.6, gain: 0.03, attack: 0.02 }); // power-down
    hiss(ctx, out, t, { dur: 1.4, filter: 'lowpass', f: 2500, to: 120, gain: 0.05, brown: true });
    for (const [i, n] of [-3, 0, 4].entries()) tone(ctx, out, t, { f: NOTE(n - 12), type: 'sine', dur: 3, gain: 0.05, at: 1.0 + i * 0.25, attack: 0.4 }); // A minor, slow
    return 4.55; // last note: 1.0 + 2 x 0.25 + 3
  } },
  // The ship's computer starts the debrief: a quick boot arpeggio.
  debriefOpen: { bus: 'sfx', play(ctx, out, t) {
    for (const [i, n] of [0, 7, 12, 4, 11, 16, 7, 19].entries()) tone(ctx, out, t, { f: NOTE(n + 12), type: 'square', dur: 0.07, gain: 0.025, at: i * 0.045, attack: 0.002 });
    tone(ctx, out, t, { f: NOTE(24), type: 'sine', dur: 0.5, gain: 0.04, at: 0.4 });
    return 0.95;
  } },
  replayStep: { bus: 'sfx', play(ctx, out, t, p) { tone(ctx, out, t, { f: 520 * p, type: 'sine', dur: 0.06, gain: 0.035 }); return 0.07; } },
  costly: { bus: 'sfx', play(ctx, out, t) {
    tone(ctx, out, t, { f: 311, type: 'triangle', dur: 0.22, gain: 0.07 });
    tone(ctx, out, t, { f: 233, type: 'triangle', dur: 0.35, gain: 0.07, at: 0.12 });
    return 0.5;
  } },
  star: { bus: 'sfx', play(ctx, out, t, p) {
    tone(ctx, out, t, { f: 1046 * p, type: 'triangle', dur: 0.4, gain: 0.07 });
    tone(ctx, out, t, { f: 1568 * p, type: 'sine', dur: 0.5, gain: 0.04, at: 0.03 });
    return 0.55;
  } },
} satisfies Record<string, Synth>;

export type SoundName = keyof typeof SOUNDS;
