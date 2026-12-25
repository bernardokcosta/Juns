import * as THREE from 'three';
import { dread, IMA, type AnyEvent, type EletroimaEvent, type EletroimaState } from '@juns/engine';
import type { PlaySession } from '../game/session';
import { Arena, ease, SPARK, type Beat, type Shared } from './arena';
import { Arcs } from './fx';
import { MAGNET_REST_Y, MagnetView, type MagnetMode } from './magnet';
import { PERSON_SCALE, type Person } from './person';
import type { Quality } from './quality';
import { buildShed, Crusher, HOPPER_TOP, Lamps, shedFloor } from './shed';
import { repaintFloor } from './textures';
import { BALL_RADIUS, Weight } from './weight';

const { ARENA, CRUSHER } = IMA;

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

const ELECTRIC = new THREE.Color(0.55, 0.8, 1);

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

/** O galpão do Eletroímã. */
export class ShedArena extends Arena {
  private readonly pixelsPerMeter: number;
  private readonly floor: THREE.MeshStandardMaterial;
  private readonly crusher: Crusher;
  private readonly lamps: Lamps;
  private readonly magnet: MagnetView;
  private readonly weight: Weight;
  private readonly arcs = new Arcs(14);
  private debris: Debris[] = [];
  private victim: Victim | null = null;
  private wearer = -1;
  private readonly look = new THREE.Vector3();
  /** x e z do foco, e o quanto a câmera chega perto (1 = tudo à vista). */
  private readonly follow = new THREE.Vector3(0, 1, 0);
  private distance = 20;
  private pitch = 0.75;

  constructor(shared: Shared) {
    super(shared);
    this.scene.environmentIntensity = 0.13;
    this.scene.background = new THREE.Color(0x060706);
    this.scene.fog = new THREE.FogExp2(0x0c0e0d, 0.012);
    this.pixelsPerMeter = shared.pixelsPerMeter;
    const shed = buildShed(this.kit, shared.pixelsPerMeter);
    this.floor = shed.floor;
    this.scene.add(shed.root);
    this.lamps = new Lamps(this.scene);
    this.crusher = new Crusher(this.kit);
    this.magnet = new MagnetView(this.kit, this.scene);
    this.weight = new Weight(this.kit);
    // Os restos só existem depois da primeira morte: a carne entra escondida para o material já nascer pronto.
    const flesh = new THREE.Mesh(new THREE.TetrahedronGeometry(0.01), this.kit.flesh);
    flesh.visible = false;
    this.scene.add(this.crusher.root, this.weight.root, this.arcs.mesh, flesh);
  }

  /** 0 a 1: velocidade com que a corrente raspa no chão. */
  override get chainNoise(): number {
    return this.wearer >= 0 && !this.weight.stuckTo ? Math.min(1, this.weight.dragSpeed / 6) : 0;
  }

  repaint(): void {
    repaintFloor(this.floor, shedFloor(this.pixelsPerMeter));
    this.trim();
  }

  override setQuality(quality: Quality): void {
    super.setQuality(quality);
    this.magnet.flash.visible = quality !== 'low';
    const { shadow } = this.lamps.key;
    shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024);
    shadow.map?.dispose();
    shadow.map = null;
  }

  /** Menor distância que enquadra a área de jogo e a boca do triturador. */
  protected override fitCamera(): void {
    this.camera.fov = 34;
    this.camera.updateProjectionMatrix();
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

  override reset(session: PlaySession): void {
    for (const d of this.debris) release(d.object);
    this.debris = [];
    this.victim = null;
    this.wearer = -1;
    this.weight.root.visible = false;
    this.weight.root.add(this.weight.collar);
    this.weight.stuckTo = null;
    this.magnet.at.set(0, MAGNET_REST_Y, 0);
    super.reset(session);
  }

  protected override clean(): void {
    super.clean();
    this.crusher.clean();
  }

  handle(all: readonly AnyEvent[], session: PlaySession): void {
    const events = all as readonly EletroimaEvent[];
    const state = session.state as EletroimaState;
    const chestOf = (i: number) => new THREE.Vector3(state.players[i]!.x, 1.35, state.players[i]!.z);
    const isYou = (i: number) => session.roster[i]?.you ?? false;
    for (const e of events) {
      const v = 'player' in e ? this.people[e.player] : undefined;
      switch (e.type) {
        case 'chosen': {
          const at = chestOf(e.player);
          this.weight.place(at.x, 3.4, at.z);
          this.weight.collar.removeFromParent();
          this.weight.collar.position.set(at.x, 3.4, at.z);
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
          this.hitFrom(state, e.player, e.target, 1);
          this.burst(chestOf(e.target), 22, SPARK, 3);
          this.shake = Math.max(this.shake, isYou(e.target) ? 0.55 : isYou(e.player) ? 0.3 : 0.12);
          break;
        }
        case 'shove': {
          this.hitFrom(state, e.player, e.target, 1.5);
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

  /** A coleira sai de onde estava e corre até o pescoço novo. */
  private wear(index: number): void {
    const v = this.people[index];
    if (v && index !== this.wearer) {
      const { collar } = this.weight;
      const from = this.weight.root.visible ? collar.getWorldPosition(new THREE.Vector3()) : null;
      v.person.attachCollar(collar);
      if (from) collar.position.copy(collar.parent!.worldToLocal(from));
    }
    this.wearer = index;
    this.weight.root.visible = true;
  }

  /** O tranco vai para o lado oposto de quem bateu. */
  private hitFrom(state: EletroimaState, from: number, to: number, power: number): void {
    const a = state.players[from]!;
    const b = state.players[to]!;
    const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    this.people[to]?.person.playHit((b.x - a.x) / d, (b.z - a.z) / d, power);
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
      const k = ease((t - YANK) / 0.16);
      const hang = new THREE.Vector3(0, -1.05, 0).applyQuaternion(this.magnet.swing).add(at);
      hang.y = Math.max(hang.y, neckY);
      const neck = new THREE.Vector3(d.from.x, neckY * 0.75, d.from.z).lerp(hang, k);
      // Pendurado pela coleira, esperneando cada vez menos.
      const doll = person.fall();
      doll.pins.set('neck', neck);
      doll.fight = Math.max(0, 1 - (t - YANK) / 1.5) * Math.min(1, (t - YANK) * 6);
      this.pose(person, dt, 'hang');
      if (Math.random() < dt * 34) this.spray(neck, 1, [0, 0, 0], 0.5);
      if (t - YANK > 0.12 * (d.drops + 1) && Math.abs(neck.z) < 6.5) {
        d.drops++;
        this.stainFloor(neck.x + (Math.random() - 0.5) * 0.7, neck.z + (Math.random() - 0.5) * 0.7, 0.25 + Math.random() * 0.4);
      }
    } else if (t < GONE) {
      const eaten = Math.max(0, (t - GRIND) / (GONE - GRIND));
      const doll = person.fall();
      doll.pins.clear();
      doll.fight = 0;
      doll.floor = -9;
      if (eaten > 0) {
        // As pernas entram primeiro nos rolos, aos trancos.
        const jerk = () => (Math.random() - 0.5) * 0.09;
        const down = 1.5 - eaten * 3.4 - Math.sin(t * 34) * 0.04;
        for (const [joint, x] of [['anL', 0.1], ['anR', -0.1]] as const) doll.pins.set(joint, new THREE.Vector3(mouth.x + x + jerk(), down, mouth.z + jerk()));
      }
      // As paredes da tremonha mantêm o corpo no meio.
      for (const p of doll.at) {
        if (p.y > HOPPER_TOP + 0.5) continue;
        const off = Math.hypot(p.x - mouth.x, p.z - mouth.z);
        if (off < 0.55) continue;
        p.x = mouth.x + ((p.x - mouth.x) / off) * 0.55;
        p.z = mouth.z + ((p.z - mouth.z) / off) * 0.55;
      }
      this.pose(person, dt, 'grind');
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
    const state = session.state as EletroimaState;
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
      const { x, z } = this.placeOf(session, i);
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
        this.youRing.material.color.setHex(holding ? 0xff3a20 : 0xe8e2d0);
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
    const state = session.state as EletroimaState;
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

  update(session: PlaySession, dt: number): void {
    this.time += dt;
    const state = session.state as EletroimaState;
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
    this.updateEffects(dt);
    this.updateCamera(session, dt);
    this.arcs.update(dt, this.camera);

    const you = session.roster.findIndex((c) => c.you);
    const scared = !this.menu && you >= 0 && this.wearer === you && this.people[you]?.mode !== 'gone' ? 0.45 + 0.55 * Math.abs(Math.sin(this.time * (3 + tension * 7))) : 0;
    this.danger += (scared - this.danger) * Math.min(1, dt * 9);
  }
}
