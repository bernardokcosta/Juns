import * as THREE from 'three';
import { ARM_OPEN, collar, SLEEVES, torso, type Cut } from './body';
import { limb, noise3, smax, smin, step, type Field, type V } from './sdf';
import { canvas, seeded, toTexture } from './textures';

/**
 * Roupas. O desenho é um molde plano de frente e de costas, em metros, projetado no corpo pelo
 * sombreador. As cores ficam de fora: um mesmo desenho serve para qualquer combinação.
 */

/** Janela do molde: x de -W/2 a W/2 e y de 0 a H. */
export const PATTERN = { width: 1.36, height: 1.6, bottom: 0 } as const;

export interface Pattern {
  map: THREE.CanvasTexture;
  /** Vermelho: cor principal. Verde: cor do detalhe. Os dois: pele. Azul: relevo. */
  paint: THREE.CanvasTexture;
}

type Ink = 'main' | 'trim' | 'skin' | 'own';
const INKS: Record<Ink, string> = { main: '#f00', trim: '#0f0', skin: '#ff0', own: '#000' };
type P = readonly [number, number];

/** Contorno do braço direito no molde: a cava da manga e tudo o que fica para fora dela. */
const ARMHOLE: readonly P[] = [[0.205, 1.62], [0.196, 1.5], [0.19, 1.43], [0.197, 1.36], [0.216, 1.31], [0.238, 1.275], [0.268, 1.225], [0.31, 1.13], [0.36, 1.02], [0.42, 0.9], [0.5, 0.78], [0.7, 0.78], [0.7, 1.62]];

/** Molde em três camadas: tom, cor e relevo. */
class Tailor {
  readonly tone: CanvasRenderingContext2D;
  readonly ink: CanvasRenderingContext2D;
  readonly bump: CanvasRenderingContext2D;
  readonly random: () => number;
  private readonly k: number;
  private readonly w: number;
  private readonly h: number;

  constructor(seed: number, scale: number, base: string, ink: Ink = 'main') {
    this.random = seeded(seed);
    this.k = 753 * scale;
    this.w = Math.round(PATTERN.width * this.k) * 2;
    this.h = Math.round(PATTERN.height * this.k);
    this.tone = canvas(this.w, this.h)[1];
    this.ink = canvas(this.w, this.h)[1];
    this.bump = canvas(this.w, this.h)[1];
    this.wash(this.tone, base);
    this.wash(this.ink, INKS[ink]);
    this.wash(this.bump, '#808080');
  }

  private wash(g: CanvasRenderingContext2D, color: string): void {
    g.fillStyle = color;
    g.fillRect(0, 0, this.w, this.h);
  }

  /** Desenha em metros, com y para cima. */
  on(sides: 'front' | 'back' | 'both', draw: (g: { tone: CanvasRenderingContext2D; ink: CanvasRenderingContext2D; bump: CanvasRenderingContext2D }) => void): void {
    const { k, w, h } = this;
    for (const back of sides === 'both' ? [false, true] : [sides === 'back']) {
      for (const g of [this.tone, this.ink, this.bump]) {
        g.save();
        g.beginPath();
        g.rect(back ? w / 2 : 0, 0, w / 2, h);
        g.clip();
        g.setTransform(back ? -k : k, 0, 0, -k, back ? w * 0.75 : w / 4, h + PATTERN.bottom * k);
        g.lineJoin = g.lineCap = 'round';
      }
      draw(this);
      for (const g of [this.tone, this.ink, this.bump]) g.restore();
    }
  }

  private path(g: CanvasRenderingContext2D, points: readonly P[], close = true): void {
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    if (close) g.closePath();
  }

  /** Área com outra cor ou tom. */
  area(points: readonly P[], ink: Ink | null, tone?: string): void {
    if (points.length === 0) return;
    if (ink) {
      this.path(this.ink, points);
      this.ink.fillStyle = INKS[ink];
      this.ink.fill();
    }
    if (tone) {
      this.path(this.tone, points);
      this.tone.fillStyle = tone;
      this.tone.fill();
    }
  }

  /** Levanta ou afunda uma área, com borda macia. */
  raise(points: readonly P[], level: number, soft = 0.004): void {
    const c = Math.round(128 + level * 127);
    const g = this.bump;
    this.path(g, points);
    g.fillStyle = `rgb(${c},${c},${c})`;
    g.fill();
    g.strokeStyle = `rgba(${c},${c},${c},0.5)`;
    g.lineWidth = soft;
    g.stroke();
  }

  line(points: readonly P[], width: number, tone: string, level = 0): void {
    this.path(this.tone, points, false);
    this.tone.strokeStyle = tone;
    this.tone.lineWidth = width;
    this.tone.stroke();
    if (!level) return;
    const c = Math.round(128 + level * 127);
    this.path(this.bump, points, false);
    this.bump.strokeStyle = `rgb(${c},${c},${c})`;
    this.bump.lineWidth = width;
    this.bump.stroke();
  }

  /** Costura: o tecido afunda e a linha aparece pontilhada dos dois lados. */
  seam(points: readonly P[], double = true): void {
    this.line(points, 0.011, 'rgba(20,16,12,0.16)');
    this.line(points, 0.0036, 'rgba(14,11,8,0.72)', -0.8);
    this.tone.save();
    this.bump.save();
    for (const g of [this.tone, this.bump]) g.setLineDash([0.005, 0.0036]);
    for (const s of double ? [-1, 1] : [1]) {
      const moved = points.map(([x, y], i): P => {
        const [ax, ay] = points[Math.max(0, i - 1)]!;
        const [bx, by] = points[Math.min(points.length - 1, i + 1)]!;
        const l = Math.hypot(bx - ax, by - ay) || 1;
        return [x - ((by - ay) / l) * 0.0056 * s, y + ((bx - ax) / l) * 0.0056 * s];
      });
      this.line(moved, 0.0016, 'rgba(235,226,205,0.5)', -0.3);
    }
    this.tone.restore();
    this.bump.restore();
  }

  /** Só nos braços: o que é pintado neles não vaza para o tronco, embaixo da axila. */
  sleeves(draw: () => void): void {
    for (const g of [this.tone, this.ink, this.bump]) {
      g.save();
      g.beginPath();
      for (const s of [-1, 1]) {
        ARMHOLE.forEach(([x, y], i) => (i ? g.lineTo(s * x, y) : g.moveTo(s * x, y)));
        g.closePath();
      }
      g.clip();
    }
    draw();
    for (const g of [this.tone, this.ink, this.bump]) g.restore();
  }

  mirror(points: readonly P[], draw: (points: readonly P[]) => void): void {
    draw(points);
    draw(points.map(([x, y]) => [-x, y] as const));
  }

  /** Bolso pregado, com aba e botão. */
  pocket(x: number, y: number, w: number, h: number, ink: Ink | null = null, flap = true): void {
    const r = (x0: number, y0: number, x1: number, y1: number): P[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    this.line([...r(x - w / 2 - 0.004, y - h / 2 - 0.005, x + w / 2 + 0.004, y + h / 2), [x - w / 2 - 0.004, y - h / 2 - 0.005]], 0.012, 'rgba(10,8,6,0.35)');
    this.area(r(x - w / 2, y - h / 2, x + w / 2, y + h / 2), ink, ink ? undefined : 'rgba(255,255,255,0.05)');
    this.raise(r(x - w / 2, y - h / 2, x + w / 2, y + h / 2), 0.42);
    const i = 0.006;
    this.stitch([...r(x - w / 2 + i, y - h / 2 + i, x + w / 2 - i, y + h / 2 - i), [x - w / 2 + i, y - h / 2 + i]]);
    if (!flap) return;
    const fh = h * 0.32;
    const shape: P[] = [[x - w / 2 - 0.003, y + h / 2 + 0.004], [x + w / 2 + 0.003, y + h / 2 + 0.004], [x + w / 2 + 0.003, y + h / 2 - fh * 0.7], [x, y + h / 2 - fh], [x - w / 2 - 0.003, y + h / 2 - fh * 0.7]];
    this.line(shape.slice(2), 0.014, 'rgba(8,6,5,0.5)');
    this.raise(shape, 0.85);
    this.area(shape, ink, 'rgba(255,255,255,0.05)');
    this.stitch(shape.map(([px, py]): P => [x + (px - x) * 0.88, y + h / 2 + (py - y - h / 2) * 0.82 - 0.002]));
    this.button(x, y + h / 2 - fh * 0.62);
  }

  stitch(points: readonly P[]): void {
    this.tone.save();
    this.tone.setLineDash([0.005, 0.0036]);
    this.line(points, 0.0016, 'rgba(235,226,205,0.45)');
    this.tone.restore();
  }

  button(x: number, y: number, r = 0.0062, tone = '#6b6458'): void {
    for (const [g, fill, rr] of [[this.tone, 'rgba(0,0,0,0.5)', r * 1.5], [this.ink, INKS.own, r], [this.tone, tone, r], [this.bump, '#fff', r]] as const) {
      g.beginPath();
      g.arc(x, y, rr, 0, 7);
      g.fillStyle = fill;
      g.fill();
    }
  }

  zipper(x: number, y0: number, y1: number): void {
    this.line([[x, y0], [x, y1]], 0.03, 'rgba(10,8,6,0.3)');
    this.raise([[x - 0.013, y0], [x + 0.013, y0], [x + 0.013, y1], [x - 0.013, y1]], 0.35);
    this.area([[x - 0.0045, y0], [x + 0.0045, y0], [x + 0.0045, y1], [x - 0.0045, y1]], 'own', '#25221e');
    this.tone.save();
    this.tone.setLineDash([0.0028, 0.0028]);
    this.tone.lineCap = 'butt';
    this.line([[x, y0], [x, y1]], 0.006, '#a19a8b');
    this.tone.restore();
    this.stitch([[x - 0.0115, y0], [x - 0.0115, y1]]);
    this.stitch([[x + 0.0115, y0], [x + 0.0115, y1]]);
  }

  /** Mancha irregular feita de respingos. */
  splash(x: number, y: number, r: number, color: string, drops = 40): void {
    const { random } = this;
    for (let i = 0; i < drops; i++) {
      const a = random() * 7;
      const d = r * random() ** 0.7;
      const [px, py] = [x + Math.cos(a) * d, y + Math.sin(a) * d];
      const rr = r * (0.05 + random() ** 3 * 0.4) * (1.25 - d / r);
      const g = this.tone;
      g.fillStyle = color;
      this.blot(g, px, py, rr);
      if (random() < 0.22) g.fillRect(px - rr * 0.16, py - r * (0.3 + random()), rr * 0.32, r * (0.3 + random() * 0.6));
      if (rr > r * 0.2) this.dab(this.ink, px, py, rr * 0.75, 'rgba(0,0,0,0.75)');
    }
  }

  /** Gota esmagada no pano: contorno torto, nunca um círculo. */
  private blot(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    const n = 9 + Math.floor(this.random() * 5);
    const turn = this.random() * 7;
    const flat = 0.75 + this.random() * 0.6;
    const edge = Array.from({ length: n }, (_, i): P => {
      const a = turn + (i / n) * Math.PI * 2;
      const d = r * (0.62 + this.random() ** 1.6 * 0.85);
      return [x + Math.cos(a) * d, y + Math.sin(a) * d * flat];
    });
    const between = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    g.beginPath();
    g.moveTo(...between(edge[n - 1]!, edge[0]!));
    edge.forEach((p, i) => g.quadraticCurveTo(p[0], p[1], ...between(p, edge[(i + 1) % n]!)));
    g.fill();
  }

  private dab(g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string): void {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  /** Tecido usado: fio, desbotado nas juntas, barro na barra e suor no pescoço. */
  wear(amount: number, mud = 1): void {
    const { random } = this;
    this.on('both', ({ tone, bump }) => {
      for (let i = 0; i < 260 * amount; i++) this.dab(tone, (random() - 0.5) * 1.34, random() * 1.56, 0.02 + random() * 0.09, random() < 0.6 ? 'rgba(24,18,12,0.17)' : 'rgba(255,248,232,0.1)');
      for (const [x, y, r] of [[0.12, 0.5, 0.075], [0.36, 1.21, 0.05], [0.1, 0.88, 0.09]] as const) {
        for (const s of [-1, 1]) for (let i = 0; i < 5; i++) this.dab(tone, s * x + (random() - 0.5) * 0.05, y + (random() - 0.5) * 0.06, r * (0.5 + random() * 0.6), 'rgba(255,246,226,0.06)');
      }
      for (let i = 0; i < 70 * mud; i++) {
        const y = random() ** 2 * 0.42;
        this.dab(tone, (random() < 0.5 ? -1 : 1) * (0.13 + (random() - 0.5) * 0.2), y, 0.012 + random() * 0.05, 'rgba(38,27,17,0.4)');
      }
      for (let i = 0; i < 26; i++) this.dab(tone, (random() - 0.5) * 0.3, 1.38 + random() * 0.14, 0.02 + random() * 0.05, 'rgba(30,24,16,0.2)');
      // Riscos e fiapos.
      for (let i = 0; i < 120 * amount; i++) {
        const [x, y, a, l] = [(random() - 0.5) * 1.3, random() * 1.5, random() * 7, 0.01 + random() * 0.05];
        this.line([[x, y], [x + Math.cos(a) * l, y + Math.sin(a) * l]], 0.0012 + random() * 0.001, random() < 0.5 ? 'rgba(18,13,9,0.35)' : 'rgba(255,250,238,0.24)');
      }
      // Rugas finas, espremidas nas juntas.
      for (const [cx, cy, w, h, n] of [[0.12, 0.5, 0.1, 0.1, 26], [0.355, 1.215, 0.07, 0.07, 22], [0.13, 0.14, 0.1, 0.07, 24], [0.05, 1.03, 0.18, 0.06, 26], [0.06, 0.86, 0.12, 0.05, 18], [0.21, 1.33, 0.06, 0.08, 16]] as const) {
        for (const s of [-1, 1]) {
          for (let i = 0; i < n; i++) {
            const x = s * (cx + (random() - 0.5) * w * 2);
            const y = cy + (random() - 0.5) * h * 2;
            const l = 0.02 + random() * 0.05;
            const tilt = (random() - 0.5) * 0.9;
            const c = random() < 0.5 ? '40,40,40' : '215,215,215';
            bump.strokeStyle = `rgba(${c},0.35)`;
            bump.lineWidth = 0.003 + random() * 0.006;
            bump.beginPath();
            bump.moveTo(x - l, y - l * tilt);
            bump.quadraticCurveTo(x, y + 0.012 * (random() - 0.5), x + l, y + l * tilt);
            bump.stroke();
          }
        }
      }
    });
  }

  finish(): Pattern {
    const { w, h } = this;
    const ink = this.ink.getImageData(0, 0, w, h);
    const bump = this.bump.getImageData(0, 0, w, h).data;
    for (let i = 0; i < bump.length; i += 4) ink.data[i + 2] = bump[i]!;
    this.ink.putImageData(ink, 0, 0);
    return { map: toTexture(this.tone.canvas, true), paint: toTexture(this.ink.canvas, false) };
  }
}

const S = Math.sin(ARM_OPEN);
const C = Math.cos(ARM_OPEN);
/** Ponto do braço: `l` metros do ombro, `w` para cima do eixo. */
const arm = (l: number, w: number): P => [0.185 + S * l + C * w, 1.425 - C * l + S * w];
const across = (l: number, half = 0.09): P[] => [arm(l, -half), arm(l, half)];
const strip = (from: number, to: number, half = 0.09): P[] => [arm(from, -half), arm(from, half), arm(to, half), arm(to, -half)];

function cuffs(t: Tailor, l = 0.485): void {
  t.on('both', () => t.sleeves(() => t.mirror(across(l), (p) => t.seam(p, false))));
}
function sideSeams(t: Tailor, sleeved = true): void {
  t.on('both', () => {
    // Cava da manga e lateral da calça.
    if (sleeved) t.mirror(ARMHOLE.slice(1, 7), (p) => t.seam(p));
    t.mirror([[0.0, 0.84], [0.04, 0.6], [0.055, 0.1]], (p) => t.line(p, 0.006, 'rgba(12,9,7,0.35)', -0.4));
    t.mirror([[0.06, 0.125], [0.21, 0.125]], (p) => t.seam(p, false));
  });
}
function waist(t: Tailor, y = 1.0): void {
  t.on('both', () => t.seam([[-0.24, y], [0.24, y]]));
}
/** Pele onde a manga acaba, ou no braço inteiro. */
function bare(t: Tailor, end: number | null): void {
  t.on('both', () => {
    t.sleeves(() => {
      if (end === null) return t.mirror(ARMHOLE, (p) => t.area(p, 'skin', '#c8c8c8'));
      t.mirror(strip(end, 0.75, 0.2), (p) => t.area(p, 'skin', '#c8c8c8'));
      t.mirror(across(end - 0.016, 0.12), (p) => t.seam(p, false));
      t.mirror(across(end + 0.004, 0.12), (p) => t.line(p, 0.008, 'rgba(10,6,4,0.5)'));
    });
  });
  // Antebraço sujo, com veias e arranhões.
  t.on('both', () => {
    for (let i = 0; i < 16; i++) {
      const [x, y] = arm((end ?? 0.1) + 0.04 + t.random() * 0.26, (t.random() - 0.5) * 0.06);
      const s = t.random() < 0.5 ? -1 : 1;
      t.line([[s * x, y], [s * (x + 0.012), y - 0.03 * t.random()]], 0.002, t.random() < 0.4 ? 'rgba(90,10,6,0.7)' : 'rgba(40,24,14,0.4)');
    }
  });
}

type ShellInk = 'leather' | 'steel' | 'main' | 'trim' | 'black' | 'canvas';
export interface Shell {
  key: string;
  ink: ShellInk;
  field: Field;
  min: V;
  max: V;
  size?: number;
}

/** Folga da roupa por baixo da peça que está sendo feita: sem ela o tecido furaria cinto e colete. */
let under = 0;
/** Faz uma peça por cima de uma roupa com esta folga. */
export function over<T>(cut: Cut, make: () => T): T {
  under = padOf(cut);
  try {
    return make();
  } finally {
    under = 0;
  }
}
export const padOf = (cut: Cut) => Math.round((cut.loose * 0.9 + cut.folds * 0.002) * 1000) / 1000;

const skinny = (x: number, y: number, z: number) => torso(Math.abs(x), y, z) - under;
const legs = (ax: number, y: number, z: number) =>
  smin(limb(ax, y, z, [0.098, 0.93, 0], [0.12, 0.5, 0.012], 0.108, 0.07), limb(ax, y, z, [0.12, 0.5, 0.012], [0.132, 0.1, -0.02], 0.072, 0.076), 0.035) - under;
const lower = (x: number, y: number, z: number) => smin(skinny(x, y, z), legs(Math.abs(x), y, z), 0.04);

/** Cinto com fivela. */
export const BELT: Shell = {
  key: 'belt',
  ink: 'leather',
  field: (x, y, z) => {
    const band = smax(lower(x, y, z) - 0.017, Math.abs(y - 1.0) - 0.021, 0.006);
    const buckle = smax(Math.max(Math.abs(x) - 0.03, Math.abs(y - 1.0) - 0.027), lower(x, y, z) - 0.026, 0.006);
    return z > 0 ? Math.min(band, Math.max(buckle, 0.01 - Math.hypot(x, y - 1.0) + 0.004)) : band;
  },
  min: [-0.22, 0.95, -0.2],
  max: [0.22, 1.05, 0.2],
  size: 0.008,
};

/** Colarinho fechado, para o que passa por cima dele. */
const COLLARED = collar('open', 0.007, false);

const box2 = (x: number, y: number, cx: number, cy: number, hx: number, hy: number) => Math.max(Math.abs(x - cx) - hx, Math.abs(y - cy) - hy);

export const SHELLS = {
  vest: {
    key: 'vest',
    ink: 'trim',
    field: (x, y, z) => {
      const ax = Math.abs(x);
      const d = skinny(x, y, z);
      const cutout = Math.hypot((ax - 0.235) / 1, (y - 1.4) / 1.3) - 0.075;
      let v = smax(Math.max(d - 0.03, y - 1.47, 1.07 - y), -cutout, 0.012);
      v = smax(v, -(Math.hypot(ax, (y - 1.53) * 0.9) - 0.095), 0.012);
      if (z > 0) {
        // Placa e porta-carregadores.
        const plate = Math.max(d - 0.044, box2(x, y, 0, 1.33, 0.105, 0.085));
        let pouch = 1;
        for (const px of [-0.1, 0, 0.1]) pouch = Math.min(pouch, smax(d - 0.068, box2(x, y, px, 1.16, 0.041, 0.062), 0.012));
        v = Math.min(smin(v, plate, 0.01), pouch);
      } else v = smin(v, smax(d - 0.05, box2(x, y, 0, 1.28, 0.125, 0.13), 0.014), 0.01);
      return v;
    },
    min: [-0.27, 1.04, -0.24],
    max: [0.27, 1.5, 0.27],
  },
  apron: {
    key: 'apron',
    ink: 'trim',
    field: (x, y, z) => {
      const ax = Math.abs(x);
      const cloth = Math.min(smin(skinny(x, y, z), smin(legs(ax, y, z), limb(ax, y, z, [0, 0.9, 0.03], [0, 0.4, 0.03], 0.1, 0.09), 0.05), 0.06), 1);
      const half = y > 1.12 ? 0.105 + step(1.3, 1.1, y) * 0.07 : 0.175 + step(1.05, 0.5, y) * 0.02;
      const wave = Math.sin(x * 46 + y * 5) * 0.004 * step(0.95, 0.5, y);
      return smax(Math.max(cloth - 0.022 - wave, 0.012 - z), Math.max(ax - half, 0.42 - y, y - 1.4), 0.008);
    },
    min: [-0.23, 0.4, 0],
    max: [0.23, 1.43, 0.24],
  },
  apronStraps: {
    key: 'apronStraps',
    ink: 'leather',
    field: (x, y, z) => {
      const ax = Math.abs(x);
      const d = skinny(x, y, z);
      const neck = Math.max(Math.abs(ax - 0.09 + (y - 1.4) * 0.15) - 0.012, 1.36 - y);
      const back = Math.max(Math.abs(y - 1.03) - 0.013, z - 0.03);
      return smax(d - 0.014, Math.min(neck, back), 0.005);
    },
    min: [-0.24, 0.99, -0.22],
    max: [0.24, 1.52, 0.2],
    size: 0.008,
  },
  straps: {
    key: 'straps',
    ink: 'leather',
    field: (x, y, z) => {
      const ax = Math.abs(x);
      const d = lower(x, y, z);
      let band = Math.min(Math.abs(y - 1.36), Math.abs(y - 1.21), Math.abs(y - 1.05)) - 0.017;
      band = Math.min(band, Math.max(Math.abs(ax - 0.035) - 0.014, y - 1.05));
      const buckle = z > 0 ? Math.max(Math.min(box2(x, y, 0.07, 1.36, 0.022, 0.026), box2(x, y, -0.05, 1.21, 0.022, 0.026), box2(x, y, 0.03, 1.05, 0.022, 0.026)), d - 0.026) : 1;
      return Math.min(smax(d - 0.016, Math.max(band, 0.84 - y, ax - 0.2), 0.005), buckle);
    },
    min: [-0.24, 0.8, -0.22],
    max: [0.24, 1.41, 0.24],
    size: 0.009,
  },
  suspenders: {
    key: 'suspenders',
    ink: 'leather',
    field: (x, y, z) => {
      const ax = Math.abs(x);
      const d = skinny(x, y, z);
      const line = z > 0 ? Math.abs(ax - 0.095) : Math.abs(ax - 0.015 - Math.max(0, y - 1.15) * 0.25);
      return smax(d - 0.014, Math.max(line - 0.014, 1.0 - y), 0.005);
    },
    min: [-0.2, 0.98, -0.22],
    max: [0.2, 1.52, 0.22],
    size: 0.008,
  },
  tie: {
    key: 'tie',
    ink: 'trim',
    field: (x, y, z) => {
      // Assenta sobre a camisa e, no alto, sobre o colarinho.
      const d = Math.min(skinny(x, y, z), COLLARED(x, y, z));
      const ax = Math.abs(x);
      const end = 1.1 + ax * 0.9;
      const blade = Math.max(d - 0.009, ax - 0.012 - (1.455 - y) * 0.075, end - y, y - 1.455);
      const knot = Math.max(d - 0.017, ax - 0.013 - (y - 1.442) * 0.24, 1.44 - y, y - 1.478);
      return Math.max(smin(blade, knot, 0.004), 0.01 - z);
    },
    min: [-0.06, 1.07, 0.0],
    max: [0.06, 1.51, 0.24],
    size: 0.007,
  },
} as const satisfies Record<string, Shell>;

/** Acessórios que qualquer roupa aceita. */
export const EXTRAS: readonly (readonly Shell[])[] = [
  [],
  // Joelheiras.
  [
    {
      key: 'knees',
      ink: 'black',
      field: (x, y, z) => {
        const ax = Math.abs(x);
        const leg = legs(ax, y, z);
        const cap = smax(leg - 0.034, Math.hypot(ax - 0.12, (y - 0.5) * 0.8, z - 0.1) - 0.075, 0.014);
        const bands = Math.max(leg - 0.015, Math.min(Math.abs(y - 0.55), Math.abs(y - 0.45)) - 0.011);
        return Math.min(cap, bands);
      },
      min: [-0.24, 0.38, -0.12],
      max: [0.24, 0.62, 0.17],
      size: 0.01,
    },
  ],
  // Cinto de ferramentas.
  [
    {
      key: 'tools',
      ink: 'leather',
      field: (x, y, z) => {
        const d = lower(x, y, z);
        const at = Math.atan2(x, z);
        let bag = 1;
        for (const [a, half, top, low] of [[1.15, 0.26, 0.99, 0.84], [-1.2, 0.22, 0.99, 0.86], [2.2, 0.2, 0.99, 0.88], [-2.3, 0.26, 0.99, 0.82]] as const) {
          bag = Math.min(bag, smax(d - 0.055, Math.max((Math.abs(at - a) - half) * 0.17, y - top, low - y), 0.014));
        }
        return Math.min(smax(d - 0.018, Math.abs(y - 0.985) - 0.024, 0.006), bag);
      },
      min: [-0.29, 0.79, -0.26],
      max: [0.29, 1.03, 0.26],
    },
  ],
  // Bandoleira de cartuchos.
  [
    {
      key: 'bandolier',
      ink: 'leather',
      field: (x, y, z) => {
        const d = skinny(x, y, z);
        const line = (y - 1.22 - x * 1.25) / 1.6;
        return smax(d - 0.02, Math.max(Math.abs(line) - 0.026, 1.0 - y), 0.006);
      },
      min: [-0.26, 1, -0.24],
      max: [0.26, 1.52, 0.24],
      size: 0.009,
    },
    {
      key: 'rounds',
      ink: 'steel',
      field: (x, y, z) => {
        const d = skinny(x, y, z);
        const line = (y - 1.22 - x * 1.25) / 1.6;
        const run = (x + (y - 1.22) * 1.25) / 1.6;
        const beat = Math.abs(((((run / 0.026) % 1) + 1) % 1) - 0.5) * 0.026;
        return z < 0.02 ? 1 : Math.max(Math.hypot(beat, d - 0.024) - 0.009, Math.abs(line) - 0.034, 1.03 - y, y - 1.46);
      },
      min: [-0.22, 1.02, 0],
      max: [0.22, 1.48, 0.24],
      size: 0.0066,
    },
  ],
  // Ombreiras de borracha.
  [
    {
      key: 'shoulders',
      ink: 'black',
      field: (x, y, z) => {
        const ax = Math.abs(x);
        const a = limb(ax, y, z, [0.165, 1.44, -0.01], [0.27, 1.32, -0.01], 0.088, 0.08);
        const l = (ax - 0.185) * S - (y - 1.425) * C;
        const plates = 0.026 + 0.008 * (1 - (((l * 13) % 1) + 1) % 1);
        return smax(a - plates, Math.max(l - 0.14, -0.035 - l, -((ax - 0.13) * 0.6 + (y - 1.36) * 0.8)), 0.012);
      },
      min: [-0.42, 1.2, -0.16],
      max: [0.42, 1.6, 0.15],
    },
  ],
  // Corrente cruzada no peito (os elos são contas ovais).
  [
    {
      key: 'chains',
      ink: 'steel',
      field: (x, y, z) => {
        const d = skinny(x, y, z) - 0.016;
        let best = 1;
        for (const s of [-1, 1]) {
          const line = (y - 1.22 - s * x * 1.15) / 1.524;
          const run = (s * x + (y - 1.22) * 1.15) / 1.524;
          const k = Math.floor(run / 0.034);
          const u = (run / 0.034 - k - 0.5) * 0.034;
          const flat = ((k % 2) + 2) % 2 === 0;
          const [p, q] = flat ? [line, d] : [d, line];
          best = Math.min(best, Math.hypot(Math.hypot(Math.max(0, Math.abs(u) - 0.009), p) - 0.0115, q) - 0.0052);
        }
        return Math.max(best, 1.0 - y, y - 1.5);
      },
      min: [-0.24, 1, -0.22],
      max: [0.24, 1.51, 0.22],
      size: 0.0056,
    },
  ],
];

export interface Outfit {
  cut: Cut;
  shells: readonly Shell[];
  roughness: number;
  /** Estampa e número só onde a roupa deixa espaço. */
  chest: boolean;
  draw(scale: number): Pattern;
}

const CLOTH: Cut = { sleeve: 'long', neck: 'open', loose: 0.002, folds: 1 };
const FADED = '#b4b0a8';
const BLOOD = 'rgba(58,6,4,0.72)';

export const OUTFITS: readonly Outfit[] = [
  // Macacão.
  {
    cut: { ...CLOTH, loose: 0.006 },
    shells: [BELT],
    roughness: 0.93,
    chest: false,
    draw(scale) {
      const t = new Tailor(3, scale, FADED);
      sideSeams(t);
      t.on('both', () => {
        t.mirror([[0.05, 1.52], [0.2, 1.47], [0.2, 1.4], [0, 1.385]], (p) => t.area(p, 'trim'));
        t.seam([[-0.2, 1.4], [0, 1.385], [0.2, 1.4]]);
        t.mirror([[0.045, 0.6], [0.205, 0.6], [0.205, 0.38], [0.05, 0.38]], (p) => {
          t.area(p, 'trim');
          t.raise(p, 0.3);
          t.seam([...p, p[0]!], false);
        });
        t.sleeves(() => {
          t.mirror(strip(0.225, 0.33), (p) => t.area(p, 'trim'));
          t.mirror(strip(0.45, 0.55), (p) => t.area(p, 'trim'));
        });
      });
      cuffs(t, 0.45);
      waist(t);
      t.on('back', () => t.area([[-0.06, 1.505], [0.06, 1.505], [0.02, 1.388], [-0.02, 1.388]], 'trim'));
      t.on('front', () => {
        t.zipper(0, 0.86, 1.5);
        t.pocket(0.105, 1.3, 0.095, 0.105);
        t.pocket(-0.105, 1.3, 0.095, 0.105);
        t.pocket(0.15, 0.73, 0.1, 0.13);
        t.pocket(-0.15, 0.73, 0.1, 0.13);
        t.line([[0.075, 1.36], [0.075, 1.31]], 0.008, '#8b2a1c', 0.6);
      });
      t.on('back', () => {
        t.pocket(0.085, 0.88, 0.1, 0.11, null, false);
        t.pocket(-0.085, 0.88, 0.1, 0.11, null, false);
      });
      t.wear(1, 1.3);
      t.on('front', () => t.splash(-0.06, 1.12, 0.07, BLOOD, 24));
      return t.finish();
    },
  },
  // Listrado de presídio.
  {
    cut: { ...CLOTH, loose: 0.004, folds: 1.15 },
    shells: [],
    roughness: 0.96,
    chest: true,
    draw(scale) {
      const t = new Tailor(5, scale, '#c2bdb1');
      t.on('both', () => {
        for (let y = 0.1; y < 1.56; y += 0.124) t.area([[-0.7, y], [0.7, y], [0.7, y + 0.06], [-0.7, y + 0.06]], 'trim');
        // Nas mangas as listras acompanham o braço.
        t.sleeves(() => {
          t.mirror(ARMHOLE, (p) => t.area(p, 'main'));
          for (let l = 0.026; l < 0.6; l += 0.108) t.mirror(strip(l, l + 0.052, 0.16), (p) => t.area(p, 'trim'));
        });
      });
      sideSeams(t);
      cuffs(t);
      waist(t, 0.985);
      t.on('front', () => {
        t.seam([[0.012, 0.985], [0.012, 1.5]], false);
        for (let y = 1.05; y < 1.5; y += 0.085) t.button(0, y, 0.0075, '#d6cfbd');
        t.pocket(0.1, 1.32, 0.09, 0.1, null, false);
      });
      t.wear(1.15, 1.2);
      return t.finish();
    },
  },
  // Açougueiro.
  {
    cut: { sleeve: 'short', neck: 'open', loose: 0.004, folds: 0.9 },
    shells: [SHELLS.apron, SHELLS.apronStraps],
    roughness: 0.92,
    chest: false,
    draw(scale) {
      const t = new Tailor(7, scale, '#b0aa9e');
      sideSeams(t);
      bare(t, SLEEVES.short);
      t.on('both', () => t.area([[-0.3, 0], [0.3, 0], [0.3, 1.0], [-0.3, 1.0]], 'own', '#34322f'));
      waist(t);
      t.on('front', () => {
        for (let y = 1.42; y < 1.5; y += 0.05) t.button(0, y);
      });
      t.wear(1, 1);
      t.on('both', () => {
        for (const s of [-1, 1]) t.splash(s * 0.38, 1.17, 0.1, BLOOD, 40);
        t.splash(0.12, 1.36, 0.1, BLOOD, 40);
      });
      return t.finish();
    },
  },
  // Tático.
  {
    cut: { ...CLOTH, loose: 0.006, folds: 1.1 },
    shells: [SHELLS.vest, BELT],
    roughness: 0.92,
    chest: false,
    draw(scale) {
      const t = new Tailor(9, scale, '#aeaaa0');
      const { random } = t;
      // Camuflagem: manchas só no tom.
      t.on('both', ({ tone }) => {
        for (let i = 0; i < 230; i++) {
          const [x, y] = [(random() - 0.5) * 1.34, random() * 1.55];
          tone.fillStyle = ['rgba(40,38,30,0.5)', 'rgba(90,84,66,0.5)', 'rgba(220,214,190,0.35)'][i % 3]!;
          tone.beginPath();
          for (let k = 0; k < 9; k++) {
            const a = (k / 9) * 6.283;
            const r = 0.016 + random() * 0.036;
            tone.lineTo(x + Math.cos(a) * r * 1.7, y + Math.sin(a) * r);
          }
          tone.fill();
        }
      });
      sideSeams(t);
      cuffs(t);
      t.on('front', () => {
        t.pocket(0.17, 0.72, 0.1, 0.15);
        t.pocket(-0.17, 0.72, 0.1, 0.15);
      });
      t.on('both', () => {
        t.sleeves(() =>
          t.mirror(strip(0.07, 0.165, 0.04), (p) => {
            t.raise(p, 0.4);
            t.stitch([...p, p[0]!]);
          }),
        );
      });
      t.wear(0.8, 1.6);
      return t.finish();
    },
  },
  // Traje químico.
  {
    cut: { sleeve: 'long', neck: 'high', loose: 0.017, folds: 0.75 },
    shells: [],
    roughness: 0.52,
    chest: true,
    draw(scale) {
      const t = new Tailor(11, scale, '#cfccc2');
      const tape = (p: readonly P[]) => {
        t.area(p, 'trim');
        t.raise(p, 0.3);
      };
      t.on('both', () => {
        t.sleeves(() => t.mirror(strip(0.44, 0.5, 0.12), tape));
        t.mirror([[0.02, 0.2], [0.26, 0.2], [0.26, 0.255], [0.02, 0.255]], tape);
        t.mirror([[0.185, 1.52], [0.21, 1.52], [0.24, 1.29], [0.212, 1.29]], tape);
        tape([[-0.3, 0.985], [0.3, 0.985], [0.3, 1.015], [-0.3, 1.015]]);
      });
      t.on('front', () => {
        tape([[-0.03, 0.86], [0.03, 0.86], [0.03, 1.52], [-0.03, 1.52]]);
        t.stitch([[-0.022, 0.86], [-0.022, 1.52]]);
        t.stitch([[0.022, 0.86], [0.022, 1.52]]);
      });
      t.on('back', () => tape([[-0.014, 0.86], [0.014, 0.86], [0.014, 1.52], [-0.014, 1.52]]));
      t.wear(0.7, 1.5);
      return t.finish();
    },
  },
  // Camisa de força.
  {
    cut: { ...CLOTH, neck: 'high', loose: 0.007, folds: 1.1 },
    shells: [SHELLS.straps],
    roughness: 0.95,
    chest: false,
    draw(scale) {
      const t = new Tailor(13, scale, '#cbc4b3');
      t.on('both', () => {
        t.area([[-0.3, 0], [0.3, 0], [0.3, 0.92], [-0.3, 0.92]], 'trim');
        t.seam([[-0.3, 0.92], [0.3, 0.92]]);
        t.sleeves(() => t.mirror(strip(0.43, 0.6, 0.12), (p) => t.area(p, 'own', '#3a2c20')));
        t.mirror([[0.1, 0.92], [0.12, 1.2], [0.1, 1.5]], (p) => t.seam(p));
      });
      sideSeams(t);
      cuffs(t, 0.43);
      t.wear(1.3, 1.1);
      t.on('front', () => {
        t.splash(0.02, 1.42, 0.08, BLOOD, 34);
        t.splash(-0.1, 1.0, 0.06, 'rgba(70,56,26,0.4)', 20);
      });
      return t.finish();
    },
  },
  // Regata e suspensório.
  {
    cut: { sleeve: 'none', neck: 'none', loose: 0.001, folds: 0.8 },
    shells: [SHELLS.suspenders, BELT],
    roughness: 0.94,
    chest: false,
    draw(scale) {
      const t = new Tailor(15, scale, '#bdb8ad');
      bare(t, null);
      t.on('both', () => {
        // Ombro e colo à mostra, com cava e decote em curva.
        const cava: P[] = [[0.112, 1.6], [0.12, 1.47], [0.131, 1.41], [0.15, 1.355], [0.176, 1.315], [0.205, 1.29], [0.24, 1.27]];
        const decote = Array.from({ length: 13 }, (_, i): P => {
          const a = (i / 12) * Math.PI;
          return [-Math.cos(a) * 0.076, 1.485 - Math.sin(a) * 0.075];
        });
        t.mirror([...cava, [0.3, 1.27], [0.3, 1.6]], (p) => t.area(p, 'skin', '#c8c8c8'));
        t.area([[-0.076, 1.6], ...decote, [0.076, 1.6]], 'skin', '#c8c8c8');
        t.mirror(cava, (p) => t.line(p, 0.009, 'rgba(16,10,7,0.4)', 0.5));
        t.line([[-0.076, 1.6], ...decote, [0.076, 1.6]], 0.009, 'rgba(16,10,7,0.4)', 0.5);
        for (let x = -0.24; x < 0.24; x += 0.011) t.line([[x, 1.0], [x, 1.42]], 0.003, 'rgba(10,8,6,0.07)', -0.12);
        t.area([[-0.3, 0], [0.3, 0], [0.3, 1.0], [-0.3, 1.0]], 'trim', '#aaa69c');
      });
      sideSeams(t, false);
      t.on('front', () => {
        t.mirror([[0.07, 0.96], [0.17, 0.88]], (p) => t.seam(p));
        t.seam([[0, 0.99], [0.004, 0.86]], false);
        t.pocket(0.16, 0.7, 0.09, 0.12);
      });
      t.wear(1.2, 1.3);
      t.on('front', () => t.splash(0.03, 1.2, 0.1, 'rgba(56,44,24,0.35)', 40));
      return t.finish();
    },
  },
  // Terno.
  {
    cut: { ...CLOTH, loose: 0.007, folds: 0.65 },
    shells: [SHELLS.tie],
    roughness: 0.88,
    chest: false,
    draw(scale) {
      const t = new Tailor(17, scale, '#a5a29b');
      t.on('both', () => {
        t.sleeves(() => t.mirror(strip(0.49, 0.6, 0.12), (p) => t.area(p, 'own', '#c8c2b2')));
        // Risca de giz.
        for (let x = -0.68; x < 0.68; x += 0.026) t.line([[x, 0], [x, 1.6]], 0.0014, 'rgba(235,230,214,0.2)');
        t.seam([[-0.3, 0.86], [0.3, 0.86]], false);
        t.line([[-0.3, 0.853], [0.3, 0.853]], 0.012, 'rgba(0,0,0,0.45)');
      });
      sideSeams(t);
      cuffs(t, 0.47);
      t.on('front', () => {
        // Camisa, lapelas e abotoamento.
        t.area([[-0.075, 1.6], [-0.07, 1.46], [0, 1.16], [0.07, 1.46], [0.075, 1.6]], 'own', '#cdc7b8');
        t.mirror([[0.075, 1.53], [0.115, 1.42], [0.138, 1.4], [0.115, 1.375], [0.012, 1.15], [0.0, 1.16], [0.07, 1.45]], (p) => {
          t.line([...p, p[0]!], 0.012, 'rgba(0,0,0,0.4)');
          t.raise(p, 0.5);
          t.area(p, 'main', 'rgba(255,255,255,0.05)');
          t.stitch(p);
        });
        t.seam([[0.004, 1.15], [0.012, 0.86]], false);
        t.button(0, 1.12, 0.009, '#2b2723');
        t.button(0, 1.03, 0.009, '#2b2723');
        t.mirror([[0.085, 0.965], [0.175, 0.965], [0.175, 0.935], [0.085, 0.935]], (p) => {
          t.raise(p, 0.5);
          t.line([...p, p[0]!], 0.004, 'rgba(0,0,0,0.5)');
        });
        t.line([[0.075, 1.315], [0.135, 1.325]], 0.009, '#a9a292', 0.4);
      });
      t.on('back', () => t.seam([[0, 0.86], [0, 1.5]]));
      t.wear(0.8, 1.1);
      t.on('front', () => t.splash(-0.03, 1.36, 0.06, BLOOD, 26));
      return t.finish();
    },
  },
  // Jaqueta de couro.
  {
    cut: { ...CLOTH, loose: 0.009, folds: 0.95 },
    shells: [BELT],
    roughness: 0.55,
    chest: false,
    draw(scale) {
      const t = new Tailor(19, scale, '#a8a49c');
      t.on('both', () => {
        t.area([[-0.3, 0], [0.3, 0], [0.3, 1.0], [-0.3, 1.0]], 'trim', '#b2aea6');
        t.seam([[-0.3, 1.035], [0.3, 1.035]]);
        t.sleeves(() => {
          for (let k = 0; k < 5; k++) t.mirror(across(0.205 + k * 0.022), (p) => t.seam(p, false));
        });
        t.mirror([[0.05, 1.53], [0.12, 1.4], [0.24, 1.38]], (p) => t.seam(p));
      });
      sideSeams(t);
      cuffs(t);
      t.on('front', () => {
        t.area([[-0.055, 1.6], [-0.06, 1.46], [0.02, 1.3], [0.07, 1.46], [0.075, 1.6]], 'own', '#3b3833');
        t.zipper(0.03, 1.03, 1.31);
        t.mirror([[0.075, 1.53], [0.13, 1.4], [0.03, 1.3], [0.066, 1.46]], (p) => {
          t.raise(p, 0.6);
          t.line([...p, p[0]!], 0.007, 'rgba(0,0,0,0.55)');
        });
        t.line([[-0.05, 1.23], [-0.14, 1.3]], 0.01, '#26231f', -0.5);
        t.line([[-0.05, 1.23], [-0.14, 1.3]], 0.004, '#a8a193');
        t.line([[0.09, 1.13], [0.16, 1.17]], 0.01, '#26231f', -0.5);
        t.pocket(0.15, 0.72, 0.09, 0.12, null, false);
      });
      t.wear(1, 1.2);
      return t.finish();
    },
  },
];

const drawn = new Map<string, Pattern>();
export function patternOf(outfit: number, coarse: boolean): Pattern {
  const key = `${outfit}:${coarse}`;
  let pattern = drawn.get(key);
  if (!pattern) drawn.set(key, (pattern = OUTFITS[outfit]!.draw(coarse ? 0.5 : 1)));
  return pattern;
}

/** Janela do rosto, para o mesmo sombreador. */
export const FACE = { width: 0.3, height: 0.46, bottom: 1.4 } as const;
let face: Pattern | null = null;

/** Rosto cansado: olheiras, barba por fazer, cortes. */
export function facePattern(): Pattern {
  if (face) return face;
  const random = seeded(77);
  const half = 1024;
  const k = half / FACE.width;
  const [w, h] = [half * 2, Math.round(FACE.height * k)];
  const [tc, tone] = canvas(w, h);
  const [ic, ink] = canvas(w, h);
  tone.fillStyle = '#c9c4c0';
  tone.fillRect(0, 0, w, h);
  ink.fillStyle = '#ffff80';
  ink.fillRect(0, 0, w, h);
  const at = (x: number, y: number): P => [(x / FACE.width + 0.5) * half, h - (y - FACE.bottom) * k];
  const dab = (g: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, flat = 1) => {
    const [px, py] = at(x, y);
    g.save();
    g.translate(px, py);
    g.scale(1, flat);
    const grad = g.createRadialGradient(0, 0, 0, 0, 0, r * k);
    grad.addColorStop(0, color);
    grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = grad;
    g.fillRect(-r * k, -r * k, r * 2 * k, r * 2 * k);
    g.restore();
  };
  // Pele desigual: manchas largas e macias, e poros miúdos.
  for (let i = 0; i < 420; i++) dab(tone, (random() - 0.5) * FACE.width, FACE.bottom + random() * FACE.height, 0.008 + random() * 0.03, random() < 0.55 ? 'rgba(96,30,18,0.1)' : 'rgba(255,238,220,0.09)');
  for (let i = 0; i < 420; i++) {
    const c = random() < 0.55 ? 'rgba(96,30,18,0.1)' : 'rgba(255,238,220,0.09)';
    tone.save();
    tone.translate(half, 0);
    dab(tone, (random() - 0.5) * FACE.width, FACE.bottom + random() * FACE.height, 0.008 + random() * 0.03, c);
    tone.restore();
  }
  for (let i = 0; i < 9000; i++) {
    tone.fillStyle = random() < 0.6 ? 'rgba(70,24,14,0.12)' : 'rgba(255,240,225,0.12)';
    tone.fillRect(random() * w, random() * h, 1 + random() * 1.6, 1 + random() * 1.6);
  }
  for (const s of [-1, 1]) {
    dab(tone, s * 0.031, 1.697, 0.028, 'rgba(48,12,14,0.62)', 0.75);
    dab(tone, s * 0.033, 1.682, 0.02, 'rgba(62,26,44,0.45)', 0.6);
    dab(tone, s * 0.046, 1.665, 0.028, 'rgba(150,40,26,0.2)');
    // Sobrancelha, fio a fio.
    for (let i = 0; i < 90; i++) {
      const u = random();
      const [x, y] = at(s * (0.013 + u * 0.036), 1.7215 + Math.sin(u * 2.6) * 0.005 + (random() - 0.5) * 0.006);
      tone.strokeStyle = 'rgba(22,14,10,0.75)';
      tone.lineWidth = 1.7;
      tone.beginPath();
      tone.moveTo(x, y);
      tone.lineTo(x + s * (8 + random() * 13), y - 6 + random() * 12 * u);
      tone.stroke();
    }
  }
  // Barba por fazer: sombra embaixo e fios curtos, sumindo no pescoço.
  for (const s of [-1, 0, 1]) dab(tone, s * 0.04, 1.615, 0.045, 'rgba(38,28,26,0.3)', 0.75);
  for (let i = 0; i < 9500; i++) {
    const x = (random() - 0.5) * 0.17;
    const y = 1.545 + random() * 0.12;
    if (Math.hypot(x / 0.024, (y - 1.633) / 0.011) < 1 || y > 1.625 + Math.abs(x) * 0.55 + 0.024 || random() > (y - 1.54) / 0.045) continue;
    const [px, py] = at(x, y);
    tone.fillStyle = `rgba(24,17,14,${0.25 + random() * 0.3})`;
    tone.fillRect(px, py, 1.5, 2 + random() * 2.6);
  }
  dab(tone, 0, 1.6325, 0.024, 'rgba(110,34,30,0.6)', 0.42);
  const [mx, my] = at(0, 1.6325);
  tone.fillStyle = 'rgba(24,5,5,0.85)';
  tone.fillRect(mx - 76, my - 3, 152, 6);
  // Cortes com crosta.
  for (const [x, y, dx, dy] of [[-0.05, 1.69, 0.016, -0.034], [0.02, 1.765, 0.03, -0.012], [0.032, 1.62, 0.014, 0.012]] as const) {
    const [ax, ay] = at(x, y);
    const [bx, by] = at(x + dx, y + dy);
    dab(tone, x + dx / 2, y + dy / 2, 0.022, 'rgba(120,22,16,0.4)');
    // Afina nas pontas, com a borda irregular.
    const long = Math.hypot(bx - ax, by - ay);
    for (const [color, width] of [['rgba(118,20,14,0.5)', 9], ['rgba(104,14,10,0.7)', 5.5], ['rgba(40,5,4,0.9)', 2.6]] as const) {
      tone.fillStyle = color;
      tone.beginPath();
      for (const s of [1, -1]) {
        for (let i = 0; i <= 14; i++) {
          const k = s > 0 ? i / 14 : 1 - i / 14;
          const wide = s * width * Math.sin(k * Math.PI) ** 0.7 * (0.7 + random() * 0.6);
          tone.lineTo(ax + (bx - ax) * k - ((by - ay) / long) * wide, ay + (by - ay) * k + ((bx - ax) / long) * wide);
        }
      }
      tone.fill();
    }
  }
  // Nuca e couro cabeludo raspado.
  tone.fillStyle = 'rgba(26,18,14,0.26)';
  for (let i = 0; i < 19000; i++) {
    const [px, py] = [half + random() * half, random() ** 0.8 * h * 0.62];
    tone.fillRect(px, py, 1.6, 2 + random() * 2);
  }
  for (let i = 0; i < 6000; i++) {
    const x = (random() - 0.5) * 0.2;
    const [px, py] = at(x, 1.768 + random() ** 0.7 * 0.08 + Math.abs(x) * -0.25);
    tone.fillRect(px, py, 1.6, 2 + random() * 2);
  }
  face = { map: toTexture(tc, true), paint: toTexture(ic, false) };
  return face;
}

/** Lama e uso das peças por cima da roupa, nos vértices. */
const grimy = new WeakSet<THREE.BufferGeometry>();
export function grime(geometry: THREE.BufferGeometry, blood: number): void {
  // Em um conjunto à parte: cópias de uma malha dividem o mesmo `userData`.
  if (grimy.has(geometry)) return;
  grimy.add(geometry);
  const p = geometry.attributes.position!;
  const c = geometry.attributes.color!;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const dirt = 1 - 0.45 * step(0.45, 0.75, noise3(x * 13, y * 13, z * 13) * 0.6 + noise3(x * 37, y * 37, z * 37) * 0.4);
    const red = blood * step(0.53, 0.585, noise3(x * 9 + 4, y * 7, z * 9) * 0.66 + noise3(x * 31, y * 17, z * 31) * 0.34);
    const old = blood * step(0.44, 0.56, noise3(x * 6 + 9, y * 4, z * 6)) * (1 - red);
    c.setXYZ(i, c.getX(i) * dirt * (1 - red * 0.68) * (1 - old * 0.2), c.getY(i) * dirt * (1 - red * 0.96) * (1 - old * 0.42), c.getZ(i) * dirt * (1 - red * 0.96) * (1 - old * 0.5));
  }
}
