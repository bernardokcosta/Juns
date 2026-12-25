import * as THREE from 'three';
import type { Look } from '../game/look';
import { Arena, ease, STILL, type Shared } from './arena';
import { box, merge } from './kit';
import { Person } from './person';

export type Framing = 'body' | 'head' | 'back';

/** Segundos até as luzes chegarem ao brilho normal ao abrir. */
const WARM = 0.45;

/** O vestiário: a pessoa em pé sob uma lâmpada, para montar a própria aparência. */
export class Wardrobe extends Arena {
  private person: Person | null = null;
  private yaw = 0.35;
  private spin = 0;
  private framing: Framing = 'body';
  private readonly eye = new THREE.Vector3(0, 1.4, 5);
  private readonly look = new THREE.Vector3(0, 1, 0);
  private readonly bulb = new THREE.SpotLight(0xffe2b8, 104, 16, 0.42, 0.8, 1.6);
  private readonly lights: { light: THREE.Light; full: number }[] = [];
  private warmth = 0;
  /** Quem saiu da roupa anterior: some só depois que a nova apareceu, para o material não ser refeito. */
  private leaving: { person: Person; frames: number }[] = [];
  private snap = true;
  /** Parte da largura da tela tapada pelo painel, de -1 a 1 na horizontal e na vertical. */
  private aside = { x: 0, y: 0 };

  constructor(shared: Shared) {
    super(shared);
    this.scene.environmentIntensity = 0.32;
    this.scene.background = new THREE.Color(0x060505);
    this.scene.fog = new THREE.FogExp2(0x0a0807, 0.07);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, cast = true) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
      return mesh;
    };
    const tiled = (w: number, h: number) => {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.attributes.uv!;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 5, (uv.getY(i) * h) / 5);
      return g;
    };
    const concrete = new THREE.MeshStandardMaterial({ ...this.kit.wallMaps, color: 0x8f8a80, roughness: 1, bumpScale: 2 });
    add(tiled(18, 14).rotateX(-Math.PI / 2), concrete, false);
    add(tiled(18, 6).translate(0, 3, -2.6), concrete, false);
    // Armários de aço, alguns entreabertos.
    const doors: THREE.BufferGeometry[] = [];
    const trims: THREE.BufferGeometry[] = [];
    for (let i = -7; i <= 7; i++) {
      const x = i * 0.62;
      const open = [-5, -2, 3, 6].includes(i) ? 0.35 + ((i * 7) % 3) * 0.2 : 0;
      doors.push(box(0.6, 2.3, 0.04).translate(0.3, 0, 0).rotateY(-open).translate(x - 0.3, 1.25, -2.02));
      doors.push(box(0.02, 2.3, 0.5, x - 0.31, 1.25, -2.28));
      for (let k = 0; k < 4; k++) trims.push(box(0.26, 0.014, 0.012).translate(0.3, 0, 0.022).rotateY(-open).translate(x - 0.3, 2.06 + k * 0.05, -2.02));
      trims.push(box(0.03, 0.16, 0.03).translate(0.52, 0, 0.03).rotateY(-open).translate(x - 0.3, 1.25, -2.02));
    }
    doors.push(box(9.6, 0.06, 0.56, 0, 2.43, -2.28));
    add(merge(doors), this.kit.paintOf(0x46524c, 0.72, 0.45));
    add(merge(trims), this.kit.darkSteel, false);
    add(merge([box(2.6, 0.07, 0.42, -2.3, 0.5, -1.35), ...[-3.4, -1.2].map((x) => box(0.08, 0.5, 0.36, x, 0.25, -1.35))]), this.kit.paintOf(0x5a4632, 0.9, 0.05));
    // Estrado redondo com faixa de aviso.
    add(new THREE.CylinderGeometry(0.92, 0.98, 0.1, 48).translate(0, -0.05, 0), this.kit.paintOf(0x3a3733, 0.8, 0.5));
    this.bulb.position.set(1.3, 4.6, 3.3);
    this.bulb.target.position.set(0, 0.9, 0);
    this.bulb.castShadow = true;
    this.bulb.shadow.mapSize.setScalar(1024);
    this.bulb.shadow.bias = -0.0012;
    this.bulb.shadow.normalBias = 0.03;
    this.bulb.shadow.radius = 5;
    const rim = new THREE.PointLight(0xff5a26, 16, 8, 1.7);
    rim.position.set(-1.9, 2.1, -1.5);
    const cold = new THREE.PointLight(0x8fb4d8, 13, 9, 1.7);
    cold.position.set(2.3, 1.7, -1.3);
    const sky = new THREE.HemisphereLight(0xaab4bd, 0x40362c, 1.15);
    this.scene.add(this.bulb, this.bulb.target, rim, cold, sky);
    for (const light of [this.bulb, rim, cold, sky]) this.lights.push({ light, full: light.intensity });
  }

  dressUp(look: Look, badge: { color: string; number: number }): void {
    const before = this.person;
    this.person = new Person(this.kit, look, badge, this.quality === 'low' ? 'low' : 'high');
    if (before) {
      this.person.continueFrom(before);
      before.root.visible = false;
      this.leaving.push({ person: before, frames: 3 });
    } else {
      this.person.root.rotation.y = this.yaw;
      this.person.settle(STILL);
    }
    this.scene.add(this.person.root);
    this.trim();
  }

  /** Mostra o corpo inteiro, a cabeça ou as costas, ao lado do painel. */
  frame(framing: Framing, aside: { x: number; y: number }): void {
    if (framing !== this.framing) {
      this.yaw = framing === 'back' ? Math.PI - 0.3 : 0.35;
      this.spin = 0;
    }
    this.framing = framing;
    this.aside = aside;
  }

  turn(radians: number): void {
    this.yaw += radians;
    this.spin = radians * 30;
  }

  handle(): void {}
  repaint(): void {}
  snapCamera(): void {
    this.snap = true;
    this.warmth = 0;
  }

  update(_: unknown, dt: number): void {
    this.time += dt;
    this.warmth = Math.min(1, this.warmth + Math.min(dt, 0.05) / WARM);
    for (const { light, full } of this.lights) light.intensity = full * ease(this.warmth);
    this.leaving = this.leaving.filter((old) => {
      if (old.frames-- > 0) return true;
      old.person.dispose();
      return false;
    });
    this.youRing.visible = false;
    this.spin *= Math.exp(-dt * 5);
    this.yaw += this.spin * dt;
    const { person } = this;
    if (person) {
      const { rotation } = person.root;
      rotation.y += (this.yaw - rotation.y) * (this.snap ? 1 : 1 - Math.exp(-dt * 12));
      person.update(dt, STILL);
    }
    const head = this.framing === 'head';
    const [y, near] = head ? [1.86, 1.6] : this.framing === 'back' ? [1.25, 3.5] : [1.02, 4.9];
    // Com o painel embaixo sobra menos altura: a câmera recua para caber igual.
    const back = near / (1 - this.aside.y * 0.9);
    const k = this.snap ? 1 : 1 - Math.exp(-dt * 6);
    this.eye.lerp(new THREE.Vector3(0, y + (head ? 0.04 : 0.28), back), k);
    this.look.lerp(new THREE.Vector3(0, y, 0), k);
    this.snap = false;
    this.camera.fov = 30;
    this.camera.position.copy(this.eye);
    this.camera.lookAt(this.look);
    // Desloca o quadro para o lado que o painel deixa livre.
    const wide = 1000 * this.camera.aspect;
    this.camera.setViewOffset(wide, 1000, (this.aside.x * wide) / 2, this.aside.y * 500, wide, 1000);
    this.danger = this.flash = 0;
    this.updateEffects(dt);
  }

  leave(): void {
    this.camera.clearViewOffset();
    for (const old of this.leaving) old.person.dispose();
    this.leaving = [];
    this.person?.dispose();
    this.person = null;
  }
}
