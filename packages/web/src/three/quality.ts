/** O que a pessoa escolhe nos ajustes. */
export const GRAPHICS = ['auto', 'low', 'medium', 'high'] as const;
export type Graphics = (typeof GRAPHICS)[number];
export type Quality = Exclude<Graphics, 'auto'>;

export interface Rung {
  quality: Quality;
  /** Teto de pixels da tela por pixel da página. */
  ratio: number;
  /** Amostras por pixel, para suavizar as bordas. */
  samples: number;
}

/** Do mais bonito ao mais leve. No automático, o jogo desce um degrau por vez. */
export const LADDER: readonly Rung[] = [
  { quality: 'high', ratio: 1.75, samples: 4 },
  { quality: 'medium', ratio: 1.25, samples: 4 },
  { quality: 'medium', ratio: 0.9, samples: 4 },
  { quality: 'low', ratio: 1, samples: 2 },
  { quality: 'low', ratio: 0.8, samples: 2 },
  { quality: 'low', ratio: 0.65, samples: 0 },
];

export const rungOf = (quality: Quality) => LADDER.findIndex((r) => r.quality === quality);

/** Palpite antes de medir, para um computador fraco não começar engasgando. */
export function guessQuality(gpu: string): Quality {
  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  if (cores <= 4 || memory <= 4 || /swiftshader|llvmpipe|basic render/i.test(gpu)) return 'low';
  const small = /intel|mali|adreno|powervr/i.test(gpu) && !/\barc\b/i.test(gpu);
  return small || window.matchMedia('(pointer: coarse)').matches ? 'medium' : 'high';
}

/** Segundos medidos antes de cada decisão, e os primeiros, que pagam a montagem da cena. */
const WINDOW = 1.2;
const WARMUP = 0.8;
/** Abaixo de uns 48 quadros por segundo desce um degrau; abaixo de 24, dois. */
const SLOW = 1 / 48;
const CRAWL = 1 / 24;

/**
 * Decide quando descer um degrau. Se descer não acelera nada, o limite é outro (tela de
 * 30 Hz, economia de bateria, processador): volta para onde começou e para de mexer.
 */
export class Pacer {
  rung: number;
  private readonly start: number;
  private frames = 0;
  private total = -WARMUP;
  private before = 0;
  private useless = 0;
  private settled = false;

  constructor(start: number) {
    this.rung = this.start = start;
  }

  /** Recomeça a medir, por exemplo depois de trocar de cenário. */
  rest(): void {
    this.frames = 0;
    this.total = -WARMUP;
  }

  /** Devolve true quando o degrau mudou. */
  frame(dt: number): boolean {
    if (this.settled || dt <= 0) return false;
    // Um engasgo isolado não diz nada sobre a placa de vídeo.
    if (dt > 0.24) return false;
    this.total += dt;
    if (this.total <= 0) return false;
    this.frames++;
    if (this.total < WINDOW) return false;
    const average = this.total / this.frames;
    this.rest();
    if (this.before > 0) this.useless = average > this.before * 0.92 ? this.useless + 1 : 0;
    if (average <= SLOW) {
      this.before = 0;
      this.useless = 0;
      return false;
    }
    if (this.useless >= 2) {
      this.settled = true;
      const moved = this.rung !== this.start;
      this.rung = this.start;
      return moved;
    }
    if (this.rung === LADDER.length - 1) {
      this.settled = true;
      return false;
    }
    this.before = average;
    this.rung = Math.min(LADDER.length - 1, this.rung + (average > CRAWL ? 2 : 1));
    return true;
  }
}
