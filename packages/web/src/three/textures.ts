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

export function canvas(size: number, height = size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height;
  return [c, c.getContext('2d')!];
}

export function toTexture(c: HTMLCanvasElement, color: boolean, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function blotches(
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

export function scratches(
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

/** Tamanho do piso desenhado, em metros. O centro da arena fica em (0, 0). */
export const FLOOR = { width: 20, depth: 18, z: -1 } as const;

/** Piso de concreto do galpão: manchas, trincas, poças e o aviso pintado no chão. */
export function concreteFloor(pixelsPerMeter: number, halfX: number, halfZ: number, words: readonly string[]): SurfaceMaps {
  const random = seeded(77);
  const w = FLOOR.width * pixelsPerMeter;
  const h = FLOOR.depth * pixelsPerMeter;
  const m = pixelsPerMeter;
  const [c, g] = canvas(w, h);
  const [rc, rg] = canvas(w, h);
  const [bc, bg] = canvas(w, h);
  g.fillStyle = '#77746b';
  g.fillRect(0, 0, w, h);
  rg.fillStyle = '#c8c8c8';
  rg.fillRect(0, 0, w, h);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, w, h);
  blotches(g, w, h, 90, 'rgba(38,36,32,0.42)', m * 0.4, m * 2.6, random);
  blotches(g, w, h, 60, 'rgba(158,150,132,0.28)', m * 0.3, m * 1.6, random);
  blotches(g, w, h, 34, 'rgba(94,58,32,0.35)', m * 0.2, m * 1.1, random);
  // Grão do cimento.
  for (let i = 0; i < 26000; i++) {
    const v = random();
    const x = random() * w;
    const y = random() * h;
    const r = 0.5 + random() * random() * m * 0.022;
    g.fillStyle = v < 0.5 ? 'rgba(22,21,19,0.32)' : 'rgba(190,184,170,0.26)';
    g.fillRect(x, y, r, r);
    bg.fillStyle = v < 0.5 ? 'rgba(40,40,40,0.5)' : 'rgba(200,200,200,0.4)';
    bg.fillRect(x, y, r, r);
  }
  const px = (x: number) => (x + FLOOR.width / 2) * m;
  const pz = (z: number) => (z - FLOOR.z + FLOOR.depth / 2) * m;

  // Juntas das placas.
  for (const [ctx, color] of [[g, 'rgba(18,17,15,0.8)'], [bg, '#141414'], [rg, '#ededed']] as const) {
    ctx.strokeStyle = color;
    ctx.lineWidth = m * 0.035;
    for (let x = -8; x <= 8; x += 4) {
      ctx.beginPath();
      ctx.moveTo(px(x), 0);
      ctx.lineTo(px(x), h);
      ctx.stroke();
    }
    for (let z = -8; z <= 8; z += 4) {
      ctx.beginPath();
      ctx.moveTo(0, pz(z));
      ctx.lineTo(w, pz(z));
      ctx.stroke();
    }
  }
  // Trincas.
  for (let i = 0; i < 26; i++) {
    let x = random() * w;
    let y = random() * h;
    let a = random() * 7;
    const trail: [number, number][] = [[x, y]];
    for (let n = 0; n < 6 + random() * 16; n++) {
      a += (random() - 0.5) * 1.1;
      x += Math.cos(a) * m * 0.16;
      y += Math.sin(a) * m * 0.16;
      trail.push([x, y]);
    }
    for (const [ctx, color] of [[g, 'rgba(15,14,12,0.85)'], [bg, '#0c0c0c']] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = m * (0.008 + random() * 0.014);
      ctx.beginPath();
      trail.forEach(([tx, ty], n) => (n ? ctx.lineTo(tx, ty) : ctx.moveTo(tx, ty)));
      ctx.stroke();
    }
  }

  // Tinta velha: contorno da área e o aviso. Desenhada à parte para poder descascar.
  const [ic, ig] = canvas(w, h);
  ig.strokeStyle = '#b98f2b';
  ig.lineWidth = m * 0.16;
  ig.strokeRect(px(-halfX), pz(-halfZ), halfX * 2 * m, halfZ * 2 * m);
  ig.fillStyle = '#b9b3a0';
  ig.textAlign = 'center';
  ig.textBaseline = 'middle';
  words.forEach((word, i) => stencil(ig, word, px(0), pz(i === 0 ? -0.72 : 0.72), m * 1.35, m * 6.6));
  ig.globalCompositeOperation = 'destination-out';
  blotches(ig, w, h, 260, 'rgba(0,0,0,0.85)', m * 0.05, m * 0.55, random);
  scratches(ig, w, h, 500, '#000', m * 0.5, random);
  for (let i = 0; i < 9000; i++) ig.fillRect(random() * w, random() * h, m * 0.03 * random(), m * 0.03 * random());
  ig.globalCompositeOperation = 'source-over';
  g.globalAlpha = 0.72;
  g.drawImage(ic, 0, 0);
  g.globalAlpha = 1;

  // Marcas de arrasto do peso e poças de água e óleo.
  scratches(g, w, h, 240, '#24221e', m * 1.4, random);
  scratches(bg, w, h, 200, '#4c4c4c', m * 1.2, random);
  for (let i = 0; i < 11; i++) {
    const x = random() * w;
    const y = random() * h;
    const r = m * (0.35 + random() * 0.95);
    for (let k = 0; k < 7; k++) {
      const ox = x + (random() - 0.5) * r * 1.5;
      const oy = y + (random() - 0.5) * r;
      const rr = r * (0.4 + random() * 0.6);
      for (const [ctx, color] of [[g, 'rgba(26,24,20,0.3)'], [rg, 'rgba(84,84,84,0.34)'], [bg, 'rgba(128,128,128,0.9)']] as const) {
        const grad = ctx.createRadialGradient(ox, oy, rr * 0.2, ox, oy, rr);
        grad.addColorStop(0, color);
        grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
        ctx.fillStyle = grad;
        ctx.fillRect(ox - rr, oy - rr, rr * 2, rr * 2);
      }
    }
  }
  return { map: toTexture(c, true), roughnessMap: toTexture(rc, false), bumpMap: toTexture(bc, false) };
}

/** Palavra pintada no chão, encolhida se for comprida. Nos outros alfabetos vale a fonte do sistema. */
function stencil(g: CanvasRenderingContext2D, word: string, x: number, y: number, size: number, widest: number): void {
  const font = (px: number) => `${/[^\u0000-\u024f\u1e00-\u1eff]/.test(word) ? 900 : 400} ${px}px "Saira Stencil One", "Arial Black", sans-serif`;
  const text = word.toLocaleUpperCase(document.documentElement.lang);
  g.font = font(size);
  g.font = font(size * Math.min(1, widest / g.measureText(text).width));
  g.fillText(text, x, y);
}

/** Troca as texturas de um piso já montado. */
export function repaintFloor(floor: THREE.MeshStandardMaterial, maps: SurfaceMaps): void {
  const kept = floor.userData.bump as THREE.Texture | undefined;
  for (const map of [floor.map, floor.roughnessMap, floor.bumpMap, kept]) map?.dispose();
  Object.assign(floor, maps);
}

/** Parede de concreto encardida, com escorridos de ferrugem. */
export function grimyWall(size = 1024): SurfaceMaps {
  const random = seeded(19);
  const [c, g] = canvas(size);
  const [rc, rg] = canvas(size);
  const [bc, bg] = canvas(size);
  g.fillStyle = '#6d6a61';
  g.fillRect(0, 0, size, size);
  rg.fillStyle = '#d0d0d0';
  rg.fillRect(0, 0, size, size);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, size, size);
  blotches(g, size, size, 70, 'rgba(30,29,26,0.4)', 50, 260, random);
  blotches(g, size, size, 40, 'rgba(150,144,128,0.25)', 30, 170, random);
  for (let i = 0; i < 70; i++) {
    const x = random() * size;
    const y = random() * size * 0.6;
    const l = size * (0.1 + random() * 0.5);
    const grad = g.createLinearGradient(0, y, 0, y + l);
    grad.addColorStop(0, random() < 0.5 ? 'rgba(98,52,24,0.45)' : 'rgba(20,19,17,0.45)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x, y, 2 + random() * 16, l);
  }
  // Marcas da fôrma de madeira.
  for (let y = 0; y < size; y += size / 8) {
    g.fillStyle = 'rgba(18,17,15,0.5)';
    g.fillRect(0, y, size, 3);
    bg.fillStyle = '#2a2a2a';
    bg.fillRect(0, y, size, 4);
    for (let x = size / 16; x < size; x += size / 4) {
      bg.beginPath();
      bg.arc(x, y + size / 16, 6, 0, 7);
      bg.fill();
      g.beginPath();
      g.arc(x, y + size / 16, 5, 0, 7);
      g.fill();
    }
  }
  scratches(g, size, size, 160, '#33312c', 70, random);
  scratches(bg, size, size, 160, '#4a4a4a', 90, random);
  return { map: toTexture(c, true, true), roughnessMap: toTexture(rc, false, true), bumpMap: toTexture(bc, false, true) };
}

/** Trama de tecido grosso, só relevo. */
export function weave(): THREE.CanvasTexture {
  const random = seeded(8);
  const [c, g] = canvas(256);
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    for (let x = 0; x < 256; x += 4) {
      const v = ((x + y) / 4) % 2 ? 105 : 150;
      const n = Math.floor(v + (random() - 0.5) * 60);
      g.fillStyle = `rgb(${n},${n},${n})`;
      g.fillRect(x, y, 4, 4);
    }
  }
  return toTexture(c, false, true);
}

/** Respingo de sangue: um borrão central, gotas em volta e fios. */
export function splat(seed: number): THREE.CanvasTexture {
  const random = seeded(seed);
  const size = 256;
  const [c, g] = canvas(size);
  g.fillStyle = '#fff';
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  const dot = (x: number, y: number, r: number) => {
    g.beginPath();
    g.ellipse(x, y, r, r * (0.7 + random() * 0.5), random() * 3, 0, 7);
    g.fill();
  };
  for (let i = 0; i < 16; i++) {
    const a = random() * 7;
    const d = random() * 30;
    dot(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 12 + random() * 22);
  }
  for (let i = 0; i < 24; i++) {
    const a = random() * 7;
    const d = 45 + random() * 70;
    const x = 128 + Math.cos(a) * d;
    const y = 128 + Math.sin(a) * d;
    dot(x, y, 1.5 + random() * random() * 11);
    if (random() < 0.5) {
      g.lineWidth = 1.5 + random() * 4;
      g.beginPath();
      g.moveTo(128 + Math.cos(a) * 28, 128 + Math.sin(a) * 28);
      g.lineTo(x, y);
      g.stroke();
    }
  }
  return toTexture(c, false);
}

/** Estampas das costas, em branco: a cor vem do material. A primeira é o número da pessoa. */
export function backPrint(kind: number, n: number): THREE.CanvasTexture | null {
  if (kind === 7) return null;
  const S = 256;
  const random = seeded(kind * 31 + n + 40);
  const [c, g] = canvas(S);
  g.fillStyle = g.strokeStyle = '#f2ecdc';
  g.lineCap = g.lineJoin = 'round';
  const erase = (draw: () => void) => {
    g.globalCompositeOperation = 'destination-out';
    draw();
    g.globalCompositeOperation = 'source-over';
  };
  const dot = (x: number, y: number, rx: number, ry = rx, turn = 0) => {
    g.beginPath();
    g.ellipse(x, y, rx, ry, turn, 0, 7);
    g.fill();
  };
  if (kind === 0) {
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '190px "Saira Stencil One", "Arial Black", sans-serif';
    g.fillText(String(n).padStart(2, '0'), 128, 140);
  } else if (kind === 1) {
    // Caveira.
    dot(128, 108, 82, 78);
    g.fillRect(84, 150, 88, 62);
    erase(() => {
      dot(96, 116, 23, 26, 0.2);
      dot(160, 116, 23, 26, -0.2);
      dot(128, 154, 9, 15);
      for (let i = 0; i < 4; i++) g.fillRect(98 + i * 18, 182, 5, 40);
    });
  } else if (kind === 2) {
    // Alvo.
    g.lineWidth = 15;
    for (const r of [96, 58]) {
      g.beginPath();
      g.arc(128, 128, r, 0, 7);
      g.stroke();
    }
    dot(128, 128, 20);
    for (const [x, y, w, h] of [[121, 8, 14, 46], [121, 202, 14, 46], [8, 121, 46, 14], [202, 121, 46, 14]] as const) g.fillRect(x, y, w, h);
  } else if (kind === 3) {
    // Mão espalmada, escorrida.
    dot(128, 160, 52, 50);
    for (const [x, y, r, t] of [[78, 84, 14, -0.24], [109, 58, 15, -0.07], [143, 58, 15, 0.08], [174, 80, 14, 0.25]] as const) dot(x, y, r, 48, t);
    dot(66, 154, 15, 42, -0.95);
    for (let i = 0; i < 7; i++) g.fillRect(84 + i * 15, 180, 6, 20 + random() * 54);
  } else if (kind === 4) {
    // Código de barras.
    let x = 26;
    while (x < 226) {
      const w = 3 + Math.floor(random() * 4) * 3.4;
      g.fillRect(x, 58, w, 118);
      x += w + 4 + random() * 9;
    }
    g.font = '42px "Saira Stencil One", "Arial Black", sans-serif';
    g.textAlign = 'center';
    g.fillText(`${n}0${n * 7}43${n}`, 126, 218);
  } else if (kind === 5) {
    // Risco de vida: triângulo com raio.
    g.lineWidth = 17;
    g.beginPath();
    g.moveTo(128, 28);
    g.lineTo(232, 216);
    g.lineTo(24, 216);
    g.closePath();
    g.stroke();
    g.beginPath();
    for (const [x, y] of [[142, 78], [100, 150], [128, 150], [112, 200], [160, 128], [130, 128]] as const) g.lineTo(x, y);
    g.fill();
  } else {
    // Asas de mariposa.
    for (const s of [-1, 1]) {
      dot(128 + s * 56, 94, 60, 40, s * -0.45);
      dot(128 + s * 42, 158, 40, 34, s * 0.55);
    }
    dot(128, 128, 13, 62);
    erase(() => {
      for (const s of [-1, 1]) {
        dot(128 + s * 70, 90, 16);
        dot(128 + s * 44, 160, 11);
      }
    });
    g.lineWidth = 5;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(128, 72);
      g.quadraticCurveTo(128 + s * 12, 34, 128 + s * 44, 24);
      g.stroke();
    }
  }
  g.globalCompositeOperation = 'destination-out';
  blotches(g, S, S, 44, 'rgba(0,0,0,0.6)', 4, 34, random);
  scratches(g, S, S, 50, '#000', 50, random);
  return toTexture(c, true);
}

/** Pátio da torre, em metros. */
export const YARD = { width: 19.4, depth: 83, z: -2 } as const;

/** Asfalto que se repete sem emenda. */
export function asphalt(size: number): SurfaceMaps {
  const random = seeded(131);
  const [c, g] = canvas(size);
  const [rc, rg] = canvas(size);
  const [bc, bg] = canvas(size);
  g.fillStyle = '#74736c';
  g.fillRect(0, 0, size, size);
  rg.fillStyle = '#d2d2d2';
  rg.fillRect(0, 0, size, size);
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, size, size);
  /** Desenha também do outro lado quando passa da borda. */
  const wrap = (x: number, y: number, r: number, draw: (x: number, y: number) => void) => {
    for (const ox of [0, -size, size]) {
      for (const oy of [0, -size, size]) {
        if (x + ox > -r && x + ox < size + r && y + oy > -r && y + oy < size + r) draw(x + ox, y + oy);
      }
    }
  };
  const cloud = (ctx: CanvasRenderingContext2D, color: string, r: number) => {
    const [x, y] = [random() * size, random() * size];
    wrap(x, y, r, (cx, cy) => {
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, color);
      grad.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
      ctx.fillStyle = grad;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    });
  };
  for (let i = 0; i < 60; i++) cloud(g, 'rgba(34,33,31,0.3)', size * (0.03 + random() * 0.12));
  for (let i = 0; i < 40; i++) cloud(g, 'rgba(158,152,136,0.16)', size * (0.02 + random() * 0.09));
  for (let i = 0; i < 16; i++) cloud(rg, 'rgba(90,90,90,0.4)', size * (0.04 + random() * 0.12));
  // Brita: grão claro e escuro, em dois tamanhos.
  for (let i = 0; i < size * 34; i++) {
    const big = random() < 0.18;
    const r = (big ? 1.5 + random() * 2.4 : 0.6 + random()) * (size / 1024);
    const [x, y, v] = [random() * size, random() * size, random()];
    g.fillStyle = v < 0.52 ? `rgba(20,19,18,${0.2 + random() * 0.35})` : `rgba(${190 + random() * 40},${184 + random() * 36},170,${0.12 + random() * 0.26})`;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
    bg.fillStyle = v < 0.52 ? 'rgba(20,20,20,0.5)' : 'rgba(230,230,230,0.5)';
    bg.beginPath();
    bg.arc(x, y, r, 0, 7);
    bg.fill();
  }
  // Remendo com emenda de piche.
  for (const [x, y, w, h] of [[0.12, 0.2, 0.3, 0.2], [0.58, 0.62, 0.24, 0.3]] as const) {
    g.fillStyle = 'rgba(26,25,24,0.42)';
    g.fillRect(x * size, y * size, w * size, h * size);
    for (const [ctx, color] of [[g, 'rgba(9,9,8,0.8)'], [bg, '#5a5a5a'], [rg, 'rgba(60,60,60,0.8)']] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = size * 0.007;
      ctx.strokeRect(x * size, y * size, w * size, h * size);
    }
  }
  for (let i = 0; i < 15; i++) {
    let [x, y, a] = [random() * size, random() * size, random() * 7];
    const trail: [number, number][] = [[x, y]];
    for (let n = 0; n < 12 + random() * 26; n++) {
      a += (random() - 0.5) * 1.2;
      x += Math.cos(a) * size * 0.02;
      y += Math.sin(a) * size * 0.02;
      trail.push([x, y]);
    }
    const thick = size * (0.0014 + random() * 0.0026);
    for (const [ctx, color] of [[g, 'rgba(8,8,7,0.85)'], [bg, '#060606']] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = thick;
      wrap(size / 2, size / 2, size, (cx, cy) => {
        ctx.beginPath();
        trail.forEach(([tx, ty], n) => (n ? ctx.lineTo(tx + cx - size / 2, ty + cy - size / 2) : ctx.moveTo(tx + cx - size / 2, ty + cy - size / 2)));
        ctx.stroke();
      });
    }
  }
  return { map: toTexture(c, true, true), roughnessMap: toTexture(rc, false, true), bumpMap: toTexture(bc, false, true) };
}

/** Desgasta a tinta de um decalque. */
function wear(g: CanvasRenderingContext2D, w: number, h: number, random: () => number): void {
  g.globalCompositeOperation = 'destination-out';
  blotches(g, w, h, 130, 'rgba(0,0,0,0.8)', h * 0.02, h * 0.2, random);
  scratches(g, w, h, 220, '#000', h * 0.2, random);
  for (let i = 0; i < 9000; i++) {
    g.fillStyle = `rgba(0,0,0,${0.3 + random() * 0.6})`;
    g.fillRect(random() * w, random() * h, 1 + random() * 3, 1 + random() * 3);
  }
  g.globalCompositeOperation = 'source-over';
}

/** A ordem pintada no chão, no idioma de quem joga. */
export function yardWord(word: string): THREE.CanvasTexture {
  const [c, g] = canvas(1280, 410);
  g.fillStyle = '#b9b3a0';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  stencil(g, word, 640, 215, 330, 1220);
  wear(g, 1280, 410, seeded(5));
  return toTexture(c, true);
}

export function yardArrow(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 320);
  g.fillStyle = '#b9b3a0';
  g.beginPath();
  for (const [x, y] of [[128, 14], [238, 142], [170, 142], [170, 306], [86, 306], [86, 142], [18, 142]] as const) g.lineTo(x, y);
  g.fill();
  wear(g, 256, 320, seeded(8));
  return toTexture(c, true);
}

/** Faixa de chegada. */
export function finishLine(): THREE.CanvasTexture {
  const [c, g] = canvas(2048, 80);
  g.fillStyle = '#c29a35';
  for (let x = -80; x < 2048; x += 96) {
    g.beginPath();
    g.moveTo(x, 80);
    g.lineTo(x + 48, 80);
    g.lineTo(x + 90, 0);
    g.lineTo(x + 42, 0);
    g.fill();
  }
  g.fillRect(0, 0, 2048, 6);
  g.fillRect(0, 74, 2048, 6);
  wear(g, 2048, 80, seeded(12));
  return toTexture(c, true);
}

/** Recorte de poça: claro onde há água. */
export function puddle(size = 256): THREE.CanvasTexture {
  const random = seeded(77);
  const [c, g] = canvas(size);
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 26; i++) {
    const a = random() * 7;
    const d = random() * size * 0.24;
    const r = size * (0.07 + random() * 0.13);
    const [x, y] = [size / 2 + Math.cos(a) * d, size / 2 + Math.sin(a) * d * 0.8];
    const grad = g.createRadialGradient(x, y, r * 0.55, x, y, r);
    grad.addColorStop(0, 'rgba(214,214,214,0.9)');
    grad.addColorStop(1, 'rgba(214,214,214,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  return toTexture(c, false);
}

/** Tábuas velhas, para os caixotes. */
export function planks(size = 512): THREE.CanvasTexture {
  const random = seeded(61);
  const [c, g] = canvas(size);
  const n = 5;
  for (let i = 0; i < n; i++) {
    const tone = 92 + random() * 44;
    g.fillStyle = `rgb(${tone},${tone * 0.8},${tone * 0.58})`;
    g.fillRect(0, (i * size) / n, size, size / n);
    for (let k = 0; k < 60; k++) {
      g.fillStyle = `rgba(${random() < 0.6 ? '34,24,15' : '190,168,132'},${0.08 + random() * 0.2})`;
      g.fillRect(random() * size * 0.6, ((i + random()) * size) / n, size * (0.2 + random()), 1 + random() * 1.5);
    }
    g.fillStyle = '#15100b';
    g.fillRect(0, (i * size) / n, size, 5);
  }
  blotches(g, size, size, 26, 'rgba(26,20,14,0.45)', 20, 120, random);
  return toTexture(c, true, true);
}
