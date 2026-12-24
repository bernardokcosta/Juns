import * as THREE from 'three';
import type { Block } from '@juns/engine';
import type { BoneName, Rig } from './body';

/** Queda com física: pontos nas juntas, ligados por hastes, que depois movem o esqueleto. */

const POINTS = ['head', 'neck', 'shL', 'shR', 'hipL', 'hipR', 'elL', 'elR', 'wrL', 'wrR', 'knL', 'knR', 'anL', 'anR'] as const;
export type Joint = (typeof POINTS)[number];
const BONE_AT: Record<Joint, BoneName> = {
  head: 'head', neck: 'neck', shL: 'armL', shR: 'armR', hipL: 'legL', hipR: 'legR', elL: 'foreL', elR: 'foreR',
  wrL: 'handL', wrR: 'handR', knL: 'shinL', knR: 'shinR', anL: 'footL', anR: 'footR',
};
const RADIUS: Record<Joint, number> = {
  head: 0.12, neck: 0.1, shL: 0.11, shR: 0.11, hipL: 0.13, hipR: 0.13, elL: 0.065, elR: 0.065, wrL: 0.055, wrR: 0.055, knL: 0.085, knR: 0.085, anL: 0.075, anR: 0.075,
};
const index = Object.fromEntries(POINTS.map((p, i) => [p, i])) as Record<Joint, number>;

/** Hastes rígidas do tronco e dos membros. O número é a firmeza. */
const STICKS: readonly (readonly [Joint, Joint, number])[] = [
  ['neck', 'shL', 1], ['neck', 'shR', 1], ['shL', 'shR', 1], ['hipL', 'hipR', 1],
  ['shL', 'hipL', 0.6], ['shR', 'hipR', 0.6], ['shL', 'hipR', 0.5], ['shR', 'hipL', 0.5], ['neck', 'hipL', 0.4], ['neck', 'hipR', 0.4],
  ['head', 'neck', 1], ['head', 'shL', 0.16], ['head', 'shR', 0.16],
  ['shL', 'elL', 1], ['shR', 'elR', 1], ['elL', 'wrL', 1], ['elR', 'wrR', 1],
  ['hipL', 'knL', 1], ['hipR', 'knR', 1], ['knL', 'anL', 1], ['knR', 'anR', 1],
];
/** Distâncias mínimas: o corpo não dobra sobre si mesmo. */
const APART: readonly (readonly [Joint, Joint, number])[] = [
  ['shL', 'wrL', 0.24], ['shR', 'wrR', 0.24], ['hipL', 'anL', 0.42], ['hipR', 'anR', 0.42],
  ['knL', 'knR', 0.17], ['anL', 'anR', 0.17], ['elL', 'hipL', 0.17], ['elR', 'hipR', 0.17],
  ['wrL', 'hipL', 0.15], ['wrR', 'hipR', 0.15], ['wrL', 'hipR', 0.2], ['wrR', 'hipL', 0.2],
  ['knL', 'neck', 0.44], ['knR', 'neck', 0.44], ['head', 'knL', 0.32], ['head', 'knR', 0.32], ['elL', 'elR', 0.24], ['wrL', 'wrR', 0.09],
  ['head', 'elL', 0.2], ['head', 'elR', 0.2],
];

export interface Solid extends Block {
  height: number;
}

const H = 1 / 120;
const GRAVITY = 15;
/** Nenhum tranco joga um ponto mais depressa do que isto, em metros por segundo. */
const TOP_SPEED = 13;

export class Ragdoll {
  readonly at: THREE.Vector3[] = [];
  private readonly was: THREE.Vector3[] = [];
  private readonly rest: number[];
  /** Pontos presos: a corrente no pescoço, por exemplo. */
  readonly pins = new Map<Joint, THREE.Vector3>();
  solids: readonly Solid[] = [];
  floor = 0;
  /** Chão que muda de lugar para lugar, como na beira de um poço. */
  floorAt: ((x: number, z: number) => number) | null = null;
  /** 0 a 1: ainda vivo, se debatendo. */
  fight = 0;
  /** Velocidade do tranco mais forte contra o chão no último quadro. */
  impact = 0;
  private left = 0;
  private calm = 0;
  private time = Math.random() * 9;

  constructor(
    private readonly root: THREE.Object3D,
    private readonly rig: Rig,
    velocity: THREE.Vector3,
  ) {
    root.updateMatrixWorld(true);
    for (const p of POINTS) {
      const v = rig.bones[BONE_AT[p]].getWorldPosition(new THREE.Vector3());
      if (p === 'head') v.add(new THREE.Vector3(0, 0.12, 0).applyQuaternion(rig.bones.head.getWorldQuaternion(new THREE.Quaternion())));
      this.at.push(v);
      this.was.push(v.clone().addScaledVector(velocity, -H));
    }
    this.rest = STICKS.map(([a, b]) => this.at[index[a]]!.distanceTo(this.at[index[b]]!));
    // Um pouco de desequilíbrio, para dois corpos nunca caírem iguais.
    for (const p of ['knL', 'knR', 'wrL', 'wrR'] as const) this.push(p, [(Math.random() - 0.5) * 1.4, Math.random() * 0.6, (Math.random() - 0.5) * 1.4]);
  }

  get asleep(): boolean {
    return this.calm > 0.7;
  }

  point(p: Joint): THREE.Vector3 {
    return this.at[index[p]]!;
  }

  push(p: Joint, [x, y, z]: readonly [number, number, number]): void {
    const w = this.was[index[p]]!;
    w.x -= x * H;
    w.y -= y * H;
    w.z -= z * H;
    this.calm = 0;
  }

  shove(x: number, y: number, z: number, only: readonly Joint[] = POINTS): void {
    for (const p of only) this.push(p, [x, y, z]);
  }

  /** Empurrão contínuo, em metros por segundo ao quadrado: igual em qualquer taxa de quadros. */
  drive(x: number, y: number, z: number, dt: number): void {
    this.shove(x * dt, y * dt, z * dt);
  }

  step(dt: number): void {
    this.impact = 0;
    if (this.asleep && this.pins.size === 0) return;
    this.left = Math.min(this.left + dt, 0.1);
    while (this.left >= H) {
      this.left -= H;
      this.tick();
    }
  }

  private tick(): void {
    const { at, was } = this;
    this.time += H;
    let fastest = 0;
    if (this.fight > 0) {
      const t = this.time;
      const f = this.fight * 95;
      const kick = (p: Joint, a: number, b: number) => this.push(p, [Math.sin(t * a) * f * H, Math.sin(t * b + a) * f * 0.7 * H, Math.cos(t * (a + 1.7)) * f * H]);
      kick('knL', 13, 9);
      kick('knR', 11.3, 10);
      kick('anL', 17, 12);
      kick('anR', 15, 13);
      kick('elL', 12, 14);
      kick('elR', 14.5, 11);
    }
    at.forEach((p, i) => {
      const w = was[i]!;
      const far = Math.hypot(p.x - w.x, p.y - w.y, p.z - w.z);
      const keep = 0.997 * Math.min(1, (TOP_SPEED * H) / Math.max(far, 1e-9));
      const vx = (p.x - w.x) * keep;
      const vy = (p.y - w.y) * keep;
      const vz = (p.z - w.z) * keep;
      w.copy(p);
      p.set(p.x + vx, p.y + vy - GRAVITY * H * H, p.z + vz);
      fastest = Math.max(fastest, Math.hypot(vx, vy, vz) / H);
    });
    this.calm = fastest < 0.22 ? this.calm + H : 0;
    for (let k = 0; k < 9; k++) {
      this.bend();
      STICKS.forEach(([a, b, firm], i) => this.keep(a, b, this.rest[i]!, firm));
      for (const [a, b, least] of APART) {
        if (at[index[a]]!.distanceToSquared(at[index[b]]!) < least * least) this.keep(a, b, least, 0.6);
      }
      for (const [p, to] of this.pins) at[index[p]]!.copy(to);
      this.collide(k === 8);
    }
  }

  private keep(a: Joint, b: Joint, length: number, firm: number): void {
    const p = this.at[index[a]]!;
    const q = this.at[index[b]]!;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const dz = q.z - p.z;
    const d = Math.hypot(dx, dy, dz) || 1e-5;
    const k = ((d - length) / d) * 0.5 * firm;
    p.set(p.x + dx * k, p.y + dy * k, p.z + dz * k);
    q.set(q.x - dx * k, q.y - dy * k, q.z - dz * k);
  }

  private readonly side = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly ahead = new THREE.Vector3();

  /** Joelho só dobra para a frente e cotovelo só para trás. */
  private bend(): void {
    const { at, side, up, ahead } = this;
    const hinge = (l: Joint, r: Joint, limbs: readonly (readonly [Joint, Joint, Joint])[], sign: number) => {
      side.copy(at[index[l]]!).sub(at[index[r]]!);
      up.copy(at[index.neck]!).sub(at[index.hipL]!).addScaledVector(side, 0.5);
      ahead.crossVectors(side, up).normalize();
      for (const [a, b, c] of limbs) {
        const [p, q, s] = [at[index[a]]!, at[index[b]]!, at[index[c]]!];
        const bent = ((q.x - (p.x + s.x) / 2) * ahead.x + (q.y - (p.y + s.y) / 2) * ahead.y + (q.z - (p.z + s.z) / 2) * ahead.z) * sign;
        const lack = 0.022 - bent;
        if (lack <= 0) continue;
        q.addScaledVector(ahead, lack * 0.3 * sign);
        p.addScaledVector(ahead, -lack * 0.12 * sign);
        s.addScaledVector(ahead, -lack * 0.18 * sign);
      }
    };
    hinge('hipL', 'hipR', [['hipL', 'knL', 'anL'], ['hipR', 'knR', 'anR']], 1);
    hinge('shL', 'shR', [['shL', 'elL', 'wrL'], ['shR', 'elR', 'wrR']], -1);
  }

  private collide(last: boolean): void {
    this.at.forEach((p, i) => {
      const w = this.was[i]!;
      const r = RADIUS[POINTS[i]!];
      let touching = false;
      const low = (this.floorAt ? this.floorAt(p.x, p.z) : this.floor) + r;
      if (p.y < low) {
        if (last) this.impact = Math.max(this.impact, (w.y - p.y) / H);
        p.y = low;
        touching = true;
      }
      for (const b of this.solids) {
        const dx = p.x - b.x;
        const dz = p.z - b.z;
        const outX = b.halfX + r - Math.abs(dx);
        const outZ = b.halfZ + r - Math.abs(dz);
        const outY = b.height + r - p.y;
        if (outX <= 0 || outZ <= 0 || outY <= 0) continue;
        if (outY < outX && outY < outZ) {
          p.y += outY;
          touching = true;
        } else if (outX < outZ) p.x += outX * (dx < 0 ? -1 : 1);
        else p.z += outZ * (dz < 0 ? -1 : 1);
      }
      if (!touching || !last) return;
      // Atrito no chão, sem quicar.
      w.x += (p.x - w.x) * 0.16;
      w.z += (p.z - w.z) * 0.16;
      w.y = p.y - (p.y - w.y) * 0.1;
    });
  }

  private readonly basis = new THREE.Matrix4();
  private frame(l: Joint, r: Joint, up: THREE.Vector3): THREE.Quaternion {
    const x = this.point(l).clone().sub(this.point(r)).normalize();
    const z = new THREE.Vector3().crossVectors(x, up).normalize();
    const y = new THREE.Vector3().crossVectors(z, x);
    return new THREE.Quaternion().setFromRotationMatrix(this.basis.makeBasis(x, y, z));
  }

  /** Passa os pontos para os ossos. */
  apply(): void {
    const { root, rig } = this;
    const { bones } = rig;
    const mid = this.point('hipL').clone().add(this.point('hipR')).multiplyScalar(0.5);
    const spine = this.point('shL').clone().add(this.point('shR')).multiplyScalar(0.5).sub(mid);
    const hipsQ = this.frame('hipL', 'hipR', spine);
    const chestQ = this.frame('shL', 'shR', spine);
    root.position.set(mid.x, 0, mid.z);
    root.quaternion.identity();
    const scale = root.scale.x;
    bones.hips.position.copy(mid).sub(root.position).divideScalar(scale).add(new THREE.Vector3(0, 0.02, 0).applyQuaternion(hipsQ));
    const set = (name: BoneName, world: THREE.Quaternion, parent: THREE.Quaternion) => bones[name].quaternion.copy(parent).invert().multiply(world);
    bones.hips.quaternion.copy(hipsQ);
    const spineQ = hipsQ.clone().slerp(chestQ, 0.5);
    set('spine', spineQ, hipsQ);
    set('chest', chestQ, spineQ);
    const headQ = this.frame('shL', 'shR', this.point('head').clone().sub(this.point('neck')));
    const neckQ = chestQ.clone().slerp(headQ, 0.5);
    set('neck', neckQ, chestQ);
    set('head', headQ, neckQ);
    const chain = (parent: THREE.Quaternion, links: readonly (readonly [BoneName, BoneName, Joint, Joint])[], end: BoneName, relax: number) => {
      let from = parent;
      for (const [name, child, a, b] of links) {
        const dir = this.point(b).clone().sub(this.point(a)).normalize();
        from = pointBone(from, REST[name] ?? NONE, bones[child].position, dir);
        const above = name.startsWith('arm') ? chestQ : name.startsWith('leg') ? hipsQ : this.last;
        set(name, from, above);
        this.last.copy(from);
      }
      bones[end].rotation.set(relax, 0, 0);
    };
    chain(chestQ, [['armL', 'foreL', 'shL', 'elL'], ['foreL', 'handL', 'elL', 'wrL']], 'handL', 0);
    chain(chestQ, [['armR', 'foreR', 'shR', 'elR'], ['foreR', 'handR', 'elR', 'wrR']], 'handR', 0);
    chain(hipsQ, [['legL', 'shinL', 'hipL', 'knL'], ['shinL', 'footL', 'knL', 'anL']], 'footL', 0.45);
    chain(hipsQ, [['legR', 'shinR', 'hipR', 'knR'], ['shinR', 'footR', 'knR', 'anR']], 'footR', 0.45);
  }
  private readonly last = new THREE.Quaternion();
}

const NONE = new THREE.Quaternion();
/** Braço solto ao lado do corpo. */
const REST: Partial<Record<BoneName, THREE.Quaternion>> = {
  armL: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.14)),
  armR: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -0.14)),
};
export const restOf = (name: BoneName): THREE.Quaternion => REST[name] ?? NONE;

/** Giro no mundo que aponta o osso para `dir`, torcendo o mínimo em relação ao de cima. */
export function pointBone(parent: THREE.Quaternion, rest: THREE.Quaternion, child: THREE.Vector3, dir: THREE.Vector3): THREE.Quaternion {
  const from = parent.clone().multiply(rest);
  const axis = child.clone().normalize().applyQuaternion(from);
  return new THREE.Quaternion().setFromUnitVectors(axis, dir).multiply(from);
}
