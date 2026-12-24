import * as THREE from 'three';
import { ARENA_RADIUS } from '@juns/engine';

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

/** Marca no chão: amarela enquanto mira, vermelha ao travar, azul puxando. */
export class FieldRing {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private shown = 0;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      uniforms: {
        time: { value: 0 },
        alpha: { value: 0 },
        pull: { value: 0 },
        charge: { value: 0 },
        tint: { value: new THREE.Color() },
      },
      vertexShader: `varying vec2 vP; varying vec3 vW; void main(){ vP = position.xz; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        varying vec2 vP; varying vec3 vW; uniform float time, alpha, pull, charge; uniform vec3 tint;
        void main(){
          float r = length(vP); if (r > 1.0 || length(vW.xz) > ${(ARENA_RADIUS + 0.35).toFixed(2)}) discard;
          float a = atan(vP.y, vP.x);
          float edge = smoothstep(0.93, 0.945, r) * smoothstep(1.0, 0.985, r);
          float dash = step(0.38, fract(a * 3.8197 + time * mix(0.6, -1.4, pull)));
          float fill = 0.10 + 0.13 * smoothstep(0.2, 1.0, r);
          float waves = smoothstep(0.72, 1.0, fract(r * 4.0 + time * 2.2)) * pull * (1.0 - r * 0.6);
          float sweep = step(r, charge) * (1.0 - pull) * 0.16 + smoothstep(0.03, 0.0, abs(r - charge)) * (1.0 - pull) * 0.7;
          float o = edge * dash + fill + waves * 0.55 + sweep;
          gl_FragColor = vec4(tint * (1.0 + edge * 0.7 + waves * 0.8), clamp(o, 0.0, 1.0) * alpha);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), this.material);
    this.mesh.position.y = 0.035;
    this.mesh.renderOrder = 1;
  }

  update(dt: number, x: number, z: number, radius: number, state: 'off' | 'aim' | 'lock' | 'pull', charge: number): void {
    const u = this.material.uniforms;
    this.shown += ((state === 'off' ? 0 : 1) - this.shown) * Math.min(1, dt * 10);
    u.time!.value += dt;
    u.alpha!.value = this.shown;
    if (state !== 'off') {
      u.pull!.value = state === 'pull' ? 1 : 0;
      u.charge!.value = charge;
      (u.tint!.value as THREE.Color).setHex(state === 'aim' ? 0xffc72e : state === 'lock' ? 0xff4326 : 0x58c8ff);
    }
    this.mesh.visible = this.shown > 0.01;
    this.mesh.position.x = x;
    this.mesh.position.z = z;
    this.mesh.scale.setScalar(radius);
  }
}
