type Sound = "shot" | "reload" | "hit" | "hurt" | "pickup" | "eat" | "build" | "engine" | "bark" | "levelup" | "fire";

export interface AudioKit {
  play(name: Sound): void;
  toggle(): boolean;
  enabled(): boolean;
  unlock(): void;
}

export function createAudio(): AudioKit {
  let ctx: AudioContext | null = null;
  let on = true;

  function ensure(): AudioContext | null {
    if (!on) return null;
    if (!ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  }

  function blip(freq: number, dur: number, type: OscillatorType, gain: number, slide = 0): void {
    const c = ensure();
    if (!c) return;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, c.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), c.currentTime + dur);
    g.gain.setValueAtTime(gain, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + dur + 0.02);
  }

  function noise(dur: number, gain: number, cutoff: number): void {
    const c = ensure();
    if (!c) return;
    const n = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, n, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff;
    const g = c.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(c.destination);
    src.start();
  }

  return {
    play(name: Sound): void {
      switch (name) {
        case "shot":
          noise(0.09, 0.22, 1800);
          blip(160, 0.08, "square", 0.12, -90);
          break;
        case "reload":
          blip(520, 0.05, "square", 0.06);
          window.setTimeout(() => blip(360, 0.06, "square", 0.05), 90);
          break;
        case "hit":
          noise(0.12, 0.16, 700);
          blip(110, 0.12, "sine", 0.1, -50);
          break;
        case "hurt":
          blip(180, 0.2, "sawtooth", 0.09, -90);
          break;
        case "pickup":
          blip(700, 0.06, "sine", 0.05, 120);
          break;
        case "eat":
          blip(320, 0.09, "triangle", 0.07, 40);
          break;
        case "build":
          noise(0.16, 0.12, 900);
          blip(220, 0.12, "square", 0.06, -40);
          break;
        case "engine":
          blip(90, 0.2, "sawtooth", 0.05, 30);
          break;
        case "bark":
          blip(430, 0.07, "square", 0.05, -120);
          break;
        case "levelup":
          blip(520, 0.09, "triangle", 0.07, 90);
          window.setTimeout(() => blip(660, 0.1, "triangle", 0.07, 120), 90);
          window.setTimeout(() => blip(880, 0.16, "triangle", 0.06, 60), 190);
          break;
        case "fire":
          noise(0.09, 0.03, 1400);
          break;
      }
    },
    toggle(): boolean {
      on = !on;
      return on;
    },
    enabled(): boolean {
      return on;
    },
    unlock(): void {
      ensure();
    },
  };
}
