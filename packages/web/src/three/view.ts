import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import type { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ARENA, CRUSHER, dread, type EletroimaEvent } from '@juns/engine';
import type { PlaySession } from '../game/session';
import { Arcs, Particles, Stains } from './fx';
import { gradePass } from './grade';
import { Kit } from './kit';
import { MAGNET_REST_Y, MagnetView, type MagnetMode } from './magnet';
import { Person, PERSON_SCALE } from './person';
import { buildShed, Crusher, HOPPER_TOP, Lamps } from './shed';
import { softDot } from './textures';
import { BALL_RADIUS, Weight } from './weight';

export type Quality = 'high' | 'low';
/** Momentos da morte que têm som próprio. */
export type Beat = 'slam' | 'yank' | 'drop' | 'grind';

interface PersonView {
  person: Person;
  shadow: THREE.Mesh;
  mode: 'alive' | 'victim' | 'gone';
  /** Há quanto tempo está fora sem a morte ter aparecido na tela. */
  missing: number;
}

interface Victim {
  index: number;
  t: number;
  from: THREE.Vector3;
  yaw: number;
  drops: number;
}

interface Debris {
  object: THREE.Object3D;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  radius: number;
  rest: boolean;
}

/** Roteiro da morte, em segundos depois de o ímã ligar. */
const SLAM = 0.3;
const YANK = 0.62;
const CARRY = 0.95;
const DROP = 1.75;
const GRIND = 2.02;
const GONE = 2.85;
const PULL_Y = 4.4;

const BLOOD = new THREE.Color(0.3, 0.008, 0.006);
const SPARK = new THREE.Color(1, 0.62, 0.25);
const ELECTRIC = new THREE.Color(0.55, 0.8, 1);
const DUST = new THREE.Color(0.2, 0.19, 0.17);
const FLOOR_UP = new THREE.Vector3(0, 1, 0);

const ease = (t: number) => {
  const k = Math.max(0, Math.min(1, t));
  return k * k * (3 - 2 * k);
};

/** Pedaço irregular, para não virar bolinha. */
function lumpGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(0.04 + Math.random() * 0.05, 2).scale(1, 0.6, 1.5);
  const p = g.attributes.position!;
  const s = Math.random() * 9;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.3 * Math.sin(p.getX(i) * 60 + s) * Math.cos(p.getZ(i) * 45 - s) + 0.18 * Math.sin(p.getY(i) * 110 + s);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

function release(object: THREE.Object3D): void {
  object.removeFromParent();
  object.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
}

export class GameView {
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.3, 90);
  menu = true;
  onBeat: (beat: Beat) => void = () => {};
  /** 0 a 1: quem está olhando corre perigo agora. */
  danger = 0;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly grade: ShaderPass;
  private readonly kit = new Kit();
  private readonly crusher: Crusher;
  private readonly lamps: Lamps;
  private readonly magnet: MagnetView;
  private readonly weight: Weight;
  private readonly sparks: Particles;
  private readonly blood: Particles;
  private readonly dust: Particles;
  private readonly arcs = new Arcs(14);
  private readonly stains = new Stains();
  private readonly youRing: THREE.Mesh;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly shadowPlane = new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2);
  private people: PersonView[] = [];
  private debris: Debris[] = [];
  private victim: Victim | null = null;
  private wearer = -1;
  private time = 0;
  private shake = 0;
  private flash = 0;
  private readonly look = new THREE.Vector3();
  /** x e z do foco, e o quanto a câmera chega perto (1 = tudo à vista). */
  private readonly follow = new THREE.Vector3(0, 1, 0);
  private distance = 20;
  private pitch = 0.75;
  private width = 1;
  private height = 1;
  private quality: Quality;
  private slowFrames = 0;
  private measured = -90;
  private freshMatch = '';
  /** Quem pediu menos movimento ao sistema recebe tremor e clarão bem mais fracos. */
  private readonly calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1;

  constructor(
    private readonly host: HTMLElement,
    quality: Quality,
  ) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.13;
    pmrem.dispose();
    this.scene.background = new THREE.Color(0x060706);
    this.scene.fog = new THREE.FogExp2(0x0c0e0d, 0.012);

    this.scene.add(buildShed(this.kit, quality === 'high' ? 100 : 56));
    this.lamps = new Lamps(this.scene);
    this.crusher = new Crusher(this.kit);
    this.magnet = new MagnetView(this.kit, this.scene);
    this.weight = new Weight(this.kit);
    this.scene.add(this.crusher.root, this.weight.root, this.stains.group, this.arcs.mesh);

    const soft = softDot();
    this.sparks = new Particles(420, true, soft);
    this.blood = new Particles(520, false, soft);
    this.dust = new Particles(200, false, soft);
    this.scene.add(this.dust.points, this.blood.points, this.sparks.points);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: soft,
      color: 0x000000,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
    });
    this.youRing = new THREE.Mesh(
      new THREE.RingGeometry(0.56, 0.63, 44).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xe8e2d0, transparent: true, opacity: 0.8, depthWrite: false, fog: false }),
    );
    this.youRing.renderOrder = 3;
    this.scene.add(this.youRing);

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.6, 0.95);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = gradePass();
    this.composer.addPass(this.grade);
    this.applyQuality();
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** 0 a 1: velocidade com que a corrente raspa no chão. */
  get chainNoise(): number {
    return this.wearer >= 0 && !this.weight.stuckTo ? Math.min(1, this.weight.dragSpeed / 6) : 0;
  }

  private applyQuality(): void {
    const high = this.quality === 'high';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, high ? 1.75 : 1));
    const { shadow } = this.lamps.key;
    shadow.mapSize.setScalar(high ? 2048 : 1024);
    shadow.map?.dispose();
    shadow.map = null;
    this.bloom.enabled = high;
    for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
      target.samples = high ? 4 : 2;
      target.dispose();
    }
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
    this.grade.uniforms.aspect!.value = this.camera.aspect;
    for (const p of [this.sparks, this.blood, this.dust]) {
      p.setViewport(height * this.renderer.getPixelRatio(), this.camera.fov);
    }
    this.fitCamera();
  }

  /** Em pé a tela não cabe a arena inteira: mostra um trecho e segue a pessoa. */
  private get narrow(): boolean {
    return this.camera.aspect < 1.15;
  }

  /** Menor distância que enquadra a área de jogo e a boca do triturador. */
  private fitCamera(): void {
    this.pitch = this.narrow ? 0.98 : 0.74;
    const halfX = this.narrow ? 4.5 : ARENA.halfX + 0.25;
    const frame: [number, number, number][] = [
      [-halfX, 0, ARENA.halfZ + 0.2],
      [halfX, 0, ARENA.halfZ + 0.2],
      [-halfX, 1.9, -ARENA.halfZ],
      [halfX, 1.9, -ARENA.halfZ],
      [0, HOPPER_TOP, CRUSHER.z],
    ];
    const probe = this.camera.clone();
    const v = new THREE.Vector3();
    let low = 6;
    let high = 70;
    for (let n = 0; n < 24; n++) {
      const d = (low + high) / 2;
      this.place(probe, 0, 0, d, this.pitch);
      probe.updateMatrixWorld(true);
      const fits = frame.every(([x, y, z]) => {
        v.set(x, y, z).project(probe);
        return Math.abs(v.x) < 0.985 && v.y > -0.97 && v.y < 0.9;
      });
      if (fits) high = d;
      else low = d;
    }
    this.distance = high;
  }

  private place(camera: THREE.PerspectiveCamera, x: number, z: number, distance: number, pitch: number): void {
    camera.position.set(x, Math.sin(pitch) * distance + 0.3, z - 0.9 + Math.cos(pitch) * distance);
    camera.lookAt(x, 0.3, z - 0.9);
  }

  /** Monta as pessoas de uma rodada nova. O sangue só é limpo quando a partida muda. */
  reset(session: PlaySession): void {
    for (const p of this.people) {
      p.person.dispose();
      p.shadow.removeFromParent();
    }
    for (const d of this.debris) release(d.object);
    this.debris = [];
    this.victim = null;
    this.wearer = -1;
    this.weight.root.visible = false;
    this.weight.stuckTo = null;
    this.magnet.at.set(0, MAGNET_REST_Y, 0);
    const match = session.roster.map((c) => c.id).join() + session.match.totalRounds;
    if (session.match.finished === 0 || match !== this.freshMatch) {
      this.stains.clear();
      this.crusher.clean();
      this.freshMatch = match;
    }
    this.people = session.roster.map((c) => {
      const person = new Person(this.kit, c.color, c.hat);
      this.scene.add(person.root);
      const shadow = new THREE.Mesh(this.shadowPlane, this.shadowMaterial);
      shadow.position.y = 0.012;
      this.scene.add(shadow);
      return { person, shadow, mode: 'alive', missing: 0 };
    });
  }

  private burst(at: THREE.Vector3, count: number, color: THREE.Color, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.3 + Math.random());
      this.sparks.emit(at.x, at.y, at.z, [Math.sin(a) * v, Math.random() * v, Math.cos(a) * v], {
        life: 0.2 + Math.random() * 0.4,
        size: 0.05 + Math.random() * 0.06,
        color,
        gravity: 12,
        drag: 1,
      });
    }
  }

  private puff(x: number, z: number, count: number, spread: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = spread * (0.4 + Math.random() * 0.8);
      this.dust.emit(x, 0.1, z, [Math.sin(a) * v, 0.2 + Math.random() * 0.5, Math.cos(a) * v], {
        life: 0.5 + Math.random() * 0.5,
        size: 0.25,
        grow: 0.8,
        color: DUST,
        alpha: 0.3,
        drag: 3.5,
      });
    }
  }

  private spray(at: THREE.Vector3, count: number, push: [number, number, number], spread: number): void {
    for (let i = 0; i < count; i++) {
      const r = () => (Math.random() - 0.5) * 2 * spread;
      this.blood.emit(at.x + r() * 0.12, at.y, at.z + r() * 0.12, [push[0] + r(), push[1] * (0.4 + Math.random() * 0.8) + r() * 0.3, push[2] + r()], {
        life: 0.5 + Math.random() * 0.6,
        size: 0.07 + Math.random() * 0.19,
        color: BLOOD,
        alpha: 0.95,
        gravity: 12,
        drag: 0.6,
      });
    }
  }

  private stainFloor(x: number, z: number, size: number): void {
    this.stains.add(new THREE.Vector3(x, 0.006, z), FLOOR_UP, size);
  }

  handle(events: readonly EletroimaEvent[], session: PlaySession): void {
    const { state } = session;
    const chestOf = (i: number) => new THREE.Vector3(state.players[i]!.x, 1.35, state.players[i]!.z);
    const isYou = (i: number) => session.roster[i]?.you ?? false;
    for (const e of events) {
      const v = 'player' in e ? this.people[e.player] : undefined;
      switch (e.type) {
        case 'chosen': {
          const at = chestOf(e.player);
          this.weight.place(at.x, 3.4, at.z);
          this.wear(e.player);
          v?.person.playHit();
          this.burst(at, 14, SPARK, 2.5);
          this.shake = Math.max(this.shake, isYou(e.player) ? 0.5 : 0.2);
          break;
        }
        case 'lunge':
          v?.person.playLunge();
          this.puff(state.players[e.player]!.x, state.players[e.player]!.z, 4, 1.2);
          break;
        case 'pass': {
          this.wear(e.target);
          this.people[e.target]?.person.playHit();
          this.burst(chestOf(e.target), 22, SPARK, 3);
          this.shake = Math.max(this.shake, isYou(e.target) ? 0.55 : isYou(e.player) ? 0.3 : 0.12);
          break;
        }
        case 'shove': {
          this.people[e.target]?.person.playHit();
          const q = state.players[e.target]!;
          this.puff(q.x, q.z, 8, 2.2);
          if (isYou(e.target) || isYou(e.player)) this.shake = Math.max(this.shake, 0.3);
          break;
        }
        case 'caught': {
          if (!v) break;
          this.finishVictim();
          v.mode = 'victim';
          this.wear(e.player);
          const p = state.players[e.player]!;
          this.victim = { index: e.player, t: 0, from: new THREE.Vector3(p.x, 0, p.z), yaw: p.face, drops: 0 };
          this.magnet.at.set(p.x, MAGNET_REST_Y, p.z);
          break;
        }
        default:
          break;
      }
    }
  }

  private wear(index: number): void {
    this.wearer = index;
    this.weight.root.visible = true;
    const v = this.people[index];
    if (v) v.person.attachCollar(this.weight.collar);
  }

  private beat(beat: Beat, before: number, now: number, at: number): boolean {
    if (before >= at || now < at) return false;
    this.onBeat(beat);
    return true;
  }

  /** A morte inteira: o ímã desce, arranca pelo pescoço, leva e solta no triturador. */
  private updateVictim(dt: number): MagnetMode {
    const d = this.victim;
    if (!d) return 'idle';
    const v = this.people[d.index]!;
    const { person } = v;
    const before = d.t;
    d.t += dt;
    const { t } = d;
    const at = this.magnet.at;
    const under = new THREE.Vector3();
    const mouth = new THREE.Vector3(CRUSHER.x, 0, CRUSHER.z);

    if (t < CARRY) {
      const k = Math.min(1, t / SLAM);
      at.set(d.from.x, MAGNET_REST_Y + (PULL_Y - MAGNET_REST_Y) * k * k, d.from.z);
    } else if (t < DROP + 0.25) {
      const k = ease((t - CARRY) / (DROP - CARRY));
      at.set(d.from.x + (mouth.x - d.from.x) * k, PULL_Y + Math.sin(k * Math.PI) * 0.5 + k * 0.75, d.from.z + (mouth.z - d.from.z) * k);
    } else {
      at.y += (MAGNET_REST_Y - at.y) * Math.min(1, dt * 3);
    }
    under.set(0, -BALL_RADIUS - 0.05, 0).applyQuaternion(this.magnet.swing).add(at);

    if (this.beat('slam', before, t, SLAM)) {
      this.shake = 1;
      this.flash = 1;
      this.puff(d.from.x, d.from.z, 22, 5);
    }
    if (t > SLAM * 0.75 && t < DROP) this.weight.stuckTo = under;
    if (this.beat('yank', before, t, YANK)) {
      this.shake = 0.9;
      const neck = person.neck(new THREE.Vector3());
      this.spray(neck, 26, [0, 1.5, 0], 1.6);
      this.stainFloor(d.from.x, d.from.z, 1.1);
    }
    if (this.beat('drop', before, t, DROP)) this.weight.stuckTo = null;
    if (this.beat('grind', before, t, GRIND)) {
      this.crusher.chew();
      this.shake = 0.8;
    }

    // Corpo.
    const neckY = 1.5 * PERSON_SCALE;
    if (t < YANK) {
      person.root.position.copy(d.from);
      person.root.rotation.set(0, d.yaw, 0);
      this.pose(person, dt, 'kneel');
    } else if (t < DROP) {
      const k = ease((t - YANK) / 0.2);
      const hang = new THREE.Vector3(0, -1.05, 0).applyQuaternion(this.magnet.swing).add(at);
      hang.y = Math.max(hang.y, neckY);
      const neck = new THREE.Vector3(d.from.x, neckY * 0.75, d.from.z).lerp(hang, k);
      person.hangFrom(neck, this.magnet.swing, d.yaw + (t - YANK) * 1.5);
      this.pose(person, dt, 'hang');
      if (Math.random() < dt * 34) this.spray(neck, 1, [0, 0, 0], 0.5);
      if (t - YANK > 0.12 * (d.drops + 1) && Math.abs(person.root.position.z) < 6.5) {
        d.drops++;
        this.stainFloor(neck.x + (Math.random() - 0.5) * 0.7, neck.z + (Math.random() - 0.5) * 0.7, 0.25 + Math.random() * 0.4);
      }
    } else if (t < GONE) {
      const fall = Math.min(1, (t - DROP) / (GRIND - DROP));
      const eaten = Math.max(0, (t - GRIND) / (GONE - GRIND));
      const top = PULL_Y + 0.75 - 1.05 - neckY;
      const y = top + (0.95 - top) * fall * fall - eaten * 2.3;
      const jerk = eaten > 0 ? 0.07 : 0;
      person.root.position.set(mouth.x + (Math.random() - 0.5) * jerk, y, mouth.z + (Math.random() - 0.5) * jerk);
      person.root.rotation.set(Math.sin(t * 31) * jerk * 1.6, d.yaw + 0.8 + eaten * 0.8, Math.cos(t * 27) * jerk * 1.6);
      this.pose(person, dt, fall < 1 ? 'hang' : 'grind');
      if (eaten > 0) {
        this.shake = Math.max(this.shake, 0.35);
        const lip = new THREE.Vector3(mouth.x, HOPPER_TOP - 0.25, mouth.z);
        this.spray(lip, Math.ceil(dt * 420), [0, 5.2, 1.7], 2.3);
        if (Math.random() < dt * 26) this.burst(lip, 3, SPARK, 4);
        if (Math.random() < dt * 24) {
          const a = (Math.random() - 0.5) * 2.4;
          const r = 1.9 + Math.random() * 2.1;
          this.stainFloor(mouth.x + Math.sin(a) * r, mouth.z + Math.cos(a) * r, 0.4 + Math.random() * 1.1);
        }
        if (Math.random() < dt * 7) {
          this.stains.add(new THREE.Vector3((Math.random() - 0.5) * 4, 1.5 + Math.random() * 2.6, -10.585), new THREE.Vector3(0, 0, 1), 0.6 + Math.random() * 1.3, 1.5);
        }
      }
    } else if (v.mode !== 'gone') {
      v.mode = 'gone';
      person.root.visible = false;
      this.wearer = -1;
      this.weight.root.visible = false;
      this.weight.collar.removeFromParent();
      this.leftovers();
      this.shake = 0.6;
    }
    v.shadow.visible = t < CARRY;
    if (t < YANK) v.shadow.position.set(d.from.x, 0.012, d.from.z);
    if (t > GONE + 0.7) this.victim = null;
    return t < CARRY ? 'on' : t < DROP ? 'carry' : 'idle';
  }

  /** Encerra uma morte que ficou pela metade, por exemplo com a aba escondida. */
  private finishVictim(): void {
    const v = this.victim && this.people[this.victim.index];
    this.victim = null;
    this.weight.stuckTo = null;
    if (!v || v.mode === 'gone') return;
    v.mode = 'gone';
    v.person.root.visible = v.shadow.visible = false;
  }

  private pose(person: Person, dt: number, action: 'kneel' | 'hang' | 'grind'): void {
    person.update(dt, { speed: 0, action, holding: true, fear: 1, lunging: false, tired: false, stunned: false });
  }

  /** O que o triturador devolve: uma bota e pedaços. */
  private leftovers(): void {
    const mouth = new THREE.Vector3(CRUSHER.x, HOPPER_TOP + 0.1, CRUSHER.z);
    const throwOut = (object: THREE.Object3D, radius: number) => {
      object.position.copy(mouth);
      object.traverse((o) => (o.castShadow = true));
      this.scene.add(object);
      this.debris.push({
        object,
        velocity: new THREE.Vector3((Math.random() - 0.5) * 5.5, 5 + Math.random() * 3, 2.6 + Math.random() * 3.4),
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(20),
        radius,
        rest: false,
      });
    };
    const boot = new THREE.Mesh(new THREE.CapsuleGeometry(0.066, 0.17, 5, 12).rotateX(Math.PI / 2), this.kit.leather);
    boot.add(new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.2, 14).translate(0, 0.12, -0.08), this.kit.leather));
    boot.add(new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12).translate(0, 0.23, -0.08), this.kit.flesh));
    throwOut(boot, 0.07);
    for (let i = 0; i < 6; i++) {
      const lump = lumpGeometry();
      throwOut(new THREE.Mesh(lump, this.kit.flesh), 0.04);
    }
    this.spray(mouth, 70, [0, 6, 1.8], 2.8);
  }

  private updateDebris(dt: number): void {
    for (const d of this.debris) {
      if (d.rest) continue;
      d.velocity.y -= 14 * dt;
      d.object.position.addScaledVector(d.velocity, dt);
      const p = d.object.position;
      if (p.y < d.radius && d.velocity.y < 0) {
        p.y = d.radius;
        if (d.velocity.y < -2.5) this.stainFloor(p.x, p.z, 0.22 + Math.random() * 0.35);
        d.velocity.set(d.velocity.x * 0.5, d.velocity.y * -0.28, d.velocity.z * 0.5);
        d.spin.multiplyScalar(0.45);
        if (d.velocity.length() < 0.5) d.rest = true;
      }
      d.object.rotation.x += d.spin.x * dt;
      d.object.rotation.y += d.spin.y * dt;
      d.object.rotation.z += d.spin.z * dt;
    }
  }

  private updatePeople(session: PlaySession, dt: number): void {
    const { state, previous, alpha, correction } = session;
    this.youRing.visible = false;
    const holder = state.phase === 'chase' ? state.players[state.holder] : undefined;
    state.players.forEach((p, i) => {
      const v = this.people[i];
      if (!v || v.mode === 'victim') return;
      const { root } = v.person;
      if (v.mode === 'alive' && !p.alive) {
        // Já estava fora quando esta pessoa entrou para assistir: não houve cena para mostrar.
        v.missing += dt;
        if (v.missing > 0.6) v.mode = 'gone';
      }
      if (v.mode === 'gone') {
        root.visible = v.shadow.visible = false;
        return;
      }
      const a = previous[i] ?? p;
      const x = a.x + (p.x - a.x) * alpha + (correction?.[i]?.x ?? 0);
      const z = a.z + (p.z - a.z) * alpha + (correction?.[i]?.z ?? 0);
      root.position.set(x, 0, z);
      const won = state.winner === i;
      const face = won ? Math.atan2(this.camera.position.x - x, this.camera.position.z - z) + 0.45 : p.face;
      const turn = Math.atan2(Math.sin(face - root.rotation.y), Math.cos(face - root.rotation.y));
      root.rotation.set(0, root.rotation.y + turn * (1 - Math.exp(-dt * (won ? 4 : 18))), 0);
      v.shadow.visible = true;
      v.shadow.position.set(x, 0.012, z);
      const you = session.roster[i]?.you ?? false;
      if (you && !this.menu && !won) {
        this.youRing.visible = true;
        this.youRing.position.set(x, 0.02, z);
        const holding = this.wearer === i;
        (this.youRing.material as THREE.MeshBasicMaterial).color.setHex(holding ? 0xff3a20 : 0xe8e2d0);
        this.youRing.scale.setScalar(holding ? 1.1 + Math.sin(this.time * 14) * 0.08 : 1);
      }
      const threat = holder && holder !== p ? Math.max(0, 1 - Math.hypot(holder.x - x, holder.z - z) / 6) : 0;
      v.person.update(dt, {
        speed: p.lunge > 0 ? 0 : Math.hypot(p.walkX, p.walkZ),
        action: won ? 'won' : 'free',
        holding: this.wearer === i,
        fear: state.phase === 'intro' ? 0.4 : Math.min(1, 0.35 + threat),
        lunging: p.lunge > 0,
        tired: p.tired > 0,
        stunned: p.stun > 0,
      });
    });
  }

  private updateCamera(session: PlaySession, dt: number): void {
    const { state } = session;
    this.shake = Math.max(0, this.shake - dt * 1.7);
    const rattle = this.shake * this.shake * 0.34 * this.calm;
    const jitter = () => (Math.random() - 0.5) * rattle;
    if (this.menu) {
      const a = Math.sin(this.time * 0.07) * 0.32 - 0.12;
      const d = this.narrow ? 15 : 12.5;
      this.camera.position.set(Math.sin(a) * d, this.narrow ? 4.6 : 2.7, Math.cos(a) * d);
      this.look.set(this.narrow ? 0 : -2.7 * Math.cos(a), this.narrow ? 3.4 : 1.5, -2 + (this.narrow ? 0 : 2.7 * Math.sin(a)));
      this.camera.lookAt(this.look);
      return;
    }
    const you = state.players[session.roster.findIndex((c) => c.you)];
    const winner = state.players[state.winner];
    const holder = state.players[state.holder >= 0 ? state.holder : state.picked];
    let x = 0;
    let z = 0;
    let zoom = 1;
    if (winner) {
      x = winner.x;
      z = winner.z + 1;
      zoom = 0.34;
    } else {
      const focus = you?.alive ? you : holder;
      const roam = ARENA.halfX - 4.1;
      x = focus ? (this.narrow ? Math.max(-roam, Math.min(roam, focus.x)) : focus.x * 0.07) : 0;
      z = !focus || this.narrow ? 0 : focus.z * 0.05;
      if (this.victim) {
        // A execução puxa o olhar para o fundo sem tirar ninguém de vista.
        zoom = 0.93;
        if (this.narrow && !you?.alive) x = this.magnet.at.x * 0.7;
      }
    }
    const k = 1 - Math.exp(-dt * (winner ? 2 : 4));
    this.follow.x += (x - this.follow.x) * k;
    this.follow.z += (z - this.follow.z) * k;
    this.follow.y += (zoom - this.follow.y) * k;
    const close = Math.max(0, (0.9 - this.follow.y) / 0.56);
    this.place(this.camera, this.follow.x + close * (this.narrow ? 0 : 1.1), this.follow.z, this.distance * this.follow.y, this.pitch - close * (this.pitch - 0.3));
    this.camera.position.x += jitter();
    this.camera.position.y += jitter() + close * 0.5;
    this.camera.position.z += jitter();
  }

  /** Volta a câmera para o enquadramento normal sem deslizar. */
  snapCamera(): void {
    this.follow.set(0, 1, 0);
  }

  render(session: PlaySession, dt: number): void {
    this.resize();
    this.time += dt;
    const { state } = session;
    const tension = state.phase === 'chase' ? dread(state) : 0;
    this.updatePeople(session, dt);
    if (this.victim && state.phase === 'chase') this.finishVictim();
    const mode = this.updateVictim(dt);

    // Peso: segue quem o desenho mostra com ele, que já é quem o anfitrião confirmou.
    if (state.phase === 'chase' && state.holder >= 0 && state.holder !== this.wearer) {
      const p = state.players[state.holder]!;
      if (this.wearer < 0) this.weight.place(p.x, 1.6, p.z);
      this.wear(state.holder);
    }
    if (this.wearer >= 0) {
      this.people[this.wearer]?.person.neck(this.weight.neck);
      this.weight.update(dt);
    }

    // Luz: varre as pessoas no sorteio e depois não larga quem está com o peso.
    let focus: THREE.Vector3 | null = null;
    if (state.phase === 'pick' && state.winner < 0) {
      const alive = state.players.map((_, i) => i).filter((i) => state.players[i]!.alive);
      const left = state.duration - state.t;
      const hop = Math.floor(Math.max(0, left - 0.35) / 0.17);
      const at = alive.indexOf(state.picked);
      const i = alive[(((at - hop) % alive.length) + alive.length) % alive.length]!;
      focus = this.people[i]?.person.root.position ?? null;
    } else if (state.phase === 'chase') focus = this.people[state.holder]?.person.root.position ?? null;
    this.magnet.update(dt, mode === 'idle' && focus ? 'watch' : mode, focus, tension, this.time);

    this.flash = Math.max(0, this.flash - dt * 3.2);
    this.lamps.update(dt, tension, mode === 'on' ? 1 : mode === 'carry' ? 0.7 : 0);
    this.crusher.update(dt, this.time, this.victim !== null || tension > 0.6);
    if (mode === 'on' && Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2;
      const tip = new THREE.Vector3(Math.sin(a) * 1.2, 0, Math.cos(a) * 1.2).add(this.magnet.at);
      const p = this.weight.root.visible && Math.random() < 0.6 ? this.weight.ball.position.clone() : new THREE.Vector3(tip.x + (Math.random() - 0.5) * 3, 0.05, tip.z + (Math.random() - 0.5) * 3);
      this.arcs.strike(tip, p);
      this.burst(p, 3, ELECTRIC, 2);
    }

    this.updateDebris(dt);
    this.stains.update(dt);
    this.sparks.update(dt);
    this.blood.update(dt);
    this.dust.update(dt);
    this.updateCamera(session, dt);
    this.arcs.update(dt, this.camera);

    const u = this.grade.uniforms;
    u.time!.value = this.time % 10;
    u.flash!.value = this.flash * this.calm;
    const you = session.roster.findIndex((c) => c.you);
    const scared = !this.menu && you >= 0 && this.wearer === you && this.people[you]?.mode !== 'gone' ? 0.45 + 0.55 * Math.abs(Math.sin(this.time * (3 + tension * 7))) : 0;
    this.danger += (scared - this.danger) * Math.min(1, dt * 9);
    u.danger!.value = this.danger;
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

  /** Posição na tela, em pixels, logo acima da cabeça da pessoa. */
  labelAt(index: number, out: { x: number; y: number; visible: boolean }): void {
    const v = this.people[index];
    if (!v || v.mode !== 'alive') {
      out.visible = false;
      return;
    }
    const p = v.person.root.position.clone();
    p.y += 2.3;
    p.project(this.camera);
    out.visible = p.z < 1;
    out.x = (p.x * 0.5 + 0.5) * this.width;
    out.y = (-p.y * 0.5 + 0.5) * this.height;
  }

  /** Direção no chão da pessoa até o cursor. */
  aimFrom(index: number, clientX: number, clientY: number): number | null {
    const v = this.people[index];
    if (!v) return null;
    const rect = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1),
      this.camera,
    );
    // Na altura do peito, senão a mira passa por trás de quem está perto.
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.9), new THREE.Vector3());
    if (!hit) return null;
    const p = v.person.root.position;
    return Math.atan2(hit.x - p.x, hit.z - p.z);
  }

  dispose(): void {
    this.composer.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
