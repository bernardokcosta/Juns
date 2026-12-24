import * as THREE from 'three';
import { LINHA } from '@juns/engine';
import { t } from '../i18n';
import { box, merge, strut, type Kit } from './kit';
import { planks, seeded, YARD, yardFloor, type SurfaceMaps } from './textures';

const { COVERS, EYE, GOAL_Z } = LINHA;
type Cover = (typeof COVERS)[number];

/** Piso da guarita, no alto da torre. */
export const NEST_Y = EYE.y - 1.86;
/** Frente da torre, onde fica a porta. */
export const DOOR_Z = EYE.z + 1;
const WALL_X = 7.6;
const WALL_H = 5.4;

/** Cobertura alta: some um pouco quando fica entre a câmera e quem está jogando. */
export interface Tall {
  cover: Cover;
  materials: THREE.Material[];
  opacity: number;
}

export const paintedYard = (pixelsPerMeter: number): SurfaceMaps => yardFloor(Math.round(pixelsPerMeter * 0.72), GOAL_Z, t('oRun'));

export interface Yard {
  root: THREE.Group;
  floor: THREE.MeshStandardMaterial;
  /** Partes da torre que ficariam na frente dos olhos do atirador. */
  nest: THREE.Group;
  tall: Tall[];
}

/** O pátio da Linha de Tiro: tudo parado, em poucas chamadas de desenho. */
export function buildYard(kit: Kit, pixelsPerMeter: number): Yard {
  const root = new THREE.Group();
  const nest = new THREE.Group();
  const random = seeded(19);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = root, cast = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ── Chão e muros ────────────────────────────────────────────────────────
  const { width, depth, z: middle } = YARD;
  const floor = new THREE.MeshStandardMaterial({ ...paintedYard(pixelsPerMeter), color: 0xb9b8b2, roughness: 0.95, metalness: 0.05, bumpScale: 1.6 });
  add(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2).translate(0, 0, middle), floor, root, false);
  add(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2).translate(0, -0.03, 0), kit.black, root, false);
  const wall = (w: number, turn: number, x: number, z: number) => {
    const g = new THREE.PlaneGeometry(w, WALL_H);
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 6, (uv.getY(i) * WALL_H) / 6);
    return g.translate(0, WALL_H / 2, 0).rotateY(turn).translate(x, 0, z);
  };
  const concrete = new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0xb8b9b4, roughness: 1, bumpScale: 2 });
  const from = middle - depth / 2;
  const to = middle + depth / 2;
  add(
    merge([wall(depth, Math.PI / 2, -WALL_X, middle), wall(depth, -Math.PI / 2, WALL_X, middle), wall(width, 0, 0, from), wall(width, Math.PI, 0, to)]),
    concrete,
    root,
    false,
  );
  const posts: THREE.BufferGeometry[] = [];
  const wires: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const x = s * WALL_X;
    for (let z = from; z <= to; z += 4) {
      posts.push(box(0.34, WALL_H + 0.1, 0.5, s * (WALL_X - 0.08), WALL_H / 2, z));
      posts.push(strut(new THREE.Vector3(x, WALL_H, z), new THREE.Vector3(x - s * 0.55, WALL_H + 0.75, z), 0.06));
    }
    // Concertina no alto do muro.
    const turns = depth * 2.4;
    const coil = new THREE.CatmullRomCurve3(
      Array.from({ length: Math.round(turns * 5) }, (_, i) => {
        const k = i / (turns * 5);
        const a = k * turns * Math.PI * 2;
        return new THREE.Vector3(x - s * 0.35 + Math.cos(a) * 0.3, WALL_H + 0.45 + Math.sin(a) * 0.3, from + k * depth);
      }),
    );
    wires.push(new THREE.TubeGeometry(coil, Math.round(turns * 5), 0.014, 3));
  }
  add(merge(posts), kit.paintOf(0x55534c, 0.95, 0.2));
  add(merge(wires), kit.steel, root, false);

  // ── Coberturas ──────────────────────────────────────────────────────────
  const wood = new THREE.MeshStandardMaterial({ map: planks(), color: 0xb5a78e, roughness: 0.95 });
  const batten = new THREE.MeshStandardMaterial({ map: wood.map, color: 0x8d7c62, roughness: 0.95 });
  const barrier: THREE.BufferGeometry[] = [];
  const rebar: THREE.BufferGeometry[] = [];
  const pipes: THREE.BufferGeometry[] = [];
  const tall: Tall[] = [];
  const paints = [0x7c3a2a, 0x3e5a66, 0x6b6640, 0x7a5a2c, 0x4a5a48];
  const addTall = (cover: Cover, parts: [THREE.BufferGeometry, THREE.Material][]) => {
    const materials = parts.map(([geometry, material]) => {
      const own = material.clone();
      add(geometry, own);
      return own;
    });
    tall.push({ cover, materials, opacity: 1 });
  };
  const cars: Cover[] = [];
  for (const b of COVERS) {
    const [w, d, h] = [b.halfX * 2, b.halfZ * 2, b.height];
    if (b.kind === 'wall') {
      const shape = new THREE.Shape([
        [-0.5, 0], [0.5, 0], [0.5, 0.16], [0.24, 0.42], [0.2, 1], [-0.2, 1], [-0.24, 0.42], [-0.5, 0.16],
      ].map(([x, y]) => new THREE.Vector2(x! * d, y! * h)));
      const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false }).rotateY(Math.PI / 2).translate(b.x - b.halfX, 0, b.z);
      barrier.push(g);
      for (let i = 0; i < 5; i++) {
        const x = b.x + (random() - 0.5) * w * 0.85;
        rebar.push(strut(new THREE.Vector3(x, h - 0.05, b.z), new THREE.Vector3(x + (random() - 0.5) * 0.25, h + 0.12 + random() * 0.16, b.z + (random() - 0.5) * 0.2), 0.022));
      }
    } else if (b.kind === 'crates') {
      const rows = Math.round(h / 0.85);
      const crates: THREE.BufferGeometry[] = [];
      const battens: THREE.BufferGeometry[] = [];
      for (let i = 0; i < rows; i++) {
        const [cw, ch, cd] = [w * (0.97 - i * 0.02), h / rows, d * (0.97 - i * 0.02)];
        const turn = (random() - 0.5) * 0.09;
        const place = (g: THREE.BufferGeometry) => g.rotateY(turn).translate(b.x, ch * (i + 0.5), b.z);
        crates.push(place(new THREE.BoxGeometry(cw - 0.06, ch - 0.02, cd - 0.06)));
        const bars: THREE.BufferGeometry[] = [];
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) bars.push(box(0.09, ch - 0.01, 0.09, (sx * (cw - 0.08)) / 2, 0, (sz * (cd - 0.08)) / 2));
        for (const sy of [-1, 1]) for (const sz of [-1, 1]) bars.push(box(cw, 0.09, 0.05, 0, (sy * (ch - 0.11)) / 2, (sz * (cd - 0.04)) / 2));
        battens.push(place(merge(bars)));
      }
      addTall(b, [[merge(crates), wood], [merge(battens), batten]]);
    } else if (b.kind === 'pipe') {
      const r = h / 2;
      const shape = new THREE.Shape();
      shape.absarc(0, 0, r, 0, Math.PI * 2);
      const hole = new THREE.Path();
      hole.absarc(0, 0, r - 0.09, 0, Math.PI * 2, true);
      shape.holes.push(hole);
      pipes.push(new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false, curveSegments: 22 }).rotateY(Math.PI / 2).translate(b.x - b.halfX, r, b.z));
    } else if (b.kind === 'container') {
      const frames: THREE.BufferGeometry[] = [];
      const paint = kit.paintOf(paints[tall.length % paints.length]!, 0.85, 0.35);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) frames.push(box(0.12, h, 0.12, b.x + sx * (b.halfX - 0.05), h / 2, b.z + sz * (b.halfZ - 0.05)));
      for (const y of [0.06, h - 0.06]) {
        for (const sz of [-1, 1]) frames.push(box(w, 0.12, 0.1, b.x, y, b.z + sz * (b.halfZ - 0.04)));
        for (const sx of [-1, 1]) frames.push(box(0.1, 0.12, d, b.x + sx * (b.halfX - 0.04), y, b.z));
      }
      addTall(b, [[corrugated(w, h, d).translate(b.x, 0, b.z), paint], [merge(frames), kit.paintOf(0x35332f, 0.85, 0.5)]]);
    } else cars.push(b);
  }
  add(merge(barrier), new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0xd2d0c6, roughness: 1, bumpScale: 2 }));
  add(merge(rebar), kit.paintOf(0x6e3a26, 0.8, 0.5));
  add(merge(pipes), new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0xa9aaa4, roughness: 1, side: THREE.DoubleSide }));
  cars.forEach((b, i) => {
    const car = wreck(kit, b, [0x6b3527, 0x51605f, 0x6a604a][i % 3]!);
    car.position.set(b.x, 0, b.z);
    if (i % 2) car.rotation.y = Math.PI;
    root.add(car);
  });

  // ── Torre ───────────────────────────────────────────────────────────────
  const towerWall = new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0x9d9c95, roughness: 1, bumpScale: 2 });
  const body = new THREE.BoxGeometry(3.4, NEST_Y, 3).translate(0, NEST_Y / 2, DOOR_Z - 1.5);
  add(body, towerWall, nest);
  add(merge([box(3.9, 0.2, 3.4, 0, NEST_Y - 0.1, DOOR_Z - 1.5), box(1.5, 0.14, 0.7, 0, 0.07, DOOR_Z + 0.35)]), kit.paintOf(0x4a4943, 0.95, 0.3), nest);
  add(box(1.16, 2.25, 0.1, 0, 1.2, DOOR_Z + 0.02), kit.paintOf(0x5e2418, 0.8, 0.5), nest);
  add(
    merge([box(1.42, 0.13, 0.2, 0, 2.4, DOOR_Z + 0.05), box(0.13, 2.4, 0.2, -0.65, 1.2, DOOR_Z + 0.05), box(0.13, 2.4, 0.2, 0.65, 1.2, DOOR_Z + 0.05)]),
    kit.hazardMaterial,
    nest,
  );
  const cabin: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) for (const z of [DOOR_Z - 0.12, DOOR_Z - 2.8]) cabin.push(box(0.12, 2.75, 0.12, sx * 1.72, NEST_Y + 1.37, z));
  cabin.push(box(4.4, 0.12, 3.8, 0, NEST_Y + 2.78, DOOR_Z - 1.45), box(3.5, 0.06, 0.06, 0, NEST_Y + 0.95, DOOR_Z - 2.8));
  for (const sx of [-1, 1]) cabin.push(box(0.06, 0.06, 2.7, sx * 1.72, NEST_Y + 0.95, DOOR_Z - 1.45), box(0.05, 0.9, 2.7, sx * 1.72, NEST_Y + 0.45, DOOR_Z - 1.45));
  add(merge(cabin), kit.paintOf(0x3d3f3a, 0.85, 0.5), nest);
  const bags: THREE.BufferGeometry[] = [];
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 7 - row; i++) {
      bags.push(
        new THREE.SphereGeometry(0.26, 12, 8)
          .scale(1, 0.42, 0.62)
          .rotateY((random() - 0.5) * 0.3)
          .translate(-1.5 + i * 0.5 + row * 0.25, NEST_Y + 0.1 + row * 0.19, DOOR_Z + 0.02),
      );
    }
  }
  add(merge(bags), kit.burlap, nest);
  root.add(nest);

  // ── Restos ──────────────────────────────────────────────────────────────
  kit.scrap.forEach(({ geometry, material }) => {
    const placed: THREE.Matrix4[] = [];
    const o = new THREE.Object3D();
    for (let i = 0; i < 26; i++) {
      o.position.set((random() < 0.5 ? -1 : 1) * (6.3 + random() * 1.1), 0.05 + random() * 0.06, from + 2 + random() * (depth - 4));
      o.rotation.set(random() * 6, random() * 6, random() * 6);
      o.scale.setScalar(0.4 + random() * 0.5);
      o.updateMatrix();
      placed.push(o.matrix.clone());
    }
    const mesh = new THREE.InstancedMesh(geometry, material, placed.length);
    placed.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  });
  return { root, floor, nest, tall };
}

/** Caixa de chapa ondulada. */
function corrugated(w: number, h: number, d: number): THREE.BufferGeometry {
  const side = (length: number) => {
    const n = Math.max(4, Math.round(length / 0.055));
    const g = new THREE.PlaneGeometry(length, h - 0.1, n, 1);
    const p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) p.setZ(i, [0, 0, -0.05, -0.05][(i % (n + 1)) % 4]!);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    return flat;
  };
  const y = h / 2;
  return merge([
    side(w).translate(0, y, d / 2 - 0.02),
    side(w).rotateY(Math.PI).translate(0, y, -d / 2 + 0.02),
    side(d).rotateY(Math.PI / 2).translate(w / 2 - 0.02, y, 0),
    side(d).rotateY(-Math.PI / 2).translate(-w / 2 + 0.02, y, 0),
    box(w - 0.04, 0.06, d - 0.04, 0, h - 0.05, 0),
  ]);
}

/** Carro queimado, comprido no eixo x. */
function wreck(kit: Kit, b: Cover, color: number): THREE.Group {
  const car = new THREE.Group();
  const [L, H, W] = [b.halfX * 2, b.height, b.halfZ * 2];
  const profile = (points: [number, number][], width: number) =>
    new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2((x - 0.5) * L, y * H))), {
      depth: width - 0.12,
      bevelSize: 0.06,
      bevelThickness: 0.06,
      bevelSegments: 2,
    }).translate(0, 0, -(width - 0.12) / 2);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    car.add(mesh);
  };
  const paint = kit.paintOf(color, 0.9, 0.45);
  add(
    merge([
      profile([[0.02, 0.2], [0.98, 0.2], [0.985, 0.5], [0.76, 0.6], [0.2, 0.62], [0.02, 0.56]], W * 0.96),
      profile([[0.2, 0.6], [0.76, 0.6], [0.62, 0.94], [0.32, 0.95]], W * 0.8),
    ]),
    paint,
  );
  add(
    merge([
      profile([[0.25, 0.64], [0.45, 0.64], [0.45, 0.88], [0.345, 0.88]], W * 0.83),
      profile([[0.49, 0.64], [0.69, 0.64], [0.605, 0.88], [0.49, 0.88]], W * 0.83),
      box(0.03, H * 0.24, W * 0.62, L * 0.205, H * 0.76, 0).rotateZ(0),
    ]),
    kit.black,
  );
  const wheels: THREE.BufferGeometry[] = [];
  for (const x of [-0.3, 0.31]) for (const s of [-1, 1]) wheels.push(new THREE.TorusGeometry(0.25, 0.1, 8, 20).translate(x * L, 0.32, s * (W / 2 - 0.12)));
  add(merge(wheels), kit.rubber);
  add(merge([box(0.1, 0.13, W * 0.92, L / 2 - 0.01, H * 0.3, 0), box(0.1, 0.13, W * 0.92, -L / 2 + 0.01, H * 0.32, 0)]), kit.darkSteel);
  return car;
}

/** O fuzil, apontando para +Z a partir do olho. */
export function buildRifle(kit: Kit): THREE.Group {
  const rifle = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    rifle.add(mesh);
  };
  const tube = (r: number, length: number, y: number, z: number) => new THREE.CylinderGeometry(r, r, length, 14).rotateX(Math.PI / 2).translate(0, y, z);
  add(merge([tube(0.022, 1.0, -0.1, 0.95), tube(0.036, 0.2, -0.1, 1.48), box(0.06, 0.09, 0.5, 0, -0.11, 0.3), box(0.02, 0.02, 0.12, 0.06, -0.08, 0.2)]), kit.darkSteel);
  add(merge([tube(0.035, 0.36, 0, 0.25), tube(0.05, 0.1, 0, 0.46), tube(0.045, 0.08, 0, 0.06)]), kit.rubber);
  add(merge([box(0.055, 0.12, 0.42, 0, -0.19, -0.12), box(0.05, 0.06, 0.5, 0, -0.16, 0.55), box(0.045, 0.16, 0.06, 0, -0.24, 0.12)]), kit.leather);
  return rifle;
}
