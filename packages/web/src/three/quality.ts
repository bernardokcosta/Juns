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
  { quality: 'low', ratio: 0.5, samples: 0 },
];

/** Tela com que os tetos acima foram escolhidos, em pixels da página, e o quanto uma menor pode passar deles. */
const USUAL_AREA = 1280 * 720;
const MOST_BOOST = 1.7;

/**
 * Pixels por pixel da página. A tela do celular tem poucos da página e muitos de verdade: com o mesmo
 * teto do computador a imagem ficaria borrada, e sobraria placa de vídeo.
 */
export function pixelRatio(ceiling: number, width: number, height: number, screen: number): number {
  const boost = Math.min(MOST_BOOST, Math.max(1, Math.sqrt(USUAL_AREA / (width * height))));
  return Math.min(screen, ceiling * boost);
}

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
/**
 * Abaixo de quatro quintos da taxa da tela desce um degrau; abaixo de dois quintos, dois. Acima de 90 Hz a
 * conta para em 90: dali em diante a imagem bonita vale mais que o quadro a mais.
 */
const ENOUGH = 0.8;
const MOST_WANTED = 90;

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
  /** Já houve uma janela lenta. Uma só pode ser a chamada ou outro programa abrindo. */
  private doubt = false;
  /** Segundos por quadro da última janela medida. */
  average = 0;
  /** Quadros por segundo que a tela mostraria se o computador desse conta. */
  wanted = 60;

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
    const average = (this.average = this.total / this.frames);
    this.rest();
    if (this.before > 0) this.useless = average > this.before * 0.92 ? this.useless + 1 : 0;
    const slow = 1 / (ENOUGH * Math.min(MOST_WANTED, this.wanted));
    if (average <= slow) {
      this.before = 0;
      this.useless = 0;
      this.doubt = false;
      return false;
    }
    if (this.before === 0 && !this.doubt) {
      this.doubt = true;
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
    this.rung = Math.min(LADDER.length - 1, this.rung + (average > slow * 2 ? 2 : 1));
    return true;
  }
}
