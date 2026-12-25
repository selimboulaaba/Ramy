import { createAudioContext } from './compat';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let enabled = true;
let volume = 0.8;

export const setSoundEnabled = (on: boolean) => {
  enabled = on;
  if (!on) stopAmbience();
};
export const setVolume = (v: number) => {
  volume = Math.max(0, Math.min(1, v));
  if (master) master.gain.value = volume;
};

function context() {
  try {
    ctx ??= createAudioContext();
    if (!ctx) return null;
    if (!master) {
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function audio() {
  return enabled ? context() : null;
}

/* ---------- café ambience: murmur of a room + the odd tea glass and spoon ---------- */
let amb: { stop: () => void } | null = null;

export function startAmbience() {
  const a = audio();
  if (!a || amb) return;
  // brown noise, band-passed around voice frequencies, slowly swelling like a room of conversations
  const len = a.sampleRate * 4;
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
    d[i] = last * 3.2;
  }
  const src = a.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const band = a.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = 420;
  band.Q.value = 0.6;
  const g = a.createGain();
  g.gain.value = 0.0001;
  g.gain.linearRampToValueAtTime(0.16, a.currentTime + 2);
  const lfo = a.createOscillator();
  const lfoGain = a.createGain();
  lfo.frequency.value = 0.09;
  lfoGain.gain.value = 0.05;
  lfo.connect(lfoGain).connect(g.gain);
  src.connect(band).connect(g).connect(master!);
  src.start();
  lfo.start();
  // occasional glass clinks
  let timer = 0 as unknown as ReturnType<typeof setTimeout>;
  const clink = () => {
    if (!ctx) return;
    const t = ctx.currentTime;
    const f = 2400 + Math.random() * 1600;
    tone(ctx, t, f, 0.5, 0.025, 'sine');
    tone(ctx, t + 0.01, f * 1.51, 0.4, 0.012, 'sine');
    timer = setTimeout(clink, 6000 + Math.random() * 12000);
  };
  timer = setTimeout(clink, 3000);
  amb = {
    stop: () => {
      clearTimeout(timer);
      try {
        g.gain.linearRampToValueAtTime(0.0001, a.currentTime + 0.6);
        src.stop(a.currentTime + 0.7);
        lfo.stop(a.currentTime + 0.7);
      } catch {
        /* already stopped */
      }
    },
  };
}

export function stopAmbience() {
  amb?.stop();
  amb = null;
}

function noise(a: AudioContext, at: number, dur: number, freq: number, gain: number) {
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(master ?? a.destination);
  src.start(at);
}

function tone(a: AudioContext, at: number, freq: number, dur: number, gain: number, type: OscillatorType = 'sine', slideTo?: number) {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(master ?? a.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

/** Darbuka strokes: doum (deep, centre) and tak (sharp, rim). */
const doum = (a: AudioContext, at: number) => tone(a, at, 140, 0.35, 0.7, 'sine', 70);
const tak = (a: AudioContext, at: number) => {
  noise(a, at, 0.08, 3200, 0.5);
  tone(a, at, 700, 0.06, 0.15, 'triangle');
};

export const sfx = {
  card() {
    const a = audio();
    if (a) noise(a, a.currentTime, 0.07, 1800, 0.35);
  },
  draw() {
    const a = audio();
    if (a) noise(a, a.currentTime, 0.12, 900, 0.25);
  },
  yourTurn() {
    const a = audio();
    if (!a) return;
    tone(a, a.currentTime, 880, 0.18, 0.12);
    tone(a, a.currentTime + 0.12, 1320, 0.25, 0.1);
  },
  error() {
    const a = audio();
    if (a) tone(a, a.currentTime, 220, 0.18, 0.15, 'square');
  },
  meld() {
    const a = audio();
    if (!a) return;
    const t = a.currentTime;
    doum(a, t);
    tak(a, t + 0.18);
  },
  /** Masmoudi-style rhythm for a win: doum doum tak doum tak */
  win() {
    const a = audio();
    if (!a) return;
    const t = a.currentTime;
    const beat = 0.2;
    doum(a, t);
    doum(a, t + beat);
    tak(a, t + beat * 2);
    tak(a, t + beat * 2.5);
    doum(a, t + beat * 3);
    tak(a, t + beat * 4);
    tak(a, t + beat * 4.5);
    tak(a, t + beat * 5);
  },
  nudge() {
    const a = audio();
    if (!a) return;
    const t = a.currentTime;
    tak(a, t);
    tak(a, t + 0.12);
    tone(a, t + 0.25, 660, 0.3, 0.12);
  },
  tick() {
    const a = audio();
    if (a) tone(a, a.currentTime, 1200, 0.04, 0.05, 'square');
  },
};

export const buzz = (ms: number | number[]) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
};
