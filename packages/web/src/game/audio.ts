/**
 * Acerto de volume por som, medido com OfflineAudioContext: golpes e avisos se ouvem
 * por cima do ambiente, e o que se repete muito fica mais baixo.
 */
const LEVELS = {
  lock: 0.8,
  lunge: 9,
  shove: 1.35,
  draw: 1.3,
  power: 1.4,
  slam: 0.75,
  yank: 2.6,
  drop: 1.4,
  grind: 1.7,
  survive: 0.75,
  shot: 1.6,
  bolt: 2.2,
  hit: 2.2,
  boom: 0.8,
  splat: 1.2,
  door: 1.1,
  hatch: 1.2,
  trapdoor: 1.1,
  ignite: 1.5,
  wrong: 1.6,
  roast: 1.1,
  beep: 5,
  siren: 0.9,
  reel: 3.6,
  poster: 0.7,
  heart: 0.65,
  clink: 4.5,
  click: 2.3,
};
const HUM_LEVEL = 0.1;
const ROOM_LEVEL = 0.15;

export interface Ambience {
  /** 0 a 1: quanto falta para o ímã ligar, sem dizer a hora certa. */
  dread: number;
  chain: number;
  heart: number;
}

/** Sons sintetizados na hora, com o eco de um galpão. Nada para baixar. */
export class Sfx {
  private ctx: BaseAudioContext | null = null;
  private master: GainNode | null = null;
  private echo: GainNode | null = null;
  private hum: GainNode | null = null;
  private room: GainNode | null = null;
  private humPitch: OscillatorNode[] = [];
  private noise: AudioBuffer | null = null;
  private heartIn = 0;
  protected volume = 1;
  /** Volume do som que está sendo montado agora. */
  private level = 1;

  constructor(private readonly create: () => BaseAudioContext = () => new AudioContext()) {}

  /** O navegador só libera som depois de um gesto. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx instanceof AudioContext) void this.ctx.resume();
      return;
    }
    const ctx = this.create();
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.gain.value = 0.7 * this.volume;
    this.master.connect(limiter);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Eco: chiado que morre em 1,8 s, com a ponta aguda abafada.
    const length = Math.floor(ctx.sampleRate * 1.8);
    const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const out = impulse.getChannelData(c);
      let smooth = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        smooth += (Math.random() * 2 - 1 - smooth) * (0.55 - 0.42 * t);
        out[i] = smooth * (1 - t) ** 3.2;
      }
    }
    const reverb = ctx.createConvolver();
    reverb.buffer = impulse;
    this.echo = ctx.createGain();
    this.echo.gain.value = 0.5;
    this.echo.connect(reverb).connect(this.master);

    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 340;
    filter.connect(this.hum).connect(this.master);
    for (const [type, frequency] of HUM) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = frequency;
      o.connect(filter);
      o.start();
      this.humPitch.push(o);
    }
    this.room = ctx.createGain();
    this.room.gain.value = 0;
    const air = ctx.createBufferSource();
    air.buffer = this.noise;
    air.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 190;
    air.connect(low).connect(this.room).connect(this.master);
    air.start();
  }

  /** Retoma o som que o aparelho interrompeu. Quem nunca foi liberado continua calado. */
  wake(): void {
    if (this.ctx instanceof AudioContext && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  /** De 0 a 1. */
  setVolume(volume: number): void {
    this.volume = volume;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(0.7 * volume, this.ctx.currentTime, 0.03);
  }

  /** Chamado a cada quadro durante a partida. */
  ambience(dt: number, { dread, chain, heart }: Ambience): void {
    this.drone(dt, dread);
    if (chain > 0.12 && Math.random() < dt * (4 + chain * 13)) this.clink(chain);
    this.heartIn -= dt;
    if (heart > 0 && dread > 0.12 && this.heartIn <= 0) {
      this.heartIn = 0.95 - 0.55 * dread;
      this.heart(heart);
    }
  }

  /** O zumbido, que sobe com a tensão, e o ar do lugar. */
  drone(_dt: number, dread: number): void {
    if (!this.ctx || !this.hum || !this.room) return;
    const now = this.ctx.currentTime;
    this.hum.gain.setTargetAtTime(HUM_LEVEL * dread * dread, now, 0.12);
    this.room.gain.setTargetAtTime(ROOM_LEVEL, now, 0.4);
    HUM.forEach(([, f], i) => this.humPitch[i]?.frequency.setTargetAtTime(f * (1 + dread * 0.5), now, 0.15));
  }

  /** Cala o ambiente: pausa, menu e fim. */
  quiet(): void {
    if (!this.ctx) return;
    for (const g of [this.hum, this.room]) g?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
  }

  private out(gain: GainNode, wet: boolean): void {
    gain.connect(this.master!);
    if (wet) gain.connect(this.echo!);
  }

  private tone(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0, wet = true): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(18, to), t + length);
    const top = volume * this.level;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(top, t + 0.005);
    g.gain.setValueAtTime(top, t + Math.max(0.006, length * 0.2));
    g.gain.exponentialRampToValueAtTime(top * 0.01, t + length);
    g.gain.linearRampToValueAtTime(0, t + length + 0.015);
    o.connect(g);
    this.out(g, wet);
    o.start(t);
    o.stop(t + length + 0.02);
  }

  private hiss(frequency: number, q: number, length: number, volume: number, delay = 0, sweepTo = frequency, wet = true): void {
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
    s.connect(f).connect(g);
    this.out(g, wet);
    s.start(t, Math.random());
    s.stop(t + length + 0.02);
  }

  /** Batida de metal: parciais desafinadas entre si. */
  private clank(base: number, length: number, volume: number, delay = 0): void {
    [1, 2.76, 5.4, 8.93].forEach((ratio, i) =>
      this.tone('sine', base * ratio, base * ratio * 0.985, length / (1 + i * 0.55), volume / (1 + i * 0.8), delay),
    );
    this.hiss(3000, 0.8, 0.04, volume * 0.8, delay);
  }

  clink(amount: number): void {
    this.level = LEVELS.clink;
    this.clank(900 + Math.random() * 900, 0.05 + Math.random() * 0.05, 0.012 + 0.03 * amount);
    this.hiss(700, 0.7, 0.09, 0.05 * amount);
  }
  heart(amount: number): void {
    this.level = LEVELS.heart * amount;
    this.tone('sine', 66, 38, 0.13, 0.7, 0, false);
    this.tone('sine', 58, 34, 0.15, 0.5, 0.17, false);
  }
  /** Coleira fechando no pescoço. Em você, pesa mais. */
  lock(you: boolean): void {
    this.level = LEVELS.lock * (you ? 1 : 0.8);
    this.hiss(1900, 1, 0.12, 0.35);
    this.clank(260, 0.45, 0.32, 0.03);
    this.clank(620, 0.12, 0.25, 0.09);
    if (you) this.tone('sine', 95, 36, 0.4, 0.8, 0.03);
  }
  lunge(): void {
    this.level = LEVELS.lunge;
    this.hiss(380, 1.1, 0.2, 0.3, 0, 1100);
  }
  shove(): void {
    this.level = LEVELS.shove;
    this.tone('sine', 150, 48, 0.17, 0.75);
    this.hiss(320, 0.8, 0.09, 0.6);
  }
  /** Sorteio: a luz pula de pessoa em pessoa. */
  draw(): void {
    this.level = LEVELS.draw;
    for (let i = 0; i < 8; i++) this.tone('square', 128, 122, 0.05, 0.1 + i * 0.012, 0.02 + i * 0.17);
  }
  power(): void {
    this.level = LEVELS.power;
    this.tone('sawtooth', 34, 120, 0.34, 0.45);
    this.hiss(2600, 0.7, 0.3, 0.2, 0, 700);
  }
  slam(): void {
    this.level = LEVELS.slam;
    this.tone('sine', 82, 26, 0.9, 1);
    this.clank(74, 1.3, 0.5);
    this.hiss(240, 0.6, 0.35, 0.8);
  }
  yank(): void {
    this.level = LEVELS.yank;
    for (let i = 0; i < 5; i++) this.clank(420 + i * 120, 0.09, 0.2, i * 0.022);
    this.hiss(900, 1.4, 0.14, 0.6, 0.1);
    this.hiss(420, 2, 0.24, 0.5, 0.13, 180);
  }
  drop(): void {
    this.level = LEVELS.drop;
    this.tone('sawtooth', 110, 28, 0.5, 0.35);
    this.hiss(500, 0.9, 0.28, 0.25, 0, 1300);
  }
  grind(): void {
    this.level = LEVELS.grind;
    this.tone('sawtooth', 52, 38, 1.1, 0.4);
    for (let i = 0; i < 18; i++) {
      const at = i * 0.048 + Math.random() * 0.02;
      // Estalo seco e, junto, o som molhado.
      this.hiss(900 + Math.random() * 1700, 2.4, 0.03, 0.75, at);
      if (i % 2 === 0) this.hiss(260 + Math.random() * 220, 1.6, 0.12, 0.85, at, 130);
      if (i % 5 === 0) this.clank(120 + Math.random() * 70, 0.2, 0.2, at);
    }
  }
  /** Sobrou um: porta de ferro e silêncio, sem fanfarra. */
  survive(): void {
    this.level = LEVELS.survive;
    this.clank(98, 1.6, 0.45);
    for (const [f, d] of [[73.4, 0.2], [110, 0.35], [146.8, 0.5]] as const) this.tone('triangle', f, f * 0.995, 2.6, 0.24, d);
  }
  /** Tiro de fuzil no pátio: estalo seco, corpo grave e o eco nos muros. */
  shot(you: boolean): void {
    this.level = LEVELS.shot * (you ? 1.1 : 0.9);
    this.hiss(4200, 0.5, 0.05, 1);
    this.hiss(900, 0.5, 0.26, 0.9, 0.004, 220);
    this.tone('sine', 130, 30, 0.34, 1);
    this.hiss(700, 0.6, 0.5, 0.22, 0.17, 260);
  }
  /** Ferrolho: a arma está pronta de novo. */
  bolt(): void {
    this.level = LEVELS.bolt;
    this.clank(1250, 0.05, 0.12);
    this.hiss(2300, 1.4, 0.07, 0.3, 0.01);
    this.clank(820, 0.08, 0.18, 0.1);
  }
  hit(): void {
    this.level = LEVELS.hit;
    this.hiss(340, 1.2, 0.16, 0.9, 0, 130);
    this.tone('sine', 120, 42, 0.16, 0.7);
    this.hiss(200, 1, 0.2, 0.6, 0.3, 110);
  }
  boom(): void {
    this.level = LEVELS.boom;
    this.tone('sine', 110, 24, 0.7, 1);
    this.hiss(1500, 0.5, 0.4, 0.9, 0, 200);
    this.hiss(280, 1.4, 0.35, 0.8, 0.08, 120);
  }
  splat(): void {
    this.level = LEVELS.splat;
    this.tone('sine', 88, 28, 0.35, 0.9);
    this.hiss(300, 1.1, 0.3, 0.9, 0, 110);
    for (let i = 0; i < 6; i++) this.hiss(1100 + Math.random() * 900, 2.4, 0.03, 0.5, i * 0.03);
  }
  /** Porta de ferro arrombada com um chute. */
  door(): void {
    this.level = LEVELS.door;
    this.tone('sine', 120, 34, 0.3, 1);
    this.clank(112, 0.7, 0.5);
    this.hiss(700, 0.7, 0.16, 0.8, 0, 220);
    this.clank(156, 0.4, 0.22, 0.24);
  }
  /** Tampa do alçapão da torre. */
  hatch(): void {
    this.level = LEVELS.hatch;
    this.hiss(1500, 2.2, 0.12, 0.25, 0, 700);
    this.clank(210, 0.35, 0.5, 0.08);
    this.tone('sine', 92, 44, 0.14, 0.7, 0.08);
  }
  /** Alçapão batendo. */
  trapdoor(near: number): void {
    this.level = LEVELS.trapdoor * near;
    this.clank(190, 0.14, 0.3);
    this.tone('sine', 105, 48, 0.1, 0.5);
  }
  /** A peça cai e o fogo sobe: tela estala, ferro tine. */
  ignite(near: number, painting: boolean): void {
    this.level = LEVELS.ignite * near;
    this.hiss(260, 0.7, 0.42, 0.7, 0.05, 950);
    if (painting) for (let i = 0; i < 5; i++) this.hiss(1900 + Math.random() * 1600, 3, 0.025, 0.45, 0.1 + i * 0.06 + Math.random() * 0.03);
    else this.clank(840, 0.4, 0.3, 0.09);
  }
  /** Erro: zumbido grosso e a corrente recolhendo. */
  wrong(): void {
    this.level = LEVELS.wrong;
    this.tone('sawtooth', 92, 84, 0.34, 0.5);
    this.tone('square', 61, 56, 0.34, 0.3);
    for (let i = 0; i < 4; i++) this.clank(480 + i * 70, 0.07, 0.16, 0.16 + i * 0.05);
  }
  /** Alguém dentro da fornalha. */
  roast(): void {
    this.level = LEVELS.roast;
    this.tone('sine', 74, 26, 0.8, 0.9);
    this.hiss(320, 0.5, 1.3, 1, 0, 1200);
    for (let i = 0; i < 16; i++) this.hiss(1200 + Math.random() * 2400, 3, 0.03, 0.5, i * 0.07 + Math.random() * 0.04);
  }
  /** Bipe da coleira no fim do tempo. */
  beep(): void {
    this.level = LEVELS.beep;
    this.tone('square', 1480, 1480, 0.07, 0.09, 0, false);
  }
  siren(): void {
    this.level = LEVELS.siren;
    this.tone('sawtooth', 210, 390, 0.7, 0.24);
    this.tone('sawtooth', 390, 240, 0.8, 0.2, 0.7);
  }
  /** Sorteio do próximo minijogo: estalos que vão freando até travar. */
  reel(seconds: number): void {
    this.level = LEVELS.reel;
    for (let i = 0; i < 15; i++) this.hiss(1300, 3, 0.025, 0.5, seconds * (1 - (1 - i / 15) ** 0.5));
  }
  /** O cartaz para no minijogo sorteado. */
  poster(delay: number): void {
    this.level = LEVELS.poster;
    this.tone('sine', 78, 30, 0.7, 0.9, delay);
    this.clank(120, 0.9, 0.4, delay);
  }
  click(): void {
    this.level = LEVELS.click;
    this.clank(310, 0.09, 0.14);
  }

  dispose(): void {
    if (this.ctx instanceof AudioContext) void this.ctx.close();
    this.ctx = null;
  }
}

const HUM: readonly (readonly [OscillatorType, number])[] = [
  ['sawtooth', 48],
  ['square', 96.6],
  ['sawtooth', 143.2],
];
