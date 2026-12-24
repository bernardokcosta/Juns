import * as THREE from 'three';
import { ARENA_RADIUS, CRUSHER } from '@juns/engine';
import { box, merge, strut, type Kit } from './kit';
import { deckSurface, dirtGround, seeded } from './textures';

export const GROUND_Y = -1.5;

/** Plataforma, pátio em volta e céu. Tudo parado: poucas chamadas de desenho. */
export function buildYard(kit: Kit, deckSize: number): THREE.Group {
  const yard = new THREE.Group();
  const random = seeded(41);
  const add = (
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
    cast = true,
    receive = true,
  ) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    yard.add(mesh);
    return mesh;
  };

  // ── Plataforma ──────────────────────────────────────────────────────────
  const R = ARENA_RADIUS + 0.35;
  const deck = add(
    new THREE.CircleGeometry(R, 96).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      ...deckSurface(deckSize),
      metalness: 0.35,
      roughness: 1,
      bumpScale: 1.6,
    }),
    false,
  );
  deck.name = 'deck';
  const green = kit.paintOf(0x2f6f64);
  add(new THREE.CylinderGeometry(R, R, 0.42, 96, 1, true).translate(0, -0.21, 0), green);
  add(new THREE.TorusGeometry(R, 0.07, 8, 96).rotateX(Math.PI / 2).translate(0, -0.02, 0), kit.steel);
  add(new THREE.CylinderGeometry(R - 0.5, R - 1.6, 1.1, 48).translate(0, -0.95, 0), kit.darkSteel);

  const rail: THREE.BufferGeometry[] = [
    new THREE.TorusGeometry(R - 0.03, 0.055, 8, 96).rotateX(Math.PI / 2).translate(0, 0.52, 0),
    new THREE.TorusGeometry(R - 0.03, 0.03, 6, 96).rotateX(Math.PI / 2).translate(0, 0.27, 0),
  ];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    rail.push(
      new THREE.CylinderGeometry(0.045, 0.06, 0.56, 8).translate(Math.sin(a) * (R - 0.03), 0.26, Math.cos(a) * (R - 0.03)),
    );
  }
  add(merge(rail), kit.paintOf(0xedb021, 0.7, 0.3));

  // ── Chão ────────────────────────────────────────────────────────────────
  const ground = new THREE.PlaneGeometry(150, 150, 60, 60).rotateX(-Math.PI / 2);
  const gp = ground.attributes.position!;
  for (let i = 0; i < gp.count; i++) {
    const x = gp.getX(i);
    const z = gp.getZ(i);
    const away = Math.max(0, Math.hypot(x, z) - 16);
    gp.setY(i, GROUND_Y + (Math.sin(x * 0.31) * Math.cos(z * 0.27) + random() * 0.5) * Math.min(1, away / 20) * 0.9);
  }
  ground.computeVertexNormals();
  add(ground, new THREE.MeshStandardMaterial({ map: dirtGround(), roughness: 1 }), false);

  // ── Cubos de carro prensado ─────────────────────────────────────────────
  const cubeColors = [0xb8432f, 0x3c7f94, 0xd9a62b, 0x7f8f88, 0x4f8a5a, 0xc9c0a8, 0x8a4a2f];
  const crushed = new THREE.BoxGeometry(1, 1, 1, 7, 5, 7);
  const cp = crushed.attributes.position!;
  const jitter = new Map<string, [number, number, number]>();
  for (let i = 0; i < cp.count; i++) {
    const key = [cp.getX(i), cp.getY(i), cp.getZ(i)].map((v) => v.toFixed(3)).join();
    let d = jitter.get(key);
    if (!d) {
      d = [random() - 0.5, random() - 0.5, random() - 0.5];
      jitter.set(key, d);
    }
    cp.setXYZ(i, cp.getX(i) + d[0] * 0.12, cp.getY(i) + d[1] * 0.13, cp.getZ(i) + d[2] * 0.12);
  }
  const cubeGeometry = crushed.toNonIndexed();
  cubeGeometry.computeVertexNormals();
  const cubes: { m: THREE.Matrix4; c: number }[] = [];
  const stack = (x: number, z: number, rows: number, height: number, turn: number) => {
    for (let i = 0; i < rows; i++) {
      const h = Math.max(1, height - Math.floor(random() * 2));
      for (let y = 0; y < h; y++) {
        const along = (i - rows / 2) * 2.5;
        const o = new THREE.Object3D();
        o.position.set(
          x + Math.cos(turn) * along + (random() - 0.5) * 0.25,
          GROUND_Y + 0.65 + y * 1.28,
          z - Math.sin(turn) * along + (random() - 0.5) * 0.25,
        );
        o.rotation.set(0, turn + (random() - 0.5) * 0.16, 0);
        o.scale.set(2.35, 1.3, 1.75);
        o.updateMatrix();
        cubes.push({ m: o.matrix, c: cubeColors[Math.floor(random() * cubeColors.length)]! });
      }
    }
  };
  stack(-1.5, -16.5, 5, 4, 0.08);
  stack(-15.5, -7, 4, 3, 1.35);
  stack(17.5, -3, 5, 4, 1.72);
  stack(-17, 5, 3, 2, 1.8);
  stack(18, 10, 3, 3, 1.4);
  stack(-22, -17, 6, 5, 0.7);
  stack(21, -19, 6, 5, -0.6);
  stack(2, -25, 9, 6, 0);
  const cubeMesh = new THREE.InstancedMesh(
    cubeGeometry,
    new THREE.MeshStandardMaterial({ ...kit.paint, roughness: 0.85, metalness: 0.45, bumpScale: 1.4 }),
    cubes.length,
  );
  cubes.forEach(({ m, c }, i) => {
    cubeMesh.setMatrixAt(i, m);
    cubeMesh.setColorAt(i, new THREE.Color(c));
  });
  cubeMesh.castShadow = cubeMesh.receiveShadow = true;
  yard.add(cubeMesh);

  // ── Montes de sucata solta ──────────────────────────────────────────────
  const heaps: [number, number, number, number][] = [
    [-11.5, -13.2, 3.2, 2.4],
    [13.8, 5.5, 2.4, 1.5],
    [-13.6, 10, 3, 2],
    [15.5, -15, 3.4, 3],
    [-28, -4, 6, 5],
    [29, 0, 6, 6],
    [-9, -29, 7, 6],
    [14, -31, 8, 8],
  ];
  const heapMaterial = kit.darkSteel;
  for (const [x, z, r, h] of heaps) {
    add(new THREE.ConeGeometry(r, h, 14, 4).translate(x, GROUND_Y + h / 2 - 0.15, z), heapMaterial);
  }
  kit.scrapFar.forEach(({ geometry, material }) => {
    const placed: THREE.Matrix4[] = [];
    const o = new THREE.Object3D();
    for (const [x, z, r, h] of heaps) {
      for (let i = 0; i < 34; i++) {
        const a = random() * Math.PI * 2;
        const d = Math.sqrt(random()) * r * 1.12;
        o.position.set(x + Math.sin(a) * d, GROUND_Y + Math.max(0.05, h * (1 - d / r)), z + Math.cos(a) * d);
        o.rotation.set(random() * 6, random() * 6, random() * 6);
        o.scale.setScalar(1.1 + random() * 1.7);
        o.updateMatrix();
        placed.push(o.matrix.clone());
      }
    }
    for (let i = 0; i < 26; i++) {
      const a = random() * Math.PI * 2;
      const d = ARENA_RADIUS + 1.6 + random() * 9;
      o.position.set(Math.sin(a) * d, GROUND_Y + 0.1, Math.cos(a) * d);
      o.rotation.set(random() * 0.6, random() * 6, random() * 0.6);
      o.scale.setScalar(0.8 + random() * 0.9);
      o.updateMatrix();
      placed.push(o.matrix.clone());
    }
    const mesh = new THREE.InstancedMesh(geometry, material, placed.length);
    placed.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.receiveShadow = true;
    yard.add(mesh);
  });

  // ── Contêineres ─────────────────────────────────────────────────────────
  const container = (x: number, y: number, z: number, turn: number, color: number) => {
    const g: THREE.BufferGeometry[] = [box(7, 2.7, 2.7)];
    for (let i = 0; i < 17; i++) {
      for (const s of [-1, 1]) g.push(box(0.2, 2.35, 0.1, -3.2 + i * 0.4, 0, s * 1.37));
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) g.push(box(0.22, 2.8, 0.22, sx * 3.45, 0, sz * 1.32));
    }
    add(merge(g).rotateY(turn).translate(x, GROUND_Y + 1.4 + y, z), kit.paintOf(color));
  };
  container(-20, 0, -9.5, 1.2, 0xb8482f);
  container(-20.3, 2.75, -9.2, 1.27, 0x2c7a86);
  container(9, 0, -21, 0.1, 0x3d7c5f);
  container(24, 0, -9, 1.5, 0xd19a2a);

  // ── Postes de luz ───────────────────────────────────────────────────────
  const poles: THREE.BufferGeometry[] = [];
  const lamps: THREE.BufferGeometry[] = [];
  for (const [x, z] of [
    [-13, -4],
    [13.5, -6],
    [-12, 13],
    [13, 13],
  ] as const) {
    const face = Math.atan2(-x, -z);
    poles.push(new THREE.CylinderGeometry(0.09, 0.14, 9, 10).translate(x, GROUND_Y + 4.5, z));
    poles.push(box(1.5, 0.12, 0.12).rotateY(face).translate(x, GROUND_Y + 8.9, z));
    for (const s of [-0.5, 0.5]) {
      const ox = x + Math.cos(face) * s;
      const oz = z - Math.sin(face) * s;
      poles.push(box(0.62, 0.46, 0.3).rotateX(0.6).rotateY(face).translate(ox, GROUND_Y + 9.1, oz));
      lamps.push(box(0.5, 0.34, 0.04, 0, 0, 0.16).rotateX(0.6).rotateY(face).translate(ox, GROUND_Y + 9.1, oz));
    }
  }
  add(merge(poles), kit.darkSteel);
  add(merge(lamps), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.6, 1.7) }), false, false);

  yard.add(buildSky());
  return yard;
}

export const SUN_DIRECTION = new THREE.Vector3(-0.62, 0.62, 0.36).normalize();

function buildSky(): THREE.Mesh {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(140, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { sun: { value: new THREE.Vector3(-0.7, 0.13, -0.7).normalize() } },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 sun;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 low = vec3(0.90, 0.43, 0.16);
          vec3 mid = vec3(0.56, 0.42, 0.34);
          vec3 top = vec3(0.07, 0.20, 0.30);
          vec3 c = mix(low, mid, smoothstep(0.0, 0.2, h));
          c = mix(c, top, smoothstep(0.12, 0.7, h));
          vec2 uv = d.xz / (h + 0.18) * 1.6;
          float cloud = noise(uv) * 0.55 + noise(uv * 2.3) * 0.3 + noise(uv * 5.1) * 0.15;
          c = mix(c, vec3(1.0, 0.78, 0.58), smoothstep(0.5, 0.85, cloud) * 0.45 * smoothstep(0.02, 0.2, h));
          float s = max(dot(d, sun), 0.0);
          c += vec3(1.0, 0.62, 0.3) * (pow(s, 10.0) * 0.22 + pow(s, 900.0) * 4.0);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  sky.name = 'sky';
  return sky;
}

/** Triturador ao lado da plataforma: funil com dois rolos dentados. */
export class Crusher {
  readonly root = new THREE.Group();
  private readonly rollers: THREE.Mesh[] = [];
  private readonly beacon: THREE.Mesh;
  private readonly beaconMaterial = new THREE.MeshBasicMaterial({ color: 0xff7a1a });
  private busy = 0;

  constructor(kit: Kit) {
    this.root.position.set(CRUSHER.x, GROUND_Y, CRUSHER.z);
    this.root.rotation.y = -0.65;
    const red = kit.paintOf(0xb93c28);
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    const hopper = new THREE.CylinderGeometry(2.75, 1.9, 1.35, 4, 1, true).rotateY(Math.PI / 4).translate(0, 2.35, 0);
    const hopperMesh = add(hopper, red.clone());
    (hopperMesh.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    add(
      merge([
        box(2.9, 1.7, 0.22, 0, 0.85, 1.35),
        box(2.9, 1.7, 0.22, 0, 0.85, -1.35),
        box(0.22, 1.7, 2.9, 1.35, 0.85, 0),
        box(0.22, 1.7, 2.9, -1.35, 0.85, 0),
        box(1.1, 1.2, 1.3, 2.1, 0.6, 0),
      ]),
      kit.paintOf(0x2f6f64),
    );
    const rim: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) rim.push(box(4.05, 0.24, 0.16, 0, 3.02, 1.94).rotateY((i * Math.PI) / 2));
    add(merge(rim), kit.hazardMaterial);

    const teeth: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.4, 0.4, 2.6, 18).rotateX(Math.PI / 2)];
    for (let d = 0; d < 7; d++) {
      for (let i = 0; i < 7; i++) {
        teeth.push(
          new THREE.ConeGeometry(0.15, 0.36, 4)
            .translate(0, 0.52, 0)
            .rotateZ((i / 7) * Math.PI * 2 + d * 0.4)
            .translate(0, 0, -1.1 + d * 0.36),
        );
      }
    }
    const roller = merge(teeth);
    for (const x of [-0.62, 0.62]) {
      const mesh = add(roller, kit.steel);
      mesh.position.set(x, 1.75, 0);
      this.rollers.push(mesh);
    }
    this.beacon = add(new THREE.SphereGeometry(0.17, 14, 10), this.beaconMaterial);
    this.beacon.position.set(1.95, 3.32, 1.95);
    this.beacon.castShadow = false;
    add(new THREE.CylinderGeometry(0.2, 0.22, 0.12, 14).translate(1.95, 3.18, 1.95), kit.darkSteel);
  }

  chew(): void {
    this.busy = 1.6;
  }

  update(dt: number, time: number): void {
    this.busy = Math.max(0, this.busy - dt);
    const speed = this.busy > 0 ? 9 : 1.3;
    this.rollers[0]!.rotation.z -= dt * speed;
    this.rollers[1]!.rotation.z += dt * speed;
    const shake = this.busy > 0 ? 0.045 : 0;
    this.root.position.x = CRUSHER.x + Math.sin(time * 71) * shake;
    this.root.position.z = CRUSHER.z + Math.cos(time * 63) * shake;
    const on = this.busy > 0 ? (Math.sin(time * 24) > 0 ? 5 : 0.4) : 0.8;
    this.beaconMaterial.color.setRGB(on, on * 0.38, on * 0.06);
  }
}

export interface PostView {
  root: THREE.Group;
  lamp: THREE.MeshBasicMaterial;
}

export function buildPost(kit: Kit): PostView {
  const root = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  const hazard = kit.hazardMaterial;
  add(new THREE.CylinderGeometry(0.1, 0.1, 1.75, 16).translate(0, 0.87, 0), kit.steel);
  add(new THREE.CylinderGeometry(0.135, 0.135, 0.5, 16).translate(0, 1.08, 0), kit.rubber);
  add(new THREE.CylinderGeometry(0.145, 0.16, 0.42, 16).translate(0, 0.42, 0), hazard);
  add(new THREE.CylinderGeometry(0.34, 0.4, 0.09, 20).translate(0, 0.045, 0), kit.darkSteel);
  add(new THREE.CylinderGeometry(0.15, 0.13, 0.1, 16).translate(0, 1.78, 0), kit.darkSteel);
  const lamp = new THREE.MeshBasicMaterial({ color: 0x55ff99 });
  const bulb = add(new THREE.SphereGeometry(0.115, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 1.83, 0), lamp);
  bulb.castShadow = false;
  return { root, lamp };
}

/** Guindaste de torre: a lança gira e o carrinho corre para ficar sobre o ímã. */
export class Crane {
  readonly root = new THREE.Group();
  private readonly slew = new THREE.Group();
  private readonly trolley: THREE.Mesh;
  static readonly BASE = new THREE.Vector3(-12.5, GROUND_Y, -12.5);
  static readonly JIB_Y = 14.6;

  constructor(kit: Kit) {
    const yellow = kit.paintOf(0xe8a91f);
    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.root.position.copy(Crane.BASE);
    const height = Crane.JIB_Y - GROUND_Y;
    add(this.root, lattice(height, 1.5, 11, 0.13), yellow);
    add(this.root, box(3.4, 0.6, 3.4, 0, 0.3, 0), kit.paintOf(0x8d9791, 1, 0));
    this.slew.position.y = height;
    this.root.add(this.slew);
    add(this.slew, lattice(27, 0.95, 20, 0.085).rotateX(Math.PI / 2).translate(0, 0.2, 0), yellow);
    add(this.slew, lattice(6.5, 0.95, 5, 0.085).rotateX(-Math.PI / 2).translate(0, 0.2, 0), yellow);
    add(this.slew, box(1.7, 1.6, 1.3, 0, -0.3, -5.6), kit.paintOf(0x8d9791, 1, 0));
    add(this.slew, merge([box(1.25, 1.35, 1.5, 1.2, 0.1, 0.4), box(1.9, 0.3, 1.9, 0, -0.35, 0)]), kit.paintOf(0x2f6f64));
    add(this.slew, box(1.05, 0.7, 0.05, 1.2, 0.35, 1.16), new THREE.MeshStandardMaterial({ color: 0x9fd4e0, roughness: 0.1, metalness: 0.6 }));
    this.trolley = add(this.slew, box(0.8, 0.28, 1, 0, -0.42, 0), kit.darkSteel);
  }

  showJib(visible: boolean): void {
    this.slew.visible = visible;
  }

  /** Ponta do cabo, no mundo. */
  aim(x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const dx = x - this.root.position.x;
    const dz = z - this.root.position.z;
    this.slew.rotation.y = Math.atan2(dx, dz);
    this.trolley.position.z = Math.hypot(dx, dz);
    return out.set(x, Crane.JIB_Y - 0.55, z);
  }
}

function lattice(length: number, width: number, bays: number, thickness: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const w = width / 2;
  const corners = [
    [-w, -w],
    [w, -w],
    [w, w],
    [-w, w],
  ] as const;
  const at = (c: number, y: number) => new THREE.Vector3(corners[c % 4]![0], y, corners[c % 4]![1]);
  for (let c = 0; c < 4; c++) {
    parts.push(strut(at(c, 0), at(c, length), thickness));
    for (let b = 0; b < bays; b++) {
      const y0 = (b / bays) * length;
      const y1 = ((b + 1) / bays) * length;
      parts.push(strut(at(c + (b % 2), y0), at(c + 1 - (b % 2), y1), thickness * 0.55));
      parts.push(strut(at(c, y1), at(c + 1, y1), thickness * 0.55));
    }
  }
  return merge(parts);
}
