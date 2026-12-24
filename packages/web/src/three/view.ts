import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  ARENA_RADIUS,
  CRUSHER,
  postHolder,
  pullRadius,
  type EletroimaEvent,
} from '@juns/engine';
import type { PlaySession, Pose } from '../game/session';
import { Dummy } from './dummy';
import { Arcs, FieldRing, Particles } from './fx';
import { Kit } from './kit';
import { MagnetView } from './magnet';
import { softDot } from './textures';
import { buildPost, buildYard, Crane, Crusher, GROUND_Y, SUN_DIRECTION, type PostView } from './yard';

export type Quality = 'high' | 'low';

interface PlayerView {
  dummy: Dummy;
  shadow: THREE.Mesh;
  stuck: THREE.Mesh[];
  carried: THREE.Mesh | null;
  carriedKind: number;
  mode: 'alive' | 'caught' | 'falling' | 'gone';
  t: number;
  /** Há quanto tempo está fora sem ter sido levado pelo ímã na tela. */
  missing: number;
  from: THREE.Vector3;
  seat: THREE.Vector3;
}

/** Entre dois passos da simulação, mais a correção da rede que ainda desliza. */
function between(a: Pose, b: Pose, k: number, shift: Pose | undefined, out: Pose): Pose {
  out.x = a.x + (b.x - a.x) * k + (shift?.x ?? 0);
  out.y = a.y + (b.y - a.y) * k + (shift?.y ?? 0);
  out.z = a.z + (b.z - a.z) * k + (shift?.z ?? 0);
  return out;
}

interface Debris {
  object: THREE.Object3D;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
  radius: number;
}

/** Tira da cena e libera a memória de vídeo. Geometria compartilhada volta sozinha no próximo uso. */
function release(object: THREE.Object3D): void {
  object.removeFromParent();
  object.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
}

/** Um pouco maiores que a colisão, para lerem bem de longe. */
const DUMMY_SCALE = 1.2;
const ORANGE = new THREE.Color(1, 0.62, 0.2);
const BLUE = new THREE.Color(0.35, 0.78, 1);
const DUST = new THREE.Color(0.62, 0.5, 0.38);
const GOLD = new THREE.Color(1, 0.8, 0.3);

export class GameView {
  readonly camera = new THREE.PerspectiveCamera(36, 1, 0.5, 320);
  menu = true;
  /** Eventos que nascem da animação, não da simulação. */
  onChew: () => void = () => {};
  onBurst: () => void = () => {};

  private readonly renderer: THREE.WebGLRenderer;
  private readonly blobPlanes = new Map<number, THREE.PlaneGeometry>();
  private readonly scene = new THREE.Scene();
  private readonly fog = new THREE.Fog(0xc99a6d, 34, 120);
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly kit = new Kit();
  private readonly crane: Crane;
  private readonly crusher: Crusher;
  private readonly magnet: MagnetView;
  private readonly ring = new FieldRing();
  private readonly sparks: Particles;
  private readonly dust: Particles;
  private readonly arcs = new Arcs(14);
  private readonly youRing: THREE.Mesh;
  private readonly targetArrow: THREE.Group;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly sun: THREE.DirectionalLight;
  private players: PlayerView[] = [];
  private posts: PostView[] = [];
  private readonly scraps = new Map<number, { mesh: THREE.Mesh; shadow: THREE.Mesh; spin: number }>();
  private debris: Debris[] = [];
  private time = 0;
  private shake = 0;
  private readonly look = new THREE.Vector3();
  private readonly follow = new THREE.Vector3();
  private width = 1;
  private height = 1;
  private quality: Quality;
  private slowFrames = 0;
  private measured = -90;
  private readonly magnetAt = new THREE.Vector3();

  constructor(
    private readonly host: HTMLElement,
    quality: Quality,
  ) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();
    this.scene.fog = this.fog;

    this.scene.add(new THREE.HemisphereLight(0x9db9cc, 0x6d4d33, 0.95));
    this.sun = new THREE.DirectionalLight(0xffd2a0, 3.5);
    this.sun.position.copy(SUN_DIRECTION).multiplyScalar(42);
    this.sun.castShadow = true;
    Object.assign(this.sun.shadow.camera, { left: -27, right: 27, top: 24, bottom: -24, near: 4, far: 90 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun);
    const rim = new THREE.DirectionalLight(0x7fb4e6, 0.9);
    rim.position.set(9, 9, -14);
    this.scene.add(rim);

    this.scene.add(buildYard(this.kit, quality === 'high' ? 2048 : 1024));
    this.crane = new Crane(this.kit);
    this.crusher = new Crusher(this.kit);
    this.scene.add(this.crane.root, this.crusher.root, this.ring.mesh, this.arcs.mesh);
    this.magnet = new MagnetView(this.kit, this.scene);

    const soft = softDot();
    this.sparks = new Particles(420, true, soft);
    this.dust = new Particles(220, false, soft);
    this.scene.add(this.dust.points, this.sparks.points);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: soft,
      color: 0x000000,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });

    this.youRing = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.72, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }),
    );
    this.youRing.renderOrder = 2;
    this.targetArrow = new THREE.Group();
    const arrow = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.42, 4).rotateX(Math.PI),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 1.7, 0.15) }),
    );
    this.targetArrow.add(arrow);
    this.scene.add(this.youRing, this.targetArrow);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.55, 1);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.applyQuality();
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  private applyQuality(): void {
    const high = this.quality === 'high';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, high ? 1.75 : 1));
    this.sun.shadow.mapSize.setScalar(high ? 2048 : 1024);
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.bloom.enabled = high;
    this.resize(true);
  }

  private resize(force = false): void {
    const width = Math.max(1, this.host.clientWidth);
    const height = Math.max(1, this.host.clientHeight);
    if (!force && width === this.width && height === this.height) return;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    for (const p of [this.sparks, this.dust]) {
      p.setViewport(height * this.renderer.getPixelRatio(), this.camera.fov);
    }
  }

  /** Monta bonecos e postes de uma rodada nova. */
  reset(session: PlaySession): void {
    for (const p of this.players) {
      release(p.dummy.root);
      p.dummy.dispose();
      p.shadow.removeFromParent();
    }
    for (const p of this.posts) release(p.root);
    for (const s of this.scraps.values()) {
      s.mesh.removeFromParent();
      s.shadow.removeFromParent();
    }
    this.scraps.clear();
    for (const d of this.debris) release(d.object);
    this.debris = [];
    this.magnet.load.clear();

    this.players = session.roster.map((c) => {
      const dummy = new Dummy(this.kit, c.color, c.hat);
      dummy.root.scale.setScalar(DUMMY_SCALE);
      this.scene.add(dummy.root);
      return {
        dummy,
        shadow: this.blob(1.25),
        stuck: [],
        carried: null,
        carriedKind: -1,
        mode: 'alive',
        t: 0,
        missing: 0,
        from: new THREE.Vector3(),
        seat: new THREE.Vector3(),
      };
    });
    this.posts = session.state.posts.map((p) => {
      const view = buildPost(this.kit);
      view.root.position.set(p.x, 0, p.z);
      this.scene.add(view.root);
      return view;
    });
  }

  private blob(size: number): THREE.Mesh {
    let plane = this.blobPlanes.get(size);
    if (!plane) {
      plane = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2);
      this.blobPlanes.set(size, plane);
    }
    const mesh = new THREE.Mesh(plane, this.shadowMaterial);
    mesh.position.y = 0.02;
    this.scene.add(mesh);
    return mesh;
  }

  private burst(x: number, y: number, z: number, count: number, color: THREE.Color, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random());
      this.sparks.emit(x, y, z, [Math.sin(a) * v, Math.random() * v * 1.1, Math.cos(a) * v], {
        life: 0.25 + Math.random() * 0.45,
        size: 0.1 + Math.random() * 0.1,
        color,
        gravity: 13,
        drag: 1,
      });
    }
  }

  private puff(x: number, z: number, count: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = spread * (0.4 + Math.random() * 0.8);
      this.dust.emit(x, 0.12, z, [Math.sin(a) * v, 0.3 + Math.random() * 0.5, Math.cos(a) * v], {
        life: 0.45 + Math.random() * 0.4,
        size: 0.25,
        grow: 0.7,
        color: DUST,
        alpha: 0.34,
        drag: 3.5,
      });
    }
  }

  handle(events: readonly EletroimaEvent[], session: PlaySession): void {
    const { state } = session;
    for (const e of events) {
      switch (e.type) {
        case 'phase':
          if (e.phase === 'pull') {
            this.shake = Math.max(this.shake, 0.5);
            this.puff(state.magnet.x, state.magnet.z, 26, 6);
          }
          break;
        case 'throw':
          this.players[e.player]?.dummy.playThrow();
          break;
        case 'stick':
          this.players[e.player]?.dummy.playHit();
          this.burst(e.x, Math.max(0.7, e.y), e.z, 16, ORANGE, 4);
          if (session.roster[e.player]?.you) this.shake = Math.max(this.shake, 0.28);
          break;
        case 'land':
          this.puff(e.x, e.z, 5, 1.6);
          break;
        case 'shove': {
          this.players[e.player]?.dummy.playShove();
          this.players[e.target]?.dummy.playHit();
          const q = state.players[e.target]!;
          this.burst(q.x, 1, q.z, e.passed ? 18 : 8, e.passed ? ORANGE : GOLD, 3.2);
          this.puff(q.x, q.z, 7, 2.4);
          if (session.roster[e.target]?.you) this.shake = Math.max(this.shake, 0.3);
          break;
        }
        case 'whiff':
          this.players[e.player]?.dummy.playShove();
          break;
        case 'grab': {
          const p = state.players[e.player]!;
          this.burst(p.x + Math.sin(p.face) * 0.5, 1, p.z + Math.cos(p.face) * 0.5, 6, GOLD, 2);
          break;
        }
        case 'strip': {
          const p = state.players[e.player]!;
          this.burst(p.x, 1.2, p.z, 26, BLUE, 3.4);
          break;
        }
        case 'caught': {
          const v = this.players[e.player];
          const p = state.players[e.player]!;
          if (!v) break;
          v.mode = 'caught';
          v.t = 0;
          v.from.set(p.x, 0, p.z);
          const n = this.players.filter((q) => q.mode === 'caught').length - 1;
          const a = n * 2.4 + 0.6;
          const r = n === 0 ? 0.25 : 0.85;
          v.seat.set(Math.sin(a) * r, -1.72 * DUMMY_SCALE, Math.cos(a) * r);
          this.shake = Math.max(this.shake, 0.6);
          this.burst(state.magnet.x, state.magnet.y, state.magnet.z, 40, BLUE, 5);
          break;
        }
        case 'release':
          for (const i of e.players) {
            const v = this.players[i];
            if (!v) continue;
            v.dummy.root.getWorldPosition(v.from);
            v.mode = 'falling';
            v.t = 0;
          }
          break;
        case 'win': {
          const p = state.players[e.player]!;
          for (let i = 0; i < 4; i++) {
            this.burst(p.x + (Math.random() - 0.5) * 2, 2.4, p.z + (Math.random() - 0.5) * 2, 18, i % 2 ? GOLD : BLUE, 4);
          }
          break;
        }
        default:
          break;
      }
    }
  }

  private explode(v: PlayerView): void {
    v.mode = 'gone';
    for (const object of v.dummy.scatter()) {
      this.scene.add(object);
      const a = Math.random() * Math.PI * 2;
      const out = 1.5 + Math.random() * 4.2;
      this.debris.push({
        object,
        // Puxa um pouco para a plataforma, onde está a plateia.
        velocity: new THREE.Vector3(Math.sin(a) * out - 1.9, 8 + Math.random() * 6, Math.cos(a) * out + 2.3),
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(22),
        life: 6,
        radius: 0.16,
      });
    }
    for (let i = 0; i < 9; i++) {
      const mesh = this.kit.scrapMesh(i % 2 ? 5 : 4);
      mesh.scale.setScalar(0.55);
      mesh.position.set(CRUSHER.x, 1.6, CRUSHER.z);
      this.scene.add(mesh);
      this.debris.push({
        object: mesh,
        velocity: new THREE.Vector3((Math.random() - 0.65) * 8, 7 + Math.random() * 7, (Math.random() - 0.35) * 8),
        spin: new THREE.Vector3(Math.random(), Math.random(), Math.random()).multiplyScalar(18),
        life: 5,
        radius: 0.12,
      });
    }
    v.dummy.root.visible = false;
    this.burst(CRUSHER.x, 1.8, CRUSHER.z, 46, ORANGE, 7);
    this.shake = Math.max(this.shake, 0.45);
    this.onBurst();
  }

  private updateDebris(dt: number): void {
    this.debris = this.debris.filter((d) => {
      d.life -= dt;
      d.velocity.y -= 15 * dt;
      d.object.position.addScaledVector(d.velocity, dt);
      const p = d.object.position;
      const onDeck = Math.hypot(p.x, p.z) < ARENA_RADIUS + 0.3 && p.y > -0.6;
      const floor = (onDeck ? 0 : GROUND_Y) + d.radius;
      if (p.y < floor && d.velocity.y < 0) {
        p.y = floor;
        d.velocity.y *= -0.42;
        d.velocity.x *= 0.66;
        d.velocity.z *= 0.66;
        d.spin.multiplyScalar(0.6);
      }
      d.object.rotation.x += d.spin.x * dt;
      d.object.rotation.y += d.spin.y * dt;
      d.object.rotation.z += d.spin.z * dt;
      if (d.life < 0.6) d.object.scale.multiplyScalar(Math.exp(-dt * 6));
      if (d.life > 0) return true;
      d.object.removeFromParent();
      return false;
    });
  }

  private updatePlayers(session: PlaySession, dt: number): void {
    const { state, previous, alpha, correction } = session;
    const { magnet } = state;
    const at: Pose = { x: 0, y: 0, z: 0 };
    this.youRing.visible = false;
    this.targetArrow.visible = false;
    state.players.forEach((p, i) => {
      const v = this.players[i];
      if (!v || v.mode === 'gone') {
        if (v) v.shadow.visible = false;
        return;
      }
      const root = v.dummy.root;
      const now = { x: p.x, y: 0, z: p.z };
      const { x, z } = between(previous.players[i] ?? now, now, alpha, correction?.players[i], at);
      v.t += dt;
      // Já estava fora quando esta pessoa entrou para assistir: não houve cena para mostrar.
      if (v.mode === 'alive' && !p.alive) {
        v.missing += dt;
        if (v.missing > 0.6) {
          v.mode = 'gone';
          root.visible = false;
          return;
        }
      }
      const you = session.roster[i]?.you ?? false;

      if (v.mode === 'alive') {
        root.position.set(x, 0, z);
        const won = state.winner === i;
        const face = won ? Math.atan2(this.camera.position.x - x, this.camera.position.z - z) : p.face;
        const turn = Math.atan2(Math.sin(face - root.rotation.y), Math.cos(face - root.rotation.y));
        root.rotation.y += turn * (1 - Math.exp(-dt * (won ? 6 : 18)));
        v.shadow.position.set(x, 0.02, z);
        if (you && !this.menu) {
          this.youRing.visible = true;
          this.youRing.position.set(x, 0.045, z);
          this.youRing.scale.setScalar(1 + Math.sin(this.time * 5) * 0.04);
        }
        if (magnet.phase === 'aim' && magnet.target === i) {
          this.targetArrow.visible = true;
          this.targetArrow.position.set(x, 3.55 + Math.abs(Math.sin(this.time * 7)) * 0.22, z);
          this.targetArrow.rotation.y = this.time * 4;
        }
        if (p.pull > 0.1 && p.post < 0 && Math.random() < dt * 26) this.puff(x, z, 1, 0.5);
      } else if (v.mode === 'caught') {
        const k = Math.min(1, v.t / 0.2);
        const e = k * k;
        root.position.set(
          v.from.x + (this.magnetAt.x + v.seat.x - v.from.x) * e,
          (this.magnetAt.y + v.seat.y) * e,
          v.from.z + (this.magnetAt.z + v.seat.z - v.from.z) * e,
        );
        root.rotation.y += dt * 1.2;
        v.shadow.visible = false;
      } else {
        // Cai no funil e só depois explode.
        const y = v.from.y - 13 * v.t * v.t;
        root.position.set(
          v.from.x + (CRUSHER.x - v.from.x) * Math.min(1, v.t * 2),
          Math.max(GROUND_Y + 1.6, y),
          v.from.z + (CRUSHER.z - v.from.z) * Math.min(1, v.t * 2),
        );
        root.rotation.y += dt * 9;
        if (v.t > 0.42 && v.t - dt <= 0.42) {
          this.crusher.chew();
          this.onChew();
        }
        if (v.t > 0.42) {
          this.shake = Math.max(this.shake, 0.16);
          this.burst(CRUSHER.x, 1.5, CRUSHER.z, 2, ORANGE, 4.5);
          root.position.y -= (v.t - 0.42) * 2.4;
        }
        if (v.t > 1.02) {
          this.explode(v);
          return;
        }
      }

      while (v.stuck.length > p.stuck.length) v.stuck.pop()!.removeFromParent();
      while (v.stuck.length < p.stuck.length) {
        const n = v.stuck.length;
        const mesh = this.kit.scrapMesh(p.stuck[n]!);
        v.dummy.slots[n % v.dummy.slots.length]!.add(mesh);
        v.stuck.push(mesh);
      }
      if (v.carriedKind !== p.carry) {
        v.carried?.removeFromParent();
        v.carried = null;
        v.carriedKind = p.carry;
        if (p.carry >= 0) {
          v.carried = this.kit.scrapMesh(p.carry);
          v.dummy.hands.add(v.carried);
        }
      }
      v.dummy.update(dt, {
        speed: v.mode === 'alive' ? Math.hypot(p.walkX, p.walkZ) : 0,
        carrying: p.carry >= 0,
        holding: v.mode === 'alive' && p.post >= 0,
        pull: v.mode === 'alive' ? p.pull : 1,
        stunned: v.mode === 'alive' && p.stun > 0,
        caught: v.mode !== 'alive',
        winning: state.winner === i,
      });
    });
  }

  private updateScraps(session: PlaySession, dt: number): void {
    const { state, previous, alpha, correction } = session;
    const at: Pose = { x: 0, y: 0, z: 0 };
    const seen = new Set<number>();
    for (const s of state.scraps) {
      seen.add(s.id);
      let v = this.scraps.get(s.id);
      if (!v) {
        v = { mesh: this.kit.scrapMesh(s.kind), shadow: this.blob(0.95), spin: s.id * 1.7 };
        this.scene.add(v.mesh);
        this.scraps.set(s.id, v);
      }
      const { x, y, z } = between(previous.scraps.get(s.id) ?? s, s, alpha, correction?.scraps.get(s.id), at);
      v.mesh.position.set(x, y + 0.17, z);
      if (s.mode === 'floor') {
        v.mesh.rotation.set(0, v.spin, 0);
      } else {
        v.mesh.rotation.x += dt * (s.mode === 'fly' ? 13 : 4);
        v.mesh.rotation.z += dt * 5;
      }
      v.shadow.position.set(x, 0.02, z);
      // A sombra cresce conforme a peça desce: dá para desviar.
      v.shadow.scale.setScalar(s.mode === 'fall' ? Math.max(0.5, 1.7 - y * 0.1) : 1);
      if (s.mode === 'fly' && Math.random() < dt * 60) {
        this.sparks.emit(x, y + 0.15, z, [0, 0.3, 0], { life: 0.25, size: 0.14, color: ORANGE, alpha: 0.5 });
      }
    }
    for (const [id, v] of this.scraps) {
      if (seen.has(id)) continue;
      v.mesh.removeFromParent();
      v.shadow.removeFromParent();
      this.scraps.delete(id);
    }
  }

  private updateCamera(session: PlaySession, dt: number): void {
    const { state } = session;
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const rattle = this.shake * this.shake * 0.7;
    const jitter = () => (Math.random() - 0.5) * rattle;
    if (this.menu) {
      this.fog.near = 34;
      this.fog.far = 120;
      this.crane.showJib(true);
      const a = Math.sin(this.time * 0.09) * 0.5 + 0.32;
      const portrait = this.camera.aspect < 0.9;
      const d = portrait ? 25 : 17.5;
      this.camera.position.set(Math.sin(a) * d, portrait ? 7 : 4.4, Math.cos(a) * d);
      this.look.set(portrait ? 0 : -3.4 * Math.cos(a), portrait ? 4.2 : 2.7, portrait ? 0 : 3.4 * Math.sin(a));
      this.camera.lookAt(this.look);
      return;
    }
    const youIndex = session.roster.findIndex((c) => c.you);
    const you = state.players[youIndex];
    const winner = state.players[state.winner];
    const focus = winner ?? (you?.alive ? you : state.magnet);
    const zoom = winner ? 0.42 : 1;
    const k = 1 - Math.exp(-dt * (winner ? 2.2 : 3.2));
    const fx = focus.x * (winner ? 1 : 0.16);
    const fz = focus.z * (winner ? 1 : 0.13);
    this.follow.x += (fx - this.follow.x) * k;
    this.follow.z += (fz - this.follow.z) * k;
    this.follow.y += (zoom - this.follow.y) * k;
    // Enquadra a plataforma inteira na largura e na altura da tela.
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const byWidth = (ARENA_RADIUS + 0.9) / (half * this.camera.aspect);
    const byHeight = (ARENA_RADIUS * 0.96 + 0.8) / half;
    const distance = Math.max(byWidth, byHeight) * this.follow.y;
    // Em pé a câmera sobe muito: a névoa recua e a lança sai da frente.
    this.fog.near = Math.max(34, distance + 8);
    this.fog.far = this.fog.near + 86;
    this.crane.showJib(this.camera.aspect >= 0.9);
    // Na comemoração a câmera chega perto e desce.
    const close = (1 - this.follow.y) / 0.58;
    const pitch = (this.camera.aspect < 0.9 ? 1.02 : 0.87) - 0.42 * close;
    const side = this.camera.aspect < 0.9 ? 0 : 1.7 * close;
    this.camera.position.set(
      this.follow.x + side + jitter(),
      Math.sin(pitch) * distance + jitter(),
      this.follow.z + Math.cos(pitch) * distance + 0.2,
    );
    this.look.set(this.follow.x + side + jitter(), 0.2 + close * 1.1, this.follow.z + 0.35 * (1 - close));
    this.camera.lookAt(this.look);
  }

  /** Volta a câmera para o enquadramento normal sem deslizar. */
  snapCamera(): void {
    this.follow.set(0, 1, 0);
  }

  render(session: PlaySession, dt: number): void {
    this.resize();
    this.time += dt;
    const { state } = session;
    const m = state.magnet;
    const at = between(session.previous.magnet, m, session.alpha, session.correction?.magnet, { x: 0, y: 0, z: 0 });
    this.magnetAt.set(at.x, at.y, at.z);
    const anchor = this.crane.aim(this.magnetAt.x, this.magnetAt.z, new THREE.Vector3());
    const locked = m.phase === 'aim' && m.locked;
    const carrying = m.phase === 'dump' && !m.released && m.duration > 1;
    this.magnet.update(
      dt,
      this.magnetAt,
      anchor,
      m.phase === 'pull' ? 'pull' : carrying ? 'carry' : locked ? 'lock' : m.phase === 'aim' ? 'aim' : 'idle',
      this.time,
    );
    const pulling = m.phase === 'pull';
    this.ring.update(
      dt,
      this.magnetAt.x,
      this.magnetAt.z,
      pullRadius(m.cycle),
      pulling ? 'pull' : locked ? 'lock' : m.phase === 'aim' ? 'aim' : 'off',
      m.phase === 'aim' ? m.t / Math.max(0.01, m.duration) : 1,
    );

    this.updatePlayers(session, dt);
    this.updateScraps(session, dt);
    this.updateDebris(dt);
    this.crusher.update(dt, this.time);

    state.posts.forEach((p, i) => {
      const v = this.posts[i];
      if (!v) return;
      const y = p.up ? 0 : -2.1;
      v.root.position.y += (y - v.root.position.y) * Math.min(1, dt * 5);
      v.root.visible = v.root.position.y > -2;
      if (postHolder(state, i) >= 0) v.lamp.color.setRGB(3.6, 0.7, 0.2);
      else v.lamp.color.setRGB(0.4, 2.6, 1);
    });

    if (pulling && state.winner < 0) {
      const radius = pullRadius(m.cycle);
      const tip = new THREE.Vector3(this.magnetAt.x, this.magnetAt.y - 0.15, this.magnetAt.z);
      for (let n = 0; n < 2; n++) {
        if (Math.random() > dt * 60) continue;
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * radius;
        const x = this.magnetAt.x + Math.sin(a) * r;
        const z = this.magnetAt.z + Math.cos(a) * r;
        if (Math.hypot(x, z) > ARENA_RADIUS) continue;
        this.sparks.emit(x, 0.1, z, [-Math.sin(a) * r * 1.4, this.magnetAt.y * 1.1, -Math.cos(a) * r * 1.4], {
          life: 0.8,
          size: 0.13,
          color: BLUE,
        });
      }
      if (Math.random() < dt * 14) {
        const victims = state.players.filter((p) => p.alive && p.pull > 0.15);
        const p = victims[Math.floor(Math.random() * victims.length)];
        const a = Math.random() * Math.PI * 2;
        const to = p
          ? new THREE.Vector3(p.x, 1.2, p.z)
          : new THREE.Vector3(this.magnetAt.x + Math.sin(a) * 2, 0.05, this.magnetAt.z + Math.cos(a) * 2);
        this.arcs.strike(tip.clone().add(new THREE.Vector3(Math.sin(a), 0, Math.cos(a))), to);
      }
    }
    this.sparks.update(dt);
    this.dust.update(dt);
    this.updateCamera(session, dt);
    this.arcs.update(dt, this.camera);
    this.composer.render(dt);
    this.watchSpeed(dt);
  }

  /** Baixa a qualidade uma vez se a máquina não der conta. */
  private watchSpeed(dt: number): void {
    if (this.quality === 'low' || document.hidden || dt > 0.25) return;
    if (++this.measured <= 0) return;
    if (dt > 0.028) this.slowFrames++;
    if (this.measured < 150) return;
    if (this.slowFrames > 100) {
      this.quality = 'low';
      this.applyQuality();
    }
    this.measured = 0;
    this.slowFrames = 0;
  }

  /** Posição na tela, em pixels, logo acima da cabeça do jogador. */
  labelAt(index: number, out: { x: number; y: number; visible: boolean }): void {
    const v = this.players[index];
    if (!v || v.mode !== 'alive') {
      out.visible = false;
      return;
    }
    const p = v.dummy.root.position.clone();
    p.y += 2.6;
    p.project(this.camera);
    out.visible = p.z < 1;
    out.x = (p.x * 0.5 + 0.5) * this.width;
    out.y = (-p.y * 0.5 + 0.5) * this.height;
  }

  /** Direção no chão do jogador até o cursor. */
  aimFrom(index: number, clientX: number, clientY: number): number | null {
    const v = this.players[index];
    if (!v) return null;
    const rect = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1),
      this.camera,
    );
    // Na altura do peito, senão a mira passa por trás de quem está perto.
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.7), new THREE.Vector3());
    if (!hit) return null;
    const p = v.dummy.root.position;
    return Math.atan2(hit.x - p.x, hit.z - p.z);
  }

  dispose(): void {
    this.composer.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
