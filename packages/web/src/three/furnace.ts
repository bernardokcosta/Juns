import * as THREE from 'three';
import { TRIAGEM } from '@juns/engine';
import { box, merge, slab, strut, type Kit } from './kit';
import { beltRubber, embers } from './paintings';
import { asphalt, seeded } from './textures';

const { BELT, GATE, LANE_WIDTH, MAX_ERRORS } = TRIAGEM;
export const BELT_Y = BELT.height;
/** Depois do alçapão a peça desce por uma rampa até a caixa. */
export const RAMP = { from: GATE.to + 0.12, to: 1.95, low: 0.5 } as const;
/** Meio da caixa das ferramentas. */
export const CRATE_Z = RAMP.to + 0.6;
/** Parede de onde as peças saem, e a altura da boca. */
export const MOUTH_Z = BELT.startZ + 0.6;
const MOUTH_H = BELT_Y + 1.02;
const WALL_H = 7.5;
const BELT_TILE = 1.3;
export const MID = (GATE.from + GATE.to) / 2;
const DEPTH = GATE.to - GATE.from;
/** Fundo do poço de fogo. */
export const PIT_Y = -0.75;
/** Altura das labaredas com o fogo no máximo, e até onde elas vão com o alçapão fechado. */
const FLAME_TALL = 3;
const FLAME_SHUT = (BELT_Y - PIT_Y - 0.12) / FLAME_TALL;
const LINKS = 15;
const STRIPS = 7;
/** Metros por repetição das faixas de aviso. */
const STRIPE = 0.42;
/** Eixo e comprimento da alavanca. */
const LEVER = { x: -(BELT.halfX + 0.3), y: 0.74, z: 0.34, length: 0.62 } as const;

const FLAME_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/** Labaredas: ruído subindo, afinado para a ponta. */
const FLAME_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform float time;
uniform float heat;
uniform float seed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = vec2(vUv.x * 4.0 + seed, vUv.y * 3.2 - time * 2.6);
  float n = noise(p) * 0.6 + noise(p * 2.3 + vec2(0.0, -time * 1.7)) * 0.4;
  float side = 1.0 - pow(abs(vUv.x * 2.0 - 1.0), 2.4);
  float top = vUv.y / max(0.08, heat);
  float body = side * (1.18 - top) - n * (0.35 + top * 0.95);
  float a = smoothstep(0.0, 0.32, body);
  if (a < 0.01) discard;
  vec3 c = mix(vec3(1.4, 0.12, 0.01), vec3(3.4, 1.05, 0.14), smoothstep(0.08, 0.42, body));
  c = mix(c, vec3(3.6, 1.9, 0.5), smoothstep(0.42, 0.95, body));
  gl_FragColor = vec4(c * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** O incinerador em volta das esteiras, sem o que depende de quantas elas são. */
export function buildHall(kit: Kit): THREE.Group {
  const hall = new THREE.Group();
  const random = seeded(17);
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, cast = true) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    hall.add(mesh);
    return mesh;
  };
  const concrete = new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0xa39a90, roughness: 1, bumpScale: 2 });
  add(merge([-1, 1].map((s) => slab(0.3, WALL_H, 32, 7).translate(s * 12.15, WALL_H / 2, 3))), concrete, false);

  // Dutos grossos e tirantes na parede do fundo.
  const ducts: THREE.BufferGeometry[] = [];
  for (const [y, r] of [[4.7, 0.42], [5.7, 0.2], [3.7, 0.12]] as const) {
    ducts.push(new THREE.CylinderGeometry(r, r, 44, 20).rotateZ(Math.PI / 2).translate(0, y, MOUTH_Z + 0.62));
    for (let x = -21; x <= 21; x += 3) ducts.push(new THREE.CylinderGeometry(r * 1.16, r * 1.16, 0.12, 20).rotateZ(Math.PI / 2).translate(x, y, MOUTH_Z + 0.62));
  }
  add(merge(ducts), kit.paintOf(0x6b3f2a, 0.75, 0.6));

  // Tambores e sucata pelos cantos.
  const drums: THREE.BufferGeometry[] = [];
  for (const [x, z] of [[-10.6, -7], [-11.1, -5.9], [10.4, -6.2], [11.2, -7.3], [-11, 1.4], [11, 0.6]] as const) {
    drums.push(new THREE.CylinderGeometry(0.36, 0.36, 1.05, 22).translate(x, 0.525, z));
    for (const y of [0.04, 0.36, 0.69, 1.02]) drums.push(new THREE.TorusGeometry(0.365, 0.022, 6, 22).rotateX(Math.PI / 2).translate(x, y, z));
  }
  add(merge(drums), kit.paintOf(0x6a4a2a, 0.75, 0.5));
  kit.scrap.forEach(({ geometry, material }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, 14);
    const o = new THREE.Object3D();
    for (let i = 0; i < mesh.count; i++) {
      const side = random() < 0.5 ? -1 : 1;
      o.position.set(side * (9.6 + random() * 2), 0.06 + random() * 0.1, -8 + random() * 13);
      o.rotation.set(random() * 6, random() * 6, random() * 6);
      o.scale.setScalar(0.6 + random() * 0.6);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    }
    mesh.castShadow = mesh.receiveShadow = true;
    hall.add(mesh);
  });
  return hall;
}

interface Lane {
  flaps: [THREE.Object3D, THREE.Object3D];
  lever: THREE.Object3D;
  flame: THREE.ShaderMaterial;
  /** Segundos de alçapão aberto que faltam, o quanto ele está aberto e o fogo que restou. */
  openFor: number;
  open: number;
  heat: number;
  pull: number;
  /** Segundos desde o último puxão. */
  since: number;
  /** Brilho de cada lâmpada de erro e o respectivo halo. */
  lit: number[];
  halos: THREE.Sprite[];
  /** 0 a 1: a corrente recolhida para o fundo do poço. */
  sunk: number;
}

/** As esteiras com alçapão, poço de fogo, alavanca, semáforo de erros e corrente. */
export class Lanes {
  readonly root = new THREE.Group();
  private readonly lanes: Lane[] = [];
  private readonly rubber: THREE.Texture;
  private readonly fire: THREE.Texture;
  private readonly ground: ReturnType<typeof asphalt>;
  private readonly lenses: THREE.InstancedMesh;
  private readonly links: THREE.InstancedMesh;
  private readonly strips: THREE.InstancedMesh;
  /** Ângulo e velocidade de cada tira de borracha. */
  private readonly swing: { a: number; v: number }[];
  private readonly object = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor(kit: Kit, soft: THREE.Texture, private readonly xs: readonly number[]) {
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, cast = true, to: THREE.Object3D = this.root) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      to.add(mesh);
      return mesh;
    };
    /** Repete a peça em todas as esteiras, já junta em uma malha. */
    const each = (parts: () => THREE.BufferGeometry[]) => merge(xs.flatMap((x) => parts().map((g) => g.translate(x, 0, 0))));
    const { halfX } = BELT;
    const back = MOUTH_Z - 2.4;
    const length = GATE.from - 0.08 - back;
    const concrete = new THREE.MeshStandardMaterial({ ...kit.wallMaps, color: 0xa39a90, roughness: 1, bumpScale: 2 });

    // ── Chão com os poços recortados e parede com uma boca por esteira ─────
    const pitX = halfX + 0.06;
    const [pit0, pit1] = [GATE.from - 0.08, GATE.to + 0.08];
    const ground = (x0: number, x1: number, z0: number, z1: number) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
      const p = g.attributes.position!;
      const uv = g.attributes.uv!;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 6, p.getZ(i) / 6);
      return g;
    };
    const edges = [-22, ...xs.flatMap((x) => [x - pitX, x + pitX]), 22];
    const floor = [ground(-22, 22, MOUTH_Z - 3, pit0), ground(-22, 22, pit1, 17)];
    for (let i = 0; i < edges.length; i += 2) floor.push(ground(edges[i]!, edges[i + 1]!, pit0, pit1));
    this.ground = asphalt(1024);
    add(merge(floor), new THREE.MeshStandardMaterial({ ...this.ground, color: 0xa89882, roughness: 1, bumpScale: 2 }), false);

    const half = halfX + 0.17;
    const sides = [-22, ...xs.flatMap((x) => [x - half, x + half]), 22];
    const wall = [slab(44, WALL_H - MOUTH_H, 0.5, 7).translate(0, (WALL_H + MOUTH_H) / 2, MOUTH_Z - 0.25)];
    for (let i = 0; i < sides.length; i += 2) {
      const w = sides[i + 1]! - sides[i]!;
      wall.push(slab(w, MOUTH_H, 0.5, 7).translate(sides[i]! + w / 2, MOUTH_H / 2, MOUTH_Z - 0.25));
    }
    add(merge(wall), concrete);
    // Colunas entre uma esteira e outra, nunca na frente de uma boca.
    const columns: THREE.BufferGeometry[] = [];
    for (let i = -1; i < xs.length; i++) {
      const x = xs[0]! + (i + 0.5) * LANE_WIDTH;
      columns.push(box(0.4, WALL_H, 0.12, x, WALL_H / 2, MOUTH_Z + 0.06), box(0.12, WALL_H, 0.3, x, WALL_H / 2, MOUTH_Z + 0.24), box(0.4, WALL_H, 0.05, x, WALL_H / 2, MOUTH_Z + 0.4), box(0.6, 0.1, 0.6, x, 0.05, MOUTH_Z + 0.25));
    }
    add(merge(columns), kit.paintOf(0x4a4038, 0.9, 0.5));

    // Túnel: paredes escuras com um clarão lá no fundo.
    add(
      each(() => [
        ...[-1, 1].map((s) => box(0.06, MOUTH_H, 2.2, s * (half + 0.02), MOUTH_H / 2, MOUTH_Z - 1.55)),
        box(half * 2, 0.06, 2.2, 0, MOUTH_H, MOUTH_Z - 1.55),
      ]),
      kit.darkSteel,
      false,
    );
    add(each(() => [new THREE.PlaneGeometry(half * 2, MOUTH_H).translate(0, MOUTH_H / 2, back)]), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.16, 0.04) }), false);
    add(
      each(() => [
        slab(half * 2 + 0.34, 0.17, 0.62, STRIPE).translate(0, MOUTH_H + 0.08, MOUTH_Z - 0.18),
        ...[-1, 1].map((s) => slab(0.17, MOUTH_H, 0.62, STRIPE).translate(s * (half + 0.085), MOUTH_H / 2, MOUTH_Z - 0.18)),
      ]),
      kit.hazardMaterial,
    );
    // Trilho de onde as tiras pendem.
    add(each(() => [new THREE.CylinderGeometry(0.028, 0.028, half * 2, 10).rotateZ(Math.PI / 2).translate(0, MOUTH_H - 0.05, MOUTH_Z + 0.03)]), kit.steel, false);
    const strip = (half * 2 - 0.03) / STRIPS;
    this.strips = new THREE.InstancedMesh(
      box(strip * 1.1, MOUTH_H - BELT_Y - 0.09, 0.014, 0, -(MOUTH_H - BELT_Y - 0.09) / 2, 0),
      new THREE.MeshStandardMaterial({ color: 0x3b2320, roughness: 0.5, side: THREE.DoubleSide }),
      xs.length * STRIPS,
    );
    this.strips.castShadow = this.strips.receiveShadow = true;
    this.swing = Array.from({ length: xs.length * STRIPS }, () => ({ a: 0, v: 0 }));

    // ── Esteira ─────────────────────────────────────────────────────────────
    this.rubber = beltRubber();
    const rubber = new THREE.MeshStandardMaterial({ map: this.rubber, roughness: 0.85 });
    const strap = new THREE.PlaneGeometry(halfX * 2, length);
    const uv = strap.attributes.uv!;
    for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) * length) / BELT_TILE);
    strap.rotateX(-Math.PI / 2).translate(0, BELT_Y, back + length / 2);
    add(each(() => [strap.clone()]), rubber, false);
    const roller = (z: number) => new THREE.CylinderGeometry(0.09, 0.09, halfX * 2 + 0.06, 16).rotateZ(Math.PI / 2).translate(0, BELT_Y - 0.09, z);
    add(each(() => [roller(GATE.from - 0.12), ...[-1, 1].map((s) => new THREE.CylinderGeometry(0.035, 0.035, 0.1, 10).rotateZ(Math.PI / 2).translate(s * (halfX + 0.12), BELT_Y - 0.09, GATE.from - 0.32))]), kit.steel);
    add(
      each(() => {
        const beam: THREE.BufferGeometry[] = [];
        for (const s of [-1, 1]) {
          const x = s * (halfX + 0.05);
          const span = GATE.from - 0.2 - MOUTH_Z;
          beam.push(box(0.05, 0.2, span, x, BELT_Y - 0.05, MOUTH_Z + span / 2), box(0.1, 0.025, span, x, BELT_Y + 0.06, MOUTH_Z + span / 2), box(0.1, 0.025, span, x, BELT_Y - 0.15, MOUTH_Z + span / 2));
          for (let z = MOUTH_Z + 1; z < -1.2; z += 2.1) {
            beam.push(box(0.09, BELT_Y - 0.14, 0.09, x, (BELT_Y - 0.14) / 2, z), box(0.2, 0.03, 0.2, x, 0.015, z));
            if (s > 0) beam.push(box(halfX * 2 + 0.1, 0.06, 0.05, 0, 0.3, z), strut(new THREE.Vector3(x, 0.32, z), new THREE.Vector3(x, BELT_Y - 0.16, z + 0.75), 0.045));
          }
        }
        return beam;
      }),
      kit.paintOf(0x55584f, 0.7, 0.6),
    );

    // ── Rampa e caixa das ferramentas ───────────────────────────────────────
    const slope = Math.atan2(BELT_Y - RAMP.low, RAMP.to - RAMP.from);
    const run = Math.hypot(BELT_Y - RAMP.low, RAMP.to - RAMP.from);
    const [rampY, rampZ] = [(BELT_Y + RAMP.low) / 2, (RAMP.from + RAMP.to) / 2];
    add(
      each(() => [
        slab(halfX * 2 + 0.04, 0.04, run, 1.4).rotateX(slope).translate(0, rampY - 0.03, rampZ),
        ...[-1, 1].map((s) => box(0.05, 0.16, run).rotateX(slope).translate(s * (halfX + 0.03), rampY + 0.04, rampZ)),
        ...[-1, 1].map((s) => box(0.07, RAMP.low - 0.05, 0.07, s * (halfX + 0.03), (RAMP.low - 0.05) / 2, RAMP.to - 0.08)),
      ]),
      // Fosca: inclinada para a câmera, qualquer brilho estoura.
      new THREE.MeshStandardMaterial({ map: kit.paint.map, color: 0x4a443c, roughness: 1, envMapIntensity: 0.3 }),
    );
    const [cw, ch, cd] = [1.36, 0.46, 1.16];
    add(
      each(() => [
        ...[-1, 1].map((s) => box(0.05, ch, cd, (s * cw) / 2, ch / 2 + 0.06, CRATE_Z)),
        ...[-1, 1].map((s) => box(cw, ch, 0.05, 0, ch / 2 + 0.06, CRATE_Z + (s * cd) / 2)),
        ...[-1, 1].map((s) => box(0.09, 0.05, cd + 0.1, (s * cw) / 2, ch + 0.07, CRATE_Z)),
        ...[-1, 1].map((s) => box(cw + 0.1, 0.05, 0.09, 0, ch + 0.07, CRATE_Z + (s * cd) / 2)),
        ...[-1, 1].flatMap((s) => [-0.42, 0, 0.42].map((x) => box(0.05, ch, 0.03, x, ch / 2 + 0.06, CRATE_Z + s * (cd / 2 + 0.035)))),
        ...[-0.45, 0.45].map((x) => box(0.12, 0.06, cd, x, 0.03, CRATE_Z)),
      ]),
      kit.paintOf(0x3d4a45, 0.8, 0.5),
    );
    add(each(() => [box(cw, 0.05, cd, 0, 0.12, CRATE_Z)]), kit.black, false);

    // ── Fornalha: carcaça por cima, tijolo em brasa por baixo ───────────────
    const skin = halfX + 0.13;
    const housing: () => THREE.BufferGeometry[] = () => [
      ...[-1, 1].flatMap((s) => [
        slab(0.16, BELT_Y + 0.06, DEPTH + 0.5, 1.6).translate(s * skin, (BELT_Y + 0.06) / 2, MID),
        box(0.12, 0.16, DEPTH + 0.62, s * (skin + 0.12), 0.08, MID),
        // Nervuras com parafusos.
        ...[-0.62, 0, 0.62].map((z) => box(0.05, BELT_Y - 0.1, 0.1, s * (skin + 0.1), (BELT_Y - 0.1) / 2 + 0.08, MID + z)),
        ...[-0.62, 0, 0.62].flatMap((z) => [0.24, 0.8].map((y) => new THREE.CylinderGeometry(0.022, 0.022, 0.03, 6).rotateZ(Math.PI / 2).translate(s * (skin + 0.135), y, MID + z))),
      ]),
      slab(halfX * 2 + 0.1, BELT_Y - 0.2, 0.12, 1.6).translate(0, (BELT_Y - 0.2) / 2, GATE.from - 0.14),
      slab(halfX * 2 + 0.1, BELT_Y - 0.12, 0.12, 1.6).translate(0, (BELT_Y - 0.12) / 2, GATE.to + 0.14),
    ];
    add(each(housing), kit.paintOf(0x4a2f25, 0.8, 0.6));
    // Faixa de aviso: é aqui que a peça cai.
    add(
      each(() => [
        ...[-1, 1].map((s) => slab(0.18, 0.04, DEPTH + 0.52, STRIPE).translate(s * skin, BELT_Y + 0.08, MID)),
        slab(halfX * 2 + 0.1, 0.03, 0.09, STRIPE).translate(0, BELT_Y + 0.012, GATE.from - 0.06),
        slab(halfX * 2 + 0.1, 0.03, 0.09, STRIPE).translate(0, BELT_Y + 0.012, GATE.to + 0.06),
      ]),
      kit.hazardMaterial,
    );
    // Paredes do poço: escuras em cima, incandescentes embaixo.
    this.fire = embers();
    const wallsOf = () => {
      const parts = [
        ...[-1, 1].map((s) => new THREE.PlaneGeometry(DEPTH + 0.16, BELT_Y - PIT_Y, 1, 6).rotateY((-s * Math.PI) / 2).translate(s * pitX, 0, MID)),
        new THREE.PlaneGeometry(pitX * 2, BELT_Y - PIT_Y, 1, 6).translate(0, 0, pit0),
        new THREE.PlaneGeometry(pitX * 2, BELT_Y - PIT_Y, 1, 6).rotateY(Math.PI).translate(0, 0, pit1),
      ];
      return parts.map((g) => {
        g.translate(0, (BELT_Y + PIT_Y) / 2, 0);
        const p = g.attributes.position!;
        const glow: number[] = [];
        for (let i = 0; i < p.count; i++) {
          const k = (p.getY(i) - PIT_Y) / (BELT_Y - PIT_Y);
          const v = (1 - k) ** 2.2;
          glow.push(0.02 + v * 2.1, 0.008 + v * v * 0.55, 0.004 + v ** 4 * 0.14);
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(glow, 3));
        return g;
      });
    };
    add(each(wallsOf), new THREE.MeshBasicMaterial({ vertexColors: true, map: kit.wallMaps.map, side: THREE.DoubleSide }), false);
    add(each(() => [new THREE.PlaneGeometry(pitX * 2, DEPTH + 0.16).rotateX(-Math.PI / 2).translate(0, PIT_Y, MID)]), new THREE.MeshBasicMaterial({ map: this.fire, color: new THREE.Color(4.2, 2.3, 1.2) }), false);
    // Frestas por onde o fogo aparece do lado de fora.
    add(
      each(() => [-1, 1].flatMap((s) => [-0.31, 0.31].flatMap((z) => [0.42, 0.54, 0.66].map((y) => box(0.012, 0.045, 0.4, s * (skin + 0.082), y, MID + z))))),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.1, 0.42, 0.05) }),
      false,
    );

    // ── Partes que se mexem ─────────────────────────────────────────────────
    const flapGeometry = merge([
      box(halfX - 0.012, 0.035, DEPTH - 0.03, 0, -0.018, 0),
      ...[-0.52, -0.17, 0.17, 0.52].map((z) => box(halfX * 0.86, 0.022, 0.05, 0, 0.006, z)),
      ...[-0.36, 0.36].map((z) => box(halfX - 0.06, 0.05, 0.07, 0, -0.055, z)),
    ]);
    const leverGeometry = merge([
      new THREE.CylinderGeometry(0.021, 0.027, LEVER.length, 12).translate(0, LEVER.length / 2, 0),
      box(0.07, 0.16, 0.05, 0, 0.05, 0),
    ]);
    const gripGeometry = merge([new THREE.CylinderGeometry(0.03, 0.03, 0.2, 14).rotateX(Math.PI / 2), ...[-1, 1].map((s) => new THREE.CylinderGeometry(0.038, 0.038, 0.016, 14).rotateX(Math.PI / 2).translate(0, 0, s * 0.105))]).translate(0, LEVER.length, 0);
    const iron = kit.paintOf(0x2f2a27, 0.95, 0.3);
    const red = kit.paintOf(0xa82a18, 0.6, 0.3);
    // Quadrante e suporte da alavanca, presos na carcaça.
    add(
      each(() => [
        ...[-1, 1].map((s) => new THREE.RingGeometry(0.13, 0.17, 20, 1, 0, Math.PI).translate(LEVER.x, LEVER.y, LEVER.z + s * 0.045)),
        ...[-1, 1].map((s) => box(0.16, 0.13, 0.02, LEVER.x + 0.03, LEVER.y - 0.02, LEVER.z + s * 0.045)),
        new THREE.CylinderGeometry(0.03, 0.03, 0.14, 12).rotateX(Math.PI / 2).translate(LEVER.x, LEVER.y, LEVER.z),
        strut(new THREE.Vector3(LEVER.x, LEVER.y - 0.05, LEVER.z), new THREE.Vector3(-skin, 0.45, LEVER.z), 0.05),
        // Argola por onde a corrente entra na carcaça.
        new THREE.TorusGeometry(0.075, 0.022, 8, 18).rotateY(Math.PI / 2).translate(-(skin + 0.1), BELT_Y - 0.12, MID - 0.36),
        box(0.02, 0.24, 0.24, -(skin + 0.08), BELT_Y - 0.12, MID - 0.36),
      ]),
      kit.darkSteel,
    );
    const lampAt = (x: number, k: number, out = new THREE.Vector3()) => out.set(x + halfX + 0.42, 1.3 + k * 0.3, GATE.from - 0.24);
    for (const x of xs) {
      const flap = (s: number) => {
        const hinge = new THREE.Group();
        hinge.position.set(x + s * halfX, BELT_Y, MID);
        add(flapGeometry, iron, true, hinge).position.x = -s * (halfX / 2 - 0.004);
        this.root.add(hinge);
        return hinge;
      };
      const lever = new THREE.Group();
      lever.position.set(x + LEVER.x, LEVER.y, LEVER.z);
      add(leverGeometry, kit.steel, true, lever);
      add(gripGeometry, red, true, lever);
      this.root.add(lever);
      const flame = new THREE.ShaderMaterial({
        vertexShader: FLAME_VERTEX,
        fragmentShader: FLAME_FRAGMENT,
        uniforms: { time: { value: 0 }, heat: { value: 0.3 }, seed: { value: x * 3.7 } },
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const tall = FLAME_TALL;
      const sheets = add(
        merge([-0.38, 0, 0.38].map((z, i) => new THREE.PlaneGeometry(pitX * 2 * (i === 1 ? 1 : 0.86), tall).rotateY((i - 1) * 0.3).translate(x, PIT_Y + tall / 2, MID + z))),
        flame,
        false,
      );
      sheets.receiveShadow = false;
      sheets.renderOrder = 4;
      const halos = Array.from({ length: MAX_ERRORS }, (_, k) => {
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, color: 0xff2410, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
        lampAt(x, k, halo.position);
        halo.position.z += 0.16;
        halo.scale.setScalar(0.85);
        this.root.add(halo);
        return halo;
      });
      this.lanes.push({ flaps: [flap(-1), flap(1)], lever, flame, openFor: 0, open: 0, heat: 0, pull: 0, since: 9, lit: Array.from({ length: MAX_ERRORS }, () => 0), halos, sunk: 0 });
    }

    // ── Semáforo de erros: três faróis com grade, em um poste ao lado ───────
    const facing = (g: THREE.BufferGeometry, k: number) => {
      const { x, y, z } = lampAt(0, k);
      return g.rotateX(-0.3).translate(x, y, z);
    };
    add(
      each(() => [
        box(0.07, 1.3, 0.07, halfX + 0.42, 0.65, GATE.from - 0.36),
        box(0.24, 0.03, 0.24, halfX + 0.42, 0.015, GATE.from - 0.36),
        box(0.32, 0.98, 0.1, halfX + 0.42, 1.6, GATE.from - 0.34),
        ...Array.from({ length: MAX_ERRORS }, (_, k) => [
          facing(new THREE.CylinderGeometry(0.128, 0.14, 0.09, 24, 1, true).rotateX(Math.PI / 2), k),
          facing(new THREE.TorusGeometry(0.128, 0.014, 8, 26).translate(0, 0, 0.045), k),
          // Pala por cima.
          facing(new THREE.CylinderGeometry(0.145, 0.145, 0.16, 18, 1, true, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateZ(Math.PI).translate(0, 0.005, 0.09), k),
        ]).flat(),
      ]),
      new THREE.MeshStandardMaterial({ map: kit.paint.map, color: 0x4b4a44, roughness: 0.75, metalness: 0.4, side: THREE.DoubleSide }),
    );
    add(
      each(() =>
        Array.from({ length: MAX_ERRORS }, (_, k) => [
          ...[0, Math.PI / 2].map((turn) => facing(new THREE.TorusGeometry(0.122, 0.0065, 6, 14, Math.PI).rotateX(Math.PI / 2).rotateZ(turn).translate(0, 0, 0.03), k)),
        ]).flat(),
      ),
      kit.steel,
      false,
    );
    const lens = new THREE.MeshStandardMaterial({ color: 0x3d0705, roughness: 0.16, envMapIntensity: 2.4 });
    lens.onBeforeCompile = (shader) => {
      // A cor de cada instância vira luz própria: miolo claro e borda vermelha.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', '')
        .replace('#include <emissivemap_fragment>', 'float core = pow(max(0.0, dot(normalize(vNormal), normalize(vViewPosition))), 3.0);\ntotalEmissiveRadiance += vColor.r * mix(vec3(1.9, 0.05, 0.02), vec3(5.2, 1.5, 0.7), core);');
    };
    this.lenses = new THREE.InstancedMesh(new THREE.SphereGeometry(0.115, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.72), lens, xs.length * MAX_ERRORS);
    xs.forEach((x, i) => {
      for (let k = 0; k < MAX_ERRORS; k++) {
        lampAt(x, k, this.object.position);
        this.object.rotation.set(-0.3, 0, 0);
        this.object.updateMatrix();
        this.lenses.setMatrixAt(i * MAX_ERRORS + k, this.object.matrix);
        this.lenses.setColorAt(i * MAX_ERRORS + k, this.color.setRGB(0, 0, 0));
      }
    });
    this.object.rotation.set(0, 0, 0);
    this.links = new THREE.InstancedMesh(new THREE.TorusGeometry(0.046, 0.0145, 6, 12).scale(1, 1.55, 1), kit.darkSteel, xs.length * LINKS);
    this.links.castShadow = true;
    for (const mesh of [this.lenses, this.links, this.strips]) mesh.frustumCulled = false;
    this.root.add(this.lenses, this.links, this.strips);
  }

  /** Abre o alçapão por um instante. */
  drop(index: number, seconds = 0.46): void {
    const lane = this.lanes[index];
    if (!lane) return;
    lane.openFor = Math.max(lane.openFor, seconds);
    lane.since = 0;
  }

  /** Segura o alçapão aberto sem mexer na alavanca. */
  hold(index: number, sunk: number): void {
    const lane = this.lanes[index];
    if (!lane) return;
    lane.openFor = Math.max(lane.openFor, 0.1);
    lane.sunk = sunk;
  }

  feed(index: number, heat: number): void {
    const lane = this.lanes[index];
    if (lane) lane.heat = Math.max(lane.heat, heat);
  }

  /** 0 a 1: alçapão aberto. */
  openness(index: number): number {
    return this.lanes[index]?.open ?? 0;
  }
  /** 0 a 1: alavanca puxada. */
  pulled(index: number): number {
    return this.lanes[index]?.pull ?? 0;
  }
  /** Meio da empunhadura, no mundo. */
  grip(index: number, out: THREE.Vector3): THREE.Vector3 {
    const lane = this.lanes[index]!;
    const a = lane.lever.rotation.z;
    return out.set(lane.lever.position.x - Math.sin(a) * LEVER.length, LEVER.y + Math.cos(a) * LEVER.length, LEVER.z);
  }

  /** Ponto em que a corrente some dentro da fornalha. */
  anchor(index: number, out: THREE.Vector3): THREE.Vector3 {
    const k = this.lanes[index]?.sunk ?? 0;
    const x = this.xs[index]!;
    return out.set(THREE.MathUtils.lerp(x - BELT.halfX - 0.24, x, k), THREE.MathUtils.lerp(BELT_Y - 0.12, PIT_Y + 0.1, k), MID - 0.36 * (1 - k));
  }

  /** Corrente do pescoço até a fornalha; quanto mais curta, mais esticada. */
  chain(index: number, neck: THREE.Vector3 | null): void {
    const { object } = this;
    const end = this.anchor(index, new THREE.Vector3());
    const reach = neck ? neck.distanceTo(end) : 0;
    const sag = Math.max(0, 1.5 - reach) * 0.42;
    const last = new THREE.Vector3();
    for (let i = 0; i < LINKS; i++) {
      // Elos demais para a distância ficam dentro da carcaça.
      if (!neck || (i + 1) * 0.075 > reach + 0.14 + sag) object.scale.setScalar(0);
      else {
        const span = Math.max(1, Math.min(LINKS, Math.ceil((reach + sag) / 0.115)));
        const at = (k: number) => last.lerpVectors(neck, end, Math.min(1, k)).setY(THREE.MathUtils.lerp(neck.y, end.y, Math.min(1, k)) - Math.sin(Math.min(1, k) * Math.PI) * sag);
        object.position.copy(at((i + 0.5) / span));
        const next = at((i + 0.9) / span).clone().sub(object.position);
        if (i >= span || next.lengthSq() < 1e-8) object.scale.setScalar(0);
        else {
          object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), next.normalize());
          object.rotateY((i % 2) * (Math.PI / 2));
          object.scale.setScalar(1);
        }
      }
      object.updateMatrix();
      this.links.setMatrixAt(index * LINKS + i, object.matrix);
    }
    this.links.instanceMatrix.needsUpdate = true;
  }

  /** `near[i]` diz a que distância da boca está a peça mais próxima da esteira i (positiva já saiu). */
  update(dt: number, time: number, travel: number, errors: readonly number[], near: readonly number[]): void {
    this.rubber.offset.y = travel / BELT_TILE;
    this.fire.offset.set(Math.sin(time * 0.7) * 0.1, time * 0.13);
    this.lanes.forEach((lane, i) => {
      lane.openFor -= dt;
      lane.since += dt;
      const goal = lane.openFor > 0 ? 1 : 0;
      lane.open += (goal - lane.open) * (1 - Math.exp(-dt * (goal ? 48 : 15)));
      // Puxa de uma vez e volta devagar.
      const want = lane.since < 0.13 ? 1 : 0;
      lane.pull += (want - lane.pull) * (1 - Math.exp(-dt * (want ? 34 : 9)));
      // As folhas batem no batente e quicam.
      const flutter = goal ? Math.sin(time * 40) * 0.03 : 0;
      lane.flaps[0].rotation.z = -(lane.open * 1.5 + flutter * lane.open);
      lane.flaps[1].rotation.z = lane.open * 1.5 + flutter * lane.open;
      lane.lever.rotation.z = 0.3 + lane.pull * 0.62;
      lane.heat = Math.max(0, lane.heat - dt * 0.95);
      lane.flame.uniforms.time!.value = time;
      const blaze = 0.42 + lane.heat * 0.54 + Math.sin(time * 9 + i) * 0.02;
      lane.flame.uniforms.heat!.value = THREE.MathUtils.lerp(Math.min(FLAME_SHUT, blaze), blaze, lane.open);
      for (let k = 0; k < MAX_ERRORS; k++) {
        const on = k < (errors[i] ?? 0);
        const last = errors[i] === MAX_ERRORS - 1;
        const blink = last ? (Math.sin(time * 12) > -0.2 ? 1.25 : 0.12) : 1 - Math.random() * 0.05;
        lane.lit[k]! += ((on ? blink : 0) - lane.lit[k]!) * (1 - Math.exp(-dt * 24));
        const level = lane.lit[k]!;
        this.lenses.setColorAt(i * MAX_ERRORS + k, this.color.setRGB(level, 0, 0));
        lane.halos[k]!.material.opacity = level * 0.5;
      }
      // Cada tira é empurrada pela peça, solta e balança sozinha.
      const d = near[i] ?? -9;
      for (let s = 0; s < STRIPS; s++) {
        const swing = this.swing[i * STRIPS + s]!;
        const wide = Math.abs(s - (STRIPS - 1) / 2) / STRIPS;
        const push = d > -0.55 && d < 0.6 ? Math.min(1.25, (d + 0.55) * 2.6) * (1 - wide * 0.5) : -1;
        if (push > swing.a) {
          swing.v = (push - swing.a) / Math.max(dt, 1 / 240);
          swing.a = push;
          swing.v = Math.min(swing.v, 5);
        } else {
          swing.v += (-swing.a * (58 + s * 5) - swing.v * 2.6) * dt;
          swing.a += swing.v * dt;
        }
        const { object } = this;
        const width = (BELT.halfX + 0.17) * 2 - 0.03;
        object.position.set(this.xs[i]! - width / 2 + ((s + 0.5) * width) / STRIPS, MOUTH_H - 0.05, MOUTH_Z + 0.03 + (s % 2) * 0.012);
        object.rotation.set(-swing.a, 0, 0);
        object.scale.setScalar(1);
        object.updateMatrix();
        this.strips.setMatrixAt(i * STRIPS + s, object.matrix);
      }
    });
    this.object.rotation.set(0, 0, 0);
    this.strips.instanceMatrix.needsUpdate = true;
    this.lenses.instanceColor!.needsUpdate = true;
  }

  dispose(): void {
    // Os materiais do kit são de todos os cenários; as malhas e texturas daqui, não.
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o instanceof THREE.Sprite) o.material.dispose();
    });
    for (const lane of this.lanes) lane.flame.dispose();
    this.rubber.dispose();
    this.fire.dispose();
    for (const map of Object.values(this.ground)) map.dispose();
  }
}
