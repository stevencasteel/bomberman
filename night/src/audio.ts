import { CONFIG as C, STAGING } from './config.ts';
import { FX, type Cue, type Feedback } from './feedback.ts';

type Voice = { source: AudioScheduledSourceNode; nodes: AudioNode[]; priority: number; end: number };
type Tone = {
  from: number; to: number; duration: number; volume: number;
  noise?: boolean; delay?: number; wave?: OscillatorType; pan?: number;
  /** Seconds to reach full volume (default: a 6 ms click-free attack). */
  attack?: number;
  /** Noise filter shape (default lowpass) and resonance. */
  filter?: BiquadFilterType; q?: number;
};

const MASTER = 0.28;
const PRIORITY: Partial<Record<Cue, number>> = {
  death: 4, forge: 4, charge: 4, bossKick: 4, bossDefeat: 4, bossIntro: 4, bossBurst: 4,
  explode: 3, rivalHit: 3, bossHit: 3, clear: 3,
  combo: 2, whistle: 3,
  step: 0,
};

export class Sound {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices: Voice[] = [];
  private last = new Map<Cue, number>();
  private fuseAt = 0;
  /** Cues scheduled for later on the audio clock; started from the tick loop so they only hold voices while audible. */
  private pending: { at: number; play: () => void }[] = [];
  enabled = true;
  private active = true;
  private disposed = false;

  async unlock() {
    if (this.disposed) return;
    try {
      if (!this.context) {
        const ctx = new AudioContext();
        this.context = ctx;
        this.master = ctx.createGain();
        this.compressor = ctx.createDynamicsCompressor();
        this.compressor.threshold.value = -18;
        this.compressor.ratio.value = 5;
        this.master.connect(this.compressor);
        this.compressor.connect(ctx.destination);
        this.master.gain.value = this.enabled && this.active ? MASTER : 0;
        const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate), data = buffer.getChannelData(0);
        let seed = 14;
        for (let i = 0; i < data.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          data[i] = seed / 2147483648 - 1;
        }
        this.noise = buffer;
      }
      if (this.context.state === 'suspended') await this.context.resume();
    } catch {
      /* A later input gesture retries; game logic never depends on audio. */
    }
  }

  state(enabled: boolean, active: boolean) {
    if (this.enabled === enabled && this.active === active) return;
    this.enabled = enabled;
    this.active = active;
    if (!this.context || !this.master) return;
    const t = this.context.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(enabled && active ? MASTER : 0, t, 0.015);
    if (!active || !enabled) { this.stopVoices(); this.pending = []; }
  }

  private tone(t: Tone, priority: number) {
    const ctx = this.context;
    if (!ctx || !this.master || ctx.state !== 'running' || !this.enabled || !this.active) return;
    this.voices = this.voices.filter(v => v.end > ctx.currentTime);
    if (this.voices.length >= FX.voices) {
      const low = this.voices.reduce((a, b) => (a.priority < b.priority ? a : b));
      if (low.priority >= priority) return;
      low.source.stop();
      this.voices = this.voices.filter(v => v !== low);
    }
    const start = ctx.currentTime + (t.delay ?? 0);
    const end = start + t.duration;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(t.volume, start + Math.min(t.duration * 0.8, t.attack ?? 0.006));
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    const nodes: AudioNode[] = [gain];
    let out: AudioNode = gain;
    if (t.pan) {
      // Sounds sit where they happen in the arena, kept subtle so nothing feels lopsided.
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, t.pan));
      gain.connect(panner);
      out = panner;
      nodes.push(panner);
    }
    out.connect(this.master);

    let source: AudioScheduledSourceNode;
    if (t.noise) {
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = t.filter ?? 'lowpass';
      if (t.q !== undefined) filter.Q.value = t.q;
      filter.frequency.setValueAtTime(t.from, start);
      filter.frequency.exponentialRampToValueAtTime(Math.max(30, t.to), end);
      n.connect(filter);
      filter.connect(gain);
      nodes.push(filter);
      source = n;
    } else {
      const o = ctx.createOscillator();
      o.type = t.wave ?? (priority >= 3 ? 'triangle' : 'sine');
      o.frequency.setValueAtTime(t.from, start);
      o.frequency.exponentialRampToValueAtTime(Math.max(30, t.to), end);
      o.connect(gain);
      source = o;
    }
    const voice: Voice = { source, nodes, priority, end };
    this.voices.push(voice);
    source.onended = () => {
      source.disconnect();
      for (const node of nodes) node.disconnect();
      this.voices = this.voices.filter(v => v !== voice);
    };
    source.start(start);
    source.stop(end + 0.01);
  }

  accept(events: Feedback[]) {
    if (this.pending.length) {
      const now = this.context?.currentTime ?? 0;
      const due = this.pending.filter(p => p.at <= now);
      this.pending = this.pending.filter(p => p.at > now);
      for (const p of due) p.play();
    }
    // A chain can report two combo steps in one tick: voice only the highest count.
    const top = events.reduce((m, e) => (e.cue === 'combo' ? Math.max(m, e.variant ?? 0) : m), -1);
    const kept = top < 0 ? events : events.filter(e => e.cue !== 'combo' || (e.variant ?? 0) === top);
    const sorted = [...kept].sort((a, b) => this.priority(b.cue) - this.priority(a.cue));
    for (const e of sorted) {
      const t = this.context?.currentTime ?? 0;
      const gap = e.cue === 'step' ? 0.12 : e.cue === 'block' ? 0.035 : 0.015;
      if (t - (this.last.get(e.cue) ?? -100) < gap) continue;
      this.last.set(e.cue, t);
      this.play(e);
    }
  }

  private priority(c: Cue) {
    return PRIORITY[c] ?? 1;
  }

  private play(e: Feedback) {
    const p = this.priority(e.cue);
    const pan = (e.x / (C.columns * C.tile) - 0.5) * 1.1;
    const t = (tone: Tone) => this.tone({ pan, ...tone }, p);
    switch (e.cue) {
      case 'step': t({ from: 170, to: 90, duration: 0.035, volume: 0.04 }); break;
      case 'place': t({ from: 260, to: 110, duration: 0.08, volume: 0.3 }); break;
      case 'kick': t({ from: 180, to: 70, duration: 0.07, volume: 0.23, noise: true }); break;
      case 'chain': t({ from: 600, to: 1400, duration: 0.055, volume: 0.17 }); break;
      case 'explode':
        // Sub thump + body + crackle.
        t({ from: 95 + (e.variant ?? 0) * 4, to: 32, duration: 0.3, volume: 0.5, wave: 'sine' });
        t({ from: 170 + (e.variant ?? 0) * 7, to: 38, duration: 0.22, volume: 0.35 });
        t({ from: 2400, to: 140, duration: 0.26, volume: 0.32, noise: true });
        break;
      case 'dud': t({ from: 520, to: 300, duration: 0.06, volume: 0.1 }); break;
      case 'echo': t({ from: 700, to: 1050, duration: 0.14, volume: 0.1, wave: 'sine', delay: 0.05 }); break;
      case 'hatch': t({ from: 90, to: 160, duration: 0.5, volume: 0.16, wave: 'sawtooth', attack: 0.2 }); break;
      case 'whistle':
        t({ from: 1250, to: 1780, duration: 0.5, volume: 0.16, wave: 'square', attack: 0.03 });
        t({ from: 1262, to: 1800, duration: 0.5, volume: 0.12, wave: 'sine', attack: 0.03 });
        t({ from: 5200, to: 3800, duration: 0.5, volume: 0.12, noise: true, filter: 'highpass' });
        break;
      case 'block': t({ from: 1100, to: 200, duration: 0.12, volume: 0.14, noise: true }); break;
      case 'reveal': t({ from: 640, to: 820, duration: 0.12, volume: 0.12 }); break;
      case 'collect': {
        const f = 440 + (e.variant ?? 0) * 80;
        t({ from: f, to: f, duration: 0.1, volume: 0.25 });
        t({ from: f * 1.5, to: f * 1.5, duration: 0.16, volume: 0.2, delay: 0.09 });
        break;
      }
      case 'minion': t({ from: 390, to: 70, duration: 0.16, volume: 0.25 }); break;
      case 'rivalHit':
      case 'bossHit':
        t({ from: e.cue === 'bossHit' ? 110 : 240, to: 65, duration: 0.14, volume: 0.35 });
        t({ from: 1800, to: 300, duration: 0.07, volume: 0.2, noise: true });
        if (e.cue === 'bossHit') t({ from: 3200, to: 900, duration: 0.3, volume: 0.08, noise: true, delay: 0.05 });
        break;
      case 'rivalDefeat':
        t({ from: 280, to: 50, duration: 0.3, volume: 0.3 });
        t({ from: 130, to: 40, duration: 0.2, volume: 0.2, delay: 0.12 });
        break;
      case 'death':
        t({ from: 350, to: 40, duration: 0.4, volume: 0.4 });
        t({ from: 1600, to: 160, duration: 0.22, volume: 0.25, noise: true });
        break;
      case 'forge': t({ from: 150, to: 500, duration: 0.5, volume: 0.3, wave: 'sawtooth' }); break;
      case 'charge':
        t({ from: 90, to: 300, duration: 0.6, volume: 0.35 });
        t({ from: 600, to: 2000, duration: 0.55, volume: 0.15, noise: true });
        break;
      case 'bossKick':
        t({ from: 330, to: 660, duration: 0.15, volume: 0.25 });
        t({ from: 330, to: 660, duration: 0.15, volume: 0.25, delay: 0.18 });
        break;
      case 'phase':
        t({ from: 1800, to: 100, duration: 0.3, volume: 0.25, noise: true });
        t({ from: 220, to: 440, duration: 0.35, volume: 0.2, wave: 'square', delay: 0.05 });
        break;
      case 'bossDefeat':
        t({ from: 180, to: 30, duration: 0.6, volume: 0.5 });
        t({ from: 2500, to: 80, duration: 0.55, volume: 0.4, noise: true });
        break;
      case 'bossIntro': {
        // Furnace roar swelling under the title card, a sub rumble, then a gong as the name lands.
        t({ from: 160, to: 2200, duration: 1.55, volume: 0.3, noise: true, attack: 0.42 });
        t({ from: 42, to: 78, duration: 1.5, volume: 0.42, wave: 'sine', attack: 0.38 });
        t({ from: 84, to: 120, duration: 1.1, volume: 0.12, wave: 'sawtooth', attack: 0.35 });
        const gong = 98;
        for (const [ratio, volume, duration] of [[1, 0.36, 2.9], [1.5, 0.12, 2.3], [2.41, 0.2, 2.2], [3.86, 0.12, 1.6], [5.3, 0.07, 1.1]]) {
          t({ from: gong * ratio * 1.012, to: gong * ratio, duration, volume, wave: 'sine', delay: 0.42 });
        }
        t({ from: 5200, to: 380, duration: 0.45, volume: 0.24, noise: true, delay: 0.42 });
        break;
      }
      case 'bossBurst': {
        const v = e.variant ?? 0;
        if (v >= 4) {
          // The final burst: deepest boom, long noise tail, the shell's metal clang and a rumble.
          t({ from: 72, to: 18, duration: 1.9, volume: 0.62, wave: 'sine' });
          t({ from: 150, to: 28, duration: 1.1, volume: 0.42, wave: 'triangle' });
          t({ from: 5600, to: 55, duration: 2.8, volume: 0.46, noise: true });
          t({ from: 1100, to: 140, duration: 1.4, volume: 0.18, noise: true, filter: 'bandpass', q: 2.5, delay: 0.08 });
          for (const [f, volume, duration] of [[233, 0.15, 1.7], [622, 0.09, 1.2], [1141, 0.05, 0.9]]) {
            t({ from: f, to: f * 0.86, duration, volume, wave: 'sine', delay: 0.02 });
          }
          t({ from: 62, to: 24, duration: 2.6, volume: 0.3, wave: 'sine', delay: 0.3, attack: 0.22 });
        } else {
          // Staggered bursts climb slightly in pitch so the sequence builds toward the finale.
          const k = 1 + v * 0.14;
          t({ from: 84 * k, to: 26, duration: 0.6, volume: 0.52, wave: 'sine' });
          t({ from: 180 * k, to: 40, duration: 0.34, volume: 0.32, wave: 'triangle' });
          t({ from: 3600, to: 110, duration: 0.5 + v * 0.06, volume: 0.36, noise: true });
          t({ from: 1600, to: 320, duration: 0.26, volume: 0.13, noise: true, filter: 'bandpass', q: 3, delay: 0.05 });
        }
        break;
      }
      case 'combo': {
        // Each chain step rings a whole tone higher.
        const n = Math.min(10, Math.max(2, e.variant ?? 2));
        const f = 523.25 * 2 ** ((n - 2) / 6);
        t({ from: f, to: f, duration: 0.15, volume: 0.17, wave: 'triangle' });
        t({ from: f * 1.5, to: f * 1.5, duration: 0.2, volume: 0.1, wave: 'sine', delay: 0.04 });
        t({ from: f * 2, to: f * 2.02, duration: 0.28, volume: 0.06, wave: 'sine', delay: 0.07 });
        break;
      }
      case 'clear': {
        const now = this.context?.currentTime ?? 0;
        if (now - (this.last.get('bossDefeat') ?? -100) < 0.6) {
          // Boss finale: the fanfare waits for the victory banner, then a held major chord.
          if (this.context) this.pending.push({ at: now + STAGING.victoryBanner + 0.08, play: () => {
            [392, 523.25, 659.25, 783.99].forEach((f, i) =>
              this.tone({ from: f, to: f, duration: 0.15, volume: 0.2, delay: i * 0.08, wave: 'triangle' }, 3));
            for (const f of [523.25, 659.25, 783.99, 1046.5]) {
              this.tone({ from: f, to: f * 1.003, duration: 1.5, volume: 0.09, delay: 0.34, wave: 'triangle', attack: 0.03 }, 3);
            }
            this.tone({ from: 130.81, to: 130.81, duration: 1.7, volume: 0.22, delay: 0.34, wave: 'sine', attack: 0.03 }, 3);
          } });
        } else {
          [440, 554, 659, 880].forEach((f, i) =>
            this.tone({ from: f, to: f, duration: i === 3 ? 0.4 : 0.18, volume: 0.22, delay: i * 0.12 }, 3));
        }
        break;
      }
    }
  }

  fuse(imminent: boolean, hasTimedBomb: boolean) {
    const t = this.context?.currentTime ?? 0;
    if (hasTimedBomb && t >= this.fuseAt) {
      this.fuseAt = t + (imminent ? 0.1 : 0.28);
      this.tone({ from: 1000, to: 1200, duration: 0.025, volume: 0.025, noise: true }, 0);
    }
  }

  private stopVoices() {
    for (const v of this.voices) {
      try {
        v.source.stop((this.context?.currentTime ?? 0) + 0.04);
      } catch {
        /* already stopped */
      }
    }
    this.last.clear();
  }

  reset() {
    this.stopVoices();
    this.pending = [];
    this.fuseAt = 0;
  }

  dispose() {
    this.disposed = true;
    this.pending = [];
    this.stopVoices();
    void this.context?.close().catch(() => {});
    this.master?.disconnect();
    this.compressor?.disconnect();
    this.context = null;
  }
}
