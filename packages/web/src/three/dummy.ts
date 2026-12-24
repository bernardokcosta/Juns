import * as THREE from 'three';
import { box, merge, type Kit } from './kit';

/**
 * Boneco de teste de colisão, montado com peças rígidas. Sem esqueleto nem
 * arquivo de modelo: cada articulação é um grupo, e a mesma montagem permite
 * desmontá-lo quando passa no triturador.
 */

export interface DummyPose {
  speed: number;
  carrying: boolean;
  holding: boolean;
  /** 0 a 1: quanto o ímã está puxando. */
  pull: number;
  stunned: boolean;
  caught: boolean;
  winning: boolean;
}

type Joint = 'armL' | 'armR' | 'elbowL' | 'elbowR' | 'legL' | 'legR' | 'kneeL' | 'kneeR';

const HAT_COUNT = 6;

interface SharedParts {
  torso: THREE.BufferGeometry;
  hips: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  joint: THREE.BufferGeometry;
  upperArm: THREE.BufferGeometry;
  forearm: THREE.BufferGeometry;
  hand: THREE.BufferGeometry;
  upperLeg: THREE.BufferGeometry;
  shin: THREE.BufferGeometry;
  boot: THREE.BufferGeometry;
  eye: THREE.BufferGeometry;
  pupil: THREE.BufferGeometry;
  mark: THREE.BufferGeometry;
}

let shared: SharedParts | null = null;

function parts(): SharedParts {
  if (shared) return shared;
  const lathe = (points: [number, number][]) =>
    new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 26);
  const torso = lathe([
    [0, 0],
    [0.17, 0.0],
    [0.21, 0.03],
    [0.225, 0.12],
    [0.27, 0.27],
    [0.285, 0.38],
    [0.25, 0.47],
    [0.15, 0.53],
    [0, 0.54],
  ]).scale(1, 1, 0.82);
  const boot = merge([
    new THREE.CapsuleGeometry(0.105, 0.14, 6, 14).rotateX(Math.PI / 2).scale(1, 0.86, 1).translate(0, 0.0, 0.07),
    new THREE.CylinderGeometry(0.095, 0.11, 0.12, 14).translate(0, 0.07, 0),
  ]);
  shared = {
    torso,
    hips: new THREE.SphereGeometry(0.2, 18, 12).scale(1, 0.72, 0.85),
    head: new THREE.SphereGeometry(0.335, 32, 24).scale(1, 0.96, 0.96),
    joint: new THREE.SphereGeometry(0.082, 14, 10),
    upperArm: new THREE.CapsuleGeometry(0.068, 0.12, 5, 12).translate(0, -0.13, 0),
    forearm: new THREE.CapsuleGeometry(0.074, 0.1, 5, 12).translate(0, -0.12, 0),
    hand: merge([
      new THREE.SphereGeometry(0.115, 16, 12).scale(1, 1.05, 0.85),
      new THREE.CapsuleGeometry(0.04, 0.06, 4, 8).rotateZ(0.7).translate(0.09, 0.03, 0.02),
    ]),
    upperLeg: new THREE.CapsuleGeometry(0.085, 0.1, 5, 12).translate(0, -0.12, 0),
    shin: new THREE.CapsuleGeometry(0.078, 0.1, 5, 12).translate(0, -0.11, 0),
    boot,
    eye: new THREE.SphereGeometry(0.098, 18, 14).scale(0.86, 1.18, 0.42),
    pupil: new THREE.SphereGeometry(0.046, 12, 10).scale(1, 1.2, 0.5),
    mark: new THREE.CircleGeometry(0.1, 24),
  };
  return shared;
}

export class Dummy {
  readonly root = new THREE.Group();
  /** Onde a peça carregada fica. */
  readonly hands = new THREE.Group();
  /** Pontos do corpo onde a sucata gruda, em ordem. */
  readonly slots: THREE.Group[] = [];
  private readonly tilt = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly eyes = new THREE.Group();
  private readonly joints: Record<Joint, THREE.Group>;
  private readonly propeller: THREE.Object3D | null = null;
  private readonly shell: THREE.MeshPhysicalMaterial;
  private phase = Math.random() * 6;
  private time = Math.random() * 10;
  private shoveT = 1;
  private throwT = 1;
  private hitT = 1;
  private flag = 0;

  constructor(kit: Kit, color: THREE.ColorRepresentation, hat: number) {
    const p = parts();
    this.shell = new THREE.MeshPhysicalMaterial({
      map: kit.paint.map,
      roughnessMap: kit.paint.roughnessMap,
      color,
      roughness: 0.75,
      clearcoat: 0.55,
      clearcoatRoughness: 0.28,
    });
    const glove = kit.rubber;
    const bone = new THREE.MeshStandardMaterial({ color: 0xf2ead7, roughness: 0.42 });
    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };

    this.root.add(this.tilt);
    this.tilt.add(this.body);
    this.body.position.y = 0.6;
    add(this.body, p.hips, glove);
    this.body.add(this.chest);
    this.chest.position.y = 0.07;
    add(this.chest, p.torso, this.shell);

    const markMaterial = new THREE.MeshStandardMaterial({
      map: kit.mark,
      transparent: true,
      roughness: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (const back of [false, true]) {
      const mark = new THREE.Mesh(p.mark, markMaterial);
      mark.position.set(0, 0.32, back ? -0.239 : 0.239);
      mark.rotation.set(back ? 0.1 : -0.1, back ? Math.PI : 0, 0);
      this.chest.add(mark);
    }

    this.chest.add(this.head);
    this.head.position.y = 0.54;
    add(this.head, new THREE.CylinderGeometry(0.08, 0.1, 0.12, 14), glove);
    const skull = add(this.head, p.head, this.shell);
    skull.position.y = 0.31;
    for (const side of [-1, 1]) {
      const temple = new THREE.Mesh(p.mark, markMaterial);
      temple.position.set(side * 0.331, 0.31, 0);
      temple.rotation.y = (side * Math.PI) / 2;
      temple.scale.setScalar(0.8);
      this.head.add(temple);
      const eye = new THREE.Group();
      eye.position.set(side * 0.112, 0.345, 0.292);
      eye.rotation.y = side * 0.3;
      add(eye, p.eye, bone).castShadow = false;
      const pupil = add(eye, p.pupil, glove);
      pupil.castShadow = false;
      pupil.position.set(side * -0.02, -0.012, 0.036);
      this.eyes.add(eye);
    }
    this.head.add(this.eyes);
    const mouth = add(this.head, new THREE.CapsuleGeometry(0.018, 0.09, 4, 8).rotateZ(Math.PI / 2), glove);
    mouth.position.set(0, 0.185, 0.29);
    mouth.castShadow = false;

    const limb = (
      parent: THREE.Object3D,
      x: number,
      y: number,
      upper: THREE.BufferGeometry,
      lower: THREE.BufferGeometry,
      length: number,
      end: (g: THREE.Group) => void,
    ): [THREE.Group, THREE.Group] => {
      const a = new THREE.Group();
      a.position.set(x, y, 0);
      add(a, p.joint, glove).castShadow = false;
      add(a, upper, this.shell);
      const b = new THREE.Group();
      b.position.y = -length;
      add(b, p.joint, glove).castShadow = false;
      add(b, lower, this.shell);
      a.add(b);
      parent.add(a);
      end(b);
      return [a, b];
    };
    const arm = (side: number) =>
      limb(this.chest, side * 0.315, 0.39, p.upperArm, p.forearm, 0.26, (g) => {
        const hand = add(g, p.hand, glove);
        hand.position.y = -0.27;
        hand.scale.x = -side;
      });
    const leg = (side: number) =>
      limb(this.body, side * 0.125, -0.05, p.upperLeg, p.shin, 0.24, (g) => {
        add(g, p.boot, glove).position.y = -0.24;
      });
    const [armL, elbowL] = arm(-1);
    const [armR, elbowR] = arm(1);
    const [legL, kneeL] = leg(-1);
    const [legR, kneeR] = leg(1);
    this.joints = { armL, armR, elbowL, elbowR, legL, legR, kneeL, kneeR };

    this.hands.position.set(0, 0.32, 0.58);
    this.chest.add(this.hands);

    const slot = (parent: THREE.Object3D, x: number, y: number, z: number, rx: number, ry: number, rz: number) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.set(rx, ry, rz);
      g.scale.setScalar(0.92);
      parent.add(g);
      this.slots.push(g);
    };
    slot(this.chest, 0.05, 0.27, -0.3, 1.5, 0.3, 0);
    slot(this.chest, -0.27, 0.2, 0.16, 1.2, -0.9, 0.3);
    slot(this.head, 0.27, 0.45, -0.18, 0.7, 0.6, -0.8);
    slot(this.chest, 0.28, 0.1, 0.1, 1.3, 1.1, 0.4);
    slot(this.head, -0.28, 0.36, -0.2, 1, -0.9, 0.8);
    slot(this.chest, 0, 0.02, 0.27, 1.5, 0, 0.6);

    const hatGroup = this.buildHat(kit, hat % HAT_COUNT);
    this.head.add(hatGroup);
    this.propeller = hatGroup.getObjectByName('propeller') ?? null;
  }

  private buildHat(kit: Kit, kind: number): THREE.Group {
    const g = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.position.y = y;
      g.add(mesh);
      return mesh;
    };
    const orange = kit.paintOf(0xf06a24, 0.7, 0);
    const white = kit.paintOf(0xf3efe4, 0.6, 0);
    switch (kind) {
      case 0: // cone de trânsito
        g.position.set(0, 0.56, -0.02);
        g.rotation.z = 0.12;
        add(new THREE.CylinderGeometry(0.045, 0.2, 0.46, 20), orange, 0.24);
        add(new THREE.CylinderGeometry(0.098, 0.135, 0.11, 20), white, 0.26);
        add(new THREE.BoxGeometry(0.5, 0.04, 0.5), orange, 0.02);
        break;
      case 1: // panela
        g.position.set(0, 0.53, 0);
        g.rotation.set(-0.1, 0.5, 0.06);
        add(new THREE.CylinderGeometry(0.31, 0.335, 0.26, 26), kit.steel, 0.1);
        add(new THREE.TorusGeometry(0.335, 0.02, 8, 26).rotateX(Math.PI / 2), kit.steel, -0.03);
        add(new THREE.CapsuleGeometry(0.035, 0.32, 4, 10).rotateZ(Math.PI / 2).translate(0.52, 0, 0), kit.rubber, 0.05);
        break;
      case 2: { // boné de hélice
        g.position.set(0, 0.36, 0);
        const cap = new THREE.SphereGeometry(0.35, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.4);
        add(cap, kit.paintOf(0x2f6fb3, 0.8, 0));
        add(new THREE.CylinderGeometry(0.018, 0.018, 0.14, 8), kit.steel, 0.4);
        const blades = add(
          merge([
            box(0.26, 0.015, 0.075, 0.14).rotateX(0.35),
            box(0.26, 0.015, 0.075, -0.14).rotateX(-0.35),
          ]),
          orange,
          0.47,
        );
        blades.name = 'propeller';
        break;
      }
      case 3: { // capacete de obra
        g.position.set(0, 0.35, 0);
        const yellow = kit.paintOf(0xf4b71f, 0.55, 0);
        add(new THREE.SphereGeometry(0.37, 26, 14, 0, Math.PI * 2, 0, Math.PI * 0.46), yellow, 0.02);
        add(new THREE.CylinderGeometry(0.42, 0.44, 0.03, 28).translate(0, 0, 0.05), yellow, 0.05);
        add(new THREE.TorusGeometry(0.365, 0.03, 8, 20, Math.PI).rotateY(Math.PI / 2), yellow, 0.04);
        break;
      }
      case 4: // balde
        g.position.set(0, 0.45, 0);
        g.rotation.z = -0.08;
        add(new THREE.CylinderGeometry(0.25, 0.345, 0.38, 24), kit.paintOf(0x4e9f9a, 0.7, 0.3), 0.2);
        add(new THREE.TorusGeometry(0.345, 0.022, 8, 24).rotateX(Math.PI / 2), kit.steel, 0.02);
        add(new THREE.TorusGeometry(0.33, 0.012, 6, 20, Math.PI).rotateX(-0.5), kit.steel, 0.02);
        break;
      default: { // coroa de engrenagem
        g.position.set(0, 0.52, 0);
        const brass = kit.paintOf(0xd9a441, 0.4, 0.9);
        const pieces: THREE.BufferGeometry[] = [
          new THREE.CylinderGeometry(0.27, 0.27, 0.12, 24, 1, true).toNonIndexed(),
          new THREE.TorusGeometry(0.27, 0.022, 8, 24).rotateX(Math.PI / 2).translate(0, -0.06, 0),
        ];
        for (let i = 0; i < 8; i++) {
          pieces.push(box(0.1, 0.15, 0.05, 0, 0.1, 0.27).rotateY((i / 8) * Math.PI * 2));
        }
        const crown = add(merge(pieces), brass, 0.06);
        (crown.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      }
    }
    return g;
  }

  playShove(): void {
    this.shoveT = 0;
  }

  playThrow(): void {
    this.throwT = 0;
  }

  playHit(): void {
    this.hitT = 0;
  }

  /** Peças soltas para a explosão do triturador, já no lugar certo do mundo. */
  scatter(): THREE.Object3D[] {
    this.root.updateWorldMatrix(true, true);
    const pieces: THREE.Object3D[] = [this.head, this.chest, ...Object.values(this.joints)];
    return pieces.map((piece) => {
      const copy = piece.clone(true);
      // Cada peça leva só o que é dela, sem as articulações filhas.
      const nested = new Set<THREE.Object3D>(pieces.filter((q) => q !== piece));
      const prune = (from: THREE.Object3D, to: THREE.Object3D) => {
        for (let i = from.children.length - 1; i >= 0; i--) {
          const child = from.children[i]!;
          if (nested.has(child) || child === this.hands) to.remove(to.children[i]!);
          else prune(child, to.children[i]!);
        }
      };
      prune(piece, copy);
      piece.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
      return copy;
    });
  }

  update(dt: number, pose: DummyPose): void {
    this.time += dt;
    this.shoveT = Math.min(1, this.shoveT + dt / 0.34);
    this.throwT = Math.min(1, this.throwT + dt / 0.3);
    this.hitT = Math.min(1, this.hitT + dt / 0.3);
    const t = this.time;
    const running = Math.min(1, pose.speed / 4.5);
    const struggle = !pose.holding && pose.pull > 0.05 ? 1 : 0;
    this.phase += dt * (3 + pose.speed * 2.3 + struggle * 7);
    const s = Math.sin(this.phase);
    const co = Math.cos(this.phase);
    const stride = Math.max(running, struggle * 0.8);

    const a: Record<Joint, [number, number, number]> = {
      armL: [s * 0.95 * stride, 0, -0.16 - 0.1 * stride],
      armR: [-s * 0.95 * stride, 0, 0.16 + 0.1 * stride],
      elbowL: [-0.22 - 0.95 * stride, 0, 0],
      elbowR: [-0.22 - 0.95 * stride, 0, 0],
      legL: [-s * 0.95 * stride, 0, 0],
      legR: [s * 0.95 * stride, 0, 0],
      kneeL: [Math.max(0, co) * 1.25 * stride, 0, 0],
      kneeR: [Math.max(0, -co) * 1.25 * stride, 0, 0],
    };
    let lean = 0.2 * running - 0.45 * struggle * pose.pull;
    let headX = -0.12 * running + Math.sin(t * 1.7) * 0.03;
    let headY = Math.sin(t * 0.7) * 0.12 * (1 - running);
    let bob = Math.abs(co) * 0.07 * stride + Math.sin(t * 2.4) * 0.008;

    if (pose.carrying) {
      a.armL = [-1.35, 0, 0.22];
      a.armR = [-1.35, 0, -0.22];
      a.elbowL = a.elbowR = [-0.35, 0, 0];
      lean -= 0.1;
    }
    if (this.throwT < 1) {
      const k = Math.sin(this.throwT * Math.PI);
      a.armL = [-1.9 + this.throwT * 1.2, 0, 0.1];
      a.armR = [-1.9 + this.throwT * 1.2, 0, -0.1];
      a.elbowL = a.elbowR = [-0.1, 0, 0];
      lean += 0.45 * k;
    }
    if (this.shoveT < 1) {
      const k = Math.sin(this.shoveT * Math.PI);
      a.armL = [-1.5, 0, 0.12];
      a.armR = [-1.5, 0, -0.12];
      a.elbowL = a.elbowR = [-1.3 * (1 - k), 0, 0];
      lean += 0.5 * k;
    }
    if (pose.stunned) {
      a.armL = [-2.2 + Math.sin(t * 22) * 0.5, 0, -0.8];
      a.armR = [-2.2 - Math.sin(t * 22) * 0.5, 0, 0.8];
      lean = -0.45;
      headX = -0.35;
    }
    const flagTarget = pose.holding ? (pose.pull > 0.02 ? 1 : 0) : 0;
    this.flag += (flagTarget - this.flag) * Math.min(1, dt * 9);
    if (pose.holding) {
      const f = this.flag;
      a.armL = [-1.45 - 1.55 * f, 0, 0.3 - 0.12 * f];
      a.armR = [-1.45 - 1.55 * f, 0, -0.3 + 0.12 * f];
      a.elbowL = a.elbowR = [-0.2 + 0.1 * f, 0, 0];
      const kick = Math.sin(t * 17) * 0.4 * f;
      a.legL = [0.15 + kick, 0, -0.1];
      a.legR = [0.15 - kick, 0, 0.1];
      a.kneeL = [0.3 * f + Math.max(0, kick), 0, 0];
      a.kneeR = [0.3 * f + Math.max(0, -kick), 0, 0];
      lean = 0.12 * (1 - f);
      headX = -0.5 * f;
    }
    if (pose.caught) {
      const w = Math.sin(t * 15);
      a.armL = [-2.7, 0, -0.7 + w * 0.5];
      a.armR = [-2.7, 0, 0.7 + w * 0.5];
      a.elbowL = a.elbowR = [-0.4 + w * 0.3, 0, 0];
      a.legL = [w * 0.9, 0, -0.2];
      a.legR = [-w * 0.9, 0, 0.2];
      a.kneeL = [0.6 + w * 0.5, 0, 0];
      a.kneeR = [0.6 - w * 0.5, 0, 0];
      lean = w * 0.12;
      headX = 0.4;
    }
    if (pose.winning) {
      const beat = t * 7;
      const up = Math.max(0, Math.sin(beat));
      a.armL = [-2.8, 0, -0.35 - Math.sin(beat) * 0.35];
      a.armR = [-2.8, 0, 0.35 - Math.sin(beat) * 0.35];
      a.elbowL = a.elbowR = [-0.35, 0, 0];
      a.legL = [-up * 0.5, 0, -0.18];
      a.legR = [-up * 0.5, 0, 0.18];
      a.kneeL = a.kneeR = [up * 0.9, 0, 0];
      lean = 0;
      bob = up * 0.42;
      headY = Math.sin(beat * 0.5) * 0.4;
      headX = -0.2;
    }

    const k = 1 - Math.exp(-dt * 20);
    for (const key of Object.keys(a) as Joint[]) {
      const r = this.joints[key].rotation;
      const [x, y, z] = a[key];
      r.x += (x - r.x) * k;
      r.y += (y - r.y) * k;
      r.z += (z - r.z) * k;
    }
    this.chest.rotation.x += (lean - this.chest.rotation.x) * k;
    this.chest.rotation.y += (s * 0.16 * stride * (pose.carrying ? 0.2 : 1) - this.chest.rotation.y) * k;
    this.head.rotation.x += (headX - lean * 0.6 - this.head.rotation.x) * k;
    this.head.rotation.y += (headY - this.head.rotation.y) * k;
    this.body.position.y = 0.6 + bob;

    // Bandeira: gira o corpo inteiro em torno das mãos, que ficam no poste.
    const angle = this.flag * 1.32;
    const py = 1.08;
    const pz = 0.58;
    const by = -0.42 * this.flag;
    const bz = 0.5 * this.flag;
    const oy = by - py;
    const oz = bz - pz;
    this.tilt.rotation.x = angle;
    this.tilt.position.set(
      0,
      py + oy * Math.cos(angle) - oz * Math.sin(angle),
      pz + oy * Math.sin(angle) + oz * Math.cos(angle),
    );

    const squash = 1 - Math.sin(this.hitT * Math.PI) * 0.14;
    this.body.scale.set(2 - squash, squash, 2 - squash);
    const alarmed = pose.caught || pose.stunned || pose.pull > 0.25;
    const blink = !alarmed && (t * 0.31) % 1 < 0.035 ? 0.12 : 1;
    const wide = alarmed ? 1.24 : 1;
    for (const eye of this.eyes.children) {
      eye.scale.set(wide, wide * blink, 1);
    }
    if (this.propeller) this.propeller.rotation.y += dt * (4 + pose.speed * 5 + pose.pull * 30);
  }

  dispose(): void {
    this.shell.dispose();
    this.root.removeFromParent();
  }
}
