import type * as THREE from 'three';
import { blotches, canvas, scratches, seeded, toTexture } from './textures';

/** Quadros lado a lado em uma textura só: 4 por linha, 2 linhas. */
export const ATLAS = { cols: 4, rows: 2 } as const;
const W = 256;
const H = 320;

type Draw = (g: CanvasRenderingContext2D) => void;

const ellipse = (g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, turn = 0) => {
  g.fillStyle = fill;
  g.beginPath();
  g.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
  g.fill();
};
const shape = (g: CanvasRenderingContext2D, fill: string, points: readonly (readonly [number, number])[]) => {
  g.fillStyle = fill;
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
};
const wash = (g: CanvasRenderingContext2D, stops: readonly string[]) => {
  const sky = g.createLinearGradient(0, 0, 0, H);
  stops.forEach((c, i) => sky.addColorStop(i / (stops.length - 1), c));
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
};

/** Cores fortes e uma figura só: tem de se ler de longe e em movimento. */
const DRAWINGS: readonly Draw[] = [
  // Caveira.
  (g) => {
    wash(g, ['#7a1f16', '#3a0d0b']);
    ellipse(g, 128, 138, 78, 84, '#e2d6b4');
    shape(g, '#e2d6b4', [[84, 190], [172, 190], [162, 256], [94, 256]]);
    ellipse(g, 98, 146, 23, 27, '#1a0806', 0.15);
    ellipse(g, 158, 146, 23, 27, '#1a0806', -0.15);
    shape(g, '#1a0806', [[128, 172], [140, 200], [116, 200]]);
    for (let x = 104; x <= 152; x += 12) shape(g, '#1a0806', [[x - 2, 222], [x + 2, 222], [x + 2, 254], [x - 2, 254]]);
  },
  // Casa em chamas na colina.
  (g) => {
    wash(g, ['#1b2742', '#5b3a4c', '#d9772f']);
    shape(g, '#14110f', [[0, 250], [128, 214], [256, 256], [256, 320], [0, 320]]);
    shape(g, '#0c0a09', [[78, 222], [78, 142], [128, 98], [178, 142], [178, 222]]);
    shape(g, '#ffb22e', [[92, 150], [108, 92], [122, 128], [138, 58], [152, 122], [170, 86], [168, 152]]);
    shape(g, '#ffe58a', [[116, 146], [130, 100], [146, 146]]);
    for (const x of [98, 142]) shape(g, '#ffcf4a', [[x, 168], [x + 18, 168], [x + 18, 194], [x, 194]]);
  },
  // Retrato sem rosto.
  (g) => {
    wash(g, ['#2f4a3c', '#16241d']);
    shape(g, '#0d0c10', [[24, 320], [52, 236], [106, 212], [150, 212], [204, 236], [232, 320]]);
    shape(g, '#d8cfba', [[106, 214], [150, 214], [128, 262]]);
    ellipse(g, 128, 134, 60, 78, '#17100d');
    ellipse(g, 128, 146, 47, 62, '#cda483');
    ellipse(g, 128, 148, 36, 47, '#b98e6d');
  },
  // Árvore seca e lua vermelha.
  (g) => {
    wash(g, ['#c9a45a', '#8a5a34', '#3a2018']);
    ellipse(g, 168, 96, 52, 52, '#c02a1c');
    g.strokeStyle = '#100b09';
    g.lineCap = 'round';
    const branch = (x: number, y: number, a: number, l: number, w: number) => {
      const nx = x + Math.cos(a) * l;
      const ny = y + Math.sin(a) * l;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(nx, ny);
      g.stroke();
      if (w < 3) return;
      branch(nx, ny, a - 0.52, l * 0.74, w * 0.62);
      branch(nx, ny, a + 0.46, l * 0.7, w * 0.6);
    };
    branch(112, 300, -1.52, 84, 22);
    shape(g, '#100b09', [[0, 292], [256, 278], [256, 320], [0, 320]]);
  },
  // Olho.
  (g) => {
    wash(g, ['#d8b24a', '#8f5f1d']);
    g.fillStyle = '#efe6cf';
    g.beginPath();
    g.moveTo(16, 160);
    g.quadraticCurveTo(128, 50, 240, 160);
    g.quadraticCurveTo(128, 270, 16, 160);
    g.fill();
    ellipse(g, 128, 160, 50, 50, '#1f5b6b');
    ellipse(g, 128, 160, 24, 24, '#050505');
    ellipse(g, 144, 144, 9, 9, '#ffffff');
    shape(g, '#a31a12', [[116, 206], [140, 206], [134, 300], [122, 300]]);
  },
  // Navio no temporal.
  (g) => {
    wash(g, ['#26333d', '#6f8a8c', '#b9c4ae']);
    shape(g, '#1c1512', [[52, 208], [204, 196], [180, 244], [84, 250]]);
    shape(g, '#e4d9bd', [[120, 60], [120, 196], [58, 190]]);
    shape(g, '#cfc09c', [[130, 76], [196, 184], [130, 194]]);
    for (let i = 0; i < 4; i++) {
      g.fillStyle = ['#2c5560', '#1f424d', '#17343e', '#0e242c'][i]!;
      g.beginPath();
      g.moveTo(0, 236 + i * 22);
      for (let x = 0; x <= 256; x += 32) g.quadraticCurveTo(x + 16, 214 + i * 22 + (i % 2) * 14, x + 32, 238 + i * 22);
      g.lineTo(256, 320);
      g.lineTo(0, 320);
      g.fill();
    }
  },
  // Pegadinha: um martelo pintado.
  (g) => {
    wash(g, ['#d9cba6', '#a58e63']);
    g.save();
    g.translate(128, 166);
    g.rotate(0.5);
    shape(g, '#6b4326', [[-12, -70], [12, -70], [16, 130], [-16, 130]]);
    shape(g, '#3a3f42', [[-72, -122], [48, -122], [74, -98], [48, -66], [-72, -66]]);
    shape(g, '#59605f', [[-72, -122], [48, -122], [56, -112], [-72, -106]]);
    g.restore();
  },
  // Pegadinha: uma engrenagem pintada.
  (g) => {
    wash(g, ['#5f7f84', '#2a3e44']);
    g.save();
    g.translate(128, 160);
    for (let i = 0; i < 10; i++) {
      g.rotate((Math.PI * 2) / 10);
      shape(g, '#cfa53a', [[-16, -98], [16, -98], [22, -66], [-22, -66]]);
    }
    ellipse(g, 0, 0, 76, 76, '#cfa53a');
    ellipse(g, 0, 0, 54, 54, '#a87f22');
    ellipse(g, 0, 0, 26, 26, '#22343a');
    g.restore();
  },
];

export function paintings(): THREE.CanvasTexture {
  const [c, g] = canvas(W * ATLAS.cols, H * ATLAS.rows);
  DRAWINGS.forEach((draw, i) => {
    g.save();
    g.translate((i % ATLAS.cols) * W, Math.floor(i / ATLAS.cols) * H);
    g.beginPath();
    g.rect(0, 0, W, H);
    g.clip();
    draw(g);
    // Verniz velho: manchas, arranhões e pinceladas.
    const random = seeded(70 + i);
    blotches(g, W, H, 9, 'rgba(46,28,10,0.28)', 40, 130, random);
    scratches(g, W, H, 60, 'rgba(255,240,210,0.35)', 34, random);
    scratches(g, W, H, 40, 'rgba(20,10,4,0.5)', 26, random);
    g.restore();
  });
  return toTexture(c, true);
}

/** Lona de borracha com setas, que se repete ao longo da esteira. */
export function beltRubber(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 256);
  const random = seeded(5);
  g.fillStyle = '#2b2a28';
  g.fillRect(0, 0, 128, 256);
  blotches(g, 128, 256, 24, 'rgba(110,96,76,0.2)', 16, 60, random);
  g.fillStyle = '#121211';
  for (let y = 0; y < 256; y += 32) g.fillRect(0, y, 128, 5);
  g.fillStyle = 'rgba(214,160,52,0.62)';
  g.beginPath();
  for (const [x, y] of [[34, 116], [64, 150], [94, 116], [94, 138], [64, 172], [34, 138]] as const) g.lineTo(x, y);
  g.fill();
  scratches(g, 128, 256, 70, 'rgba(160,150,136,0.5)', 30, random);
  return toTexture(c, true, true);
}

/** Brasas e línguas de fogo, vistas de cima. */
export function embers(): THREE.CanvasTexture {
  const [c, g] = canvas(256);
  const random = seeded(8);
  g.fillStyle = '#8a1c04';
  g.fillRect(0, 0, 256, 256);
  blotches(g, 256, 256, 26, 'rgba(20,4,0,0.85)', 14, 46, random);
  blotches(g, 256, 256, 34, 'rgba(255,120,20,0.8)', 12, 48, random);
  blotches(g, 256, 256, 24, 'rgba(255,220,120,0.9)', 5, 22, random);
  return toTexture(c, true, true);
}
