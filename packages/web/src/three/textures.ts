import * as THREE from 'three';

/** Texturas desenhadas em canvas: nada para baixar, e funciona no iframe do Veyvox. */

export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(size: number, height = size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height;
  return [c, c.getContext('2d')!];
}

function toTexture(c: HTMLCanvasElement, color: boolean, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function blotches(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  color: string,
  min: number,
  max: number,
  random: () => number,
): void {
  for (let i = 0; i < count; i++) {
    const r = min + random() * (max - min);
    const x = random() * w;
    const y = random() * h;
    // Repete do outro lado quando passa da borda, para a textura não ter emenda.
    for (const ox of [0, x < r ? w : x > w - r ? -w : 0]) {
      for (const oy of [0, y < r ? h : y > h - r ? -h : 0]) {
        const grad = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
        grad.addColorStop(0, color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grad;
        g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
        if (oy === 0 && !(y < r || y > h - r)) break;
      }
      if (ox === 0 && !(x < r || x > w - r)) break;
    }
  }
}

function scratches(
  g: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  color: string,
  length: number,
  random: () => number,
): void {
  g.strokeStyle = color;
  for (let i = 0; i < count; i++) {
    const x = random() * w;
    const y = random() * h;
    const a = random() * Math.PI * 2;
    const l = length * (0.3 + random());
    g.lineWidth = 0.5 + random() * 1.4;
    g.globalAlpha = 0.15 + random() * 0.6;
    g.beginPath();
    g.moveTo(x, y);
    g.quadraticCurveTo(
      x + Math.cos(a) * l * 0.5 + random() * 6,
      y + Math.sin(a) * l * 0.5,
      x + Math.cos(a) * l,
      y + Math.sin(a) * l,
    );
    g.stroke();
  }
  g.globalAlpha = 1;
}

export interface SurfaceMaps {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

/**
 * Tinta gasta em tons de cinza claro: a cor vem do material, então o mesmo
 * desenho serve para todas as peças pintadas.
 */
export function wornPaint(seed: number, size = 512): SurfaceMaps {
  const random = seeded(seed);
  const [c, g] = canvas(size);
  g.fillStyle = '#f4f4f4';
  g.fillRect(0, 0, size, size);
  blotches(g, size, size, 26, 'rgba(120,96,74,0.22)', 40, 150, random);
  blotches(g, size, size, 30, 'rgba(255,255,255,0.35)', 20, 90, random);
  const [rc, rg] = canvas(size);
  rg.fillStyle = 'rgb(128,128,128)';
  rg.fillRect(0, 0, size, size);
  blotches(rg, size, size, 40, 'rgba(235,235,235,0.4)', 20, 110, random);
  const [bc, bg] = canvas(size);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, size, size);
  // Lascas: metal escuro à mostra com borda de ferrugem.
  for (let i = 0; i < 46; i++) {
    const x = random() * size;
    const y = random() * size;
    const r = 1.5 + random() * random() * 17;
    const points = Array.from({ length: 9 }, (_, k) => {
      const a = (k / 9) * Math.PI * 2;
      const rr = r * (0.55 + random() * 0.7);
      return [x + Math.cos(a) * rr, y + Math.sin(a) * rr] as const;
    });
    const trace = (ctx: CanvasRenderingContext2D, fill: string, stroke?: string) => {
      ctx.beginPath();
      points.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.closePath();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      ctx.fillStyle = fill;
      ctx.fill();
    };
    trace(g, '#6d655e', '#a5643a');
    trace(rg, '#c4c4c4');
    trace(bg, '#4a4a4a');
  }
  scratches(g, size, size, 90, '#8d867f', 60, random);
  scratches(bg, size, size, 90, '#5c5c5c', 60, random);
  return {
    map: toTexture(c, true, true),
    roughnessMap: toTexture(rc, false, true),
    bumpMap: toTexture(bc, false, true),
  };
}

/** Aço escovado e riscado, para sucata e partes sem pintura. */
export function bareSteel(seed: number, size = 512): SurfaceMaps {
  const random = seeded(seed);
  const [c, g] = canvas(size);
  g.fillStyle = '#d2d3d1';
  g.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    g.fillStyle = `rgba(${random() < 0.5 ? '255,255,255' : '70,70,72'},${random() * 0.12})`;
    g.fillRect(0, y, size, 1);
  }
  blotches(g, size, size, 22, 'rgba(140,82,44,0.5)', 14, 80, random);
  scratches(g, size, size, 120, '#77736d', 80, random);
  const [rc, rg] = canvas(size);
  rg.fillStyle = 'rgb(105,105,105)';
  rg.fillRect(0, 0, size, size);
  blotches(rg, size, size, 34, 'rgba(230,230,230,0.6)', 14, 90, random);
  const [bc, bg] = canvas(size);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, size, size);
  scratches(bg, size, size, 140, '#565656', 80, random);
  return {
    map: toTexture(c, true, true),
    roughnessMap: toTexture(rc, false, true),
    bumpMap: toTexture(bc, false, true),
  };
}

/** Piso inteiro da plataforma, visto de cima. */
export function deckSurface(size: number): SurfaceMaps {
  const random = seeded(77);
  const [c, g] = canvas(size);
  const [rc, rg] = canvas(size);
  const [bc, bg] = canvas(size);
  const m = size / 2;
  const R = m;
  g.fillStyle = '#6f8782';
  g.fillRect(0, 0, size, size);
  rg.fillStyle = '#9a9a9a';
  rg.fillRect(0, 0, size, size);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, size, size);

  // Chapas em anéis, cada uma com um tom um pouco diferente.
  const rings = [0.24, 0.52, 0.8, 0.905];
  const sectors = [6, 12, 18];
  for (let ring = 0; ring < 3; ring++) {
    const r0 = rings[ring]! * R;
    const r1 = rings[ring + 1]! * R;
    const n = sectors[ring]!;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 + ring * 0.13;
      const a1 = a0 + (Math.PI * 2) / n;
      const path = (ctx: CanvasRenderingContext2D) => {
        ctx.beginPath();
        ctx.arc(m, m, r1, a0, a1);
        ctx.arc(m, m, r0, a1, a0, true);
        ctx.closePath();
      };
      const tone = Math.floor(random() * 26) - 10;
      path(g);
      g.fillStyle = `rgb(${108 + tone},${133 + tone},${126 + tone})`;
      g.fill();
      path(rg);
      const rough = 128 + Math.floor(random() * 60);
      rg.fillStyle = `rgb(${rough},${rough},${rough})`;
      rg.fill();
      // Chapa xadrez em parte dos setores.
      if (random() < 0.42) {
        for (const [ctx, color] of [
          [g, 'rgba(228,240,234,0.13)'],
          [bg, '#c4c4c4'],
        ] as const) {
          ctx.save();
          path(ctx);
          ctx.clip();
          ctx.strokeStyle = color;
          ctx.lineWidth = size / 420;
          ctx.lineCap = 'round';
          const step = size / 62;
          for (let y = 0; y < size; y += step) {
            for (let x = 0; x < size; x += step) {
              const flip = (Math.round(x / step) + Math.round(y / step)) % 2 ? 1 : -1;
              ctx.beginPath();
              ctx.moveTo(x - step * 0.24, y - step * 0.24 * flip);
              ctx.lineTo(x + step * 0.24, y + step * 0.24 * flip);
              ctx.stroke();
            }
          }
          ctx.restore();
        }
      }
      for (const [ctx, color, width] of [
        [g, 'rgba(24,32,30,0.85)', size / 380],
        [bg, '#1a1a1a', size / 300],
      ] as const) {
        path(ctx);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.stroke();
      }
      // Parafusos nos cantos.
      for (const [r, a] of [
        [r0 + R * 0.022, a0 + 0.05 / (ring + 1)],
        [r1 - R * 0.022, a0 + 0.05 / (ring + 1)],
        [r0 + R * 0.022, a1 - 0.05 / (ring + 1)],
        [r1 - R * 0.022, a1 - 0.05 / (ring + 1)],
      ] as const) {
        const x = m + Math.cos(a) * r;
        const y = m + Math.sin(a) * r;
        g.fillStyle = '#3a4643';
        g.beginPath();
        g.arc(x, y, size / 270, 0, 7);
        g.fill();
        g.fillStyle = '#b9c6c1';
        g.beginPath();
        g.arc(x - size / 1600, y - size / 1600, size / 400, 0, 7);
        g.fill();
        bg.fillStyle = '#ededed';
        bg.beginPath();
        bg.arc(x, y, size / 300, 0, 7);
        bg.fill();
      }
    }
  }

  // Centro: disco creme com o ímã estampado.
  g.fillStyle = '#d9cdae';
  g.beginPath();
  g.arc(m, m, 0.235 * R, 0, 7);
  g.fill();
  g.lineWidth = size * 0.006;
  g.strokeStyle = '#a93a27';
  g.beginPath();
  g.arc(m, m, 0.205 * R, 0, 7);
  g.stroke();
  g.save();
  g.translate(m, m);
  g.scale(R * 0.0021, R * 0.0021);
  g.lineCap = 'butt';
  g.lineWidth = 27;
  g.strokeStyle = '#a93a27';
  g.beginPath();
  g.moveTo(-31, -46);
  g.lineTo(-31, 8);
  g.arc(0, 8, 31, Math.PI, 0, true);
  g.lineTo(31, -46);
  g.stroke();
  g.strokeStyle = '#4e5a57';
  g.beginPath();
  g.moveTo(-31, -46);
  g.lineTo(-31, -22);
  g.moveTo(31, -46);
  g.lineTo(31, -22);
  g.stroke();
  g.restore();

  // Faixa de segurança na borda.
  g.save();
  g.beginPath();
  g.arc(m, m, R * 1.01, 0, Math.PI * 2);
  g.moveTo(m + 0.905 * R, m);
  g.arc(m, m, 0.905 * R, 0, Math.PI * 2);
  g.clip('evenodd');
  g.fillStyle = '#e3a81c';
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#2a2b28';
  const stripes = 64;
  for (let i = 0; i < stripes; i++) {
    const a = (i / stripes) * Math.PI * 2;
    const w = Math.PI / stripes;
    g.beginPath();
    g.moveTo(m + Math.cos(a) * R * 0.9, m + Math.sin(a) * R * 0.9);
    g.lineTo(m + Math.cos(a + w) * R * 0.9, m + Math.sin(a + w) * R * 0.9);
    g.lineTo(m + Math.cos(a + w * 2) * R * 1.01, m + Math.sin(a + w * 2) * R * 1.01);
    g.lineTo(m + Math.cos(a + w) * R * 1.01, m + Math.sin(a + w) * R * 1.01);
    g.fill();
  }
  g.restore();

  // Desgaste por cima de tudo.
  blotches(g, size, size, 46, 'rgba(66,44,26,0.3)', size * 0.02, size * 0.13, random);
  blotches(g, size, size, 26, 'rgba(18,22,22,0.32)', size * 0.02, size * 0.09, random);
  blotches(rg, size, size, 60, 'rgba(60,60,60,0.45)', size * 0.02, size * 0.1, random);
  scratches(g, size, size, 520, '#c5cec9', size * 0.05, random);
  scratches(g, size, size, 260, '#36413e', size * 0.07, random);
  scratches(bg, size, size, 420, '#565656', size * 0.05, random);
  return { map: toTexture(c, true), roughnessMap: toTexture(rc, false), bumpMap: toTexture(bc, false) };
}

export function dirtGround(size = 1024): THREE.CanvasTexture {
  const random = seeded(5);
  const [c, g] = canvas(size);
  g.fillStyle = '#80664c';
  g.fillRect(0, 0, size, size);
  blotches(g, size, size, 90, 'rgba(66,49,35,0.35)', 40, 190, random);
  blotches(g, size, size, 70, 'rgba(180,146,104,0.25)', 30, 150, random);
  for (let i = 0; i < 2600; i++) {
    const v = random();
    g.fillStyle = v < 0.5 ? 'rgba(52,40,30,0.5)' : v < 0.9 ? 'rgba(190,164,128,0.45)' : 'rgba(150,150,150,0.7)';
    const r = 0.6 + random() * random() * 4;
    g.beginPath();
    g.ellipse(random() * size, random() * size, r, r * 0.7, random() * 3, 0, 7);
    g.fill();
  }
  const t = toTexture(c, true, true);
  t.repeat.set(9, 9);
  return t;
}

export function hazardStripes(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#e9ad1d';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#262724';
  for (const x of [-64, 64]) {
    g.beginPath();
    g.moveTo(x, 128);
    g.lineTo(x + 64, 128);
    g.lineTo(x + 192, 0);
    g.lineTo(x + 128, 0);
    g.fill();
  }
  blotches(g, 128, 128, 12, 'rgba(70,45,25,0.35)', 8, 40, seeded(3));
  return toTexture(c, true, true);
}

/** Marca de teste de colisão: círculo em quadrantes. */
export function crashMark(): THREE.CanvasTexture {
  const [c, g] = canvas(128);
  g.clearRect(0, 0, 128, 128);
  g.fillStyle = '#f7d23c';
  g.beginPath();
  g.arc(64, 64, 62, 0, 7);
  g.fill();
  g.fillStyle = '#1e1f1d';
  for (const a of [0, Math.PI]) {
    g.beginPath();
    g.moveTo(64, 64);
    g.arc(64, 64, 62, a, a + Math.PI / 2);
    g.fill();
  }
  g.lineWidth = 6;
  g.strokeStyle = '#1e1f1d';
  g.beginPath();
  g.arc(64, 64, 59, 0, 7);
  g.stroke();
  return toTexture(c, true);
}

export function softDot(): THREE.CanvasTexture {
  const [c, g] = canvas(64);
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.4, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return toTexture(c, true);
}
