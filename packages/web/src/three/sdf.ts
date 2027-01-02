import * as THREE from 'three';

/** Modelagem por campos de distância: formas fundidas em código, sem nada para baixar. */

export type V = readonly [number, number, number];
export type Field = (x: number, y: number, z: number) => number;

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const step = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** `Math.hypot` cuida de números gigantes que aqui não existem, e custa várias vezes mais. */
const length3 = (x: number, y: number, z: number) => Math.sqrt(x * x + y * y + z * z);
/** União com solda de largura `k`. */
export const smin = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
};
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);

/** Cápsula com raio que muda de uma ponta à outra. */
export function limb(x: number, y: number, z: number, a: V, b: V, ra: number, rb: number): number {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return length3(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}

export function ball(x: number, y: number, z: number, at: V, r: V): number {
  const px = (x - at[0]) / r[0];
  const py = (y - at[1]) / r[1];
  const pz = (z - at[2]) / r[2];
  const k = length3(px, py, pz);
  return (k - 1) * Math.min(r[0], r[1], r[2]) * (k > 1 ? 1 : 1 / Math.max(0.35, k) ** 0.5);
}

/** Caixa de cantos arredondados. */
export function brick(x: number, y: number, z: number, at: V, half: V, r: number): number {
  const px = Math.abs(x - at[0]) - half[0] + r;
  const py = Math.abs(y - at[1]) - half[1] + r;
  const pz = Math.abs(z - at[2]) - half[2] + r;
  return length3(Math.max(px, 0), Math.max(py, 0), Math.max(pz, 0)) + Math.min(Math.max(px, py, pz), 0) - r;
}

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Os oito cantos de cada cubo do ruído, guardados para os pontos vizinhos: o seno deles era a maior parte do tempo de
 * montar uma roupa. Cada linha tem o cubo e os cantos, e um cubo novo toma o lugar de outro.
 */
const CUBES = 4096;
const corners = new Float64Array(CUBES * 11).fill(NaN);

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function noise3(x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const c = (((i * 73_856_093) ^ (j * 19_349_663) ^ (k * 83_492_791)) & (CUBES - 1)) * 11;
  if (corners[c] !== i || corners[c + 1] !== j || corners[c + 2] !== k) {
    corners[c] = i;
    corners[c + 1] = j;
    corners[c + 2] = k;
    for (let n = 0; n < 8; n++) corners[c + 3 + n] = hash3(i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2));
  }
  const u = step(0, 1, x - i);
  const v = step(0, 1, y - j);
  const near = mix(mix(corners[c + 3]!, corners[c + 4]!, u), mix(corners[c + 5]!, corners[c + 6]!, u), v);
  const far = mix(mix(corners[c + 7]!, corners[c + 8]!, u), mix(corners[c + 9]!, corners[c + 10]!, u), v);
  return mix(near, far, step(0, 1, z - k));
}

/** Blocos longe da superfície são pulados, primeiro os grandes e depois os pequenos: é o que deixa a malha fina sair barata. */
const BLOCK = 4;
const SMALL = 2;

export interface Surface {
  points: number[];
  index: number[];
}

/** Superfície do campo por "surface nets": um vértice por célula cortada, malha lisa. */
export function polygonize(field: Field, min: V, max: V, size: number): Surface {
  const n = [0, 1, 2].map((k) => Math.ceil((max[k]! - min[k]!) / size) + 1) as [number, number, number];
  const [nx, ny, nz] = n;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const values = new Float32Array(nx * ny * nz);
  // Meia diagonal do bloco, com folga porque os campos fundidos não medem a distância exata.
  const far = BLOCK * size * 1.25 + 0.02;
  const near = SMALL * size * 1.3 + 0.014;
  for (let k0 = 0; k0 < nz; k0 += BLOCK) {
    for (let j0 = 0; j0 < ny; j0 += BLOCK) {
      for (let i0 = 0; i0 < nx; i0 += BLOCK) {
        const middle = (BLOCK - 1) / 2;
        const d = field(min[0] + (i0 + middle) * size, min[1] + (j0 + middle) * size, min[2] + (k0 + middle) * size);
        const skip = Math.abs(d) > far;
        for (let k1 = k0; k1 < Math.min(nz, k0 + BLOCK); k1 += SMALL) {
          for (let j1 = j0; j1 < Math.min(ny, j0 + BLOCK); j1 += SMALL) {
            for (let i1 = i0; i1 < Math.min(nx, i0 + BLOCK); i1 += SMALL) {
              const e = skip ? d : field(min[0] + (i1 + 0.5) * size, min[1] + (j1 + 0.5) * size, min[2] + (k1 + 0.5) * size);
              const flat = skip || Math.abs(e) > near;
              for (let k = k1; k < Math.min(nz, k1 + SMALL); k++) {
                for (let j = j1; j < Math.min(ny, j1 + SMALL); j++) {
                  for (let i = i1; i < Math.min(nx, i1 + SMALL); i++) {
                    values[at(i, j, k)] = flat ? e : field(min[0] + i * size, min[1] + j * size, min[2] + k * size);
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const points: number[] = [];
  const index: number[] = [];
  const v = new Float32Array(8);
  /** Onde está cada canto da célula, a partir do primeiro. */
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        const first = at(i, j, k);
        for (let c = 0; c < 8; c++) if ((v[c] = values[first + corner[c]!]!) < 0) inside++;
        if (inside === 0 || inside === 8) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let hits = 0;
        for (const [a, b] of edges) {
          const va = v[a]!;
          const vb = v[b]!;
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t;
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
          hits++;
        }
        cell[first] = points.length / 3;
        points.push(min[0] + (i + sx / hits) * size, min[1] + (j + sy / hits) * size, min[2] + (k + sz / hits) * size);
      }
    }
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const inside = values[at(i, j, k)]! < 0;
        const c = (a: number, b: number, d: number) => cell[at(i - a, j - b, k - d)]!;
        if (inside !== values[at(i + 1, j, k)]! < 0) quad(c(0, 1, 1), c(0, 0, 1), c(0, 0, 0), c(0, 1, 0), !inside);
        if (inside !== values[at(i, j + 1, k)]! < 0) quad(c(1, 0, 1), c(0, 0, 1), c(0, 0, 0), c(1, 0, 0), inside);
        if (inside !== values[at(i, j, k + 1)]! < 0) quad(c(1, 1, 0), c(0, 1, 0), c(0, 0, 0), c(1, 0, 0), !inside);
      }
    }
  }
  return { points, index };
}

/** Cor de cada vértice, de 0 a 1, multiplicada pela sombra de contato. */
export type Paint = (x: number, y: number, z: number) => V;

/** Malha com normais do próprio campo e sombra de contato nos vértices. */
export function solidify(field: Field, { points, index }: Surface, paint?: Paint, shade = 1): THREE.BufferGeometry {
  const count = points.length / 3;
  const normal = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const color = new Float32Array(count * 3);
  const e = 0.003;
  const g = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const x = points[i * 3]!;
    const y = points[i * 3 + 1]!;
    const z = points[i * 3 + 2]!;
    // Quatro amostras em tetraedro bastam para a inclinação.
    const a = field(x + e, y - e, z - e);
    const b = field(x - e, y - e, z + e);
    const c = field(x - e, y + e, z - e);
    const d = field(x + e, y + e, z + e);
    g.set(a - b - c + d, -a - b + c + d, -a + b - c + d).normalize();
    normal.set([g.x, g.y, g.z], i * 3);
    uv.set([(x + z * 0.8) * 9, y * 9], i * 2);
    const open = clamp((field(x + g.x * 0.045, y + g.y * 0.045, z + g.z * 0.045) + 0.004) / 0.045, 0, 1);
    const k = 1 - shade * 0.62 * (1 - open);
    const [red, green, blue] = paint ? paint(x, y, z) : [1, 1, 1];
    color.set([red * k, green * k, blue * k], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

export const sculpt = (field: Field, min: V, max: V, size: number, paint?: Paint): THREE.BufferGeometry =>
  solidify(field, polygonize(field, min, max, size), paint);
