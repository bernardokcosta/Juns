import * as THREE from 'three';
import { TRIAGEM } from '@juns/engine';
import { box, merge, type Kit } from './kit';
import { ATLAS, paintings } from './paintings';

const { LOOKS } = TRIAGEM;
const FRAME = { w: 0.86, d: 0.98, bar: 0.1 } as const;

/** Pinta a peça inteira de uma cor, nos vértices, para tudo caber em um material. */
function tinted(geometry: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const c = new THREE.Color(color);
  const count = g.attributes.position!.count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Textura pela posição, na face que cada triângulo encara.
  const p = g.attributes.position!;
  const n = g.attributes.normal!;
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const [ax, ay, az] = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))];
    uv[i * 2] = (ax > ay && ax > az ? p.getZ(i) : p.getX(i)) * 1.7;
    uv[i * 2 + 1] = (ay >= ax && ay >= az ? p.getZ(i) : p.getY(i)) * 1.7;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Moldura: o mesmo perfil corre pelos quatro lados e se encontra em meia-esquadria. */
function molding(w: number, d: number, profile: readonly (readonly [number, number, number])[]): THREE.BufferGeometry {
  const points: number[] = [];
  const colors: number[] = [];
  const corner = (o: number, h: number, k: number) => [((k === 0 || k === 3 ? -1 : 1) * (w / 2 + o)), h, (k < 2 ? -1 : 1) * (d / 2 + o)];
  const c = new THREE.Color();
  for (let i = 0; i + 1 < profile.length; i++) {
    const [o0, h0, t0] = profile[i]!;
    const [o1, h1, t1] = profile[i + 1]!;
    for (let k = 0; k < 4; k++) {
      const [a, b] = [corner(o0, h0, k), corner(o0, h0, (k + 1) % 4)];
      const [e, f] = [corner(o1, h1, k), corner(o1, h1, (k + 1) % 4)];
      points.push(...a, ...b, ...f, ...a, ...f, ...e);
      for (const t of [t0, t0, t1, t0, t1, t1]) {
        c.setHex(0x9c6b2a).multiplyScalar(t);
        colors.push(c.r, c.g, c.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  g.computeVertexNormals();
  const uv: number[] = [];
  for (let i = 0; i < points.length; i += 3) uv.push(points[i]! * 0.5, points[i + 2]! * 0.5);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return g;
}

const STEEL = 0x7b8386;
const DARK = 0x454b4e;
const RED = 0xc23a22;
const WOOD = 0xa9713d;
const SKIN = 0xb98a6c;

const rod = (r: number, l: number, segments = 10) => new THREE.CylinderGeometry(r, r, l, segments).rotateX(Math.PI / 2);

/** Chapa recortada, com quina quebrada, deitada: o alto do desenho aponta para longe de quem olha. */
function plate(shape: THREE.Shape, thick: number, color: number, y = 0.02): THREE.BufferGeometry {
  const bevel = Math.min(0.014, thick * 0.3);
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1, curveSegments: 14 });
  return tinted(g.rotateX(-Math.PI / 2).translate(0, y + bevel, 0), color);
}
const outline = (points: readonly (readonly [number, number])[]) => new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));

/** Chave combinada: boca aberta em uma ponta e estrela na outra. */
function wrench(): THREE.BufferGeometry[] {
  const open = new THREE.Shape();
  const half = Math.acos(0.082 / 0.195);
  open.absarc(0, 0, 0.195, Math.PI - half, half + Math.PI * 2, false);
  for (const [x, y] of [[0.078, 0.01], [0.042, -0.055], [-0.042, -0.055], [-0.078, 0.01]] as const) open.lineTo(x, y);
  const ring = new THREE.Shape();
  ring.absarc(0, 0, 0.165, 0, Math.PI * 2);
  const hex = new THREE.Path();
  for (let i = 0; i < 12; i++) {
    const r = i % 2 ? 0.082 : 0.098;
    const p = [Math.cos((i / 12) * Math.PI * 2) * r, Math.sin((i / 12) * Math.PI * 2) * r] as const;
    if (i) hex.lineTo(...p);
    else hex.moveTo(...p);
  }
  ring.holes.push(hex);
  return [
    plate(open, 0.1, STEEL, 0.01).rotateY(-0.28).translate(0, 0, -0.42),
    plate(ring, 0.12, STEEL, 0).translate(0, 0, 0.42),
    plate(outline([[-0.075, -0.3], [0.075, -0.3], [0.06, 0], [0.085, 0.28], [-0.085, 0.28], [-0.06, 0]]), 0.07, STEEL, 0.025),
    tinted(box(0.055, 0.012, 0.42, 0, 0.098, 0), DARK),
  ];
}

function saw(): THREE.BufferGeometry[] {
  const teeth: [number, number][] = [];
  // O fio corre reto por um lado; o dorso afina até a ponta.
  for (let i = 0; i <= 17; i++) {
    const y = -0.12 + (i / 17) * 0.7;
    teeth.push([0.17, y], [0.215, y + 0.018]);
  }
  const handle = new THREE.Shape();
  handle.moveTo(-0.16, -0.08);
  handle.quadraticCurveTo(-0.2, -0.36, -0.12, -0.48);
  handle.quadraticCurveTo(0.06, -0.56, 0.2, -0.46);
  handle.quadraticCurveTo(0.14, -0.34, 0.2, -0.2);
  handle.lineTo(0.16, -0.06);
  const grip = new THREE.Path();
  grip.absellipse(0.015, -0.31, 0.075, 0.11, 0, Math.PI * 2);
  handle.holes.push(grip);
  return [
    plate(outline([[-0.13, -0.14], [0.17, -0.14], ...teeth, [0.17, 0.6], [0.05, 0.6]]), 0.022, STEEL, 0.04),
    plate(handle, 0.1, WOOD, 0),
    ...[[-0.06, -0.13], [0.09, -0.13]].map(([x, y]) => tinted(new THREE.CylinderGeometry(0.022, 0.022, 0.115, 10).translate(x!, 0.055, -y!), 0xb08d4a)),
  ];
}

function hammer(): THREE.BufferGeometry[] {
  return [
    tinted(rod(0.045, 0.8).translate(0, 0.09, 0.1), WOOD),
    tinted(box(0.46, 0.2, 0.19, 0, 0.1, -0.33), DARK),
    tinted(box(0.05, 0.24, 0.23, 0.25, 0.12, -0.33), STEEL),
    tinted(box(0.05, 0.24, 0.23, -0.25, 0.12, -0.33), STEEL),
  ];
}

/** Mão decepada, ainda agarrada ao cabo que passa em x = 0. */
function hand(z: number): THREE.BufferGeometry[] {
  const parts = [
    tinted(new THREE.CapsuleGeometry(0.075, 0.3, 4, 10).rotateZ(Math.PI / 2).translate(0.32, 0.1, z), SKIN),
    tinted(new THREE.SphereGeometry(0.115, 12, 9).scale(1, 0.62, 1.15).translate(0.09, 0.12, z), SKIN),
    tinted(new THREE.CylinderGeometry(0.084, 0.075, 0.07, 12).rotateZ(Math.PI / 2).translate(0.53, 0.1, z), 0x7c0f0a),
    tinted(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 8).rotateZ(Math.PI / 2).translate(0.57, 0.1, z), 0xe8dcc0),
  ];
  for (let i = 0; i < 4; i++) parts.push(tinted(new THREE.TorusGeometry(0.075, 0.026, 6, 10, Math.PI * 1.25).rotateZ(0.35).translate(-0.005, 0.1, z - 0.105 + i * 0.07), SKIN));
  return parts;
}

/** Ferramentas pela aparência. As duas últimas são pegadinhas: a mão distrai, mas é ferramenta. */
function toolGeometries(): THREE.BufferGeometry[] {
  const gear: THREE.BufferGeometry[] = [tinted(new THREE.TorusGeometry(0.26, 0.1, 6, 20).rotateX(Math.PI / 2).translate(0, 0.1, 0), STEEL), tinted(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 14).translate(0, 0.1, 0), DARK)];
  for (let i = 0; i < 10; i++) gear.push(tinted(box(0.12, 0.17, 0.14, 0, 0.1, 0.4).rotateY((i / 10) * Math.PI * 2), STEEL));
  for (let i = 0; i < 3; i++) gear.push(tinted(box(0.5, 0.07, 0.07, 0, 0.1, 0).rotateY((i / 3) * Math.PI), STEEL));
  const pliers = [-1, 1].flatMap((s) => [
    tinted(rod(0.045, 0.56).rotateY(s * 0.2).translate(s * 0.13, 0.08, 0.24), RED),
    tinted(box(0.075, 0.09, 0.32, s * 0.05, 0.08, -0.26).rotateY(s * -0.05), STEEL),
  ]);
  return [
    merge(hammer()),
    merge(wrench()),
    merge(saw()),
    merge(gear),
    // Alicate.
    merge([...pliers, tinted(new THREE.CylinderGeometry(0.075, 0.075, 0.12, 12).translate(0, 0.08, -0.08), DARK)]),
    // Chave de fenda.
    merge([tinted(new THREE.CapsuleGeometry(0.095, 0.24, 4, 10).rotateX(Math.PI / 2).translate(0, 0.1, 0.27), RED), tinted(rod(0.04, 0.6).translate(0, 0.1, -0.18), STEEL), tinted(box(0.12, 0.025, 0.1, 0, 0.1, -0.5), STEEL)]),
    merge([...wrench(), ...hand(0.02)]),
    merge([...hammer(), ...hand(0.26)]),
  ];
}

/** Uma peça para desenhar neste quadro. */
export interface Placed {
  burn: boolean;
  look: number;
  position: THREE.Vector3;
  rotation: THREE.Euler;
  /** 0 a 1: já meio consumida pelo fogo. */
  char: number;
}

/** Todas as peças de todas as esteiras, em poucas chamadas de desenho. */
export class Items {
  readonly group = new THREE.Group();
  private readonly tools: THREE.InstancedMesh[];
  private readonly canvases: THREE.InstancedMesh[];
  private readonly frames: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly tint = new THREE.Color();

  constructor(private readonly capacity: number, kit: Kit) {
    const metal = new THREE.MeshStandardMaterial({ map: kit.steelMaps.map, bumpMap: kit.paint.bumpMap, bumpScale: 0.5, vertexColors: true, color: 0xffffff, metalness: 0.45, roughness: 0.5, envMapIntensity: 1.3 });
    const wood = new THREE.MeshStandardMaterial({ bumpMap: kit.paint.bumpMap, bumpScale: 1.2, vertexColors: true, color: 0xffffff, metalness: 0.35, roughness: 0.55, envMapIntensity: 0.9 });
    const art = new THREE.MeshStandardMaterial({ map: paintings(), color: 0xc9c4ba, roughness: 0.9, envMapIntensity: 0.4 });
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      // Já nasce com cor por peça: ganhar uma no meio da rodada trocaria o programa do material.
      mesh.setColorAt(0, this.tint);
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.tools = toolGeometries().map((g) => make(g, metal));
    const { w, d, bar } = FRAME;
    // Filete interno, canal escuro, cordão alto e borda, com folha de ouro gasta.
    const profile = [[-0.055, 0.045, 0.35], [-0.045, 0.07, 1.15], [-0.03, 0.074, 1.2], [-0.02, 0.055, 0.4], [0, 0.055, 0.45], [0.016, 0.1, 1.05], [0.034, 0.112, 1.35], [0.052, 0.1, 1], [0.064, 0.07, 0.5], [0.075, 0.068, 0.9], [0.08, 0.05, 0.6], [0.08, 0, 0.25]] as const;
    const studs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => tinted(new THREE.SphereGeometry(0.05, 12, 8).scale(1, 0.6, 1).translate((sx * w) / 2 + sx * 0.012, 0.095, (sz * d) / 2 + sz * 0.012), 0xa8782f)));
    this.frames = make(merge([molding(w, d, profile), ...studs, tinted(box(w, 0.02, d, 0, 0.012, 0), 0x2b1c10)]), wood);
    this.canvases = Array.from({ length: LOOKS }, (_, i) => {
      const g = new THREE.PlaneGeometry(w - bar * 0.7, d - bar * 0.7).rotateX(-Math.PI / 2).translate(0, 0.045, 0);
      const uv = g.attributes.uv!;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, ((i % ATLAS.cols) + uv.getX(k)) / ATLAS.cols, 1 - (Math.floor(i / ATLAS.cols) + 1 - uv.getY(k)) / ATLAS.rows);
      return make(g, art);
    });
  }

  draw(items: readonly Placed[]): void {
    const all = [...this.tools, ...this.canvases, this.frames];
    for (const mesh of all) mesh.count = 0;
    for (const { burn, look, position, rotation, char } of items) {
      this.matrix.compose(position, this.turn.setFromEuler(rotation), this.one);
      this.tint.setScalar(1 - char * 0.92);
      for (const mesh of burn ? [this.canvases[look]!, this.frames] : [this.tools[look]!]) {
        if (mesh.count >= this.capacity) continue;
        mesh.setMatrixAt(mesh.count, this.matrix);
        mesh.setColorAt(mesh.count++, this.tint);
      }
    }
    for (const mesh of all) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
