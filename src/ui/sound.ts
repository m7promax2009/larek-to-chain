// Tiny WebAudio synth: no audio files, nothing to download. Browsers start audio only after a user gesture.
import { readLocal, writeLocal } from "./storage";

const MUTE_KEY = "larek:mute";

let ctx: AudioContext | null = null;
let muted = readLocal(MUTE_KEY) === "1";

export const isMuted = (): boolean => muted;

export const setMuted = (m: boolean): void => {
  muted = m;
  writeLocal(MUTE_KEY, m ? "1" : "0");
};

const audio = (): AudioContext | null => {
  if (muted || typeof AudioContext === "undefined") return null;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") ctx.resume().catch(() => undefined);
  return ctx.state === "running" ? ctx : null;
};

const tone = (freq: number, dur: number, type: OscillatorType, gain: number, delay = 0): void => {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + delay;
  const osc = a.createOscillator();
  const g = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur);
};

export const sfx = {
  coin: (): void => {
    tone(1320, 0.07, "square", 0.035);
    tone(1980, 0.14, "square", 0.03, 0.06);
  },
  miss: (): void => tone(160, 0.2, "sawtooth", 0.03),
  buy: (): void => tone(520, 0.1, "triangle", 0.06),
  level: (): void => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, "triangle", 0.06, i * 0.09)),
  day: (): void => [392, 330].forEach((f, i) => tone(f, 0.3, "sine", 0.05, i * 0.15)),
};
