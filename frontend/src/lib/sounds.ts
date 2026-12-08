/** Synthesized sound bed — zero audio files, zero copyrighted material.
 *  Organizer voice recordings slot in later via voices.json with no code change. */

let ctx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem("nimbus.muted") === "1";
} catch {
  /* ignore */
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(m: boolean): void {
  muted = m;
  try {
    localStorage.setItem("nimbus.muted", m ? "1" : "0");
  } catch {
    /* ignore */
  }
}

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    if (!ctx) ctx = new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType, gain = 0.08, when = 0, slideTo?: number): void {
  const c = ac();
  if (!c) return;
  try {
    const t = c.currentTime + when;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination);
    o.start(t);
    o.stop(t + dur + 0.05);
  } catch {
    /* audio is decorative */
  }
}

function noise(dur: number, gain = 0.05, when = 0, lowpass = 1200): void {
  const c = ac();
  if (!c) return;
  try {
    const t = c.currentTime + when;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = lowpass;
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(c.destination);
    src.start(t);
  } catch {
    /* decorative */
  }
}

export const sfx = {
  tap(): void {
    tone(660, 0.09, "triangle", 0.06);
  },
  correct(): void {
    tone(523, 0.12, "triangle", 0.07);
    tone(784, 0.16, "triangle", 0.07, 0.09);
  },
  wrong(): void {
    tone(220, 0.18, "sawtooth", 0.04, 0, 160);
  },
  pull(): void {
    noise(0.12, 0.04, 0, 900);
    tone(140, 0.12, "sawtooth", 0.025, 0, 180);
  },
  lock(): void {
    tone(392, 0.1, "square", 0.04);
    tone(392, 0.1, "square", 0.04, 0.12);
  },
  win(): void {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, "triangle", 0.07, i * 0.11));
    noise(0.5, 0.03, 0, 4000);
  },
  countTick(): void {
    tone(880, 0.06, "square", 0.035);
  },
};
