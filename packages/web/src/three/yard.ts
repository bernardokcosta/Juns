import * as THREE from 'three';
import { LINHA } from '@juns/engine';
import { t } from '../i18n';
import { box, merge, slab, strut, type Kit } from './kit';
import { noise3 } from './sdf';
import { asphalt, finishLine, planks, puddle, seeded, softDot, splat, YARD, yardArrow, yardWord } from './textures';

const { COVERS, EYE, GOAL_Z } = LINHA;
type Cover = (typeof COVERS)[number];

/** Piso da guarita, no alto da torre. */
export const NEST_Y = EYE.y - 1.86;
/** Frente da torre, onde fica a porta. */
export const DOOR_Z = EYE.z + 1;
/** Centro do alçapão, atrás do atirador, e metade do lado dele. */
export const HATCH_Z = EYE.z - 1.62;
const HATCH = 0.46;
/** Holofote que segue a mira. Junto do olho do atirador: o que ele ilumina é o que o tiro alcança. */
export const BEAM = { x: 0.32, y: EYE.y + 0.44, z: DOOR_Z + 0.3 } as const;
/** Altura dos sacos de areia. */
export const PARAPET = NEST_Y + 0.9;
/** Distância do corpo do atirador até a luneta. */
export const STANCE = 0.42;
export const WALL_X = 12.55;
const WALL_H = 5.4;
/** Refletores dos muros, alternando os lados: a lâmpada fica em (x, LAMP_Y, z). */
export const LAMP_Y = 4.78;
export const LAMPS: readonly { x: number; z: number }[] = Array.from({ length: 10 }, (_, i) => ({ x: (i % 2 ? 1 : -1) * (WALL_X - 0.75), z: 67 - i * 11 }));

/** Cobertura alta: some um pouco quando fica entre a câmera e quem está jogando. */
export interface Tall {
  cover: Cover;
  /** Inteira, a peça usa o material comum do pátio, e trocar menos de material alivia o celular. */
  parts: { mesh: THREE.Mesh; solid: THREE.MeshStandardMaterial; faded: THREE.MeshStandardMaterial }[];
  opacity: number;
}

const quality = (pixelsPerMeter: number) => (pixelsPerMeter > 60 ? 1024 : 512);

export interface Yard {
  root: THREE.Group;
  /** A ordem pintada no chão, refeita quando o idioma muda. */
  words: THREE.MeshStandardMaterial;
  /** Porta da torre e tampa do alçapão, já com o eixo na dobradiça. */
  door: THREE.Group;
  hatch: THREE.Group;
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
  const from = middle - depth / 2;
  const to = middle + depth / 2;
  const tar = asphalt(quality(pixelsPerMeter));
  const floor = new THREE.MeshStandardMaterial({ ...tar, vertexColors: true, color: 0xb9b8b2, roughness: 0.95, metalness: 0.05, bumpScale: 1 });
  {
    const g = new THREE.PlaneGeometry(width, depth, 32, 149).rotateX(-Math.PI / 2).translate(0, 0, middle);
    const p = g.attributes.position!;
    const uv = g.attributes.uv!;
    const tone: number[] = [];
    for (let i = 0; i < p.count; i++) {
      const [x, z] = [p.getX(i), p.getZ(i)];
      uv.setXY(i, x / 5.5, z / 5.5);
      // Manchas grandes, para o mosaico não aparecer, e sujeira junto dos muros.
      const v = 0.62 + noise3(x * 0.22 + 7, 0, z * 0.22) * 0.55 + noise3(x * 0.8, 3, z * 0.8) * 0.2;
      const edge = 1 - 0.55 * Math.max(0, (Math.abs(x) - WALL_X + 1.6) / 1.6);
      tone.push(v * edge, v * edge * 0.985, v * edge * 0.95);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(tone, 3));
    add(g, floor, root, false);
  }
  add(new THREE.PlaneGeometry(200, 200).rotateX(-Math.PI / 2).translate(0, -0.03, 0), kit.black, root, false);

  // Tinta, poças e sangue velho são decalques: nítidos de perto e baratos.
  const flat = (w: number, d: number, x: number, z: number, turn = 0) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).rotateY(turn).translate(x, 0.004, z);
  const decal = (geometry: THREE.BufferGeometry, material: THREE.Material, order: number) => {
    const mesh = add(geometry, material, root, false);
    mesh.renderOrder = order;
    return mesh;
  };
  const onFloor = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 } as const;
  const words = new THREE.MeshStandardMaterial({ map: yardWord(t('oRun')), roughness: 0.95, ...onFloor });
  decal(merge([flat(10, 3.2, 0, 67), flat(10, 3.2, 0, 28), flat(10, 3.2, 0, -10)]), words, 1);
  const arrows = new THREE.MeshStandardMaterial({ map: yardArrow(), roughness: 0.95, ...onFloor });
  decal(merge([[-5.6, 57], [5.8, 52], [-0.4, 43], [6, 34], [-6, 21], [2, 10], [-6, -1.2], [5.8, -8], [-5.4, -20.4], [1.6, -29]].map(([x, z]) => flat(1.7, 2.1, x!, z!))), arrows, 1);
  const line = new THREE.MeshStandardMaterial({ map: finishLine(), roughness: 0.95, ...onFloor });
  decal(flat(WALL_X * 2, 0.7, 0, GOAL_Z), line, 1);
  const pools: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 64; i++) {
    const s = 1.6 + random() * 3.6;
    pools.push(flat(s, s * (0.6 + random() * 0.5), (random() - 0.5) * width * 0.92, from + random() * depth, random() * 6));
  }
  decal(merge(pools), new THREE.MeshStandardMaterial({ alphaMap: puddle(), color: 0x23282c, roughness: 0.46, metalness: 0, opacity: 0.8, ...onFloor }), 2);
  const gore: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 48; i++) {
    const s = 0.7 + random() * 2.1;
    gore.push(flat(s, s, (random() - 0.5) * 19, GOAL_Z - 1 + random() * random() * 96, random() * 6));
  }
  decal(merge(gore), new THREE.MeshStandardMaterial({ map: splat(5), color: 0x3a0a06, roughness: 0.75, opacity: 0.8, ...onFloor }), 2);

  const wall = (w: number, turn: number, x: number, z: number) => {
    const g = new THREE.PlaneGeometry(w, WALL_H);
    const uv = g.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 6, (uv.getY(i) * WALL_H) / 6);
    return g.translate(0, WALL_H / 2, 0).rotateY(turn).translate(x, 0, z);
  };
  const concrete = new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0xb8b9b4, roughness: 1, bumpScale: 2 });
  add(
    merge([wall(depth, Math.PI / 2, -WALL_X, middle), wall(depth, -Math.PI / 2, WALL_X, middle), wall(width, 0, 0, from), wall(width, Math.PI, 0, to)]),
    concrete,
    root,
    false,
  );
  const posts: THREE.BufferGeometry[] = [];
  const wires: THREE.BufferGeometry[] = [];
  const caps: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const x = s * WALL_X;
    caps.push(box(0.42, 0.14, depth, x + s * 0.1, WALL_H + 0.04, middle), box(0.12, 0.3, depth, x - s * 0.04, 0.15, middle));
    for (let z = from; z <= to; z += 4.1) {
      posts.push(box(0.3, WALL_H, 0.5, s * (WALL_X - 0.06), WALL_H / 2, z), box(0.44, 0.5, 0.64, s * (WALL_X - 0.06), 0.25, z));
      posts.push(strut(new THREE.Vector3(x, WALL_H, z), new THREE.Vector3(x - s * 0.55, WALL_H + 0.75, z), 0.06));
    }
    // Concertina no alto do muro.
    const turns = depth * 1.7;
    const coil = new THREE.CatmullRomCurve3(
      Array.from({ length: Math.round(turns * 5) }, (_, i) => {
        const k = i / (turns * 5);
        const a = k * turns * Math.PI * 2;
        return new THREE.Vector3(x - s * 0.35 + Math.cos(a) * 0.3, WALL_H + 0.45 + Math.sin(a) * 0.3, from + k * depth);
      }),
    );
    wires.push(new THREE.TubeGeometry(coil, Math.round(turns * 5), 0.014, 3));
  }
  add(merge([...posts, ...caps]), kit.paintOf(0x55534c, 0.95, 0.2));
  add(merge(wires), kit.steel, root, false);

  // Refletores de sódio: braço, refletor, lente e uma poça de luz pintada no chão.
  const arms: THREE.BufferGeometry[] = [];
  const lenses: THREE.BufferGeometry[] = [];
  const glows: THREE.BufferGeometry[] = [];
  LAMPS.forEach(({ x, z }) => {
    const s = Math.sign(x);
    const wallX = s * WALL_X;
    arms.push(
      strut(new THREE.Vector3(wallX, 4.3, z), new THREE.Vector3(x + s * 0.15, 4.95, z), 0.07),
      box(0.12, 0.6, 0.34, wallX - s * 0.05, 4.4, z),
      box(0.62, 0.2, 0.42, 0, 0, 0).rotateZ(s * 0.42).translate(x + s * 0.02, 4.95, z),
      box(0.72, 0.03, 0.52, 0, 0.12, 0).rotateZ(s * 0.42).translate(x + s * 0.02, 4.95, z),
    );
    // A lâmpada passa da borda do refletor: de qualquer lado se vê de onde a luz sai.
    lenses.push(new THREE.CapsuleGeometry(0.085, 0.24, 4, 12).rotateX(Math.PI / 2).translate(x - s * 0.03, LAMP_Y, z));
    // Grade em volta da lâmpada.
    for (const at of [-0.15, 0, 0.15]) arms.push(new THREE.TorusGeometry(0.13, 0.009, 5, 14).translate(x - s * 0.03, LAMP_Y, z + at));
    glows.push(flat(8.5, 9, x - s * 1.6, z));
  });
  add(merge(arms), kit.paintOf(0x37362f, 0.8, 0.5));
  add(merge(lenses), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 1.9, 0.75) }), root, false);
  const pool = decal(merge(glows), new THREE.MeshBasicMaterial({ map: softDot(), color: 0xff9a45, opacity: 0.17, blending: THREE.AdditiveBlending, ...onFloor }), 3);
  pool.receiveShadow = false;

  // ── Coberturas ──────────────────────────────────────────────────────────
  const wood = new THREE.MeshStandardMaterial({ map: planks(), color: 0xb5a78e, roughness: 0.95 });
  const batten = new THREE.MeshStandardMaterial({ map: wood.map, color: 0x8d7c62, roughness: 0.95 });
  const barrier: THREE.BufferGeometry[] = [];
  const rebar: THREE.BufferGeometry[] = [];
  const pipes: THREE.BufferGeometry[] = [];
  const tall: Tall[] = [];
  const paints = [0x7c3a2a, 0x3e5a66, 0x6b6640, 0x7a5a2c, 0x4a5a48];
  const addTall = (cover: Cover, parts: [THREE.BufferGeometry, THREE.MeshStandardMaterial][]) => {
    tall.push({
      cover,
      opacity: 1,
      parts: parts.map(([geometry, solid]) => {
        const faded = solid.clone();
        faded.transparent = true;
        faded.depthWrite = false;
        // Fica na cena, escondida, para ser preparada com o resto: montada só quando a câmera passa atrás dela, trava a tela.
        add(geometry, faded).visible = false;
        return { mesh: add(geometry, solid), solid, faded };
      }),
    });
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
      const paint = kit.paintOf(paints[tall.length % paints.length]!, 0.95, 0.12);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) frames.push(box(0.12, h, 0.12, b.x + sx * (b.halfX - 0.05), h / 2, b.z + sz * (b.halfZ - 0.05)));
      for (const y of [0.06, h - 0.06]) {
        for (const sz of [-1, 1]) frames.push(box(w, 0.12, 0.1, b.x, y, b.z + sz * (b.halfZ - 0.04)));
        for (const sx of [-1, 1]) frames.push(box(0.1, 0.12, d, b.x + sx * (b.halfX - 0.04), y, b.z));
      }
      addTall(b, [[corrugated(w, h, d).translate(b.x, 0, b.z), paint], [merge(frames), kit.paintOf(0x35332f, 0.96, 0.15)]]);
    } else cars.push(b);
  }
  add(merge(barrier), new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0xd2d0c6, roughness: 1, bumpScale: 2 }));
  add(merge(rebar), kit.paintOf(0x6e3a26, 0.8, 0.5));
  add(merge(pipes), new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0xa9aaa4, roughness: 1, side: THREE.DoubleSide }));
  // Uma malha por material para todos os carros: soltos, seriam cinco desenhos por carro em cada passada de sombra.
  const wrecks = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const paint = [0x6b3527, 0x51605f, 0x6a604a].map((color) => kit.paintOf(color, 0.96, 0.12));
  cars.forEach((b, i) => {
    for (const [material, geometry] of wreck(kit, b, paint[i % 3]!)) {
      geometry.rotateY(i % 2 ? Math.PI : 0).translate(b.x, 0, b.z);
      wrecks.set(material, [...(wrecks.get(material) ?? []), geometry]);
    }
  });
  for (const [material, parts] of wrecks) add(merge(parts), material);

  // ── Torre ───────────────────────────────────────────────────────────────
  const towerWall = new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0x9d9c95, roughness: 1, bumpScale: 2 });
  const [W, D] = [3.4, 3.5];
  const [doorW, doorH] = [1.2, 2.3];
  const jamb = (W - doorW) / 2;
  const back = DOOR_Z - D;
  add(
    merge([
      ...[-1, 1].map((s) => slab(jamb, NEST_Y, 0.28).translate(s * (doorW / 2 + jamb / 2), NEST_Y / 2, DOOR_Z - 0.14)),
      slab(doorW, NEST_Y - doorH, 0.28).translate(0, (NEST_Y + doorH) / 2, DOOR_Z - 0.14),
      ...[-1, 1].map((s) => slab(0.24, NEST_Y, D - 0.28).translate(s * (W / 2 - 0.12), NEST_Y / 2, DOOR_Z - 0.28 - (D - 0.28) / 2)),
      slab(W, NEST_Y, 0.24).translate(0, NEST_Y / 2, back + 0.12),
    ]),
    towerWall,
    nest,
  );
  // Lá dentro: chão, escada de marinheiro e quase nenhuma luz.
  add(box(W - 0.4, 0.04, D - 0.4, 0, 0.03, DOOR_Z - D / 2), kit.darkSteel, nest, false);
  const ladder: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) ladder.push(box(0.05, NEST_Y, 0.05, s * 0.26, NEST_Y / 2, HATCH_Z - 0.34));
  for (let y = 0.35; y < NEST_Y; y += 0.33) ladder.push(box(0.52, 0.035, 0.035, 0, y, HATCH_Z - 0.34));
  add(merge(ladder), kit.paintOf(0x7a5a2c, 0.8, 0.5), nest);

  // Laje da guarita com o buraco do alçapão.
  const [x0, z0, z1] = [W / 2 + 0.25, back - 0.2, DOOR_Z + 0.2];
  const [h0, h1] = [HATCH_Z - HATCH, HATCH_Z + HATCH];
  const deck = (xa: number, xb: number, za: number, zb: number) => box(xb - xa, 0.2, zb - za, (xa + xb) / 2, NEST_Y - 0.1, (za + zb) / 2);
  add(
    merge([deck(-x0, -HATCH, z0, z1), deck(HATCH, x0, z0, z1), deck(-HATCH, HATCH, z0, h0), deck(-HATCH, HATCH, h1, z1), box(1.7, 0.14, 0.8, 0, 0.07, DOOR_Z + 0.4)]),
    kit.paintOf(0x4a4943, 0.95, 0.3),
    nest,
  );
  const hatch = new THREE.Group();
  hatch.position.set(0, NEST_Y + 0.02, h0);
  add(merge([box(HATCH * 2 + 0.1, 0.05, HATCH * 2 + 0.06, 0, 0, HATCH), box(0.3, 0.05, 0.05, 0, 0.05, HATCH * 1.7), box(0.09, 0.03, HATCH * 2, 0.3, 0.03, HATCH), box(0.09, 0.03, HATCH * 2, -0.3, 0.03, HATCH)]), kit.paintOf(0x5a4a2c, 0.8, 0.5), hatch);
  nest.add(hatch);

  const door = new THREE.Group();
  door.position.set(-doorW / 2 + 0.03, 0.14, DOOR_Z - 0.06);
  add(
    merge([box(doorW - 0.06, doorH - 0.18, 0.06, doorW / 2 - 0.03, doorH / 2 - 0.09, 0), ...[0.3, 1.05, 1.8].map((y) => box(doorW - 0.1, 0.09, 0.03, doorW / 2 - 0.03, y, 0.04))]),
    kit.paintOf(0x6e2a1a, 0.8, 0.5),
    door,
  );
  add(merge([box(0.05, 0.26, 0.07, doorW - 0.2, 1.08, 0.07), ...[0.35, 1.75].map((y) => box(0.1, 0.16, 0.1, 0, y, 0.02)), box(0.4, 0.16, 0.012, doorW / 2 - 0.03, 1.5, 0.04)]), kit.darkSteel, door);
  nest.add(door);
  add(
    merge([box(doorW + 0.3, 0.15, 0.2, 0, doorH + 0.07, DOOR_Z + 0.04), ...[-1, 1].map((s) => box(0.15, doorH, 0.2, s * (doorW / 2 + 0.07), doorH / 2, DOOR_Z + 0.04))]),
    kit.hazardMaterial,
    nest,
  );
  const cabin: THREE.BufferGeometry[] = [];
  const [front, rear] = [DOOR_Z - 0.12, back + 0.12];
  const roofZ = (front + rear) / 2;
  for (const sx of [-1, 1]) for (const z of [front, rear]) cabin.push(box(0.12, 2.75, 0.12, sx * 1.72, NEST_Y + 1.37, z));
  cabin.push(box(4.4, 0.1, D + 0.9, 0, NEST_Y + 2.78, roofZ), box(3.5, 0.06, 0.06, 0, NEST_Y + 0.95, rear), box(3.5, 0.9, 0.04, 0, NEST_Y + 0.45, rear));
  for (let i = 0; i < 9; i++) cabin.push(box(0.05, 0.05, D + 0.9, -2 + i * 0.5, NEST_Y + 2.85, roofZ));
  for (const sx of [-1, 1]) {
    cabin.push(box(0.06, 0.06, front - rear, sx * 1.72, NEST_Y + 0.95, roofZ), box(0.05, 0.9, front - rear, sx * 1.72, NEST_Y + 0.45, roofZ));
    cabin.push(strut(new THREE.Vector3(sx * 1.72, NEST_Y + 2.1, front), new THREE.Vector3(sx * 1.1, NEST_Y + 2.74, front), 0.07));
  }
  add(merge(cabin), kit.paintOf(0x3d3f3a, 0.85, 0.5), nest);
  // Sacos de areia até a cintura.
  const bags: THREE.BufferGeometry[] = [];
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 6 - (row % 2); i++) {
      const x = -1.42 + i * 0.57 + (row % 2) * 0.285;
      bags.push(sandbag(random).rotateY((random() - 0.5) * 0.2).rotateX((random() - 0.5) * 0.08).translate(x, NEST_Y + 0.105 + row * 0.175, DOOR_Z + 0.02 + (random() - 0.5) * 0.05));
    }
  }
  // Holofote no beiral, de onde sai o facho.
  add(merge([new THREE.CylinderGeometry(0.2, 0.15, 0.34, 18).rotateX(Math.PI / 2 - 0.35).translate(BEAM.x, BEAM.y, BEAM.z - 0.16), box(0.05, NEST_Y + 2.74 - BEAM.y, 0.05, BEAM.x, (NEST_Y + 2.74 + BEAM.y) / 2, BEAM.z - 0.2)]), kit.darkSteel, nest);
  add(new THREE.CircleGeometry(0.17, 20).rotateX(0.35).translate(BEAM.x, BEAM.y - 0.055, BEAM.z + 0.02), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5.2, 3.6) }), nest, false);
  const sack = new THREE.MeshStandardMaterial({ color: 0x6b5e45, roughness: 1, bumpMap: kit.weave, bumpScale: 0.7, vertexColors: true });
  add(merge(bags), sack, nest);
  root.add(nest);

  // ── Restos ──────────────────────────────────────────────────────────────
  kit.scrap.forEach(({ geometry, material }) => {
    const placed: THREE.Matrix4[] = [];
    const o = new THREE.Object3D();
    for (let i = 0; i < 60; i++) {
      o.position.set((random() < 0.5 ? -1 : 1) * (WALL_X - 1.4 + random() * 1.1), 0.05 + random() * 0.06, from + 2 + random() * (depth - 4));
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
  return { root, words, door, hatch, nest, tall };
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
function wreck(kit: Kit, b: Cover, paint: THREE.Material): Map<THREE.Material, THREE.BufferGeometry> {
  const car = new Map<THREE.Material, THREE.BufferGeometry>();
  const [L, H, W] = [b.halfX * 2, b.height, b.halfZ * 2];
  const profile = (points: [number, number][], width: number) =>
    new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2((x - 0.5) * L, y * H))), {
      depth: width - 0.12,
      bevelSize: 0.06,
      bevelThickness: 0.06,
      bevelSegments: 2,
    }).translate(0, 0, -(width - 0.12) / 2);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => car.set(material, geometry);
  // Vidro deitado sobre a frente ou a traseira da cabine, que são inclinadas: de `from` a `to`, com um dedo para fora.
  const pane = (from: [number, number], to: [number, number]) => {
    const [x0, y0, x1, y1] = [(from[0] - 0.5) * L, from[1] * H, (to[0] - 0.5) * L, to[1] * H];
    const long = Math.hypot(x1 - x0, y1 - y0);
    const side = Math.sign(x0);
    const out = 0.062;
    return box(0.02, long * 0.84, W * 0.7, 0, 0, 0)
      .rotateZ(Math.atan2(-(x1 - x0), y1 - y0))
      .translate((x0 + x1) / 2 + (side * out * (y1 - y0)) / long, (y0 + y1) / 2 + (side * out * (x0 - x1)) / long, 0);
  };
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
      pane([0.76, 0.6], [0.62, 0.94]),
      pane([0.2, 0.6], [0.32, 0.95]),
    ]),
    kit.black,
  );
  const wheels: THREE.BufferGeometry[] = [];
  for (const x of [-0.3, 0.31]) for (const s of [-1, 1]) wheels.push(new THREE.TorusGeometry(0.25, 0.1, 8, 20).translate(x * L, 0.32, s * (W / 2 - 0.12)));
  add(merge(wheels), kit.rubber);
  const rims: THREE.BufferGeometry[] = [];
  for (const x of [-0.3, 0.31]) {
    for (const s of [-1, 1]) {
      const at = (g: THREE.BufferGeometry, out: number) => g.rotateX(Math.PI / 2).translate(x * L, 0.32, s * (W / 2 - 0.12 + out));
      rims.push(at(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 18), 0), at(new THREE.CylinderGeometry(0.06, 0.08, 0.07, 10), 0.02));
    }
  }
  add(merge(rims), kit.paintOf(0x4a3a2c, 0.8, 0.6));
  add(merge([box(0.1, 0.13, W * 0.92, L / 2 - 0.01, H * 0.3, 0), box(0.1, 0.13, W * 0.92, -L / 2 + 0.01, H * 0.32, 0)]), kit.darkSteel);
  return car;
}

/** Saco de areia: cheio no meio, com as pontas costuradas e o tecido vincado. */
function sandbag(random: () => number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 20, 12).rotateZ(Math.PI / 2);
  const p = g.attributes.position!;
  const uv = g.attributes.uv!;
  const tone: number[] = [];
  const seed = random() * 40;
  const shade = 0.75 + random() * 0.35;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const round = (v: number, k: number) => Math.sign(v) * Math.abs(v) ** k;
    const end = Math.abs(x) ** 6;
    const n = noise3(x * 2.4 + seed, y * 2.4, z * 2.4) - 0.5;
    const fold = Math.abs(x) > 0.6 ? Math.sin(Math.atan2(y, z) * 9) * 0.05 * (Math.abs(x) - 0.6) : 0;
    const full = 1 + n * 0.16 + fold;
    const px = round(x, 0.72) * 0.29;
    const py = round(y, 0.62) * 0.1 * full * (1 - end * 0.3);
    const pz = round(z, 0.7) * 0.18 * full;
    p.setXYZ(i, px, py, pz);
    uv.setXY(i, px * 7, (pz + py) * 7);
    const c = shade * (0.62 + 0.38 * Math.max(0, y * 0.6 + 0.5)) * (0.86 + n * 0.5);
    tone.push(c, c * 0.97, c * 0.9);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(tone, 3));
  g.computeVertexNormals();
  return g;
}

/** Onde e como as mãos seguram o fuzil, a partir do olho: a direita no cabo, a esquerda em concha sob a telha. */
export const GRIP = {
  R: { at: new THREE.Vector3(0, -0.222, 0.068), thumb: new THREE.Vector3(0, 1, 0.36), fingers: new THREE.Vector3(0, -0.36, 1) },
  L: { at: new THREE.Vector3(0, -0.136, 0.43), thumb: new THREE.Vector3(0.56, 0.1, 0.83), fingers: new THREE.Vector3(-0.83, 0, 0.56) },
} as const;

/** O fuzil, apontando para +Z a partir do olho. */
export function buildRifle(kit: Kit): THREE.Group {
  const rifle = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    rifle.add(mesh);
  };
  const tube = (r: number, length: number, y: number, z: number, r2 = r) => new THREE.CylinderGeometry(r2, r, length, 18).rotateX(Math.PI / 2).translate(0, y, z);
  const shape = (points: [number, number][], width: number) =>
    new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y))), { depth: width - 0.012, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 })
      .translate(0, 0, -(width - 0.012) / 2)
      .rotateY(-Math.PI / 2);
  // Cano, freio de boca, ferrolho, gatilho e trilho.
  add(
    merge([
      tube(0.021, 1.02, -0.1, 0.98, 0.017), tube(0.031, 0.17, -0.1, 1.53), tube(0.036, 0.02, -0.1, 1.46), tube(0.036, 0.02, -0.1, 1.55),
      box(0.05, 0.062, 0.44, 0, -0.105, 0.27), box(0.026, 0.02, 0.4, 0, -0.066, 0.27),
      new THREE.CylinderGeometry(0.008, 0.008, 0.09, 8).rotateZ(1.1).translate(-0.06, -0.115, 0.14), new THREE.SphereGeometry(0.016, 10, 8).translate(-0.102, -0.137, 0.14),
      new THREE.TorusGeometry(0.036, 0.0045, 6, 14, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(0, -0.15, 0.172), box(0.006, 0.034, 0.008, 0, -0.163, 0.17),
      box(0.034, 0.1, 0.075, 0, -0.18, 0.3),
      // Pés dobrados ao longo do cano.
      ...[-1, 1].map((s) => strut(new THREE.Vector3(s * 0.02, -0.135, 0.8), new THREE.Vector3(s * 0.028, -0.14, 1.08), 0.013)),
    ]),
    kit.darkSteel,
  );
  // Luneta com torres de ajuste e anéis.
  add(
    merge([tube(0.018, 0.3, 0, 0.25), tube(0.021, 0.12, 0, 0.44, 0.034), tube(0.034, 0.05, 0, 0.52), tube(0.029, 0.09, 0, 0.09, 0.02), tube(0.029, 0.035, 0, 0.03), new THREE.CylinderGeometry(0.014, 0.014, 0.034, 12).translate(0, 0.03, 0.26), new THREE.CylinderGeometry(0.014, 0.014, 0.034, 12).rotateZ(Math.PI / 2).translate(-0.03, 0, 0.26), box(0.024, 0.05, 0.025, 0, -0.035, 0.17), box(0.024, 0.05, 0.025, 0, -0.035, 0.35)]),
    kit.rubber,
  );
  add(tube(0.03, 0.004, 0, 0.546), kit.glass);
  // Coronha de madeira com apoio de rosto e fita enrolada.
  add(
    merge([
      shape([[-0.25, -0.09], [-0.25, -0.235], [-0.225, -0.24], [-0.06, -0.178], [0.03, -0.163], [0.13, -0.15], [0.66, -0.15], [0.7, -0.128], [0.7, -0.112], [0.02, -0.112], [-0.08, -0.13], [-0.13, -0.085]], 0.046),
      // Cabo separado, inclinado para trás, da grossura de uma mão fechada.
      shape([[0.055, -0.14], [0.044, -0.19], [0.006, -0.282], [0.014, -0.292], [0.056, -0.296], [0.066, -0.288], [0.094, -0.21], [0.118, -0.172], [0.14, -0.14]], 0.034),
    ]),
    new THREE.MeshStandardMaterial({ ...kit.paint, color: 0x6a4526, roughness: 0.62, bumpScale: 0.3 }),
  );
  add(merge([box(0.05, 0.166, 0.022, 0, -0.163, -0.255), box(0.054, 0.05, 0.12, 0, -0.092, -0.165)]), kit.rubber);
  add(merge([0.52, 0.55, 0.58, 0.62].map((z) => box(0.058, 0.048, 0.026, 0, -0.133, z))), kit.bandage);
  return rifle;
}
