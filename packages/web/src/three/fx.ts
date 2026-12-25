import * as THREE from 'three';
import { splat } from './textures';

interface Particle {
  life: number;
  max: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  size: number;
  grow: number;
}

/** Partículas em um só THREE.Points. `additive` para faíscas, normal para poeira. */
export class Particles {
  readonly points: THREE.Points;
  private readonly data: Particle[] = [];
  private readonly position: THREE.BufferAttribute;
  private readonly color: THREE.BufferAttribute;
  private readonly size: THREE.BufferAttribute;
  private readonly material: THREE.ShaderMaterial;
  private next = 0;

  constructor(private readonly capacity: number, additive: boolean, map: THREE.Texture) {
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.BufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.size = new THREE.BufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    geometry.setAttribute('tint', this.color);
    geometry.setAttribute('size', this.size);
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: map }, scale: { value: 800 } },
      vertexShader: `attribute vec4 tint; attribute float size; varying vec4 vTint; uniform float scale;
        void main(){ vTint = tint; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec4 vTint; uniform sampler2D map;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vTint.rgb, vTint.a * t.a);
        if (gl_FragColor.a < 0.003) discard;
        #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geometry, this.material);
    this.points.frustumCulled = false;
    for (let i = 0; i < capacity; i++) {
      this.data.push({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, gravity: 0, drag: 0, size: 0, grow: 0 });
    }
  }

  setViewport(heightPx: number, fovDeg: number): void {
    this.material.uniforms.scale!.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  emit(
    x: number,
    y: number,
    z: number,
    v: [number, number, number],
    o: { life: number; size: number; color: THREE.Color; alpha?: number; gravity?: number; drag?: number; grow?: number },
  ): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    Object.assign(this.data[i]!, {
      life: o.life,
      max: o.life,
      vx: v[0],
      vy: v[1],
      vz: v[2],
      gravity: o.gravity ?? 0,
      drag: o.drag ?? 0,
      size: o.size,
      grow: o.grow ?? 0,
    });
    this.position.setXYZ(i, x, y, z);
    this.color.setXYZW(i, o.color.r, o.color.g, o.color.b, o.alpha ?? 1);
    this.alpha[i] = o.alpha ?? 1;
  }

  private readonly alpha: number[] = [];

  update(dt: number): void {
    this.data.forEach((p, i) => {
      if (p.life <= 0) {
        this.size.setX(i, 0);
        return;
      }
      p.life -= dt;
      p.vy -= p.gravity * dt;
      const keep = Math.exp(-p.drag * dt);
      p.vx *= keep;
      p.vy *= keep;
      p.vz *= keep;
      let y = this.position.getY(i) + p.vy * dt;
      if (p.gravity > 0 && y < 0.03 && p.vy < 0) {
        y = 0.03;
        p.vy *= -0.35;
      }
      this.position.setXYZ(i, this.position.getX(i) + p.vx * dt, y, this.position.getZ(i) + p.vz * dt);
      const k = Math.max(0, p.life / p.max);
      this.size.setX(i, p.size + p.grow * (1 - k));
      this.color.setW(i, (this.alpha[i] ?? 1) * k);
    });
    this.position.needsUpdate = this.color.needsUpdate = this.size.needsUpdate = true;
  }
}

/** Raios elétricos: fitas finas sempre viradas para a câmera. */
export class Arcs {
  readonly mesh: THREE.Mesh;
  private readonly position: THREE.BufferAttribute;
  private readonly bolts: { from: THREE.Vector3; to: THREE.Vector3; life: number }[] = [];
  private static readonly SEGMENTS = 9;

  constructor(private readonly count: number) {
    const n = Arcs.SEGMENTS;
    const geometry = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(count * (n + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.position);
    const index: number[] = [];
    for (let b = 0; b < count; b++) {
      for (let s = 0; s < n; s++) {
        const v = (b * (n + 1) + s) * 2;
        index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
      this.bolts.push({ from: new THREE.Vector3(), to: new THREE.Vector3(), life: 0 });
    }
    geometry.setIndex(index);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.6, 3.6, 6),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        // Luz somada não tem frente nem fundo: uma passada basta.
        forceSinglePass: true,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  strike(from: THREE.Vector3, to: THREE.Vector3, life = 0.12): void {
    const bolt = this.bolts.reduce((a, b) => (b.life < a.life ? b : a));
    bolt.from.copy(from);
    bolt.to.copy(to);
    bolt.life = life;
  }

  update(dt: number, camera: THREE.Camera): void {
    const n = Arcs.SEGMENTS;
    const p = new THREE.Vector3();
    const side = new THREE.Vector3();
    const view = new THREE.Vector3();
    this.bolts.forEach((bolt, b) => {
      bolt.life -= dt;
      const length = bolt.from.distanceTo(bolt.to);
      for (let s = 0; s <= n; s++) {
        const v = (b * (n + 1) + s) * 2;
        if (bolt.life <= 0) {
          this.position.setXYZ(v, 0, -50, 0);
          this.position.setXYZ(v + 1, 0, -50, 0);
          continue;
        }
        const t = s / n;
        const wobble = Math.sin(t * Math.PI) * length * 0.13;
        p.lerpVectors(bolt.from, bolt.to, t);
        p.x += (Math.random() - 0.5) * wobble * 2;
        p.y += (Math.random() - 0.5) * wobble;
        p.z += (Math.random() - 0.5) * wobble * 2;
        view.copy(camera.position).sub(p);
        side.copy(bolt.to).sub(bolt.from).cross(view).normalize().multiplyScalar(0.028 * (1 - t * 0.5));
        this.position.setXYZ(v, p.x + side.x, p.y + side.y, p.z + side.z);
        this.position.setXYZ(v + 1, p.x - side.x, p.y - side.y, p.z - side.z);
      }
    });
    this.position.needsUpdate = true;
  }
}

const UP = new THREE.Vector3(0, 0, 1);

/** Manchas de sangue que ficam no chão e nas paredes até a partida acabar. */
export class Stains {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  private next = 0;
  private readonly growing: { mesh: number; slot: number; at: THREE.Matrix4; size: number; t: number }[] = [];
  private static readonly PER_KIND = 70;

  constructor() {
    const plane = new THREE.PlaneGeometry(1, 1);
    this.meshes = [3, 14, 29].map((seed, i) => {
      const material = new THREE.MeshStandardMaterial({
        alphaMap: splat(seed),
        color: 0x330303,
        roughness: 0.22,
        metalness: 0.05,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2 - i,
      });
      const mesh = new THREE.InstancedMesh(plane, material, Stains.PER_KIND);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      this.group.add(mesh);
      return mesh;
    });
  }

  add(at: THREE.Vector3, normal: THREE.Vector3, size: number, stretch = 1): void {
    const mesh = this.next % this.meshes.length;
    const slot = Math.floor(this.next / this.meshes.length) % Stains.PER_KIND;
    this.next++;
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, normal);
    turn.multiply(new THREE.Quaternion().setFromAxisAngle(UP, Math.random() * Math.PI * 2));
    const matrix = new THREE.Matrix4().compose(at, turn, new THREE.Vector3(1, stretch, 1));
    this.growing.push({ mesh, slot, at: matrix, size, t: 0 });
    this.meshes[mesh]!.count = Math.max(this.meshes[mesh]!.count, slot + 1);
    this.update(0);
  }

  update(dt: number): void {
    const m = new THREE.Matrix4();
    const scale = new THREE.Vector3();
    for (let i = this.growing.length - 1; i >= 0; i--) {
      const g = this.growing[i]!;
      g.t = Math.min(1, g.t + dt * 2.6);
      const k = g.size * (0.25 + 0.75 * (1 - (1 - g.t) ** 3));
      const mesh = this.meshes[g.mesh]!;
      mesh.setMatrixAt(g.slot, m.copy(g.at).scale(scale.set(k, k, 1)));
      mesh.instanceMatrix.needsUpdate = true;
      if (g.t >= 1) this.growing.splice(i, 1);
    }
  }

  clear(): void {
    this.next = 0;
    this.growing.length = 0;
    for (const mesh of this.meshes) mesh.count = 0;
  }
}
