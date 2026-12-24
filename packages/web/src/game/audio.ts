/**
 * Acerto de volume por som, medido com OfflineAudioContext: avisos e golpes se ouvem
 * por cima do zumbido do ímã, e o que se repete muito fica mais baixo.
 */
const LEVELS = {
  beep: 4.8,
  count: 1.3,
  pickup: 2.2,
  throw: 10,
  stick: 1,
  land: 1.9,
  shove: 1.5,
  whiff: 16,
  grab: 1.7,
  slip: 3.4,
  magnetOn: 0.5,
  magnetOff: 1,
  caught: 0.6,
  strip: 1.45,
  chew: 0.9,
  boing: 1,
  win: 1.1,
  click: 3.5,
};
const HUM_LEVEL = 0.07;

/** Sons sintetizados na hora. Nada para baixar no protótipo. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private hum: GainNode | null = null;
  private humPitch: OscillatorNode[] = [];
  private noise: AudioBuffer | null = null;
  muted = false;
  /** Volume do som que está sendo montado agora. */
  private level = 1;

  /** O navegador só libera som depois de um gesto. */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.6;
    this.master.connect(limiter);

    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    filter.connect(this.hum);
    this.hum.connect(this.master);
    for (const [type, frequency] of [
      ['sawtooth', 55],
      ['square', 110.7],
      ['sawtooth', 164.4],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = frequency;
      o.connect(filter);
      o.start();
      this.humPitch.push(o);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : 0.6, this.ctx.currentTime, 0.03);
  }

  setHum(level: number, pitch = 1): void {
    if (!this.hum || !this.ctx) return;
    this.hum.gain.setTargetAtTime(level * HUM_LEVEL, this.ctx.currentTime, 0.06);
    [55, 110.7, 164.4].forEach((f, i) =>
      this.humPitch[i]?.frequency.setTargetAtTime(f * pitch, this.ctx!.currentTime, 0.08),
    );
  }

  private tone(
    type: OscillatorType,
    from: number,
    to: number,
    length: number,
    volume: number,
    delay = 0,
  ): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + length);
    g.gain.setValueAtTime(0.0001, t);
    const top = volume * this.level;
    g.gain.exponentialRampToValueAtTime(top, t + 0.006);
    g.gain.setValueAtTime(top, t + Math.max(0.006, length * 0.25));
    g.gain.exponentialRampToValueAtTime(top * 0.02, t + length);
    g.gain.linearRampToValueAtTime(0, t + length + 0.015);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + length + 0.02);
  }

  private hiss(frequency: number, q: number, length: number, volume: number, delay = 0, sweepTo = frequency): void {
    if (!this.ctx || !this.master || !this.noise) return;
    const t = this.ctx.currentTime + delay;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(frequency, t);
    f.frequency.exponentialRampToValueAtTime(sweepTo, t + length);
    const g = this.ctx.createGain();
    const top = volume * this.level;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(top, t + 0.004);
    g.gain.exponentialRampToValueAtTime(top * 0.02, t + length);
    g.gain.linearRampToValueAtTime(0, t + length + 0.015);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + length + 0.02);
  }

  /** Batida de metal: parciais desafinadas entre si. */
  private clank(base: number, length: number, volume: number, delay = 0): void {
    [1, 2.76, 5.4, 8.93].forEach((ratio, i) =>
      this.tone('sine', base * ratio, base * ratio * 0.985, length / (1 + i * 0.55), volume / (1 + i * 0.8), delay),
    );
    this.hiss(3200, 0.8, 0.05, volume * 0.8, delay);
  }

  beep(high: boolean): void {
    this.level = LEVELS.beep;
    this.tone('square', high ? 1240 : 880, high ? 1240 : 880, 0.075, 0.09);
  }
  count(last: boolean): void {
    this.level = LEVELS.count;
    this.tone('square', last ? 880 : 440, last ? 880 : 440, last ? 0.4 : 0.14, 0.13);
  }
  pickup(): void {
    this.level = LEVELS.pickup;
    this.clank(520 + Math.random() * 90, 0.12, 0.1);
  }
  throw(): void {
    this.level = LEVELS.throw;
    this.hiss(700, 1.4, 0.2, 0.3, 0, 2300);
  }
  stick(): void {
    this.level = LEVELS.stick;
    this.clank(300 + Math.random() * 60, 0.34, 0.3);
    this.tone('sine', 170, 60, 0.12, 0.3);
  }
  land(): void {
    this.level = LEVELS.land;
    this.clank(420 + Math.random() * 260, 0.18, 0.05);
  }
  shove(): void {
    this.level = LEVELS.shove;
    this.tone('triangle', 230, 70, 0.16, 0.5);
    this.hiss(420, 0.9, 0.09, 0.5);
  }
  whiff(): void {
    this.level = LEVELS.whiff;
    this.hiss(500, 1.6, 0.13, 0.14, 0, 1200);
  }
  grab(): void {
    this.level = LEVELS.grab;
    this.clank(210, 0.16, 0.16);
  }
  slip(): void {
    this.level = LEVELS.slip;
    this.tone('sawtooth', 900, 300, 0.24, 0.1);
  }
  magnetOn(): void {
    this.level = LEVELS.magnetOn;
    this.clank(82, 0.9, 0.5);
    this.tone('sawtooth', 40, 220, 0.5, 0.24);
  }
  magnetOff(): void {
    this.level = LEVELS.magnetOff;
    this.tone('sawtooth', 200, 34, 0.6, 0.2);
  }
  caught(): void {
    this.level = LEVELS.caught;
    this.clank(120, 0.7, 0.55);
    this.tone('triangle', 620, 1500, 0.3, 0.2);
  }
  strip(): void {
    this.level = LEVELS.strip;
    for (let i = 0; i < 4; i++) this.clank(640 + i * 130, 0.12, 0.08, i * 0.05);
  }
  chew(): void {
    this.level = LEVELS.chew;
    for (let i = 0; i < 13; i++) {
      this.hiss(180 + Math.random() * 500, 1.2, 0.09, 0.6, i * 0.075);
      if (i % 3 === 0) this.clank(140 + Math.random() * 120, 0.15, 0.2, i * 0.075);
    }
    this.tone('sawtooth', 70, 45, 1.05, 0.26);
  }
  boing(): void {
    this.level = LEVELS.boing;
    this.tone('sine', 240, 760, 0.12, 0.26);
    this.tone('sine', 760, 200, 0.32, 0.2, 0.1);
  }
  win(): void {
    this.level = LEVELS.win;
    [392, 523.3, 659.3, 784, 1046.5].forEach((f, i) => {
      this.tone('square', f, f, i === 4 ? 0.6 : 0.16, 0.12, i * 0.12);
      this.tone('triangle', f / 2, f / 2, i === 4 ? 0.6 : 0.16, 0.2, i * 0.12);
    });
  }
  click(): void {
    this.level = LEVELS.click;
    this.clank(760, 0.07, 0.09);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
