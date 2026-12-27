import * as THREE from 'three';
import type { Look } from '../game/look';
import { ARM, buildRig, NECK_Y, type BoneName, type Grip, type Rig } from './body';
import { dress, type Dressed } from './dress';
import type { Kit } from './kit';
import type { Quality } from './quality';
import { pointBone, Ragdoll, restOf } from './ragdoll';

export type PersonAction = 'free' | 'kneel' | 'hang' | 'grind' | 'won' | 'aim' | 'lever' | 'kick' | 'climb' | 'haul';

export interface PersonPose {
  speed: number;
  action: PersonAction;
  /** Está preso ao peso. */
  holding: boolean;
  /** 0 a 1: perigo por perto, deixa a pessoa encolhida e olhando para trás. */
  fear: number;
  lunging: boolean;
  tired: boolean;
  stunned: boolean;
  /** Ferido: manca, torto, com a mão no ferimento. */
  hurt?: boolean;
  /** 0 em pé, 1 todo abaixado. */
  low?: number;
  /** Mergulho: de 0 a 1 no ar, de 1 a 2 no chão até se levantar. */
  dive?: number;
  /** 0 a 1: o quanto a alavanca está puxada, ou o andamento do chute e da subida. No puxão da fornalha, segundos. */
  pull?: number;
}

/** Um pouco maiores que a colisão, para lerem bem de longe. */
export const PERSON_SCALE = 1.14;

type Turn = [number, number, number];
type Frames = readonly (readonly [number, number])[];

/**
 * Puxão pelo pescoço para dentro da fornalha, em segundos: o tranco, a resistência com as mãos na
 * beirada, dois trancos que vencem a força, a dobra por cima da borda e a descida de cabeça.
 */
export const HAUL = {
  yanks: [0.3, 0.8, 1.16],
  /** Quando cada mão perde a borda. */
  slip: { R: 1.24, L: 1.42 },
  over: 1.5,
  /** Distância do quadril até o meio da esteira e altura dele, em metros. */
  x: [[0, -1.05], [0.26, -1.08], [0.38, -0.98], [0.62, -1.16], [0.78, -1.15], [0.88, -1.02], [1.02, -1.08], [1.14, -1.07], [1.26, -0.92], [1.42, -0.78], [1.62, -0.6], [1.86, -0.42], [2.08, -0.2], [2.5, -0.08]] as Frames,
  y: [[0, 1.05], [0.26, 1.03], [0.38, 1.0], [0.62, 0.91], [0.78, 0.9], [0.88, 0.94], [1.02, 0.9], [1.14, 0.91], [1.26, 1.0], [1.42, 1.2], [1.62, 1.29], [1.86, 1.22], [2.04, 0.92], [2.26, 0.15], [2.5, -1.05], [2.7, -1.9]] as Frames,
  lie: [[0, 0.05], [0.26, -0.04], [0.38, 0.42], [0.62, 0.02], [0.78, 0.02], [0.88, 0.45], [1.02, 0.18], [1.14, 0.2], [1.26, 0.75], [1.42, 1.3], [1.62, 1.72], [1.86, 2.3], [2.08, 2.78], [2.5, 3.0]] as Frames,
};
export const haulAt = (t: number, frames: Frames) => key(t, frames);

/** Valor de uma curva de quadros-chave, com passagem macia. */
function key(at: number, frames: Frames): number {
  let before = frames[0]!;
  for (const frame of frames) {
    if (at <= frame[0]) {
      const k = (at - before[0]) / (frame[0] - before[0] || 1);
      const s = Math.max(0, Math.min(1, k));
      return before[1] + (frame[1] - before[1]) * s * s * (3 - 2 * s);
    }
    before = frame;
  }
  return before[1];
}

export class Person {
  readonly root = new THREE.Group();
  /** Corpo solto na física, ou nulo enquanto a pessoa se controla. */
  doll: Ragdoll | null = null;
  private readonly rig: Rig;
  private readonly clothes: Dressed;
  private readonly hipsY: number;
  private phase = Math.random() * 6;
  private time = Math.random() * 10;
  private lungeT = 1;
  /** Tranco que inclina o corpo e volta como mola. */
  private readonly tilt = { x: 0, z: 0, vx: 0, vz: 0 };

  constructor(kit: Kit, look: Look, badge: { color: THREE.ColorRepresentation; number: number }, quality: Quality = 'high') {
    this.rig = buildRig();
    this.hipsY = this.rig.root.position.y;
    this.root.add(this.rig.root);
    this.clothes = dress(this.root, this.rig, kit, look, badge, quality);
    this.root.scale.setScalar(PERSON_SCALE);
  }

  playLunge(): void {
    this.lungeT = 0;
  }

  /** Continua do ponto em que outra pessoa estava: trocar de roupa não recomeça a pose. */
  continueFrom(other: Person): void {
    this.time = other.time;
    this.phase = other.phase;
    this.root.position.copy(other.root.position);
    this.root.quaternion.copy(other.root.quaternion);
    for (const name of Object.keys(this.rig.bones) as BoneName[]) this.rig.bones[name].rotation.copy(other.rig.bones[name].rotation);
    this.rig.root.position.copy(other.rig.root.position);
  }

  /** Entra direto na pose, sem passar pelos braços abertos em que o corpo é modelado. */
  settle(pose: PersonPose): void {
    this.update(2, pose);
    this.tilt.x = this.tilt.z = this.tilt.vx = this.tilt.vz = 0;
  }
  /** Empurrão em uma direção do mundo; sem direção, para trás. */
  playHit(x?: number, z?: number, power = 1): void {
    const yaw = this.root.rotation.y;
    const [dx, dz] = x === undefined || z === undefined ? [-Math.sin(yaw), -Math.cos(yaw)] : [x, z];
    // Para o lado do corpo.
    this.tilt.vz += (dx * Math.sin(yaw) + dz * Math.cos(yaw)) * 6.5 * power;
    this.tilt.vx += (dx * Math.cos(yaw) - dz * Math.sin(yaw)) * 6.5 * power;
  }

  /** Deixa prontas as poses de mão que a cena vai usar, para não travar na hora. */
  prepare(...grips: readonly (readonly [Grip, Grip])[]): void {
    const [left, right] = this.grips.split(':') as [Grip, Grip];
    for (const [l, r] of grips) this.clothes.grip(l, r);
    this.clothes.grip(left, right);
  }

  /** Pose dos dedos. Só troca a malha quando muda. */
  hold(left: Grip, right: Grip): void {
    const now = `${left}:${right}`;
    if (now === this.grips) return;
    this.grips = now;
    this.clothes.grip(left, right);
  }
  private grips = 'rest:rest';

  /** Queima as roupas, de 0 a 1. */
  char(k: number): void {
    this.clothes.char(k);
  }

  /** Perde o controle do corpo e cai, com a velocidade que tinha. */
  fall(x = 0, y = 0, z = 0): Ragdoll {
    this.doll ??= new Ragdoll(this.root, this.rig, new THREE.Vector3(x, y, z));
    return this.doll;
  }

  /** Volta a ficar em pé, para uma vez nova. */
  stand(): void {
    this.doll = null;
    this.lungeT = 1;
    this.root.rotation.set(0, 0, 0);
    this.rig.root.position.set(0, this.hipsY, 0);
    for (const bone of Object.values(this.rig.bones)) bone.rotation.set(0, 0, 0);
    this.hold('rest', 'rest');
    this.rig.bones.head.scale.setScalar(1);
    this.char(0);
  }

  /** A coleira explodiu. */
  loseHead(): void {
    this.rig.bones.head.scale.setScalar(0.001);
  }

  keepHead(): void {
    this.rig.bones.head.scale.setScalar(1);
  }

  /** Ponto do pescoço no mundo, onde a corrente prende. */
  neck(out: THREE.Vector3): THREE.Vector3 {
    this.rig.bones.neck.updateWorldMatrix(true, false);
    return out.set(0, 0.01, 0).applyMatrix4(this.rig.bones.neck.matrixWorld);
  }
  attachCollar(collar: THREE.Object3D): void {
    this.rig.bones.neck.add(collar);
  }
  /** Coloca o pescoço em um ponto, com o corpo pendurado dele. */
  hangFrom(at: THREE.Vector3, swing: THREE.Quaternion, yaw: number): void {
    this.root.quaternion.copy(swing).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    this.root.position.copy(at).sub(new THREE.Vector3(0, NECK_Y * PERSON_SCALE, 0).applyQuaternion(swing));
  }

  /**
   * Agarra algo: `at` é o meio do que fica na palma, `thumb` a direção do lado do polegar (o eixo de um cabo)
   * e `fingers` para onde os dedos apontam. Escolha antes a pose dos dedos com `hold`.
   */
  grasp(side: 'L' | 'R', at: THREE.Vector3, thumb: THREE.Vector3, fingers: THREE.Vector3, weight = 1): void {
    const z = thumb.clone().normalize();
    const y = fingers.clone().addScaledVector(z, -fingers.dot(z)).normalize().negate();
    const turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
    const grip = this.grips.split(':')[side === 'L' ? 0 : 1] as Grip;
    const [deep, down] = grip === 'flat' ? [0.02, 0.062] : grip === 'cradle' ? [0.036, 0.078] : [0.029, 0.09];
    const palm = new THREE.Vector3(side === 'L' ? -deep : deep, -down, 0).multiplyScalar(PERSON_SCALE).applyQuaternion(turn);
    this.reach(side, at.clone().sub(palm), weight, turn);
  }

  /** Leva a mão até um ponto do mundo; com `turn`, o ponto é o pulso e a mão fica nesse giro. Chame depois de `update`. */
  reach(side: 'L' | 'R', to: THREE.Vector3, weight = 1, turn?: THREE.Quaternion): void {
    if (this.doll || weight <= 0) return;
    const { bones } = this.rig;
    const [arm, fore, hand] = [bones[`arm${side}`], bones[`fore${side}`], bones[`hand${side}`]];
    this.root.updateMatrixWorld(true);
    const from = arm.getWorldPosition(new THREE.Vector3());
    const upper = ARM.upper * PERSON_SCALE;
    const lower = (ARM.fore + (turn ? 0 : ARM.grip)) * PERSON_SCALE;
    const line = to.clone().sub(from);
    const d = THREE.MathUtils.clamp(line.length(), 0.12, upper + lower - 0.004);
    line.normalize();
    const along = (d * d + upper * upper - lower * lower) / (2 * d);
    const out = Math.sqrt(Math.max(0, upper * upper - along * along));
    // Cotovelo para baixo, para fora e para trás.
    const pole = new THREE.Vector3(side === 'L' ? 0.55 : -0.55, -1, -0.35).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()));
    pole.addScaledVector(line, -pole.dot(line)).normalize();
    const elbow = from.clone().addScaledVector(line, along).addScaledVector(pole, out);
    const chest = arm.parent!.getWorldQuaternion(new THREE.Quaternion());
    const armQ = pointBone(chest, restOf(`arm${side}`), fore.position, elbow.clone().sub(from).normalize());
    const foreQ = pointBone(armQ, restOf(`fore${side}`), hand.position, from.clone().addScaledVector(line, d).sub(elbow).normalize());
    arm.quaternion.slerp(chest.invert().multiply(armQ), weight);
    const wrist = new THREE.Quaternion();
    if (turn) {
      // O antebraço gira junto com a mão, para o pulso não torcer sozinho.
      wrist.copy(foreQ).invert().multiply(turn);
      const roll = 2 * Math.atan2(wrist.y, wrist.w);
      foreQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(Math.sin(roll), Math.cos(roll)) * 0.6));
      wrist.copy(foreQ).invert().multiply(turn);
    }
    fore.quaternion.slerp(armQ.clone().invert().multiply(foreQ), weight);
    hand.quaternion.slerp(wrist, weight);
  }

  update(dt: number, pose: PersonPose): void {
    this.time += dt;
    if (this.doll) {
      this.doll.step(dt);
      this.doll.apply();
      return;
    }
    this.lungeT = Math.min(1, this.lungeT + dt / 0.42);
    const t = this.time;
    const run = Math.min(1, pose.speed / 4.6);
    this.phase += dt * (1.2 + pose.speed * 2.25);
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const fear = pose.fear;

    // Corrida: coxa vai e volta, o joelho dobra quando a perna vem para a frente.
    const swing = 0.92 * run;
    const crouch = 0.12 + 0.16 * fear * (1 - run);
    let legL: Turn = [-s * swing - 0.16 * run - crouch, 0, 0.05];
    let legR: Turn = [s * swing - 0.16 * run - crouch, 0, -0.05];
    let shinL: Turn = [0.1 + crouch * 1.7 + run * (0.25 + 1.35 * Math.max(0, c)), 0, 0];
    let shinR: Turn = [0.1 + crouch * 1.7 + run * (0.25 + 1.35 * Math.max(0, -c)), 0, 0];
    let footL: Turn = [0.05 - crouch * 0.7 + run * 0.35 * s, 0.12, 0];
    let footR: Turn = [0.05 - crouch * 0.7 - run * 0.35 * s, -0.12, 0];
    let armL: Turn = [s * 0.95 * run - 0.12 - 0.45 * fear * (1 - run), 0, 0.14 + 0.06 * run];
    let armR: Turn = [-s * 0.95 * run - 0.12 - 0.45 * fear * (1 - run), 0, -0.14 - 0.06 * run];
    let foreL: Turn = [-0.32 - 1.15 * run - 0.75 * fear * (1 - run), 0, 0];
    let foreR: Turn = [-0.32 - 1.15 * run - 0.75 * fear * (1 - run), 0, 0];
    const breath = Math.sin(t * (2.2 + fear * 2.4)) * (1 - run);
    let spine: Turn = [0.05 + 0.13 * run + 0.08 * fear, -s * 0.1 * run, 0];
    let chest: Turn = [0.04 + 0.1 * run + breath * 0.018, s * 0.3 * run, 0];
    let neck: Turn = [0.02 - 0.1 * run, -s * 0.12 * run, 0];
    let head: Turn = [-0.12 * run, Math.sin(t * 0.9) * 0.4 * (1 - run) * (0.4 + fear), 0];
    let drop = -0.035 * crouch * 6 - 0.03 * run + Math.abs(c) * 0.055 * run;
    let lean = 0;
    /** Corpo inteiro deitado para a frente (positivo) ou para trás. */
    let lie = 0;

    const low = (pose.low ?? 0) * (1 - run);
    if (low > 0.02) {
      const mix = (from: Turn, to: Turn): Turn => [0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * low) as Turn;
      legL = mix(legL, [-1.95, 0, 0.16]);
      legR = mix(legR, [-0.7, 0, -0.1]);
      shinL = mix(shinL, [2.15, 0, 0]);
      shinR = mix(shinR, [2.2, 0, 0]);
      footL = mix(footL, [-0.2, 0, 0]);
      footR = mix(footR, [0.75, 0, 0]);
      armL = mix(armL, [-1.0, 0, 0.35]);
      armR = mix(armR, [-1.0, 0, -0.35]);
      foreL = mix(foreL, [-2.1, 0, -0.3]);
      foreR = mix(foreR, [-2.1, 0, 0.3]);
      spine = mix(spine, [0.5, 0, 0]);
      chest = mix(chest, [0.36 + breath * 0.03, 0, 0]);
      neck = mix(neck, [0.05, 0, 0]);
      head = mix(head, [-0.35, Math.sin(t * 1.4) * 0.5, 0]);
      drop -= 0.44 * low;
    }

    if (pose.holding && pose.action === 'free') {
      // Uma mão puxa a coleira, o corpo vai torto pelo peso.
      armR = [-0.95, 0.25, -0.42];
      foreR = [-2.15 + Math.sin(t * 9) * 0.06, 0, 0.35];
      chest = [chest[0] + 0.14, chest[1] * 0.6 - 0.12, 0.06];
      neck = [0.12, 0, 0.08];
      lean = -0.05;
    }
    if (pose.hurt) {
      // A perna direita não dobra nem vai à frente, e o corpo cai para cima dela a cada passo.
      const dip = Math.max(0, -s) * run;
      const up = 1 - low;
      legR = [legR[0] * (1 - 0.6 * run), 0, -0.09];
      shinR = [shinR[0] * (1 - 0.7 * run) + 0.12 * run, 0, 0];
      armR = [-0.28 - 0.75 * low, 0.3 * up, -0.06 * up];
      foreR = [-1.05 - 0.9 * low, 0, 0.75];
      spine = [spine[0] + 0.24 * up, spine[1] * 0.5, spine[2]];
      chest = [chest[0] + 0.12 * up, chest[1] * 0.5, -0.12 * up];
      head = [head[0] - 0.2 * up, head[1] * 0.5, 0.1 * up];
      lean = (-0.08 - 0.12 * dip) * up;
      drop -= 0.03 * up + 0.07 * dip;
    }
    if (pose.tired) {
      spine = [0.42, 0, 0];
      chest = [0.22, 0, 0];
      drop -= 0.06;
    }
    if (this.lungeT < 1 || pose.lunging) {
      const k = Math.sin(Math.min(1, this.lungeT) * Math.PI);
      armL = [-1.55 * k - 0.2, 0, 0.1];
      armR = [-1.55 * k - 0.2, 0, -0.1];
      foreL = foreR = [-0.35, 0, 0];
      spine = [0.34 * k + 0.1, 0, 0];
      chest = [0.24 * k, 0, 0];
      head = [-0.5 * k, 0, 0];
      legL = [-1.0 * k, 0, 0.05];
      shinL = [0.9 * k, 0, 0];
      legR = [0.65 * k, 0, -0.05];
      shinR = [0.35 * k, 0, 0];
      drop = -0.13 * k;
    }
    if (pose.stunned) {
      const w = Math.sin(t * 15);
      if (pose.holding) {
        armL = [-1.0, -0.2, 0.42];
        armR = [-1.0, 0.2, -0.42];
        foreL = [-2.2, 0, -0.35];
        foreR = [-2.2, 0, 0.35];
        spine = [0.35, w * 0.08, 0];
        neck = [0.3, 0, w * 0.1];
        drop = -0.1;
      } else {
        armL = [-1.1 + w * 0.3, 0, 0.9];
        armR = [-1.1 - w * 0.3, 0, -0.9];
        foreL = foreR = [-0.5, 0, 0];
        spine = [-0.3, 0, w * 0.08];
        head = [0.3, 0, 0];
      }
    }

    if (pose.action === 'kneel') {
      const w = Math.sin(t * 26) * 0.05;
      legL = [-0.35, 0, 0.12];
      legR = [-0.35, 0, -0.12];
      shinL = shinR = [1.95, 0, 0];
      footL = footR = [0.7, 0, 0];
      armL = [-0.9, -0.2, 0.5];
      armR = [-0.9, 0.2, -0.5];
      foreL = [-2.25 + w, 0, -0.4];
      foreR = [-2.25 - w, 0, 0.4];
      spine = [-0.12, w, 0];
      chest = [-0.1, 0, 0];
      head = [-0.55, w * 2, 0];
      drop = -0.46;
    } else if (pose.action === 'lever') {
      // Base aberta, o peso do corpo vai junto com a alavanca.
      const pull = pose.pull ?? 0;
      const sway = Math.sin(t * 1.7) * (1 - pull);
      legL = [-0.55 - 0.2 * pull, 0.1, 0.16];
      legR = [0.12 - 0.1 * pull, 0, -0.2];
      shinL = [0.62 + 0.5 * pull, 0, 0];
      shinR = [0.42 + 0.42 * pull, 0, 0];
      footL = [-0.06 - 0.28 * pull, 0.1, 0];
      footR = [0.1 - 0.1 * pull, -0.3, 0];
      armL = [-0.5 + 0.35 * pull, 0, 0.42 + 0.5 * pull];
      foreL = [-1.35 + 0.5 * pull, 0, 0];
      armR = [-1.0, 0, -0.2];
      foreR = [-0.7, 0, 0];
      spine = [0.16 + 0.3 * pull + breath * 0.02, -0.12 * pull, 0.02 * sway];
      chest = [0.12 + 0.24 * pull + breath * 0.03, 0.18 - 0.4 * pull, 0];
      neck = [0.06 - 0.12 * pull, 0, 0];
      head = [0.12 - 0.2 * pull, 0.06 * sway + 0.18 * fear * Math.sin(t * 2.3), 0];
      drop = -0.075 - 0.1 * pull;
    } else if (pose.action === 'kick') {
      const u = pose.pull ?? 0;
      // Recolhe o joelho e estica a perna de uma vez.
      const lift = key(u, [[0, 0], [0.6, 1], [1, 1]]);
      const kick = key(u, [[0.68, 0], [1, 1]]);
      legR = [-1.75 * lift + 0.3 * kick, 0, -0.06];
      shinR = [1.9 * lift - 1.75 * kick, 0, 0];
      footR = [-0.35 * kick, 0, 0];
      legL = [0.06, 0, 0.08];
      shinL = [0.22, 0, 0];
      armL = [-0.7 * lift, 0, 0.55];
      armR = [0.5 * lift, 0, -0.5];
      foreL = foreR = [-0.9, 0, 0];
      spine = [0.18 * (1 - kick) - 0.22 * kick, 0, 0];
      chest = [0.1 - 0.14 * kick, -0.2 * kick, 0];
      drop = -0.05;
    } else if (pose.action === 'climb') {
      const u = pose.pull ?? 0;
      const step = Math.sin(u * 11);
      legL = [-0.75 - 0.7 * step, 0, 0.1];
      legR = [-0.75 + 0.7 * step, 0, -0.1];
      shinL = [1.2 + 0.5 * step, 0, 0];
      shinR = [1.2 - 0.5 * step, 0, 0];
      armL = [-1.7, 0, 0.3];
      armR = [-1.7, 0, -0.3];
      foreL = foreR = [-0.9, 0, 0];
      spine = [0.35, 0.12 * step, 0];
      chest = [0.2, 0.12 * step, 0];
      head = [-0.35, 0, 0];
    } else if (pose.action === 'hang' || pose.action === 'grind') {
      const wild = pose.action === 'grind' ? 26 : 15;
      const w = Math.sin(t * wild);
      const v = Math.sin(t * wild * 0.83 + 1.3);
      const up = pose.action === 'grind';
      armL = up ? [-2.5 + v * 0.5, 0, 0.45 + w * 0.3] : [-1.15, -0.2, 0.5 + v * 0.1];
      armR = up ? [-2.5 - w * 0.5, 0, -0.45 + v * 0.3] : [-1.15, 0.2, -0.5 + w * 0.1];
      foreL = [up ? -0.4 + w * 0.4 : -2.25, 0, up ? 0 : -0.4];
      foreR = [up ? -0.4 - v * 0.4 : -2.25, 0, up ? 0 : 0.4];
      legL = [-0.35 + w * 0.85, 0, 0.12];
      legR = [-0.35 - w * 0.85, 0, -0.12];
      shinL = [0.8 + v * 0.7, 0, 0];
      shinR = [0.8 - v * 0.7, 0, 0];
      footL = footR = [0.6, 0, 0];
      spine = [0.08 * v, 0.1 * w, 0.06 * w];
      chest = [0.05, 0, 0];
      neck = [-0.1, 0, 0.12 * v];
      head = [-0.4, 0.2 * w, 0.2 * v];
      drop = 0;
    } else if (pose.action === 'won') {
      // Sobreviver não é festa: dobra o corpo, mãos nos joelhos, e respira.
      const heave = Math.sin(t * 3.4);
      legL = [-0.55, 0, 0.16];
      legR = [-0.55, 0, -0.16];
      shinL = shinR = [0.72, 0, 0];
      footL = footR = [-0.17, 0, 0];
      armL = [-0.85, 0, 0.24];
      armR = [-0.85, 0, -0.24];
      foreL = foreR = [-0.42, 0, 0];
      spine = [0.5 + heave * 0.035, 0, 0];
      chest = [0.3 + heave * 0.05, 0, 0];
      neck = [-0.3, 0, 0];
      head = [-0.42 + heave * 0.05, Math.sin(t * 0.6) * 0.25, 0];
      drop = -0.1;
    } else if (pose.action === 'haul') {
      const u = pose.pull ?? 0;
      const at = (...frames: (readonly [number, number])[]) => key(u, frames);
      const kick = at([1.2, 0], [1.45, 1], [2.1, 0.8], [2.5, 0.25]);
      const w = Math.sin(u * 21);
      const v = Math.sin(u * 21 + 1.9);
      // Pés plantados contra a carcaça enquanto resiste; no ar, as pernas batem.
      const plant = 1 - kick;
      legL = [plant * at([0, -0.15], [0.38, -0.5], [0.62, -0.85], [0.88, -0.75], [1.14, -0.88]) + kick * (0.05 + w * 0.6), 0, 0.1 + 0.08 * kick];
      legR = [plant * at([0, -0.1], [0.38, 0.1], [0.62, -0.2], [0.88, 0.22], [1.14, -0.05]) + kick * (0.05 - w * 0.6), 0, -0.12 - 0.08 * kick];
      shinL = [plant * at([0, 0.25], [0.62, 0.62], [1.14, 0.6]) + kick * (0.8 + v * 0.55), 0, 0];
      shinR = [plant * at([0, 0.25], [0.38, 0.3], [0.62, 0.95], [0.88, 0.55], [1.14, 0.9]) + kick * (0.8 - v * 0.55), 0, 0];
      footL = [plant * -0.1 + kick * 0.55, 0.1, 0];
      footR = [plant * at([0, 0], [0.62, -0.35], [1.14, -0.4]) + kick * 0.55, -0.15, 0];
      // Mãos na coleira no primeiro susto; soltas, vão atrás do pescoço.
      const thrown = at([1.2, 0], [1.6, 1]);
      armL = [-1.0 - 1.45 * thrown + w * 0.22 * thrown, 0, 0.42 - 0.1 * thrown];
      armR = [-1.0 - 1.55 * thrown - v * 0.22 * thrown, 0, -0.42 + 0.1 * thrown];
      foreL = [-2.1 + 1.6 * thrown, 0, -0.35 * (1 - thrown)];
      foreR = [-2.1 + 1.6 * thrown, 0, 0.35 * (1 - thrown)];
      const bend = at([0, 0.1], [0.26, 0.02], [0.38, 0.42], [0.62, 0.02], [0.78, 0], [0.88, 0.36], [1.02, 0.12], [1.14, 0.12], [1.26, 0.38], [1.62, 0.3], [1.9, 0.12], [2.3, 0]);
      spine = [bend, 0.12 * Math.sin(u * 9) * plant, 0.05 * v * kick];
      chest = [bend * 0.8, 0.1 * w * kick, 0];
      // A coleira puxa o pescoço antes de tudo; entre os trancos a cabeça volta.
      const drag = at([0, 0.05], [0.24, -0.15], [0.36, 0.62], [0.6, 0.3], [0.78, 0.22], [0.86, 0.66], [1.02, 0.34], [1.14, 0.3], [1.24, 0.66], [1.6, 0.3], [2.2, 0.15]);
      neck = [drag, 0, 0.08 * Math.sin(u * 17)];
      head = [drag * 0.5 - at([0.4, 0], [0.7, 0.55], [1.2, 0.2], [1.6, 0.35], [2.2, 0.2]), 0.16 * Math.sin(u * 13), 0];
      drop = key(u, HAUL.y) / PERSON_SCALE - this.hipsY;
      lie = key(u, HAUL.lie);
    } else if (pose.action === 'aim') {
      const settle = breath * 0.014;
      legL = [-0.42, 0.12, 0.13];
      legR = [0.26, -0.1, -0.15];
      shinL = [0.42, 0, 0];
      shinR = [0.3, 0, 0];
      footL = [0, 0.1, 0];
      footR = [-0.2, -0.4, 0];
      armL = [-1.42, 0, -0.18];
      armR = [-1.0, 0, -0.35];
      foreL = [-0.35, 0, 0];
      foreR = [-1.5, 0, 0.55];
      spine = [0.14, 0.12, 0];
      chest = [0.12 + settle, 0.16, 0];
      neck = [0.1, -0.1, -0.06];
      // Bochecha na coronha.
      head = [0.12, -0.14, -0.2];
      drop = -0.06;
    }

    let quick = pose.action === 'free' ? 18 : pose.action === 'haul' ? 48 : 24;
    if (pose.dive !== undefined) {
      quick = 46;
      const u = pose.dive;
      const at = (...frames: (readonly [number, number])[]) => key(u, frames);
      // Impulso, voo esticado, peito no chão, escorrega, empurra o chão e agacha.
      lie = at([0, 0.35], [0.3, 1.0], [0.65, 1.42], [1, 1.66], [1.4, 1.56], [1.68, 1.1], [2, 0.12]);
      drop = at([0, 0.72], [0.28, 0.92], [0.6, 0.78], [0.88, 0.4], [1, 0.19], [1.42, 0.17], [1.7, 0.36], [2, 0.5]) - this.hipsY;
      const front = at([0, -0.6], [0.22, -2.5], [0.7, -2.95], [1, -2.5], [1.4, -2.1], [1.7, -1.35], [2, -1]);
      const elbow = at([0, -1.5], [0.25, -0.5], [0.7, -0.15], [1, -1.2], [1.35, -1.75], [1.62, -0.5], [2, -2]);
      armL = [front, 0, 0.16 + at([0, 0], [1, 0.3], [1.5, 0.35], [2, 0.2])];
      armR = [front + 0.12, 0, -0.16 - at([0, 0], [1, 0.3], [1.5, 0.35], [2, 0.2])];
      foreL = foreR = [elbow, 0, 0];
      // Uma perna empurra, a outra sobe; no pouso as duas quicam.
      legL = [at([0, 0.55], [0.4, 0.3], [0.8, 0.1], [1.05, 0.34], [1.4, 0.02], [1.7, -1.4], [2, -1.95]), 0, 0.12];
      legR = [at([0, -1.1], [0.4, -0.15], [0.8, 0.12], [1.05, 0.28], [1.4, 0.02], [1.7, -0.5], [2, -0.7]), 0, -0.12];
      shinL = [at([0, 0.1], [0.4, 0.3], [0.8, 0.65], [1.08, 1.0], [1.4, 0.14], [1.7, 1.8], [2, 2.15]), 0, 0];
      shinR = [at([0, 1.2], [0.4, 0.75], [0.8, 0.4], [1.08, 0.8], [1.4, 0.18], [1.7, 1.7], [2, 2.2]), 0, 0];
      footL = footR = [at([0, 0.5], [0.4, 0.85], [1.4, 0.8], [1.8, 0.1], [2, 0.2]), 0, 0];
      const arch = at([0, 0.3], [0.5, -0.1], [0.95, -0.26], [1.1, -0.06], [1.45, -0.2], [2, 0.5]);
      spine = [arch, 0, 0];
      chest = [arch * 0.8, 0, 0];
      neck = [at([0, 0], [0.6, -0.35], [1.02, 0.05], [1.2, -0.3], [2, 0]), 0, 0];
      head = [at([0, -0.1], [0.6, -0.5], [1.02, 0.1], [1.2, -0.5], [2, -0.35]), 0, 0];
    }

    const { tilt } = this;
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      tilt.vx += (-tilt.x * 90 - tilt.vx * 10) * h;
      tilt.vz += (-tilt.z * 90 - tilt.vz * 10) * h;
      tilt.x += tilt.vx * h;
      tilt.z += tilt.vz * h;
    }
    const k = 1 - Math.exp(-dt * quick);
    const { bones } = this.rig;
    const turn = (name: BoneName, [x, y, z]: Turn) => {
      const r = bones[name].rotation;
      r.x += (x - r.x) * k;
      r.y += (y - r.y) * k;
      r.z += (z - r.z) * k;
    };
    turn('legL', legL);
    turn('legR', legR);
    turn('shinL', shinL);
    turn('shinR', shinR);
    turn('footL', footL);
    turn('footR', footR);
    turn('armL', [armL[0] - tilt.vz * 0.05, armL[1], armL[2] + Math.abs(tilt.x + tilt.z) * 1.4]);
    turn('armR', [armR[0] - tilt.vz * 0.05, armR[1], armR[2] - Math.abs(tilt.x + tilt.z) * 1.4]);
    turn('foreL', foreL);
    turn('foreR', foreR);
    turn('handL', [0, 0, 0]);
    turn('handR', [0, 0, 0]);
    turn('spine', [spine[0] + tilt.z * 0.5, spine[1], spine[2] + lean - tilt.x * 0.5]);
    turn('chest', [chest[0] + tilt.z * 0.4, chest[1], chest[2] - tilt.x * 0.4]);
    turn('neck', neck);
    // A cabeça chega atrasada no tranco.
    turn('head', [head[0] - tilt.z * 0.9, head[1], head[2] + tilt.x * 0.9]);
    const hips = this.rig.root;
    hips.position.y += (this.hipsY + drop - hips.position.y) * k;
    hips.rotation.x += (lie + tilt.z * 0.35 - hips.rotation.x) * k;
    hips.rotation.z += (-tilt.x * 0.35 - hips.rotation.z) * k;
    // Quadril gira um pouco com a passada.
    hips.rotation.y += (run * s * 0.12 - hips.rotation.y) * k;
  }

  dispose(): void {
    this.clothes.dispose();
    this.rig.skeleton.dispose();
    this.root.removeFromParent();
  }
}
