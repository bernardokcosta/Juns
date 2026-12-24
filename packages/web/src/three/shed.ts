import * as THREE from 'three';
import { IMA } from '@juns/engine';
import { t } from '../i18n';
import { box, merge, strut, type Kit } from './kit';
import { concreteFloor, FLOOR, seeded, type SurfaceMaps } from './textures';

const { ARENA, BLOCKS, CRUSHER } = IMA;
const WALL_X = 10.4;
const WALL_Z = -10.6;
const WALL_H = 9;
export const HOPPER_TOP = 1.75;

export const shedFloor = (pixelsPerMeter: number): SurfaceMaps => concreteFloor(pixelsPerMeter, ARENA.halfX, ARENA.halfZ, t('floor').split('|'));

export interface Shed {
  root: THREE.Group;
  floor: THREE.MeshStandardMaterial;
}

/** O galpão: tudo parado, em poucas chamadas de desenho. */
export function buildShed(kit: Kit, pixelsPerMeter: number): Shed {
  const shed = new THREE.Group();
  const random = seeded(41);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, cast = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    shed.add(mesh);
    return mesh;
  };

  // ── Chão ────────────────────────────────────────────────────────────────
  const floor = new THREE.MeshStandardMaterial({ ...shedFloor(pixelsPerMeter), color: 0xb5ad9d, roughness: 1, metalness: 0.05, bumpScale: 1.4 });
  add(new THREE.PlaneGeometry(FLOOR.width, FLOOR.depth).rotateX(-Math.PI / 2).translate(0, 0, FLOOR.z), floor, false);
  add(new THREE.PlaneGeometry(90, 90).rotateX(-Math.PI / 2).translate(0, -0.02, 0), new THREE.MeshStandardMaterial({ color: 0x2b2a27, roughness: 1 }), false);

  // ── Paredes, pilares e canos ────────────────────────────────────────────
  const wall = (width: number, turn: number, x: number, z: number) => {
    const g = new THREE.PlaneGeometry(width, WALL_H);
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * width) / 7, (uv.getY(i) * WALL_H) / 7);
    return g.translate(0, WALL_H / 2, 0).rotateY(turn).translate(x, 0, z);
  };
  const concrete = new THREE.MeshStandardMaterial({ ...kit.wallMaps, roughness: 1, bumpScale: 2 });
  add(merge([wall(26, 0, 0, WALL_Z), wall(24, Math.PI / 2, -WALL_X - 1.4, 0), wall(24, -Math.PI / 2, WALL_X + 1.4, 0)]), concrete, false);
  const beams: THREE.BufferGeometry[] = [];
  const iBeam = (x: number, z: number, turn: number) => {
    const g = merge([box(0.42, WALL_H, 0.05, 0, WALL_H / 2, 0.2), box(0.42, WALL_H, 0.05, 0, WALL_H / 2, -0.2), box(0.05, WALL_H, 0.4, 0, WALL_H / 2, 0), box(0.6, 0.06, 0.6, 0, 0.03, 0)]);
    beams.push(g.rotateY(turn).translate(x, 0, z));
  };
  for (const x of [-7.6, -3, 3, 7.6]) iBeam(x, WALL_Z + 0.35, 0);
  for (const z of [-6.5, -1.5, 3.5]) for (const s of [-1, 1]) iBeam(s * (WALL_X + 1), z, Math.PI / 2);
  add(merge(beams), kit.paintOf(0x4a3a30, 0.9, 0.5));
  const pipes: THREE.BufferGeometry[] = [];
  for (const [y, r] of [[4.9, 0.16], [5.35, 0.09], [2.6, 0.07]] as const) {
    pipes.push(new THREE.CylinderGeometry(r, r, 24, 12).rotateZ(Math.PI / 2).translate(0, y, WALL_Z + 0.24));
    for (let x = -11; x <= 11; x += 2.2) pipes.push(new THREE.CylinderGeometry(r * 1.35, r * 1.35, 0.1, 12).rotateZ(Math.PI / 2).translate(x, y, WALL_Z + 0.24));
  }
  for (const x of [-5.4, 5.2]) pipes.push(new THREE.CylinderGeometry(0.12, 0.12, 5, 12).translate(x, 2.4, WALL_Z + 0.28));
  add(merge(pipes), kit.paintOf(0x4b4f45, 0.8, 0.5));

  // ── Obstáculos ──────────────────────────────────────────────────────────
  const carColors = [0x8a8378, 0x767672, 0x807464, 0x6a6d6a];
  const cubeGeometries = [crushedCube(random), crushedCube(random), crushedCube(random), crushedCube(random)];
  const cubes: { m: THREE.Matrix4; c: number }[] = [];
  const cube = (x: number, y: number, z: number, sx: number, sy: number, sz: number, turn: number) => {
    const o = new THREE.Object3D();
    o.position.set(x, y + sy / 2, z);
    o.rotation.y = turn;
    o.scale.set(sx, sy, sz);
    o.updateMatrix();
    cubes.push({ m: o.matrix, c: carColors[Math.floor(random() * carColors.length)]! });
  };
  const drums: THREE.BufferGeometry[] = [];
  const drum = (x: number, z: number, y = 0, lying = false) => {
    const g = merge([
      new THREE.CylinderGeometry(0.29, 0.29, 0.88, 20),
      ...[-0.43, -0.14, 0.14, 0.43].map((h) => new THREE.TorusGeometry(0.292, 0.014, 6, 20).rotateX(Math.PI / 2).translate(0, h, 0)),
    ]);
    if (lying) g.rotateZ(Math.PI / 2).rotateY(random() * 3);
    drums.push(g.translate(x, y + (lying ? 0.29 : 0.44), z));
  };
  for (const b of BLOCKS) {
    if (b.halfX > 0.8) {
      cube(b.x, 0, b.z, b.halfX * 1.94, 0.98, b.halfZ * 1.94, 0);
    } else {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) drum(b.x + sx * 0.3, b.z + sz * 0.3);
    }
  }
  // Pilhas nos cantos do fundo e nas laterais, fora da área.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const h = 3 - i;
      for (let y = 0; y < h; y++) cube(s * (9.3 - i * 2.1) + (random() - 0.5) * 0.2, y * 1.08, -8.9 + (random() - 0.5) * 0.4, 2, 1.1, 1.5, (random() - 0.5) * 0.25);
    }
    for (let i = 0; i < 4; i++) cube(s * 10.3 + (random() - 0.5) * 0.3, 0, -5.2 + i * 2.5, 1.5, 0.7 + random() * 0.6, 1.9, (random() - 0.5) * 0.4);
  }
  drum(-9.1, 5.3);
  drum(-9.2, 6.1);
  drum(9.2, 5.8, 0, true);
  drum(-4.6, -7.4);
  drum(4.9, -7.1);
  drum(5.5, -7.5);
  const bale = new THREE.MeshStandardMaterial({ ...kit.paint, vertexColors: true, roughness: 0.85, metalness: 0.5, bumpScale: 1.6 });
  cubeGeometries.forEach((geometry, kind) => {
    const mine = cubes.filter((_, i) => i % cubeGeometries.length === kind);
    const mesh = new THREE.InstancedMesh(geometry, bale, mine.length);
    mine.forEach(({ m, c }, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, new THREE.Color(c));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    shed.add(mesh);
  });
  add(merge(drums), kit.paintOf(0x5a4a33, 0.85, 0.5));

  // ── Sucata pelos cantos ─────────────────────────────────────────────────
  kit.scrap.forEach(({ geometry, material }) => {
    const placed: THREE.Matrix4[] = [];
    const o = new THREE.Object3D();
    for (let i = 0; i < 34; i++) {
      const side = random() < 0.5 ? -1 : 1;
      const back = random() < 0.55;
      const x = back ? side * (2.2 + random() * 7) : side * (8.7 + random() * 1.4);
      const z = back ? -6.6 - random() * 1.3 : -6 + random() * 12;
      o.position.set(x, 0.05 + random() * 0.08, z);
      o.rotation.set(random() * 6, random() * 6, random() * 6);
      o.scale.setScalar(0.5 + random() * 0.6);
      o.updateMatrix();
      placed.push(o.matrix.clone());
    }
    const mesh = new THREE.InstancedMesh(geometry, material, placed.length);
    placed.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = mesh.receiveShadow = true;
    shed.add(mesh);
  });

  // ── Correntes penduradas no fundo ───────────────────────────────────────
  const chains: THREE.BufferGeometry[] = [];
  for (const [x, z, low] of [[-6.4, -7.6, 3.1], [6.7, -7.4, 2.7], [-9.2, -2.6, 3.4], [9.3, 1.2, 3]] as const) {
    for (let y = low, i = 0; y < 8; y += 0.15, i++) chains.push(new THREE.TorusGeometry(0.06, 0.018, 5, 10).scale(0.72, 1.5, 1).rotateY((i % 2) * (Math.PI / 2)).translate(x, y, z));
    chains.push(new THREE.TorusGeometry(0.14, 0.035, 7, 14, 4.4).translate(x, low - 0.2, z));
  }
  add(merge(chains), kit.darkSteel);
  return { root: shed, floor };
}

/** Fardo de carros prensados: chapas amassadas em camadas, cada uma de uma cor. */
function crushedCube(random: () => number): THREE.BufferGeometry {
  const layers: THREE.BufferGeometry[] = [];
  let y = -0.5;
  while (y < 0.44) {
    const h = Math.min(0.5 - y, 0.1 + random() * 0.13);
    const g = new THREE.BoxGeometry(0.94, h * 1.05, 0.93, 9, 1, 8);
    const p = g.attributes.position!;
    const jitter = new Map<string, [number, number, number]>();
    const seedX = random() * 9;
    for (let i = 0; i < p.count; i++) {
      const [x, v, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      const key = [x, v, z].map((n) => n.toFixed(3)).join();
      let d = jitter.get(key);
      if (!d) jitter.set(key, (d = [random() - 0.5, random() - 0.5, random() - 0.5]));
      // Ondas largas de chapa dobrada, com amassados finos por cima.
      const buckle = Math.sin(x * 9 + seedX) * Math.cos(z * 11 - seedX) * 0.022 + Math.sin((x + z) * 21 + seedX) * 0.009;
      p.setXYZ(i, x + d[0] * 0.03 + Math.sin(z * 14 + seedX) * 0.012, v + buckle + d[1] * 0.022, z + d[2] * 0.03 + Math.sin(x * 13 + seedX) * 0.014);
    }
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    // Mistura de cada camada com a cor do fardo: tinta, ferrugem ou lata nua.
    const tint = [[0.72, 0.2, 0.13], [0.42, 0.27, 0.18], [0.5, 0.5, 0.48], [0.2, 0.33, 0.42], [0.62, 0.5, 0.2], [0.26, 0.27, 0.26]][Math.floor(random() * 6)]!;
    const color = new Float32Array(flat.attributes.position!.count * 3);
    for (let i = 0; i < color.length; i += 9) {
      const wear = 0.72 + random() * 0.4;
      for (let k = 0; k < 9; k++) color[i + k] = tint[k % 3]! * wear;
    }
    flat.setAttribute('color', new THREE.BufferAttribute(color, 3));
    layers.push(flat.translate((random() - 0.5) * 0.05, y + h / 2, (random() - 0.5) * 0.05));
    y += h;
  }
  return merge(layers);
}

/** Triturador no fundo: funil, dois rolos dentados e luz de giroflex. */
export class Crusher {
  readonly root = new THREE.Group();
  readonly light = new THREE.PointLight(0xff3014, 26, 11, 1.6);
  private readonly rollers: THREE.Mesh[] = [];
  private readonly lampMaterial = new THREE.MeshBasicMaterial({ color: 0xff2200 });
  private readonly gore: THREE.MeshStandardMaterial;
  private readonly shell: THREE.MeshStandardMaterial;
  private busy = 0;

  constructor(kit: Kit) {
    this.root.position.set(CRUSHER.x, 0, CRUSHER.z);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    const shell = kit.paintOf(0x5a2c1f, 0.85, 0.5).clone();
    shell.side = THREE.DoubleSide;
    this.shell = shell;
    const T = HOPPER_TOP;
    // Funil: quatro abas inclinadas em volta da boca.
    const flap = (w0: number, w1: number, d0: number, d1: number, turn: number) => {
      const s = new THREE.BufferGeometry();
      const y0 = T - 0.62;
      const v = [-w0, y0, d0, w0, y0, d0, w1, T, d1, -w0, y0, d0, w1, T, d1, -w1, T, d1];
      s.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
      s.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 0.4, 0, 0, 1, 0.4, 0, 0.4], 2));
      s.computeVertexNormals();
      return s.rotateY(turn);
    };
    add(merge([flap(1.15, 1.65, 0.75, 1.25, 0), flap(1.15, 1.65, 0.75, 1.25, Math.PI), flap(0.75, 1.25, 1.15, 1.65, Math.PI / 2), flap(0.75, 1.25, 1.15, 1.65, -Math.PI / 2)]), shell);
    add(merge([
      box(2.9, 1.2, 0.14, 0, 0.6, 0.86), box(2.9, 1.2, 0.14, 0, 0.6, -0.86), box(0.14, 1.2, 1.7, 1.38, 0.6, 0), box(0.14, 1.2, 1.7, -1.38, 0.6, 0),
      box(0.8, 0.95, 1.1, 1.95, 0.48, 0), box(0.8, 0.95, 1.1, -1.95, 0.48, 0),
    ]), kit.paintOf(0x3c3f3a, 0.85, 0.6));
    add(merge([1, -1].flatMap((s) => [box(3.5, 0.13, 0.13, 0, T, s * 1.27), box(0.13, 0.13, 2.6, s * 1.67, T, 0)])), kit.hazardMaterial);
    const ribs: THREE.BufferGeometry[] = [];
    for (let i = -3; i <= 3; i++) ribs.push(box(0.07, 1.15, 0.08, i * 0.43, 0.6, 0.96));
    ribs.push(strut(new THREE.Vector3(-1.62, T, 1.24), new THREE.Vector3(-1.4, 0.05, 0.95), 0.1), strut(new THREE.Vector3(1.62, T, 1.24), new THREE.Vector3(1.4, 0.05, 0.95), 0.1));
    add(merge(ribs), kit.darkSteel);

    const teeth: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.26, 0.26, 2.3, 16).rotateZ(Math.PI / 2)];
    for (let d = 0; d < 9; d++) {
      for (let i = 0; i < 6; i++) {
        teeth.push(new THREE.ConeGeometry(0.095, 0.24, 4).translate(0, 0.35, 0).rotateX((i / 6) * Math.PI * 2 + d * 0.5).translate(-1.02 + d * 0.255, 0, 0));
      }
    }
    const roller = merge(teeth);
    this.gore = kit.steel.clone();
    for (const z of [-0.38, 0.38]) {
      const mesh = add(roller, this.gore);
      mesh.position.set(0, 1.02, z);
      this.rollers.push(mesh);
    }
    for (const s of [-1, 1]) {
      const lamp = add(new THREE.CylinderGeometry(0.1, 0.12, 0.2, 14).translate(s * 1.95, 1.08, 0.2), this.lampMaterial);
      lamp.castShadow = false;
    }
    this.light.position.set(0, 2.5, 0.9);
    this.root.add(this.light);
  }

  /** Começa a moer: rolos rápidos e cada vez mais vermelhos. */
  chew(): void {
    this.busy = 1.5;
    this.gore.color.lerp(new THREE.Color(0x4a0b08), 0.6);
    this.shell.color.lerp(new THREE.Color(0x3d0906), 0.45);
  }

  clean(): void {
    this.gore.color.set(0x8f918c);
    this.shell.color.set(0x5a2c1f);
  }

  update(dt: number, time: number, alarm: boolean): void {
    this.busy = Math.max(0, this.busy - dt);
    const speed = this.busy > 0 ? 11 : 1.1;
    this.rollers[0]!.rotation.x += dt * speed;
    this.rollers[1]!.rotation.x -= dt * speed;
    const shake = this.busy > 0 ? 0.03 : 0;
    this.root.position.x = CRUSHER.x + Math.sin(time * 71) * shake;
    this.root.position.y = Math.abs(Math.sin(time * 63)) * shake;
    const pulse = alarm ? 0.35 + 0.65 * Math.max(0, Math.sin(time * 9)) : 0.4 + 0.1 * Math.sin(time * 1.7);
    this.light.intensity = 60 * pulse;
    this.lampMaterial.color.setRGB(6 * pulse, 0.5 * pulse, 0.15 * pulse);
  }
}

/** Luminárias do teto. A do meio faz sombra; todas falham juntas quando o ímã puxa energia. */
export class Lamps {
  readonly key = new THREE.SpotLight(0xffdfb0, 0, 34, 0.82, 0.55, 1.35);
  private readonly sides: THREE.SpotLight[] = [];
  private readonly sky = new THREE.HemisphereLight(0x93a7ad, 0x2c251d, 0);
  private readonly rim = new THREE.DirectionalLight(0x7f9fb5, 0);
  private level = 1;
  private out = 0;

  constructor(scene: THREE.Object3D) {
    this.key.position.set(1.4, 13, 2.2);
    this.key.target.position.set(0, 0, -0.9);
    this.key.castShadow = true;
    this.key.shadow.bias = -0.0015;
    this.key.shadow.normalBias = 0.06;
    this.key.shadow.camera.near = 3;
    this.key.shadow.camera.far = 26;
    this.key.shadow.radius = 5;
    this.rim.position.set(-5, 7, -12);
    scene.add(this.key, this.key.target, this.sky, this.rim);
    for (const s of [-1, 1]) {
      const light = new THREE.SpotLight(0xcfe0c4, 0, 16, 0.75, 0.8, 1.5);
      light.position.set(s * 8.5, 6.5, -6.5);
      light.target.position.set(s * 6.5, 0, -4);
      this.sides.push(light);
      scene.add(light, light.target);
    }
  }

  /** 0 a 1 agora, para o resto da cena acompanhar. */
  get power(): number {
    return this.level;
  }

  update(dt: number, dread: number, surge: number): void {
    // Quanto mais perto do fim, mais a luz falha.
    this.out -= dt;
    if (this.out <= -0.05 && Math.random() < dt * dread * dread * 9) this.out = 0.04 + Math.random() * 0.09;
    const target = (this.out > 0 ? 0.35 : 1 - dread * 0.18) * (1 - surge * 0.72);
    this.level += (target - this.level) * Math.min(1, dt * 34);
    this.key.intensity = 330 * this.level;
    for (const light of this.sides) light.intensity = 60 * this.level;
    this.sky.intensity = 0.62 * (0.45 + 0.55 * this.level);
    this.rim.intensity = 0.75 * (0.5 + 0.5 * this.level);
  }
}
