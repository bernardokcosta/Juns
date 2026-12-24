import * as THREE from 'three';
import { ball, brick, limb, noise3, polygonize, smax, smin, solidify, step, type Field, type V } from './sdf';

/** Corpo humano gerado por código: campos de distância presos a um esqueleto. */

export type BoneName =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'armL' | 'foreL' | 'handL' | 'armR' | 'foreR' | 'handR'
  | 'legL' | 'shinL' | 'footL' | 'legR' | 'shinR' | 'footR';

/** Ângulo dos braços abertos na pose em que o corpo é modelado. */
export const ARM_OPEN = 0.7;
export const NECK_Y = 1.5;
/** Altura do meio da cabeça e do osso dela. */
export const HEAD_Y = 1.7;
export const HEAD_BONE_Y = 1.59;
const S = Math.sin(ARM_OPEN);
const C = Math.cos(ARM_OPEN);
const SHOULDER: V = [0.185, 1.425, -0.01];
const UPPER = 0.27;
const FORE = 0.25;
const along = (l: number, z = -0.01): V => [SHOULDER[0] + S * l, SHOULDER[1] - C * l, z];
const ELBOW = along(UPPER);
const WRIST = along(UPPER + FORE);
/** Ombro da malha, um pouco para dentro da junta. */
const INNER: V = [0.17, 1.428, -0.01];
const HIP: V = [0.098, 0.93, 0];
const KNEE: V = [0.12, 0.5, 0.012];
const ANKLE: V = [0.132, 0.1, -0.02];
/** Do ombro à ponta dos dedos fechados, para a mão alcançar um ponto. */
export const ARM = { upper: UPPER, fore: FORE, grip: 0.085 } as const;

/** Formas simples, só para saber a que osso cada ponto pertence. */
const armCore = (x: number, y: number, z: number) =>
  smin(limb(x, y, z, SHOULDER, ELBOW, 0.092, 0.073), limb(x, y, z, ELBOW, WRIST, 0.075, 0.062), 0.03);
const torsoCore = (x: number, y: number, z: number) => {
  const d = z * 1.22;
  return smin(
    smin(limb(x, y, d, [0, 1.33, 0], [0.095, 1.35, 0], 0.158, 0.13), limb(x, y, d, [0, 1.08, 0.01], [0.055, 1.08, 0.01], 0.14, 0.13), 0.08),
    limb(x, y, d, [0, 0.95, -0.01], [0.06, 0.95, -0.01], 0.142, 0.135),
    0.06,
  );
};

/** Até onde vai a manga, em metros a partir do ombro. */
export const SLEEVES = { long: 9, short: 0.2, none: 0.035 } as const;
export type Sleeve = keyof typeof SLEEVES;

export interface Cut {
  sleeve: Sleeve;
  /** Folga do tecido, em metros, e o quanto ele enruga. */
  loose: number;
  folds: number;
}

const armLength = (ax: number, y: number) => (ax - SHOULDER[0]) * S - (y - SHOULDER[1]) * C;

/** Tronco com peito, trapézio, cintura e quadril. */
export function torso(ax: number, y: number, z: number): number {
  const d = z * 1.26;
  const ribs = limb(ax, y, d, [0, 1.29, 0.004], [0.086, 1.33, 0], 0.142, 0.118);
  const belly = limb(ax, y, d, [0, 1.1, 0.01], [0.044, 1.1, 0.008], 0.117, 0.11);
  const pelvis = limb(ax, y, d, [0, 0.965, -0.004], [0.06, 0.95, -0.008], 0.122, 0.116);
  const seat = ball(ax, y, z, [0.066, 0.905, -0.043], [0.084, 0.092, 0.084]);
  const slope = limb(ax, y, z, [0.02, 1.49, -0.022], [0.15, 1.436, -0.014], 0.05, 0.052);
  return smin(smin(smin(smin(ribs, belly, 0.07), pelvis, 0.06), seat, 0.04), slope, 0.05);
}

function bareArm(ax: number, y: number, z: number): number {
  const upper = smin(limb(ax, y, z, INNER, along(0.13), 0.066, 0.053), limb(ax, y, z, along(0.13, -0.004), ELBOW, 0.057, 0.044), 0.03);
  const fore = smin(limb(ax, y, z, ELBOW, along(UPPER + 0.09, -0.008), 0.043, 0.049), limb(ax, y, z, along(UPPER + 0.09, -0.008), WRIST, 0.049, 0.033), 0.03);
  return smin(upper, fore, 0.025);
}

function sleeveArm(ax: number, y: number, z: number): number {
  const upper = smin(limb(ax, y, z, INNER, along(0.13), 0.074, 0.063), limb(ax, y, z, along(0.13), ELBOW, 0.063, 0.054), 0.03);
  const fore = smin(limb(ax, y, z, ELBOW, along(UPPER + 0.1), 0.054, 0.056), limb(ax, y, z, along(UPPER + 0.1), WRIST, 0.056, 0.045), 0.03);
  return smin(upper, fore, 0.03);
}

function trouser(ax: number, y: number, z: number): number {
  const thigh = smin(limb(ax, y, z, HIP, [0.106, 0.72, 0.008], 0.108, 0.09), limb(ax, y, z, [0.106, 0.72, 0.008], KNEE, 0.09, 0.07), 0.04);
  const calf = smin(limb(ax, y, z, KNEE, [0.125, 0.36, -0.018], 0.069, 0.074), limb(ax, y, z, [0.125, 0.36, -0.018], ANKLE, 0.074, 0.076), 0.04);
  return smin(thigh, calf, 0.035);
}

/** Dobras tortas e em crista, mais fortes onde o corpo dobra. */
function creases(x: number, y: number, z: number, at: number, amount: number, across: number): number {
  const warp = noise3(x * 6 + 3, y * 6, z * 6) * 2.6;
  const a = 1 - Math.abs(noise3(x * across + warp, at * 17 + warp * 1.5, z * across) - 0.5) * 2;
  const b = 1 - Math.abs(noise3(x * across * 2 + 9, at * 34 + warp * 2.2, z * across * 2) - 0.5) * 2;
  return (a ** 3 * 0.75 + b ** 3 * 0.25 - 0.3) * amount;
}

/** Gola em pé, aberta na frente. */
function collar(x: number, y: number, z: number): number {
  const lean = 0.42 * (z + 0.02);
  const r = Math.hypot(x, z + 0.018) - 0.071 - (1.5 - y - lean) * 0.35;
  const q = Math.hypot(Math.max(Math.abs(r) - 0.003, 0), Math.max(y - 1.513 + lean, 1.41 - y, 0)) - 0.0045;
  return z > 0 ? smax(q, 0.016 - Math.abs(x) + Math.max(0, 1.475 - y) * 1.5, 0.006) : q;
}

/** Roupa inteira: tronco, mangas e calça, sem costuras (elas são pintadas). */
export function clothes(cut: Cut): Field {
  const end = SLEEVES[cut.sleeve];
  return (x, y, z) => {
    const ax = Math.abs(x);
    const l = armLength(ax, y);
    let arm = sleeveArm(ax, y, z) - cut.loose;
    if (end < 1) {
      // A manga acaba em uma barra; dali em diante é o braço nu.
      arm = Math.min(smax(arm, l - end, 0.012), bareArm(ax, y, z));
    }
    const leg = trouser(ax, y, z) - cut.loose;
    const body = torso(ax, y, z) - cut.loose;
    let d = smin(smin(body, arm, 0.035), leg, 0.04);
    if (end > 0) d = smin(d, collar(x, y, z), 0.02);
    d = Math.max(d, 0.1 - y, y - 1.54);
    if (Math.abs(d) > 0.04) return d;
    const onArm = arm < leg && arm < body + 0.03 && l > 0.03;
    if (onArm && l > end - 0.01) return d;
    const near = (v: number, c: number, w: number) => Math.exp(-(((v - c) / w) ** 2));
    const amount = onArm
      ? 0.35 + near(l, UPPER, 0.08) * 1.1 + near(l, UPPER + FORE - 0.04, 0.06)
      : 0.28 + near(y, 0.5, 0.1) * 0.9 + near(y, 0.15, 0.08) * 1.3 + near(y, 1.04, 0.07) * 0.8 + near(y, 0.86, 0.07) * 0.8 + near(ax, 0.2, 0.06) * near(y, 1.33, 0.1) * 0.8;
    return d - creases(x, y, z, onArm ? l : y, 0.011 * cut.folds * amount, onArm ? 7 : 6);
  };
}

function boots(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const shaft = limb(ax, y, z, [0.132, 0.25, -0.022], [0.134, 0.09, -0.026], 0.071, 0.06);
  const heel = limb(ax, y, z, [0.135, 0.06, -0.058], [0.138, 0.058, 0.02], 0.056, 0.058);
  const toe = limb(ax, y, z, [0.14, 0.058, 0.04], [0.151, 0.05, 0.142], 0.057, 0.054);
  let d = smin(smin(shaft, heel, 0.035), toe, 0.04);
  // Cano com borda, bico reforçado e cadarço.
  d = smin(d, Math.hypot(Math.hypot(ax - 0.132, z + 0.022) - 0.068, y - 0.265) - 0.012, 0.012);
  const front = Math.abs(ax - 0.137 - (z - 0.02) * 0.07);
  if (z > 0 && y > 0.09 && front < 0.05) d -= 0.004 * step(0.035, 0.025, front) * (0.5 + 0.5 * Math.cos(y * 190));
  if (z > 0.1) d -= 0.004 * step(0.1, 0.108, z);
  // Sola saliente, com degrau no salto.
  if (y < 0.036) d -= 0.01;
  const arch = brick(ax, y, z, [0.14, 0.004, 0.012], [0.2, 0.012, 0.022], 0.004);
  return Math.max(d, -y, y - 0.28, -arch);
}

export type Glove = 'bare' | 'work' | 'long' | 'cut';

function hands(kind: Glove, overSleeve: boolean): Field {
  const forearm = overSleeve ? (ax: number, y: number, z: number) => sleeveArm(ax, y, z) - 0.013 : (ax: number, y: number, z: number) => bareArm(ax, y, z) - 0.009;
  const fat = kind === 'bare' ? 0 : kind === 'cut' ? 0.0015 : 0.004;
  return (x, y, z) => {
    const ax = Math.abs(x);
    // Eixo do braço: l desce pela mão, w atravessa a palma.
    const l = (ax - WRIST[0]) * S - (y - WRIST[1]) * C;
    const w = (ax - WRIST[0]) * C + (y - WRIST[1]) * S;
    const dz = z + 0.01;
    const p = (a: V, b: V, ra: number, rb: number) => limb(w, l, dz, a, b, ra, rb);
    let d = p([0, -0.06, 0], [0, 0.01, 0], 0.034, 0.03);
    // Palma: larga em z, fina em w.
    d = smin(d, brick(w, l, dz, [0, 0.052, 0.001], [0.017, 0.044, 0.042], 0.016), 0.022);
    for (let i = 0; i < 4; i++) {
      const fz = -0.032 + i * 0.0218;
      const long = [0.88, 1, 1.05, 0.96][i]!;
      const k1: V = [-0.001, 0.09, fz];
      const k2: V = [-0.012, 0.09 + 0.036 * long, fz * 1.04];
      const k3: V = [-0.034, 0.09 + 0.055 * long, fz * 1.03];
      const k4: V = [-0.052, 0.09 + 0.046 * long, fz];
      d = smin(d, Math.min(p(k1, k2, 0.0108, 0.0098), p(k2, k3, 0.0098, 0.009), p(k3, k4, 0.009, 0.0082)), 0.004);
    }
    d = smin(d, Math.min(p([-0.004, 0.018, 0.034], [-0.018, 0.052, 0.058], 0.0165, 0.012), p([-0.018, 0.052, 0.058], [-0.034, 0.08, 0.052], 0.0115, 0.0098)), 0.01);
    d -= fat;
    if (kind === 'work') d = smin(d, Math.max(p([0, -0.075, 0], [0, 0.0, 0], 0.058, 0.047), l - 0.004), 0.006);
    if (kind === 'long') {
      const cuff = Math.max(forearm(ax, y, z), 0.27 - armLength(ax, y), l - 0.005);
      d = smin(d, cuff, 0.012);
      d = Math.min(d, Math.max(forearm(ax, y, z) - 0.006, Math.abs(armLength(ax, y) - 0.278) - 0.008));
    }
    return d;
  };
}

/** Pescoço e cabeça nua: olhos fundos, nariz, boca, queixo e orelhas. */
export function head(x: number, y: number, z: number): number {
  const ax = Math.abs(x);
  const neck = limb(x, y, z, [0, 1.4, -0.036], [0, 1.6, -0.004], 0.056, 0.053);
  let d = ball(x, y, z, [0, 1.725, -0.012], [0.078, 0.098, 0.098]);
  d = smin(d, ball(ax, y, z, [0.012, 1.66, 0.022], [0.058, 0.07, 0.068]), 0.035);
  // Queixo e ângulo da mandíbula.
  d = smin(d, ball(ax, y, z, [0.008, 1.606, 0.06], [0.026, 0.02, 0.022]), 0.024);
  d = smin(d, limb(ax, y, z, [0.054, 1.64, 0.006], [0.02, 1.602, 0.056], 0.016, 0.014), 0.02);
  // Sobrancelha, maçãs, órbitas.
  d = smin(d, limb(ax, y, z, [0.012, 1.725, 0.079], [0.046, 1.727, 0.062], 0.0115, 0.01), 0.016);
  d = smin(d, ball(ax, y, z, [0.045, 1.672, 0.055], [0.02, 0.015, 0.016]), 0.02);
  d = smax(d, -ball(ax, y, z, [0.031, 1.7, 0.093], [0.0185, 0.012, 0.02]), 0.012);
  // Nariz e boca.
  d = smin(d, limb(x, y, z, [0, 1.71, 0.08], [0, 1.668, 0.1], 0.0075, 0.0105), 0.009);
  d = smin(d, ball(ax, y, z, [0.0105, 1.664, 0.09], [0.008, 0.0065, 0.009]), 0.006);
  d = smin(d, ball(x, y, z, [0, 1.6385, 0.08], [0.022, 0.0065, 0.011]), 0.005);
  d = smin(d, ball(x, y, z, [0, 1.6265, 0.078], [0.019, 0.007, 0.0115]), 0.005);
  d = smax(d, -brick(x, y, z, [0, 1.6325, 0.096], [0.023, 0.0016, 0.012], 0.001), 0.004);
  // Orelhas.
  const ear = Math.max(ball(ax, y, z, [0.081, 1.69, -0.012], [0.012, 0.03, 0.019]), -ball(ax, y, z, [0.095, 1.692, -0.006], [0.01, 0.02, 0.011]));
  d = smin(d, ear, 0.007);
  return smin(d, neck, 0.028);
}

/** Pesos do esqueleto: qual parte do corpo é, e quão perto está da junta. */
function weights(x: number, y: number, z: number): [BoneName, number][] {
  const side = x >= 0 ? 'L' : 'R';
  const ax = Math.abs(x);
  const body = torsoCore(ax, y, z);
  const w: Partial<Record<BoneName, number>> = {};
  const add = (bone: BoneName, v: number) => void (w[bone] = (w[bone] ?? 0) + v);
  const l = armLength(ax, y);
  const inArm = step(-0.03, 0.035, body - armCore(ax, y, z)) * step(-0.05, 0.07, l);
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
    const top = step(1.55, 1.6, y);
    add('hips', core * (1 - spine));
    add('spine', core * spine * (1 - chest));
    add('chest', core * chest * (1 - neck));
    add('neck', core * neck * (1 - top));
    add('head', core * top);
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
  { name: 'head', parent: 'neck', at: [0, HEAD_BONE_Y, 0] },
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

/** Prende uma malha ao esqueleto pela posição de cada vértice. */
export function skin(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = geometry.attributes.position!;
  const skinIndex = new Uint16Array(p.count * 4);
  const skinWeight = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) {
    weights(p.getX(i), p.getY(i), p.getZ(i)).forEach(([bone, w], k) => {
      skinIndex[i * 4 + k] = BONE_INDEX.get(bone)!;
      skinWeight[i * 4 + k] = w;
    });
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
  return geometry;
}

/** Porte: magro, comum ou forte. Engorda a malha pronta, sem refazer a conta. */
export type Build = 0 | 1 | 2;
export const BUILDS: readonly { core: number; limb: number }[] = [
  { core: -0.012, limb: -0.008 },
  { core: 0, limb: 0 },
  { core: 0.026, limb: 0.011 },
];

function fatten(geometry: THREE.BufferGeometry, build: Build): THREE.BufferGeometry {
  const { core, limb: thin } = BUILDS[build]!;
  if (core === 0) return geometry;
  const g = geometry.clone();
  const p = g.attributes.position!;
  const n = g.attributes.normal!;
  for (let i = 0; i < p.count; i++) {
    const [x, y] = [p.getX(i), p.getY(i)];
    const ax = Math.abs(x);
    const middle = step(0.72, 0.98, y) * step(1.47, 1.36, y) * step(0.26, 0.16, ax);
    const ends = step(0.13, 0.3, y) * step(1.52, 1.44, y) * step(UPPER + FORE + 0.02, UPPER + FORE - 0.08, armLength(ax, y));
    const k = core * middle + thin * (1 - middle) * ends;
    p.setXYZ(i, x + n.getX(i) * k, y + n.getY(i) * k * 0.4, p.getZ(i) + n.getZ(i) * k * (n.getZ(i) > 0 ? 1.25 : 0.8));
  }
  return g;
}

const cached = new Map<string, THREE.BufferGeometry>();

function once(key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let ready = cached.get(key);
  if (!ready) cached.set(key, (ready = make()));
  return ready;
}

const carve = (field: Field, min: V, max: V, size: number, coarse: boolean): THREE.BufferGeometry =>
  skin(solidify(field, polygonize(field, min, max, coarse ? size * 1.65 : size)));

/** `coarse` tem perto de um terço dos triângulos. */
export function clothesGeometry(cut: Cut, build: Build, coarse: boolean): THREE.BufferGeometry {
  const key = `${cut.sleeve}:${cut.loose}:${cut.folds}:${coarse}`;
  const base = once(key, () => carve(clothes(cut), [-0.62, 0.07, -0.22], [0.62, 1.56, 0.22], 0.0125, coarse));
  return build === 1 ? base : once(`${key}:${build}`, () => fatten(base, build));
}

export const bootsGeometry = (coarse: boolean) => once(`boots:${coarse}`, () => carve(boots, [-0.25, -0.03, -0.16], [0.25, 0.3, 0.23], 0.0095, coarse));

export const handsGeometry = (kind: Glove, overSleeve: boolean, coarse: boolean) =>
  once(`hands:${kind}:${overSleeve}:${coarse}`, () => carve(hands(kind, overSleeve), kind === 'long' ? [-0.68, 0.85, -0.1] : [-0.68, 0.85, -0.1], kind === 'long' ? [0.68, 1.29, 0.1] : [0.68, 1.12, 0.1], 0.0062, coarse));

export const headGeometry = (coarse: boolean) => once(`head:${coarse}`, () => carve(head, [-0.12, 1.4, -0.14], [0.12, 1.84, 0.14], 0.0058, coarse));

/** Peça por cima da roupa: a casca do corpo, engrossada e recortada. */
export function shellGeometry(key: string, field: Field, min: V, max: V, build: Build, coarse: boolean, size = 0.011): THREE.BufferGeometry {
  const base = once(`${key}:${coarse}`, () => carve(field, min, max, size, coarse));
  return build === 1 ? base : once(`${key}:${coarse}:${build}`, () => fatten(base, build));
}

/** Retalho colado no peito ou nas costas, para números e estampas. */
export function patchGeometry(key: string, field: Field, build: Build, front: boolean, half: number, middle: number): THREE.BufferGeometry {
  return once(`patch:${key}:${build}:${front}`, () => {
    const n = 10;
    const points: number[] = [];
    const index: number[] = [];
    const uv: number[] = [];
    const side = front ? 1 : -1;
    for (let r = 0; r <= n; r++) {
      for (let c = 0; c <= n; c++) {
        const [u, v] = [c / n, r / n];
        const x = (u - 0.5) * half * 2 * side;
        const y = middle + (v - 0.5) * half * 2;
        let z = side * 0.4;
        for (let k = 0; k < 40; k++) z -= side * field(x, y, z) * 0.7;
        points.push(x, y, z + side * 0.0035);
        uv.push(u, v);
        if (r === n || c === n) continue;
        const a = r * (n + 1) + c;
        index.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
      }
    }
    const geometry = solidify(field, { points, index }, undefined, 0);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return fatten(skin(geometry), build);
  });
}
