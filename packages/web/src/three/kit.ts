import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bareSteel, grimyWall, hazardStripes, weave, wornPaint } from './textures';

interface ScrapPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

/** Materiais e peças compartilhados por todo o cenário. */
export class Kit {
  readonly paint = wornPaint(11);
  readonly steelMaps = bareSteel(23);
  readonly hazard = hazardStripes();
  readonly wallMaps = grimyWall();
  readonly weave = weave();
  readonly steel: THREE.MeshStandardMaterial;
  readonly darkSteel: THREE.MeshStandardMaterial;
  readonly rubber: THREE.MeshStandardMaterial;
  readonly hazardMaterial: THREE.MeshStandardMaterial;
  /** Sucata com poucos triângulos, para os montes do cenário. */
  readonly scrap: ScrapPart[];
  readonly leather: THREE.MeshStandardMaterial;
  readonly burlap: THREE.MeshStandardMaterial;
  readonly rope: THREE.MeshStandardMaterial;
  readonly bandage: THREE.MeshStandardMaterial;
  readonly glass = new THREE.MeshStandardMaterial({ color: 0x0c120f, roughness: 0.08, metalness: 0.7 });
  readonly black = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 });
  readonly driedBlood = new THREE.MeshStandardMaterial({ color: 0x3a0806, roughness: 0.7 });
  readonly eye = new THREE.MeshStandardMaterial({ color: 0x9c8f82, roughness: 0.22 });
  readonly iris = new THREE.MeshStandardMaterial({ color: 0x4a5a55, roughness: 0.18 });
  readonly lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.7, 1.8) });
  readonly flesh = new THREE.MeshStandardMaterial({ color: 0x3c0806, roughness: 0.45 });
  private readonly painted = new Map<string, THREE.MeshStandardMaterial>();

  constructor() {
    this.steel = new THREE.MeshStandardMaterial({
      ...this.steelMaps,
      color: 0x8f918c,
      metalness: 0.85,
      roughness: 0.85,
      bumpScale: 0.6,
    });
    this.darkSteel = this.steel.clone();
    this.darkSteel.color.set(0x3b3c39);
    this.rubber = new THREE.MeshStandardMaterial({ color: 0x191918, roughness: 0.78 });
    const cloth = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 1, bumpMap: this.weave, bumpScale: 1.6 });
    this.leather = new THREE.MeshStandardMaterial({ color: 0x2a211b, roughness: 0.7 });
    this.burlap = cloth(0x7d6a4b);
    this.rope = cloth(0x54452f);
    this.bandage = cloth(0x9c9484);
    this.hazardMaterial = new THREE.MeshStandardMaterial({ map: this.hazard, color: 0x9a9384, roughness: 0.75, metalness: 0.2 });
    this.scrap = this.buildScrap(0.4);
  }

  paintOf(color: THREE.ColorRepresentation, roughness = 0.9, metalness = 0.25): THREE.MeshStandardMaterial {
    const key = `${new THREE.Color(color).getHexString()}:${roughness}:${metalness}`;
    let material = this.painted.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ ...this.paint, color, roughness, metalness, bumpScale: 0.8 });
      this.painted.set(key, material);
    }
    return material;
  }

  /** Engrenagem, lata, cano, calota, porca e mola. */
  private buildScrap(detail: number): ScrapPart[] {
    const n = (segments: number) => Math.max(4, Math.round(segments * detail));
    const gearParts: THREE.BufferGeometry[] = [];
    const ring = new THREE.TorusGeometry(0.2, 0.075, n(8), n(20));
    ring.scale(1, 1, 1.1);
    gearParts.push(ring);
    for (let i = 0; i < 9; i++) {
      const tooth = new THREE.BoxGeometry(0.095, 0.11, 0.15);
      tooth.translate(0, 0.3, 0);
      tooth.rotateZ((i / 9) * Math.PI * 2);
      gearParts.push(tooth);
    }
    const gear = merge(gearParts);
    gear.rotateX(Math.PI / 2);

    const can = merge([
      new THREE.CylinderGeometry(0.19, 0.19, 0.44, n(18)),
      new THREE.TorusGeometry(0.19, 0.022, n(6), n(18)).rotateX(Math.PI / 2).translate(0, 0.21, 0),
      new THREE.TorusGeometry(0.19, 0.022, n(6), n(18)).rotateX(Math.PI / 2).translate(0, -0.21, 0),
      new THREE.TorusGeometry(0.193, 0.012, n(6), n(18)).rotateX(Math.PI / 2).translate(0, 0.06, 0),
      new THREE.TorusGeometry(0.193, 0.012, n(6), n(18)).rotateX(Math.PI / 2).translate(0, -0.06, 0),
    ]).rotateZ(1.2);

    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.3, 0, 0),
      new THREE.Vector3(0.02, 0, 0),
      new THREE.Vector3(0.14, 0, 0.1),
      new THREE.Vector3(0.15, 0, 0.32),
    ]);
    const pipe = merge([
      new THREE.TubeGeometry(curve, n(14), 0.085, n(10)),
      new THREE.CylinderGeometry(0.125, 0.125, 0.07, n(12)).rotateZ(Math.PI / 2).translate(-0.3, 0, 0),
      new THREE.CylinderGeometry(0.125, 0.125, 0.07, n(12)).rotateX(Math.PI / 2).translate(0.15, 0, 0.32),
    ]);

    const hub = new THREE.LatheGeometry(
      [
        [0, 0.12],
        [0.09, 0.11],
        [0.12, 0.05],
        [0.22, 0.07],
        [0.29, 0.04],
        [0.33, -0.03],
        [0.3, -0.04],
        [0, 0],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      n(22),
    );

    const shape = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = [Math.cos(a) * 0.29, Math.sin(a) * 0.29] as const;
      if (i) shape.lineTo(...p);
      else shape.moveTo(...p);
    }
    const hole = new THREE.Path();
    hole.absarc(0, 0, 0.14, 0, Math.PI * 2, true);
    shape.holes.push(hole);
    const nut = new THREE.ExtrudeGeometry(shape, {
      depth: 0.15,
      bevelSize: 0.025,
      bevelThickness: 0.025,
      bevelEnabled: detail === 1,
      bevelSegments: 2,
      curveSegments: n(14),
    });
    nut.translate(0, 0, -0.075).rotateX(Math.PI / 2);

    const coil = new THREE.CatmullRomCurve3(
      Array.from({ length: 46 }, (_, i) => {
        const t = i / 45;
        const a = t * Math.PI * 2 * 4.5;
        return new THREE.Vector3(Math.cos(a) * 0.16, (t - 0.5) * 0.6, Math.sin(a) * 0.16);
      }),
    );
    const spring = new THREE.TubeGeometry(coil, n(80), 0.034, n(7)).rotateZ(1.45);

    return [
      { geometry: gear, material: this.steel },
      { geometry: can, material: this.paintOf(0x6e3a26, 0.8, 0.5) },
      { geometry: pipe, material: this.paintOf(0x6b5536, 0.7, 0.7) },
      { geometry: hub, material: this.steel },
      { geometry: nut, material: this.darkSteel },
      { geometry: spring, material: this.paintOf(0x3d4a45, 0.8, 0.5) },
    ];
  }
}

/** Sombra de quem dobra e de quem é repetido. Com uma só para todos, a mesma troca de `separate` se repete. */
const SKIN_SHADOW = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
const COPY_SHADOW = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });

/**
 * Dá material próprio às malhas repetidas. Um material dividido entre malhas de tipos diferentes faz
 * o Three.js procurar o programa de novo a cada troca, em todo quadro, e isso pesa em celular.
 */
export function separate(scene: THREE.Object3D): void {
  const single = new Set<unknown>();
  const copies: THREE.InstancedMesh[] = [];
  scene.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) copies.push(o);
    else if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) single.add(m);
  });
  const own = new Map<THREE.Material, THREE.Material>();
  for (const mesh of copies) {
    mesh.customDepthMaterial = COPY_SHADOW;
    const shared = mesh.material as THREE.Material;
    if (!single.has(shared)) continue;
    if (!own.has(shared)) own.set(shared, shared.clone());
    mesh.material = own.get(shared)!;
  }
}

/**
 * Teto para o reflexo de cada luz. De frente para uma luz forte, até parede e chapa fosca refletem muitas vezes o
 * branco da tela, e o brilho em volta vira um clarão. Vale para tudo que for montado depois.
 */
export function capShine(most: number): void {
  const part = 'lights_physical_pars_fragment';
  THREE.ShaderChunk[part] = THREE.ShaderChunk[part].replace(
    'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );',
    `reflectedLight.directSpecular += min( irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material ), vec3( ${most.toFixed(2)} * min( 1.0, dotNL * 1.2 ) ) );`,
  );
}

/** Camada do que só existe para fazer sombra. */
const SHADOW_ONLY = 1;

/** Malha que faz sombra e não é desenhada. Só funciona no desenhista que passou por `castUnseen`. */
export function shadowOnly(mesh: THREE.Mesh): void {
  mesh.layers.set(SHADOW_ONLY);
  mesh.castShadow = true;
}

/** Faz o passe de sombras enxergar também a camada só de sombra. */
export function castUnseen({ shadowMap }: THREE.WebGLRenderer): void {
  const { render } = shadowMap;
  shadowMap.render = (lights, scene, camera) => {
    camera.layers.enable(SHADOW_ONLY);
    render.call(shadowMap, lights, scene, camera);
    camera.layers.disable(SHADOW_ONLY);
  };
}

export function skinned(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.customDepthMaterial = SKIN_SHADOW;
  return mesh;
}

/** Junta geometrias mesmo quando só parte delas é indexada. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  if (!merged) throw new Error('merge: geometrias incompatíveis');
  return merged;
}

export function box(w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d).translate(x, y, z);
}

/** Bloco com a textura em escala real: `meters` por repetição. */
export function slab(w: number, h: number, d: number, meters = 5): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv!;
  for (let i = 0; i < uv.count; i++) {
    const face = Math.floor(i / 8);
    uv.setXY(i, (uv.getX(i) * (face === 0 ? d : w)) / meters, (uv.getY(i) * (face === 1 ? d : h)) / meters);
  }
  return g;
}

/** Barra fina entre dois pontos, para treliças. */
export function strut(a: THREE.Vector3, b: THREE.Vector3, thickness: number): THREE.BufferGeometry {
  const direction = b.clone().sub(a);
  const geometry = new THREE.BoxGeometry(thickness, direction.length(), thickness);
  geometry.applyQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()),
  );
  const mid = a.clone().add(b).multiplyScalar(0.5);
  return geometry.translate(mid.x, mid.y, mid.z);
}
