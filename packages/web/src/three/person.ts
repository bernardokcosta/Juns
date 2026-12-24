import * as THREE from 'three';
import { bodyParts, buildRig, NECK_Y, type BoneName, type Rig } from './body';
import { box, merge, type Kit } from './kit';
import { backNumber } from './textures';

export type PersonAction = 'free' | 'kneel' | 'hang' | 'grind' | 'won' | 'dive' | 'aim' | 'dead';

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
  /** 0 em pé, 1 todo abaixado. */
  low?: number;
}

/** Um pouco maiores que a colisão, para lerem bem de longe. */
export const PERSON_SCALE = 1.14;
const HEADS = 6;

type Turn = [number, number, number];

export class Person {
  readonly root = new THREE.Group();
  /** Tudo que balança junto quando a pessoa está pendurada. */
  private readonly rig: Rig;
  private readonly suit: THREE.MeshStandardMaterial;
  private readonly numberMaterial: THREE.MeshStandardMaterial;
  private readonly hipsY: number;
  private phase = Math.random() * 6;
  private time = Math.random() * 10;
  private hitT = 1;
  private lungeT = 1;
  /** Cada corpo cai de um jeito. */
  private readonly limp = Array.from({ length: 6 }, () => Math.random() - 0.5);

  constructor(kit: Kit, color: THREE.ColorRepresentation, seat: number, coarse = false) {
    const parts = bodyParts(coarse);
    this.rig = buildRig();
    this.hipsY = this.rig.root.position.y;
    const cloth = new THREE.Color(color).lerp(new THREE.Color(0x4b463c), 0.34);
    this.suit = new THREE.MeshStandardMaterial({
      color: cloth,
      vertexColors: true,
      roughness: 0.94,
      bumpMap: kit.weave,
      bumpScale: 0.9,
    });
    this.numberMaterial = new THREE.MeshStandardMaterial({
      map: backNumber(seat + 1),
      transparent: true,
      roughness: 0.95,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.root.add(this.rig.root);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, shadow = true) => {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.bind(this.rig.skeleton, new THREE.Matrix4());
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      // A caixa da malha parada não acompanha os braços abertos nem a queda.
      mesh.frustumCulled = false;
      this.root.add(mesh);
    };
    add(parts.coverall, this.suit);
    add(parts.boots, kit.leather);
    add(parts.hands, seat % 2 ? kit.leather : kit.skinOf(seat), false);
    add(parts.skin, kit.skinOf(seat), false);
    add(parts.number, this.numberMaterial, false);
    const head = buildHeadgear(kit, seat % HEADS);
    head.position.y = 1.7 - 1.59;
    this.rig.bones.head.add(head);
    this.root.scale.setScalar(PERSON_SCALE);
  }

  playLunge(): void {
    this.lungeT = 0;
  }
  playHit(): void {
    this.hitT = 0;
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

  update(dt: number, pose: PersonPose): void {
    this.time += dt;
    this.hitT = Math.min(1, this.hitT + dt / 0.4);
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
    } else if (pose.action === 'dive') {
      const kick = Math.sin(t * 13) * 0.15;
      armL = [-2.7, 0, 0.18];
      armR = [-2.6, 0, -0.18];
      foreL = foreR = [-0.35, 0, 0];
      legL = [0.12 + kick, 0, 0.12];
      legR = [0.12 - kick, 0, -0.12];
      shinL = [0.4 - kick, 0, 0];
      shinR = [0.4 + kick, 0, 0];
      footL = footR = [0.9, 0, 0];
      spine = [-0.12, 0, 0];
      chest = [-0.1, 0, 0];
      head = [-0.75, 0, 0];
      drop = 0.24 - this.hipsY;
      lie = 1.42;
    } else if (pose.action === 'aim') {
      legL = [-0.5, 0, 0.12];
      legR = [0.25, 0, -0.12];
      shinL = shinR = [0.35, 0, 0];
      armL = [-1.42, 0, -0.18];
      armR = [-1.0, 0, -0.35];
      foreL = [-0.35, 0, 0];
      foreR = [-1.5, 0, 0.55];
      spine = [0.16, 0, 0];
      chest = [0.1 + breath * 0.02, -0.18, 0];
      head = [0.05, 0.1, -0.16];
      drop = -0.05;
    } else if (pose.action === 'dead') {
      const [a = 0, b = 0, d = 0, e = 0, f = 0, g = 0] = this.limp;
      armL = [a * 1.6, 0, 0.9 + b];
      armR = [b * 1.6, 0, -0.9 + a];
      foreL = [-0.5 + d, 0, 0];
      foreR = [-0.5 - e, 0, 0];
      legL = [-0.2 + d * 0.5, 0, 0.25];
      legR = [-0.35 + e, 0, -0.2];
      shinL = [0.5 + f * 0.8, 0, 0];
      shinR = [0.7 + g, 0, 0];
      footL = footR = [0.5, 0, 0];
      spine = [-0.05, a * 0.4, b * 0.3];
      chest = [0, b * 0.4, 0];
      neck = [0.1, 0, 0];
      head = [0.15, d * 1.6, e];
      drop = 0.17 - this.hipsY;
      lie = -1.5;
    }

    const flinch = Math.sin(this.hitT * Math.PI) * 0.35;
    const quick = pose.action === 'free' ? 18 : 24;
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
    turn('armL', armL);
    turn('armR', armR);
    turn('foreL', foreL);
    turn('foreR', foreR);
    turn('spine', [spine[0] - flinch, spine[1], spine[2] + lean]);
    turn('chest', chest);
    turn('neck', neck);
    turn('head', head);
    const hips = this.rig.root;
    const settle = lie !== 0 || pose.action === 'dead' ? 1 - Math.exp(-dt * 11) : k;
    hips.position.y += (this.hipsY + drop - hips.position.y) * settle;
    hips.rotation.x += (lie - hips.rotation.x) * settle;
  }

  dispose(): void {
    this.suit.dispose();
    this.numberMaterial.map?.dispose();
    this.numberMaterial.dispose();
    this.rig.skeleton.dispose();
    this.root.removeFromParent();
  }
}

/** Tudo cobre o rosto. A origem é o meio da cabeça. */
function buildHeadgear(kit: Kit, kind: number): THREE.Group {
  const g = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };
  const lathe = (points: [number, number][], segments = 28) =>
    new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), segments);
  switch (kind) {
    case 0: {
      // Máscara de solda.
      add(new THREE.SphereGeometry(0.106, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.72).scale(1, 1.12, 1.08), kit.leather);
      const steel = kit.paintOf(0x3d3a36, 0.7, 0.6);
      const shell = add(new THREE.CylinderGeometry(0.128, 0.098, 0.27, 26, 4, true, -1.5, 3).translate(0, -0.03, 0.006), steel);
      (shell.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      add(merge([box(0.15, 0.085, 0.02, 0, 0.012, 0.128), box(0.25, 0.022, 0.02, 0, 0.104, 0.105)]), kit.darkSteel);
      add(box(0.118, 0.054, 0.012, 0, 0.012, 0.136), kit.glass);
      add(merge([-1, 1].map((s) => new THREE.CylinderGeometry(0.026, 0.026, 0.022, 12).rotateZ(Math.PI / 2).translate(s * 0.122, 0.04, 0))), kit.steel);
      break;
    }
    case 1: {
      // Saco de estopa amarrado no pescoço.
      const sack = lathe([[0.092, -0.185], [0.075, -0.14], [0.108, -0.1], [0.126, -0.03], [0.122, 0.05], [0.095, 0.125], [0.05, 0.16], [0.001, 0.165]], 34);
      const p = sack.attributes.position!;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const a = Math.atan2(x, z);
        const f = 1 + Math.sin(a * 7 + y * 26) * 0.035 + Math.sin(a * 13 - y * 60) * 0.02;
        p.setXYZ(i, x * f, y + (y > 0.14 ? Math.sin(a * 2) * 0.016 : 0), z * f);
      }
      sack.computeVertexNormals();
      add(sack, kit.burlap);
      add(new THREE.TorusGeometry(0.082, 0.011, 8, 26).rotateX(Math.PI / 2).translate(0, -0.138, 0), kit.rope);
      const holes = [-1, 1].map((s) => new THREE.SphereGeometry(0.024, 12, 8).scale(1, 1.15, 0.35).rotateY(s * 0.38).translate(s * 0.046, 0.018, 0.115));
      const stitches = [-2, -1, 0, 1, 2].map((s) => box(0.004, 0.026, 0.006, s * 0.017, -0.062, 0.121));
      add(merge([...holes, box(0.092, 0.005, 0.006, 0, -0.062, 0.12), ...stitches]), kit.black);
      break;
    }
    case 2: {
      // Capacete de obra rachado, óculos e respirador.
      const helmet = kit.paintOf(0xa8842c, 0.75, 0.1);
      add(new THREE.SphereGeometry(0.125, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.5).scale(1, 1.02, 1.12).translate(0, 0.035, 0), helmet);
      add(merge([new THREE.CylinderGeometry(0.136, 0.144, 0.012, 28).scale(1, 1, 1.18).translate(0, 0.036, 0.018), new THREE.TorusGeometry(0.128, 0.011, 8, 18, Math.PI).scale(1, 1, 1.1).rotateY(Math.PI / 2).translate(0, 0.036, 0)]), helmet);
      const crack: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 6; i++) crack.push(box(0.007, 0.034, 0.008).rotateZ((i % 2 ? 1 : -1) * 0.6).translate(0.056 + (i % 2) * 0.01, 0.06 + i * 0.017, 0.118 - i * i * 0.0036));
      add(merge(crack), kit.black);
      add(new THREE.TorusGeometry(0.094, 0.017, 8, 22, Math.PI * 1.1).rotateX(Math.PI / 2).rotateY(-0.16).translate(0, 0.012, 0.018), kit.rubber);
      add(box(0.15, 0.052, 0.03, 0, 0.012, 0.098), kit.glass);
      add(merge([
        new THREE.SphereGeometry(0.056, 16, 12).scale(1, 0.95, 0.9).translate(0, -0.062, 0.082),
        ...[-1, 1].map((s) => new THREE.CylinderGeometry(0.036, 0.036, 0.034, 16).rotateX(Math.PI / 2).rotateY(s * 0.75).translate(s * 0.062, -0.074, 0.106)),
      ]), kit.rubber);
      break;
    }
    case 3: {
      // Rosto todo enfaixado, com sangue seco.
      const wraps: THREE.BufferGeometry[] = [new THREE.SphereGeometry(0.1, 22, 16).scale(0.98, 1.16, 1.08)];
      for (let i = 0; i < 9; i++) {
        const y = -0.088 + i * 0.024;
        const r = 0.104 * Math.sqrt(Math.max(0.14, 1 - (y / 0.13) ** 2));
        wraps.push(new THREE.TorusGeometry(r, 0.013, 6, 26).scale(0.98, 1.08, 1.25).rotateX(Math.PI / 2 + Math.sin(i * 2.4) * 0.2).rotateZ(Math.cos(i * 1.9) * 0.16).translate(0, y, 0));
      }
      add(merge(wraps), kit.bandage);
      add(new THREE.SphereGeometry(0.021, 12, 8).scale(1.2, 0.8, 0.5).translate(-0.04, 0.018, 0.122), kit.black);
      add(new THREE.SphereGeometry(0.03, 12, 8).scale(1, 1.3, 0.35).rotateY(0.35).translate(0.046, 0.014, 0.112), kit.driedBlood);
      break;
    }
    case 4: {
      // Máscara de gás.
      add(new THREE.SphereGeometry(0.108, 24, 18).scale(0.98, 1.16, 1.06), kit.rubber);
      const eyes = [-1, 1].map((s) => new THREE.TorusGeometry(0.033, 0.009, 8, 20).rotateY(s * 0.42).translate(s * 0.047, 0.024, 0.1));
      add(merge([...eyes, new THREE.CylinderGeometry(0.043, 0.05, 0.07, 18).rotateX(Math.PI / 2 + 0.35).translate(0, -0.076, 0.13), new THREE.CylinderGeometry(0.052, 0.052, 0.016, 18).rotateX(Math.PI / 2 + 0.35).translate(0, -0.088, 0.162)]), kit.steel);
      add(merge([-1, 1].map((s) => new THREE.CircleGeometry(0.031, 18).rotateY(s * 0.42).translate(s * 0.0475, 0.024, 0.102))), kit.glass);
      add(merge([0.5, 2.64].map((a) => new THREE.TorusGeometry(0.112, 0.007, 6, 24, Math.PI).rotateZ(a).rotateY(Math.PI / 2).translate(0, 0.01, -0.004))), kit.leather);
      break;
    }
    default: {
      // Balde enferrujado com uma fresta.
      const tin = kit.paintOf(0x5f4a3c, 0.85, 0.6);
      const pail = add(new THREE.CylinderGeometry(0.1, 0.138, 0.27, 28, 1, true).translate(0, 0.012, 0), tin);
      (pail.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      add(new THREE.CircleGeometry(0.1, 28).rotateX(-Math.PI / 2).translate(0, 0.146, 0), tin);
      add(merge([new THREE.TorusGeometry(0.138, 0.007, 6, 28).rotateX(Math.PI / 2).translate(0, -0.122, 0), new THREE.TorusGeometry(0.102, 0.005, 6, 28).rotateX(Math.PI / 2).translate(0, 0.146, 0), new THREE.TorusGeometry(0.13, 0.004, 6, 20, Math.PI).rotateX(-0.7).translate(0, 0.03, 0)]), kit.steel);
      add(new THREE.CylinderGeometry(0.1215, 0.1255, 0.032, 18, 1, true, -0.62, 1.24).translate(0, 0.02, 0.001), kit.black);
    }
  }
  return g;
}
