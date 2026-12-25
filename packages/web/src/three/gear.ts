import * as THREE from 'three';
import { head as bareHead, HEAD_Y, type Bareness } from './body';
import { box, merge } from './kit';
import { ball, brick, limb, noise3, sculpt as carve, smax, smin, step, type Field, type Paint, type V } from './sdf';

/** Capacetes e máscaras. A origem é o meio da cabeça, com o rosto para +Z. */

/** `tint` recebe a cor escolhida; as outras são fixas. */
export type GearInk = 'tint' | 'soft' | 'steel' | 'dark' | 'glass' | 'black' | 'lamp' | 'leather' | 'rope';
export type Part = readonly [GearInk, THREE.BufferGeometry];

export interface Gear {
  /** Quanto a cabeça cresce: o que vai por cima cresce junto. */
  bulk: number;
  /** Esconde o rosto: olhos e cabeça nua nem são desenhados. */
  covers: boolean;
  /** Pele que ainda aparece. Sem isto: só o pescoço se cobre o rosto, tudo se não cobre. */
  skin?: Bareness;
  build(): Part[];
}

/** Malha mais grossa nos gráficos leves. */
let grain = 1;
const sculpt = (field: Field, min: V, max: V, size: number, paint?: Paint) => carve(field, min, max, size * grain, paint);

const H: Field = (x, y, z) => bareHead(x, y + HEAD_Y, z);
/** Cabeça sem feições, para a peça assentar lisa. */
const smooth: Field = (x, y, z) => {
  const skull = ball(x, y, z, [0, 0.025, -0.012], [0.079, 0.099, 0.099]);
  const jaw = ball(x, y, z, [0, -0.045, 0.026], [0.06, 0.066, 0.07]);
  const neck = limb(x, y, z, [0, -0.3, -0.036], [0, -0.1, -0.004], 0.0585, 0.0555);
  // Orelhas amassadas sob o tecido: só um volume macio.
  const ears = ball(Math.abs(x), y, z, [0.07, -0.008, -0.012], [0.02, 0.044, 0.036]);
  return smin(smin(smin(skull, jaw, 0.045), ears, 0.045), neck, 0.03);
};
const cyl = (r: number, h: number, s = 22, r2 = r) => new THREE.CylinderGeometry(r2, r, h, s);
const ring = (r: number, t: number, s = 26, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, 8, s, arc);
const lathe = (points: [number, number][], s = 34) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), s);

/** Dá cor branca a formas comuns, para dividirem o material com as esculpidas. */
function plain(geometry: THREE.BufferGeometry, tone = 1): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position!.count * 3).fill(tone), 3));
  return g;
}
/** Sem cor nos vértices, para juntar com formas comuns. */
function raw(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.deleteAttribute('color');
  return geometry;
}
const sum = (...parts: THREE.BufferGeometry[]) => merge(parts.map((p) => (p.attributes.color ? p : plain(p))));
const both = (make: (s: number) => THREE.BufferGeometry) => [-1, 1].map(make);

const chipped: Paint = (x, y, z) => {
  const n = noise3(x * 45, y * 45, z * 45) * 0.6 + noise3(x * 120, y * 120, z * 120) * 0.4;
  const k = n > 0.66 ? 0.34 : 0.86 + n * 0.2;
  return [k, k * (n > 0.66 ? 0.82 : 1), k * (n > 0.66 ? 0.7 : 1)];
};
const worn: Paint = (x, y, z) => {
  const k = 0.68 + noise3(x * 26, y * 26, z * 26) * 0.42;
  return [k, k * 0.985, k * 0.95];
};
const dried = (x: number, y: number, z: number, from: number, to: number) => step(from, to, noise3(x * 24 + 7, y * 15, z * 24) * 0.65 + noise3(x * 70, y * 55, z * 70) * 0.35);

const stubble = (r: number, seed: number): THREE.BufferGeometry[] => {
  const spikes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + seed;
    spikes.push(new THREE.ConeGeometry(0.0038, 0.036, 5).rotateX(Math.PI / 2 - 0.4 + Math.sin(i * 5 + seed) * 0.9).rotateY(a).translate(Math.sin(a) * (r + 0.007), 0.058 + Math.sin(i * 3.1 + seed) * 0.011, Math.cos(a) * (r * 1.13 + 0.007) - 0.008));
  }
  return spikes;
};

export const HATS: readonly Gear[] = [
  { bulk: 1, covers: false, build: () => [] },
  // Capacete de obra.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const dome: Field = (x, y, z) => {
        let d = ball(x, y, z, [0, 0.03, -0.006], [0.112, 0.115, 0.132]);
        d = smin(d, limb(x, y, z, [0, 0.142, -0.075], [0, 0.146, 0.06], 0.013, 0.013), 0.018);
        d = smin(d, limb(Math.abs(x), y, z, [0.048, 0.134, -0.06], [0.05, 0.136, 0.05], 0.008, 0.008), 0.016);
        const brim = Math.max(Math.hypot(x / 0.13, (z - 0.02) / 0.168) - 1, Math.abs(y - 0.037 + Math.max(0, z - 0.09) * 0.16) * 14 - 0.07) * 0.09;
        d = smin(d, brim, 0.01);
        const hollow = Math.max(ball(x, y, z, [0, 0.03, -0.006], [0.104, 0.106, 0.124]), y - 0.13);
        return Math.max(d, 0.029 - y - Math.max(0, z - 0.09) * 0.16, -hollow);
      };
      const crack = Array.from({ length: 7 }, (_, i) => {
        const a = 0.42 + (i % 2) * 0.07;
        const up = 0.35 + i * 0.13;
        return box(0.0035, 0.021, 0.003).rotateZ(i % 2 ? 0.7 : -0.6).rotateX(-up).translate(Math.sin(a) * Math.cos(up) * 0.1135, 0.03 + Math.sin(up) * 0.1165, Math.cos(a) * Math.cos(up) * 0.1335 - 0.006);
      });
      return [
        ['tint', sculpt(dome, [-0.16, 0.0, -0.18], [0.16, 0.18, 0.22], 0.0058, chipped)],
        ['black', merge(crack)],
        ['leather', merge([ring(0.106, 0.006).rotateX(Math.PI / 2).scale(1, 1, 1.14).translate(0, 0.036, -0.006), ...both((s) => box(0.012, 0.15, 0.003).rotateX(-0.12).rotateZ(s * 0.2).translate(s * 0.09, -0.035, 0.02))])],
      ];
    },
  },
  // Capacete balístico.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const shell: Field = (x, y, z) => {
        const ax = Math.abs(x);
        let d = ball(x, y, z, [0, 0.022, -0.012], [0.121, 0.122, 0.138]);
        // Corte alto na testa, descendo sobre as orelhas e a nuca.
        const edge = 0.034 - 0.075 * step(0.03, -0.03, z) - 0.02 * step(0.07, 0.11, ax) * step(0.1, 0.03, z);
        d = smax(d, edge - y, 0.008);
        d = Math.max(d, -ball(x, y, z, [0, 0.022, -0.012], [0.11, 0.11, 0.127]));
        d = Math.min(d, ball(ax, y, z, [0.12, 0.015, -0.01], [0.012, 0.018, 0.045]));
        return smin(d, brick(x, y, z, [0, 0.072, 0.118], [0.02, 0.022, 0.014], 0.004), 0.004);
      };
      return [
        ['tint', sculpt(shell, [-0.15, -0.08, -0.17], [0.15, 0.16, 0.15], 0.006, chipped)],
        ['leather', merge([...both((s) => limbTube([s * 0.106, 0.0, 0.03], [s * 0.035, -0.115, 0.05], 0.0055)), ...both((s) => limbTube([s * 0.108, -0.03, -0.04], [s * 0.035, -0.115, 0.05], 0.0055)), box(0.07, 0.022, 0.02, 0, -0.116, 0.056)])],
        ['dark', merge([box(0.03, 0.034, 0.006, 0, 0.072, 0.134), ...both((s) => cyl(0.006, 0.006, 8).rotateZ(Math.PI / 2).translate(s * 0.118, 0.045, 0.03))])],
      ];
    },
  },
  // Capuz.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const cloth: Field = (x, y, z) => {
        const ax = Math.abs(x);
        const wrap = smin(ball(x, y, z, [0, 0.03, -0.02], [0.102, 0.122, 0.125]), smin(ball(ax, y, z, [0.02, -0.1, -0.015], [0.09, 0.085, 0.1]), ball(x, y, z, [0, -0.19, -0.02], [0.135, 0.055, 0.12]), 0.05), 0.05);
        const fold = (noise3(x * 12, y * 24 + noise3(x * 9, y * 9, z * 9) * 3, z * 12) - 0.5) * 0.011;
        const d = wrap - 0.004 + fold;
        const inner = wrap + 0.012;
        const mouth = ball(x, y, z, [0, 0.0, 0.13], [0.072, 0.1, 0.12]);
        const rim = Math.abs(mouth) - 0.007;
        return Math.max(smin(smax(d, -mouth, 0.008), Math.max(rim, Math.abs(d) - 0.008), 0.006), -Math.max(inner, -0.14 - y));
      };
      return [['soft', sculpt(cloth, [-0.17, -0.26, -0.18], [0.17, 0.18, 0.16], 0.0068, worn)]];
    },
  },
  // Gorro.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const knit: Field = (x, y, z) => {
        const a = Math.atan2(x, z);
        const rib = Math.abs(Math.sin(a * 24)) * 0.0028;
        const crown = Math.max(ball(x, y, z, [0, 0.032, -0.014], [0.088, 0.112, 0.108]) - rib, 0.03 - y);
        const cuff = Math.max(ball(x, y, z, [0, 0.03, -0.014], [0.094, 0.13, 0.114]) - rib, Math.abs(y - 0.05) - 0.021);
        return Math.min(crown, cuff);
      };
      return [['soft', sculpt(knit, [-0.12, 0.015, -0.15], [0.12, 0.165, 0.13], 0.005, worn)]];
    },
  },
  // Capacete de mineiro.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const dome: Field = (x, y, z) => {
        const a = Math.atan2(x, z);
        let d = ball(x, y, z, [0, 0.032, -0.008], [0.11, 0.108, 0.126]) - Math.abs(Math.cos(a * 4)) ** 14 * 0.004;
        d = smin(d, Math.max(Math.abs(Math.hypot(x, z * 0.88) - 0.117) - 0.02, Math.abs(y - 0.036) - 0.0045), 0.008);
        return Math.max(d, 0.03 - y, -Math.max(ball(x, y, z, [0, 0.03, -0.008], [0.101, 0.1, 0.117]), y - 0.12));
      };
      const at = (g: THREE.BufferGeometry) => g.rotateX(Math.PI / 2 - 0.12).translate(0, 0.078, 0.128);
      return [
        ['tint', sculpt(dome, [-0.16, 0.01, -0.18], [0.16, 0.16, 0.17], 0.0058, chipped)],
        ['dark', merge([at(cyl(0.032, 0.034, 20, 0.026)), at(ring(0.031, 0.0045, 20).rotateX(Math.PI / 2).translate(0, 0.018, 0)), box(0.05, 0.03, 0.035, 0, 0.055, -0.135), limbTube([0.02, 0.09, 0.12], [0.075, 0.115, -0.03], 0.0035), limbTube([0.075, 0.115, -0.03], [0.02, 0.06, -0.13], 0.0035)])],
        ['lamp', at(new THREE.SphereGeometry(0.027, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.35, 1).translate(0, 0.017, 0))],
      ];
    },
  },
  // Balde enferrujado com fresta.
  {
    bulk: 1,
    covers: true,
    build: () => {
      const pail: Field = (x, y, z) => {
        const r = Math.hypot(x, z);
        const wall = 0.1 + (0.14 - y) * 0.14;
        const dent = 0.013 * Math.exp(-(((x + 0.09) / 0.035) ** 2 + ((y - 0.03) / 0.05) ** 2 + ((z - 0.07) / 0.05) ** 2));
        const ridges = 0.0032 * (Math.exp(-(((y - 0.095) / 0.006) ** 2)) + Math.exp(-(((y + 0.055) / 0.006) ** 2)));
        let d = Math.max(Math.abs(r - wall + dent - ridges) - 0.0045, Math.abs(y - 0.012) - 0.135);
        d = Math.min(d, Math.max(r - 0.102, Math.abs(y - 0.141) - 0.005));
        d = Math.min(d, Math.hypot(r - wall - 0.002, y + 0.122) - 0.0075);
        return Math.max(d, -brick(x, y, z, [0, 0.014, 0.13], [0.064, 0.014, 0.07], 0.004));
      };
      const rust: Paint = (x, y, z) => {
        const n = noise3(x * 22, y * 14, z * 22) * 0.6 + noise3(x * 80, y * 60, z * 80) * 0.4;
        return n > 0.53 ? [0.5 * n + 0.3, 0.2 * n + 0.09, 0.09 * n + 0.03] : [0.72 + n * 0.3, 0.72 + n * 0.3, 0.72 + n * 0.28];
      };
      return [
        ['tint', sculpt(pail, [-0.16, -0.145, -0.16], [0.16, 0.16, 0.16], 0.0062, rust)],
        ['steel', merge([ring(0.128, 0.0035, 26, Math.PI).rotateX(0.55).translate(0, 0.03, 0), ...both((s) => cyl(0.011, 0.012, 10).rotateZ(Math.PI / 2).translate(s * 0.122, 0.03, 0))])],
        ['black', plain(ball2([0, 0.01, 0], [0.09, 0.11, 0.09]), 0.02)],
      ];
    },
  },
  // Coroa de arame farpado.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const wires = [0, 1.7, 3.6].map((seed) => {
        const points = Array.from({ length: 40 }, (_, i) => {
          const a = (i / 40) * Math.PI * 2;
          const r = 0.088 + Math.sin(a * 5 + seed) * 0.004;
          return new THREE.Vector3(Math.sin(a) * r, 0.058 + Math.sin(a * 3 + seed) * 0.012, Math.cos(a) * r * 1.14 - 0.008);
        });
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 90, 0.0024, 5);
      });
      const drips = [-0.05, -0.012, 0.03, 0.058].map((x, i) => box(0.0045, 0.03 + (i % 2) * 0.022, 0.003, x, 0.03 - (i % 2) * 0.01, 0.0925 - x * x * 7));
      return [
        ['tint', sum(...wires, ...stubble(0.09, 0), ...stubble(0.09, 2.2))],
        ['black', merge(drips)],
      ];
    },
  },
  // Cartola amassada.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const hat: Field = (x, y, z) => {
        const lean = Math.max(0, y - 0.1);
        const px = x - lean * 0.16;
        const r = Math.hypot(px, (z + 0.012) * 0.88);
        const tube = smax(r - 0.089 - lean * 0.09 + 0.006 * Math.sin(y * 60 + x * 30), Math.abs(y - 0.145) - 0.09 + 0.012 * Math.sin(x * 32), 0.012);
        const brim = Math.max(r - 0.142, Math.abs(y - 0.062 - (Math.abs(x) / 0.142) ** 2 * 0.026) - 0.004);
        return Math.max(smin(tube, brim, 0.01), -Math.max(r - 0.082, y - 0.13));
      };
      return [
        ['soft', sculpt(hat, [-0.17, 0.03, -0.2], [0.19, 0.26, 0.17], 0.0068, worn)],
        ['leather', cyl(0.0915, 0.026, 32, 0.0925).scale(1, 1, 1.136).translate(0.002, 0.084, -0.012)],
      ];
    },
  },
  // Boné.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const cap: Field = (x, y, z) => {
        const seams = Math.min(Math.abs(x), Math.abs(x - z * 0.9) * 0.74, Math.abs(x + z * 0.9) * 0.74);
        const crown = Math.max(ball(x, y, z, [0, 0.03, -0.014], [0.09, 0.106, 0.109]) + 0.0016 * step(0.004, 0.001, seams), 0.036 - y);
        const curve = 0.045 - (Math.abs(x) / 0.08) ** 2 * 0.018 - Math.max(0, z - 0.08) * 0.22;
        const peak = Math.max(Math.hypot(x / 0.084, (z - 0.07) / 0.105) - 1, -1) * 0.08;
        return Math.min(crown, smax(Math.max(peak, 0.06 - z), Math.abs(y - curve) - 0.0035, 0.003), ball(x, y, z, [0, 0.137, -0.014], [0.01, 0.006, 0.01]));
      };
      return [['soft', sculpt(cap, [-0.12, 0.0, -0.15], [0.12, 0.155, 0.19], 0.0054, worn)]];
    },
  },
  // Cabelo curto e sujo.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const hair: Field = (x, y, z) => {
        const lock = noise3(x * 60 + y * 22, y * 26, z * 60) * 0.013 + noise3(x * 130, y * 60, z * 130) * 0.005;
        const line = 0.066 - 0.055 * step(0.055, 0.0, z) - 0.055 * step(0.0, -0.06, z) + 0.01 * noise3(x * 70, 1, z * 70);
        return Math.max(H(x, y, z) - 0.004 - lock, line - y);
      };
      return [['soft', sculpt(hair, [-0.11, -0.07, -0.14], [0.11, 0.16, 0.12], 0.0052, worn)]];
    },
  },
  // Moicano.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const crest: Field = (x, y, z) => {
        const r = Math.hypot(y - 0.02, z + 0.014);
        const a = Math.atan2(z + 0.014, y - 0.02);
        const spike = 0.135 + 0.032 * Math.abs(Math.sin(a * 7.5 + 0.4)) + 0.01 * noise3(a * 14, x * 80, 2);
        const thin = 0.016 - Math.max(0, r - 0.095) * 0.16 + noise3(a * 26, r * 40, x * 60) * 0.004;
        return Math.max(Math.abs(x) - thin, (r - spike) * 0.7, Math.abs(a + 0.35) * 0.1 - 0.125);
      };
      return [['soft', sculpt(crest, [-0.04, -0.1, -0.2], [0.04, 0.2, 0.17], 0.005, worn)]];
    },
  },
];

function ball2(at: V, r: V): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, 18, 12).scale(...r).translate(...at);
}

function limbTube(a: V, b: V, r: number): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a);
  const to = new THREE.Vector3(...b);
  const d = to.clone().sub(from);
  return cyl(r, d.length(), 8).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

/** Lentes redondas com aro, nos dois olhos. */
function goggles(r: number, x: number, y: number, z: number, turn: number): { rims: THREE.BufferGeometry; glass: THREE.BufferGeometry } {
  return {
    rims: merge(both((s) => merge([ring(r, r * 0.22, 22), cyl(r * 1.06, 0.022, 22, r * 1.12).rotateX(Math.PI / 2).translate(0, 0, -0.012)]).rotateY(s * turn).translate(s * x, y, z))),
    glass: merge(both((s) => new THREE.SphereGeometry(r, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.24).rotateY(s * turn).translate(s * x, y, z))),
  };
}

export const MASKS: readonly Gear[] = [
  { bulk: 1, covers: false, build: () => [] },
  // Balaclava.
  {
    bulk: 1.03,
    covers: false,
    skin: 'earless',
    build: () => {
      const wool: Field = (x, y, z) => {
        const d = smin(smooth(x, y, z) - 0.007, limb(x, y, z, [0, -0.045, 0.09], [0, -0.035, 0.1], 0.012, 0.011), 0.02) - Math.sin(y * 900) * 0.0004;
        const eyes = Math.hypot(Math.max(0, Math.abs(x) - 0.036), y - 0.001) - 0.0175;
        const slit = Math.max(eyes, 0.03 - z);
        const rim = Math.max(Math.abs(eyes) - 0.0045, d - 0.0035, 0.04 - z);
        return Math.max(Math.min(smax(d, -slit, 0.003), rim), -0.2 - y);
      };
      return [['soft', sculpt(wool, [-0.11, -0.21, -0.14], [0.11, 0.15, 0.13], 0.0054, worn)]];
    },
  },
  // Máscara de gás.
  {
    bulk: 1.05,
    covers: true,
    build: () => {
      const rubber: Field = (x, y, z) => {
        const ax = Math.abs(x);
        let d = smooth(x, y, z) - 0.009;
        d = smin(d, limb(x, y, z, [0, -0.045, 0.07], [0, -0.062, 0.115], 0.036, 0.031), 0.026);
        d = smin(d, limb(ax, y, z, [0.02, -0.06, 0.08], [0.062, -0.076, 0.098], 0.022, 0.022), 0.016);
        // Vincos em volta dos olhos e do queixo.
        d -= 0.0022 * Math.sin(Math.hypot(ax - 0.036, y - 0.012) * 260) * step(0.075, 0.045, Math.hypot(ax - 0.036, y - 0.012)) * step(0.02, 0.06, z);
        const straps = smooth(x, y, z) - 0.0135;
        const bands = Math.min(Math.abs(y - 0.03 - z * 0.1), Math.abs(y + 0.045 + z * 0.35), Math.max(ax, -y)) - 0.0085;
        const front = 0.004 - z + 0.03 * step(0.02, 0.09, y);
        return Math.max(Math.min(Math.max(d, front), Math.max(straps, bands), Math.max(smooth(x, y, z) - 0.003, z - 0.02)), -0.15 - y);
      };
      const lens = goggles(0.028, 0.0385, 0.013, 0.094, 0.44);
      const can = (s: number) => merge([cyl(0.033, 0.046, 24), ring(0.033, 0.0035, 24).rotateX(Math.PI / 2).translate(0, 0.018, 0), ring(0.033, 0.0035, 24).rotateX(Math.PI / 2).translate(0, -0.018, 0), cyl(0.024, 0.012, 20).translate(0, 0.028, 0)]).rotateX(Math.PI / 2).rotateY(s * 0.95).translate(s * 0.083, -0.085, 0.112);
      return [
        ['tint', sculpt(rubber, [-0.12, -0.17, -0.14], [0.12, 0.155, 0.16], 0.0055, worn)],
        ['dark', merge([lens.rims, ...both(can), cyl(0.021, 0.02, 20, 0.024).rotateX(Math.PI / 2 + 0.35).translate(0, -0.066, 0.146)])],
        ['glass', lens.glass],
        ['steel', merge([0, 1, 2].map((i) => box(0.03, 0.003, 0.003, 0, -0.058 - i * 0.008, 0.159 - i * 0.003)))],
      ];
    },
  },
  // Goleiro de hóquei.
  {
    bulk: 1.04,
    covers: false,
    build: () => {
      const plate: Field = (x, y, z) => {
        const ax = Math.abs(x);
        const face = smin(ball(x, y, z, [0, 0.012, 0.0], [0.09, 0.116, 0.112]), ball(x, y, z, [0, -0.062, 0.03], [0.058, 0.056, 0.082]), 0.04);
        let d = Math.max(Math.abs(face - 0.004) - 0.0036, 0.022 - z);
        d = smin(d, Math.max(limb(x, y, z, [0, 0.02, 0.112], [0, -0.03, 0.12], 0.008, 0.013), -face), 0.012);
        const eye = Math.hypot((ax - 0.036) / 1.15, (y - 0.006) * 1.05) - 0.0175;
        let holes = eye;
        for (const [hx, hy] of [[0, 0.075], [0.022, 0.066], [0.022, 0.09], [0.045, 0.074], [0.03, -0.058], [0.012, -0.07], [0.03, -0.08], [0.05, -0.045], [0.012, -0.092], [0.066, 0.045]] as const) holes = Math.min(holes, Math.hypot(ax - hx, y - hy) - 0.0043);
        return smax(d, -holes, 0.002);
      };
      const red: Paint = (x, y, z) => {
        const ax = Math.abs(x);
        const mark = (Math.abs(ax - 0.062 + (y + 0.03) * 0.5) < 0.0085 && y < -0.012 && y > -0.062) || (ax < 0.017 - (0.115 - y) * 0.42 && y > 0.074);
        const [r, g, b] = worn(x, y, z);
        const k = dried(x, y, z, 0.6, 0.68) * 0.7;
        return mark ? [r * 0.55, g * 0.05, b * 0.04] : [r * (1 - k * 0.6), g * (1 - k), b * (1 - k)];
      };
      return [
        ['tint', sculpt(plate, [-0.11, -0.13, 0.01], [0.11, 0.14, 0.14], 0.0046, red)],
        ['leather', merge([ring(0.095, 0.006, 26, Math.PI).scale(1, 1, 1).rotateX(Math.PI / 2).rotateY(Math.PI).scale(1, 1.6, 1.12).translate(0, 0.03, 0), ring(0.09, 0.006, 26, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI).scale(1, 1.6, 1.1).translate(0, -0.035, 0), limbTube([0, 0.12, 0.05], [0, 0.128, -0.04], 0.006), limbTube([0, 0.128, -0.04], [0, 0.05, -0.115], 0.006)])],
      ];
    },
  },
  // Saco de estopa.
  {
    bulk: 1.14,
    covers: true,
    build: () => {
      const sack: Field = (x, y, z) => {
        const a = Math.atan2(x, z);
        const bag = smin(ball(x, y, z, [0, 0.03, 0], [0.102, 0.118, 0.115]), ball(x, y, z, [0, -0.06, 0.004], [0.094, 0.08, 0.104]), 0.05);
        const skirt = Math.max(Math.hypot(x, z) - 0.086 - Math.max(0, -0.135 - y) * 0.75 - 0.006 * Math.sin(a * 9), Math.abs(y + 0.165) - 0.035);
        const pinch = Math.exp(-(((y + 0.132) / 0.014) ** 2)) * 0.02;
        const pleat = 0.0055 * Math.sin(a * 13 + y * 30) * step(0.02, -0.12, y) + 0.004 * (noise3(x * 16, y * 24, z * 16) - 0.5);
        const ears = ball(Math.abs(x), y, z, [0.07, 0.125, -0.004], [0.022, 0.03, 0.014]);
        let d = smin(smin(bag, skirt, 0.03), ears, 0.03) + pinch - pleat;
        for (const s of [-1, 1]) d = smax(d, -ball(x, y, z, [s * 0.036, 0.004 + s * 0.004, 0.12], [0.017 + s * 0.002, 0.016, 0.03]), 0.006);
        return Math.max(d, -0.2 - y);
      };
      const stitches = [-3, -2, -1, 0, 1, 2, 3].map((i) => box(0.0026, 0.024, 0.0035).rotateZ(i * 0.12).translate(i * 0.0125, -0.055 + Math.abs(i) * 0.0026, 0.1115 - i * i * 0.0014));
      const stain: Paint = (x, y, z) => {
        const [r, g, b] = worn(x, y, z);
        const thread = 0.9 + 0.1 * Math.sin(x * 900) * Math.sin(y * 900);
        const k = z > 0 && y < 0 ? dried(x, y, z, 0.47, 0.6) : dried(x, y, z, 0.66, 0.74);
        return [r * thread * (1 - k * 0.6), g * thread * (1 - k * 0.93), b * thread * (1 - k * 0.94)];
      };
      return [
        ['soft', sculpt(sack, [-0.16, -0.21, -0.14], [0.16, 0.18, 0.14], 0.0062, stain)],
        ['black', merge([...stitches, limbTube([-0.044, -0.05, 0.103], [0, -0.056, 0.1125], 0.0018), limbTube([0, -0.056, 0.1125], [0.044, -0.05, 0.103], 0.0018), ...both((s) => ball2([s * 0.036, 0.004 + s * 0.004, 0.086], [0.02, 0.018, 0.01]))])],
        ['rope', merge([ring(0.086, 0.0065, 30).rotateX(Math.PI / 2).translate(0, -0.128, 0.002), ring(0.088, 0.0065, 30).rotateX(Math.PI / 2 + 0.05).translate(0, -0.14, 0.002), limbTube([0.02, -0.135, 0.09], [0.034, -0.215, 0.105], 0.006), limbTube([0.02, -0.135, 0.09], [-0.004, -0.2, 0.11], 0.006)])],
      ];
    },
  },
  // Solda.
  {
    bulk: 1.05,
    covers: true,
    build: () => {
      const shield: Field = (x, y, z) => {
        const bow = Math.hypot(x, (z + 0.012) * 0.93) - (0.124 + (y + 0.02) * 0.05);
        const chin = Math.max(0, -y - 0.05) * 0.42;
        let d = smax(Math.abs(bow + chin * 0.35) - 0.0042, Math.max(-0.004 - z, y - 0.128, -0.158 - y), 0.01);
        d = smin(d, smax(Math.max(ball(x, y, z, [0, 0.085, 0], [0.124, 0.062, 0.128]), 0.085 - y, -0.01 - z), -ball(x, y, z, [0, 0.08, 0], [0.116, 0.055, 0.12]), 0.004), 0.012);
        const window = brick(x, y, z, [0, 0.014, 0.12], [0.062, 0.036, 0.018], 0.005);
        d = smin(d, window, 0.004);
        return Math.max(d, -brick(x, y, z, [0, 0.014, 0.14], [0.052, 0.026, 0.03], 0.003));
      };
      return [
        ['tint', sculpt(shield, [-0.15, -0.17, -0.03], [0.15, 0.16, 0.15], 0.006, chipped)],
        ['glass', box(0.105, 0.053, 0.004, 0, 0.014, 0.1215)],
        ['steel', merge([...both((s) => cyl(0.015, 0.014, 14).rotateZ(Math.PI / 2).translate(s * 0.126, 0.02, 0.0)), ...both((s) => cyl(0.004, 0.006, 8).rotateX(Math.PI / 2).translate(s * 0.057, 0.045, 0.139)), ...both((s) => cyl(0.004, 0.006, 8).rotateX(Math.PI / 2).translate(s * 0.057, -0.017, 0.139))])],
        ['leather', merge([ring(0.106, 0.009, 28).rotateX(Math.PI / 2).scale(1, 1.3, 1.08).translate(0, 0.045, -0.012), raw(sculpt((x, y, z) => Math.max(smooth(x, y, z) - 0.004, -0.13 - y), [-0.1, -0.14, -0.13], [0.1, 0.14, 0.11], 0.009))])],
      ];
    },
  },
  // Caveira.
  {
    bulk: 1.03,
    covers: true,
    build: () => {
      const skull: Field = (x, y, z) => {
        const ax = Math.abs(x);
        let d = ball(x, y, z, [0, 0.032, -0.008], [0.09, 0.104, 0.11]);
        d = smin(d, ball(ax, y, z, [0.018, -0.045, 0.05], [0.046, 0.05, 0.052]), 0.03);
        d = smin(d, limb(ax, y, z, [0.078, -0.02, 0.0], [0.05, -0.018, 0.076], 0.011, 0.013), 0.014);
        d = smin(d, limb(ax, y, z, [0.07, -0.05, 0.006], [0.028, -0.103, 0.068], 0.015, 0.017), 0.014);
        d = smin(d, limb(x, y, z, [-0.024, -0.103, 0.07], [0.024, -0.103, 0.07], 0.0165, 0.0165), 0.012);
        d = smin(d, limb(ax, y, z, [0.012, 0.036, 0.1], [0.058, 0.034, 0.074], 0.011, 0.01), 0.012);
        d = smax(d, -ball(ax, y, z, [0.036, 0.004, 0.098], [0.0245, 0.022, 0.034]), 0.008);
        d = smax(d, -ball(ax, y, z, [0.006, -0.032, 0.106], [0.0085, 0.017, 0.022]), 0.004);
        d = smax(d, -ball(ax, y, z, [0.07, -0.055, 0.05], [0.018, 0.02, 0.03]), 0.012);
        // Dentes: vãos finos e a linha da mordida.
        if (y < -0.052 && y > -0.093 && z > 0.04) {
          const a = Math.atan2(x, z - 0.02);
          d += 0.0036 * Math.max(0, Math.cos(a * 31)) ** 6;
          d += 0.005 * Math.exp(-(((y + 0.0725) / 0.0024) ** 2));
        }
        // A máscara acaba na base do crânio; dali para baixo é o pescoço de verdade.
        return smin(d, ball(x, y, z, [0, -0.045, -0.03], [0.066, 0.055, 0.066]), 0.02);
      };
      const bone: Paint = (x, y, z) => {
        const ax = Math.abs(x);
        const pit = Math.min(Math.hypot(ax - 0.036, y - 0.004) - 0.021, Math.hypot(ax - 0.006, (y + 0.032) * 0.55) - 0.0085);
        const [r, g, b] = worn(x, y, z);
        const k = (z > 0.05 ? step(0.004, -0.006, pit) * 0.96 : 0);
        const age = 1 - 0.35 * step(0.55, 0.75, noise3(x * 40, y * 40, z * 40));
        return [r * (1 - k) * age, g * (1 - k) * age * 0.97, b * (1 - k) * age * 0.88];
      };
      return [['tint', sculpt(skull, [-0.11, -0.19, -0.14], [0.11, 0.15, 0.13], 0.0047, bone)]];
    },
  },
  // Porco.
  {
    bulk: 1.12,
    covers: true,
    build: () => {
      const pig: Field = (x, y, z) => {
        const ax = Math.abs(x);
        let d = ball(x, y, z, [0, 0.022, -0.006], [0.103, 0.115, 0.115]);
        d = smin(d, ball(ax, y, z, [0.045, -0.06, 0.03], [0.055, 0.058, 0.068]), 0.03);
        const snout = limb(x, y, z, [0, -0.026, 0.07], [0, -0.034, 0.148], 0.05, 0.036);
        d = smin(d, snout, 0.026);
        d = smin(d, Math.max(Math.hypot(x / 1.18, y + 0.033) - 0.037, Math.abs(z - 0.181) - 0.007), 0.007);
        d = smax(d, -ball(ax, y, z, [0.0165, -0.031, 0.19], [0.0082, 0.0115, 0.016]), 0.004);
        d -= 0.0032 * Math.sin(z * 260) * step(0.09, 0.11, z) * step(0.172, 0.16, z);
        // Orelhas caídas e focinho rasgado embaixo.
        const ear = Math.max(ball(ax, y, z, [0.088, 0.098, 0.022], [0.037, 0.05, 0.017]), -ball(ax, y, z, [0.09, 0.092, 0.04], [0.026, 0.038, 0.017]));
        d = smin(d, ear, 0.014);
        d = smax(d, -ball(ax, y, z, [0.04, 0.026, 0.104], [0.0145, 0.011, 0.024]), 0.007);
        d = smin(d, limb(ax, y, z, [0.02, 0.05, 0.1], [0.06, 0.042, 0.082], 0.01, 0.009), 0.014);
        d = smax(d, -limb(x, y, z, [-0.05, -0.088, 0.094], [0.05, -0.088, 0.094], 0.0055, 0.0055), 0.006);
        d += 0.002 * noise3(x * 40, y * 40, z * 40);
        const hem = Math.max(Math.hypot(x, z) - 0.092 - 0.006 * Math.sin(Math.atan2(x, z) * 8), Math.abs(y + 0.135) - 0.04);
        return Math.max(smin(d, hem, 0.035), -0.175 - y);
      };
      const flesh: Paint = (x, y, z) => {
        const ax = Math.abs(x);
        const eye = Math.hypot(ax - 0.04, y - 0.026) < 0.0135 && z > 0.07;
        const nose = z > 0.183 && Math.hypot(ax - 0.0165, (y + 0.031) * 0.75) < 0.0085;
        const [r, g, b] = worn(x, y, z);
        const red = Math.max(dried(x, y, z, 0.6, 0.7) * 0.75, y < -0.12 ? 0.75 : 0, y < -0.074 && z > 0.07 ? 0.6 : 0);
        if (eye || nose) return [0.03, 0.02, 0.02];
        const pink = step(0.1, 0.17, z) * 0.25;
        return [r * (1 - red * 0.5), g * (1 - red * 0.92) * (1 - pink), b * (1 - red * 0.92) * (1 - pink * 0.8)];
      };
      const seam = Array.from({ length: 9 }, (_, i) => box(0.017, 0.0024, 0.0035).rotateZ((i % 2 ? 1 : -1) * 0.2).rotateX(-0.95 + i * 0.13).translate(0, 0.126 - i * i * 0.0011, 0.032 + i * 0.0098));
      return [
        ['tint', sculpt(pig, [-0.14, -0.185, -0.14], [0.14, 0.165, 0.2], 0.0056, flesh)],
        ['black', merge(seam)],
      ];
    },
  },
  // Rosto enfaixado.
  {
    bulk: 1.05,
    covers: false,
    skin: 'earless',
    build: () => {
      const wraps: Field = (x, y, z) => {
        const s = smooth(x, y, z);
        const u = y + x * 0.28 + Math.sin(z * 18) * 0.008;
        const v = y - x * 0.42 + 0.01;
        const lap = (t: number, w: number) => (((t / w) % 1) + 1) % 1;
        const layer = 0.004 + 0.0042 * lap(u, 0.026) + 0.003 * step(0.5, 0.56, lap(v, 0.075));
        const d = smin(s, ball(x, y, z, [0, -0.035, 0.09], [0.012, 0.018, 0.013]), 0.018) - layer - 0.0016 * noise3(x * 90, y * 160, z * 90);
        const eye = ball(x, y, z, [0.034, 0.0, 0.1], [0.022, 0.0135, 0.05]);
        const mouth = ball(x, y, z, [0, -0.068, 0.1], [0.021, 0.0065, 0.035]);
        return Math.max(smax(d, -Math.min(eye, mouth), 0.004), -0.17 - y);
      };
      const stain: Paint = (x, y, z) => {
        const [r, g, b] = worn(x, y, z);
        const at = Math.hypot(x + 0.036, y - 0.002, z - 0.09);
        const k = Math.max(step(0.055, 0.018, at + (noise3(x * 60, y * 60, z * 60) - 0.5) * 0.03), dried(x, y, z, 0.7, 0.78) * 0.7);
        return [r * (1 - k * 0.55), g * (1 - k * 0.94), b * (1 - k * 0.95)];
      };
      return [['soft', sculpt(wraps, [-0.11, -0.18, -0.14], [0.11, 0.15, 0.13], 0.005, stain)]];
    },
  },
  // Respirador e óculos.
  {
    bulk: 1,
    covers: false,
    build: () => {
      const cup: Field = (x, y, z) => {
        const ax = Math.abs(x);
        let d = smin(ball(x, y, z, [0, -0.054, 0.082], [0.044, 0.04, 0.042]), ball(x, y, z, [0, -0.024, 0.096], [0.018, 0.026, 0.022]), 0.02);
        d = smin(d, limb(ax, y, z, [0.02, -0.056, 0.09], [0.054, -0.066, 0.096], 0.022, 0.021), 0.012);
        const straps = Math.max(smooth(x, y, z) - 0.0085, Math.min(Math.abs(y + 0.05 + (0.07 - z) * 0.18), Math.abs(y + 0.03 - (0.06 - z) * 0.5)) - 0.0065, z - 0.07);
        const lens = Math.max(smooth(x, y, z) - 0.013, Math.abs(y - 0.004) - 0.0095, z - 0.055);
        return Math.min(d, straps, lens);
      };
      const lens = goggles(0.0265, 0.034, 0.003, 0.099, 0.3);
      const filter = (s: number) => merge([cyl(0.0315, 0.02, 22), cyl(0.026, 0.026, 22), ring(0.0275, 0.0022, 22).rotateX(Math.PI / 2).translate(0, 0.012, 0), ring(0.016, 0.0022, 18).rotateX(Math.PI / 2).translate(0, 0.013, 0)]).rotateX(Math.PI / 2).rotateY(s * 0.8).translate(s * 0.071, -0.071, 0.113);
      return [
        ['dark', raw(sculpt(cup, [-0.11, -0.12, -0.13], [0.11, 0.03, 0.15], 0.0052))],
        ['tint', sum(...both(filter), lens.rims)],
        ['glass', lens.glass],
        ['steel', merge([cyl(0.013, 0.016, 16).rotateX(Math.PI / 2).translate(0, -0.066, 0.124), box(0.016, 0.007, 0.012, 0, 0.004, 0.112)])],
      ];
    },
  },
  // Médico da peste.
  {
    bulk: 1.06,
    covers: true,
    build: () => {
      const beak: Field = (x, y, z) => {
        const ax = Math.abs(x);
        let d = smooth(x, y, z) - 0.011;
        const t = Math.max(0, Math.min(1, (z - 0.07) / 0.22));
        const cy = -0.02 - t * t * 0.075;
        const r = 0.05 * (1 - t) ** 0.8 + 0.006;
        const horn = Math.max(Math.hypot(x * 1.12, y - cy) - r, 0.05 - z, z - 0.285);
        d = smin(d, horn, 0.02);
        // Costura do bico e das bochechas.
        d += 0.0026 * step(0.004, 0.001, ax) * step(0.06, 0.1, z);
        d += 0.0024 * step(0.0035, 0.001, Math.abs(y + 0.045 + z * 0.15)) * step(0.02, 0.05, z);
        d += 0.0016 * (noise3(x * 50, y * 50, z * 50) - 0.5);
        return Math.max(d, -0.17 - y);
      };
      const lens = goggles(0.026, 0.0395, 0.018, 0.094, 0.46);
      const studs = Array.from({ length: 10 }, (_, i) => ball2([(i % 2 ? 1 : -1) * (0.05 * (1 - i / 11) ** 0.8 + 0.003), -0.03 - (i / 11) ** 2 * 0.075, 0.09 + i * 0.0165], [0.003, 0.003, 0.003]));
      return [
        ['tint', sculpt(beak, [-0.12, -0.18, -0.14], [0.12, 0.155, 0.3], 0.0056, worn)],
        ['steel', merge([lens.rims, ...studs])],
        ['glass', lens.glass],
        ['leather', merge([ring(0.098, 0.007, 28).rotateX(Math.PI / 2 - 0.06).scale(1, 1, 1.1).translate(0, 0.036, -0.012), ring(0.092, 0.007, 28).rotateX(Math.PI / 2 + 0.2).scale(1, 1, 1.06).translate(0, -0.06, 0)])],
      ];
    },
  },
  // Boneca rachada, sorrindo.
  {
    bulk: 1.04,
    covers: true,
    build: () => {
      const doll: Field = (x, y, z) => {
        const ax = Math.abs(x);
        let d = smin(ball(x, y, z, [0, 0.026, -0.004], [0.09, 0.106, 0.107]), ball(ax, y, z, [0.03, -0.042, 0.042], [0.05, 0.05, 0.056]), 0.045);
        d = smin(d, ball(x, y, z, [0, -0.09, 0.066], [0.022, 0.017, 0.022]), 0.022);
        d = smin(d, limb(x, y, z, [0, 0.0, 0.098], [0, -0.026, 0.108], 0.0065, 0.0095), 0.014);
        d = smax(d, -ball(ax, y, z, [0.036, 0.004, 0.112], [0.017, 0.015, 0.026]), 0.006);
        // Sorriso aberto demais, com dentes.
        const curve = y + 0.066 - x * x * 13;
        d = smax(d, -Math.max(Math.abs(curve) - 0.0095 * (1 - (ax / 0.05) ** 2), ax - 0.05, 0.05 - z), 0.004);
        const crackLine = Math.abs(x - 0.02 - Math.sin(y * 60) * 0.008 - (y - 0.03) * 0.35);
        if (y > 0.018 && z > 0) d += 0.0045 * step(0.003, 0.0006, crackLine);
        return smin(d, ball(x, y, z, [0, -0.045, -0.03], [0.066, 0.055, 0.066]), 0.02);
      };
      const paint: Paint = (x, y, z) => {
        const ax = Math.abs(x);
        const [r, g, b] = worn(x, y, z);
        const eye = Math.hypot(ax - 0.036, (y - 0.004) * 1.1);
        const curve = y + 0.066 - x * x * 13;
        if (z > 0.02) {
          if (eye < 0.0155) return [0.02, 0.02, 0.02];
          if (eye < 0.022) return [r * 0.25, g * 0.2, b * 0.22];
          if (ax < 0.052 && Math.abs(curve) < 0.011 * (1.15 - (ax / 0.055) ** 2)) return Math.abs(curve) < 0.006 && Math.abs(Math.sin(x * 420)) > 0.25 ? [0.75, 0.7, 0.55] : [0.16, 0.02, 0.02];
          if (Math.abs(curve) < 0.016 && ax < 0.058) return [r * 0.62, g * 0.09, b * 0.08];
          const cheek = step(0.024, 0.008, Math.hypot(ax - 0.05, y + 0.036));
          const tear = step(0.0045, 0.002, Math.abs(ax - 0.036)) * step(-0.01, -0.016, y) * step(-0.075, -0.05, y);
          return [r * (1 - tear * 0.8), g * (1 - cheek * 0.55) * (1 - tear * 0.9), b * (1 - cheek * 0.5) * (1 - tear * 0.9)];
        }
        return [r, g, b];
      };
      return [['tint', sculpt(doll, [-0.11, -0.19, -0.14], [0.11, 0.15, 0.14], 0.0045, paint)]];
    },
  },
];

const built = new Map<string, Part[]>();
/** Chapas mais finas que a malha leve, que sairia cheia de furos. */
const THIN = { hat: [1, 2, 5, 6, 8], mask: [3, 5, 8] } as const;

export function gearParts(slot: 'hat' | 'mask', index: number, light: boolean): Part[] {
  const coarse = light && !(THIN[slot] as readonly number[]).includes(index);
  const key = `${slot}:${index}:${coarse}`;
  let parts = built.get(key);
  if (!parts) {
    grain = coarse ? 1.6 : 1;
    parts = (slot === 'hat' ? HATS : MASKS)[index]!.build();
    built.set(key, parts);
  }
  return parts;
}
