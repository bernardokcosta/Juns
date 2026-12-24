import * as THREE from 'three';

/**
 * Corpo humano gerado por código: cada parte é um campo de distância (cápsulas
 * fundidas), transformado em malha e preso a um esqueleto. Nada para baixar.
 */

export type BoneName =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'armL' | 'foreL' | 'handL' | 'armR' | 'foreR' | 'handR'
  | 'legL' | 'shinL' | 'footL' | 'legR' | 'shinR' | 'footR';

type V = readonly [number, number, number];

/** Ângulo dos braços abertos na pose em que o corpo é modelado. */
export const ARM_OPEN = 0.7;
export const NECK_Y = 1.5;
const S = Math.sin(ARM_OPEN);
const C = Math.cos(ARM_OPEN);
const SHOULDER: V = [0.185, 1.425, -0.01];
const UPPER = 0.27;
const FORE = 0.25;
const along = (l: number, z = -0.01): V => [SHOULDER[0] + S * l, SHOULDER[1] - C * l, z];
const ELBOW = along(UPPER);
const WRIST = along(UPPER + FORE);
const HIP: V = [0.098, 0.93, 0];
const KNEE: V = [0.12, 0.5, 0.012];
const ANKLE: V = [0.132, 0.1, -0.02];

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const step = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const smin = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
};

/** Cápsula com raio que muda de uma ponta à outra. */
function limb(x: number, y: number, z: number, a: V, b: V, ra: number, rb: number): number {
  const bx = b[0] - a[0];
  const by = b[1] - a[1];
  const bz = b[2] - a[2];
  const px = x - a[0];
  const py = y - a[1];
  const pz = z - a[2];
  const t = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
}

const armOf = (x: number, y: number, z: number) =>
  smin(limb(x, y, z, SHOULDER, ELBOW, 0.092, 0.073), limb(x, y, z, ELBOW, WRIST, 0.075, 0.062), 0.03);
const legOf = (x: number, y: number, z: number) =>
  smin(limb(x, y, z, HIP, KNEE, 0.122, 0.092), limb(x, y, z, KNEE, ANKLE, 0.093, 0.09), 0.03);
const torsoOf = (x: number, y: number, z: number) => {
  const d = z * 1.22;
  return smin(
    smin(limb(x, y, d, [0, 1.33, 0], [0.095, 1.35, 0], 0.158, 0.13), limb(x, y, d, [0, 1.08, 0.01], [0.055, 1.08, 0.01], 0.14, 0.13), 0.08),
    limb(x, y, d, [0, 0.95, -0.01], [0.06, 0.95, -0.01], 0.142, 0.135),
    0.06,
  );
};

function coverall(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const arm = armOf(ax, y, z);
  const leg = legOf(ax, y, z);
  let d = smin(smin(torsoOf(ax, y, z), arm, 0.05), leg, 0.045);
  // Gola.
  const ring = Math.hypot(Math.hypot(ax, z + 0.012) - 0.082, (y - 1.505) * 0.7) - 0.02;
  d = smin(d, ring, 0.025);
  d = Math.max(d, 0.115 - y, y - 1.535);
  // Dobras do tecido, mais fortes nas juntas, na cintura e na barra.
  const l = (ax - SHOULDER[0]) * S - (y - SHOULDER[1]) * C;
  const onArm = arm < leg && l > 0.05 && ax > 0.2;
  const at = onArm ? l : y;
  const near = (c: number, w: number) => Math.exp(-(((at - c) / w) ** 2));
  const amount = onArm ? 0.3 + near(UPPER, 0.07) + near(UPPER + FORE - 0.03, 0.05) : 0.25 + near(0.5, 0.09) + near(0.16, 0.07) + near(1.02, 0.06) * 0.8 + near(0.88, 0.06) * 0.7;
  // Ruído esticado e em crista: dobras curtas e tortas, não anéis em volta do membro.
  if (Math.abs(d) > 0.05) return d;
  const warp = noise3(x * 8 + 3, y * 8, z * 8) * 3.2;
  const ridge = Math.abs(noise3(x * 10 + warp, at * 25 + warp * 1.6, z * 10) - 0.5) * 2;
  return d + (0.45 - ridge) * 0.0125 * amount;
}

function boots(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const shaft = limb(ax, y, z, [0.132, 0.23, -0.022], [0.134, 0.08, -0.024], 0.074, 0.07);
  const foot = limb(ax, y, z, [0.135, 0.062, -0.045], [0.152, 0.052, 0.145], 0.066, 0.06);
  let d = smin(shaft, foot, 0.04);
  // Sola saliente e reta embaixo.
  if (y < 0.035) d -= 0.007;
  return Math.max(d, -y, y - 0.245);
}

function hands(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  // Eixo do braço: l desce pela mão, w atravessa.
  const l = (ax - WRIST[0]) * S - (y - WRIST[1]) * C;
  const w = (ax - WRIST[0]) * C + (y - WRIST[1]) * S;
  const p = (a: V, b: V, ra: number, rb: number) => limb(w, l, z + 0.01, a, b, ra, rb);
  let d = p([0, -0.05, 0], [0, 0.02, 0], 0.056, 0.047);
  d = smin(d, p([0, 0.05, -0.018], [0, 0.05, 0.022], 0.036, 0.036), 0.03);
  for (let i = 0; i < 4; i++) {
    const fz = -0.036 + i * 0.024;
    d = smin(d, smin(p([0, 0.075, fz], [-0.008, 0.115, fz], 0.0145, 0.0135), p([-0.008, 0.115, fz], [-0.03, 0.145, fz], 0.0135, 0.012), 0.006), 0.012);
  }
  return smin(d, p([-0.01, 0.03, 0.035], [-0.03, 0.085, 0.062], 0.017, 0.014), 0.015);
}

function skin(x: number, y: number, z: number): number {
  const neck = limb(x, y, z, [0, 1.44, -0.015], [0, 1.6, 0], 0.058, 0.055);
  const skull = (Math.hypot(x / 0.082, (y - 1.7) / 0.108, (z - 0.004) / 0.1) - 1) * 0.09;
  const jaw = limb(x, y, z, [0, 1.615, 0.03], [0, 1.63, 0.05], 0.05, 0.04);
  return smin(smin(skull, jaw, 0.04), neck, 0.03);
}

/** Pesos do esqueleto: qual parte do corpo é, e quão perto está da junta. */
function weights(x: number, y: number, z: number): [BoneName, number][] {
  const side = x >= 0 ? 'L' : 'R';
  const ax = Math.abs(x);
  const body = torsoOf(ax, y, z);
  const w: Partial<Record<BoneName, number>> = {};
  const add = (bone: BoneName, v: number) => void (w[bone] = (w[bone] ?? 0) + v);
  const l = (ax - SHOULDER[0]) * S - (y - SHOULDER[1]) * C;
  const inArm = step(-0.03, 0.035, body - armOf(ax, y, z)) * step(-0.05, 0.07, l);
  const inLeg = (1 - inArm) * step(0.99, 0.85, y);
  const core = 1 - inArm - inLeg;
  if (inArm > 0) {
    const fore = step(UPPER - 0.055, UPPER + 0.055, l);
    const hand = step(UPPER + FORE - 0.02, UPPER + FORE + 0.03, l);
    add(`arm${side}`, inArm * (1 - fore));
    add(`fore${side}`, inArm * fore * (1 - hand));
    add(`hand${side}`, inArm * fore * hand);
  }
  if (inLeg > 0) {
    // No meio das pernas divide entre as duas, para não rasgar.
    const other = side === 'L' ? 'R' : 'L';
    const mine = 0.5 + 0.5 * step(0, 0.045, ax);
    const shin = step(0.565, 0.435, y);
    const foot = step(0.14, 0.085, y);
    add(`leg${side}`, inLeg * mine * (1 - shin));
    add(`leg${other}`, inLeg * (1 - mine) * (1 - shin));
    add(`shin${side}`, inLeg * shin * (1 - foot));
    add(`foot${side}`, inLeg * shin * foot);
  }
  if (core > 0) {
    const spine = step(1.0, 1.1, y);
    const chest = step(1.14, 1.28, y);
    const neck = step(1.47, 1.53, y);
    const head = step(1.55, 1.61, y);
    add('hips', core * (1 - spine));
    add('spine', core * spine * (1 - chest));
    add('chest', core * chest * (1 - neck));
    add('neck', core * neck * (1 - head));
    add('head', core * head);
  }
  const list = (Object.entries(w) as [BoneName, number][]).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = list.reduce((n, [, v]) => n + v, 0) || 1;
  return list.map(([b, v]) => [b, v / sum]);
}

const BONES: readonly { name: BoneName; parent: BoneName | null; at: V }[] = [
  { name: 'hips', parent: null, at: [0, 0.95, 0] },
  { name: 'spine', parent: 'hips', at: [0, 1.06, 0] },
  { name: 'chest', parent: 'spine', at: [0, 1.22, 0] },
  { name: 'neck', parent: 'chest', at: [0, NECK_Y, -0.01] },
  { name: 'head', parent: 'neck', at: [0, 1.59, 0] },
  ...(['L', 'R'] as const).flatMap((s) => {
    const m = (v: V): V => [s === 'L' ? v[0] : -v[0], v[1], v[2]];
    return [
      { name: `arm${s}` as const, parent: 'chest' as const, at: m(SHOULDER) },
      { name: `fore${s}` as const, parent: `arm${s}` as const, at: m(ELBOW) },
      { name: `hand${s}` as const, parent: `fore${s}` as const, at: m(WRIST) },
      { name: `leg${s}` as const, parent: 'hips' as const, at: m(HIP) },
      { name: `shin${s}` as const, parent: `leg${s}` as const, at: m(KNEE) },
      { name: `foot${s}` as const, parent: `shin${s}` as const, at: m(ANKLE) },
    ];
  }),
];
const BONE_INDEX = new Map(BONES.map((b, i) => [b.name, i]));

export interface Rig {
  root: THREE.Bone;
  skeleton: THREE.Skeleton;
  bones: Record<BoneName, THREE.Bone>;
}

export function buildRig(): Rig {
  const bones = {} as Record<BoneName, THREE.Bone>;
  for (const { name, parent, at } of BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    bones[name] = bone;
    if (!parent) {
      bone.position.set(...at);
      continue;
    }
    bones[parent].add(bone);
    // Os braços nascem girados, para "para baixo" ser o eixo do próprio osso.
    if (name === 'armL') bone.rotation.z = ARM_OPEN;
    if (name === 'armR') bone.rotation.z = -ARM_OPEN;
    bones.hips.updateMatrixWorld(true);
    bone.position.copy(bones[parent].worldToLocal(new THREE.Vector3(...at)));
  }
  bones.hips.updateMatrixWorld(true);
  return { root: bones.hips, skeleton: new THREE.Skeleton(BONES.map((b) => bones[b.name])), bones };
}

type Field = (x: number, y: number, z: number) => number;

/** Superfície do campo por "surface nets": um vértice por célula cortada, malha lisa. */
function polygonize(field: Field, min: V, max: V, size: number): { points: number[]; index: number[] } {
  const n = [0, 1, 2].map((k) => Math.ceil((max[k]! - min[k]!) / size) + 1) as [number, number, number];
  const [nx, ny, nz] = n;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const values = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) values[at(i, j, k)] = field(min[0] + i * size, min[1] + j * size, min[2] + k * size);
    }
  }
  const cell = new Int32Array(nx * ny * nz).fill(-1);
  const points: number[] = [];
  const index: number[] = [];
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, (c >> 2) & 1] as const);
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const v = corners.map(([a, b, c]) => values[at(i + a, j + b, k + c)]!);
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let hits = 0;
        for (const [a, b] of edges) {
          const va = v[a]!;
          const vb = v[b]!;
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          const ca = corners[a]!;
          const cb = corners[b]!;
          sx += ca[0] + (cb[0] - ca[0]) * t;
          sy += ca[1] + (cb[1] - ca[1]) * t;
          sz += ca[2] + (cb[2] - ca[2]) * t;
          hits++;
        }
        if (hits === 0) continue;
        cell[at(i, j, k)] = points.length / 3;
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

function hash3(x: number, y: number, z: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise3(x: number, y: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  const u = step(0, 1, x - i);
  const v = step(0, 1, y - j);
  const w = step(0, 1, z - k);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const row = (dj: number, dk: number) => mix(hash3(i, j + dj, k + dk), hash3(i + 1, j + dj, k + dk), u);
  return mix(mix(row(0, 0), row(1, 0), v), mix(row(0, 1), row(1, 1), v), w);
}

/** Geometria com pele, sujeira e sombra de contato pintadas nos vértices. */
function skinned(field: Field, points: number[], index: number[], dirt: number): THREE.BufferGeometry {
  const count = points.length / 3;
  const normal = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const color = new Float32Array(count * 3);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const e = 0.004;
  for (let i = 0; i < count; i++) {
    const x = points[i * 3]!;
    const y = points[i * 3 + 1]!;
    const z = points[i * 3 + 2]!;
    const g = new THREE.Vector3(
      field(x + e, y, z) - field(x - e, y, z),
      field(x, y + e, z) - field(x, y - e, z),
      field(x, y, z + e) - field(x, y, z - e),
    ).normalize();
    normal.set([g.x, g.y, g.z], i * 3);
    uv.set([(x + z * 0.8) * 9, y * 9], i * 2);
    const open = clamp((field(x + g.x * 0.05, y + g.y * 0.05, z + g.z * 0.05) + 0.004) / 0.05, 0, 1);
    const grime = noise3(x * 7, y * 7, z * 7) * 0.6 + noise3(x * 19 + 5, y * 19, z * 19) * 0.4;
    const low = step(0.75, 0.1, y) * 0.35;
    const shade = (0.45 + 0.55 * open) * (1 - dirt * clamp(step(0.38, 0.72, grime) * 0.75 + low, 0, 0.8));
    color.set([shade, shade * (1 - dirt * 0.04), shade * (1 - dirt * 0.1)], i * 3);
    weights(x, y, z).forEach(([bone, w], k) => {
      skinIndex[i * 4 + k] = BONE_INDEX.get(bone)!;
      skinWeight[i * 4 + k] = w;
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  geometry.setIndex(index);
  return geometry;
}

/** Retalho colado nas costas, para o número. */
function backPatch(): THREE.BufferGeometry {
  const cols = 10;
  const rows = 8;
  const points: number[] = [];
  const index: number[] = [];
  const uv: number[] = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      const v = r / rows;
      const x = (0.5 - u) * 0.25;
      const y = 1.19 + v * 0.2;
      let z = -0.4;
      for (let n = 0; n < 40; n++) z += coverall(x, y, z) * 0.7;
      points.push(x, y, z - 0.004);
      uv.push(u, v);
      if (r === rows || c === cols) continue;
      const a = r * (cols + 1) + c;
      index.push(a, a + 1, a + cols + 2, a, a + cols + 2, a + cols + 1);
    }
  }
  const geometry = skinned(coverall, points, index, 0);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

export interface BodyParts {
  coverall: THREE.BufferGeometry;
  boots: THREE.BufferGeometry;
  hands: THREE.BufferGeometry;
  skin: THREE.BufferGeometry;
  number: THREE.BufferGeometry;
}

const cached = new Map<boolean, BodyParts>();

/** Todos usam o mesmo corpo: a conta é feita uma vez só. `coarse` tem menos da metade dos triângulos. */
export function bodyParts(coarse: boolean): BodyParts {
  const ready = cached.get(coarse);
  if (ready) return ready;
  const make = (field: Field, min: V, max: V, size: number, dirt: number) => {
    const { points, index } = polygonize(field, min, max, coarse ? size * 1.5 : size);
    return skinned(field, points, index, dirt);
  };
  const parts = {
    coverall: make(coverall, [-0.62, 0.07, -0.2], [0.62, 1.58, 0.2], 0.019, 0.85),
    boots: make(boots, [-0.25, -0.03, -0.14], [0.25, 0.28, 0.24], 0.017, 0.6),
    hands: make(hands, [-0.7, 0.8, -0.1], [0.7, 1.1, 0.1], 0.0115, 0.5),
    skin: make(skin, [-0.12, 1.4, -0.14], [0.12, 1.84, 0.14], 0.017, 0.35),
    number: backPatch(),
  };
  cached.set(coarse, parts);
  return parts;
}
