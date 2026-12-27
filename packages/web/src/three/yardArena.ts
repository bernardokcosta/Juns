import * as THREE from 'three';
import { bodyHeight, crosses, LINHA, rifleAim, shooterOf, SIM_HZ, trace, type AnyEvent, type LinhaEvent, type LinhaState } from '@juns/engine';
import type { PlaySession } from '../game/session';
import { Arena, ease, SPARK, type Shared } from './arena';
import type { Person, PersonPose } from './person';
import type { Quality } from './quality';
import type { Ragdoll } from './ragdoll';
import { nudgeOff, throwOff } from './towerFall';
import { yardWord } from './textures';
import { t as say } from '../i18n';
import { BEAM, buildRifle, buildYard, DOOR_Z, GRIP, HATCH_Z, LAMP_Y, LAMPS, NEST_Y, PARAPET, STANCE, type Tall, type Yard } from './yard';

const { EYE } = LINHA;
const FIRE = new THREE.Color(1, 0.7, 0.35);
const RED = new THREE.Color(1, 0.08, 0.03);

const COLLAR = {
  ring: new THREE.TorusGeometry(0.092, 0.021, 8, 24).rotateX(Math.PI / 2),
  box: new THREE.BoxGeometry(0.09, 0.06, 0.05),
  light: new THREE.SphereGeometry(0.016, 8, 6),
};

/** Roteiro de quando alguém chega à torre, em segundos. */
const REACH = 0.5;
const KICK = 0.78;
const INSIDE = 1.35;
const HATCH_OPEN = 1.95;
const UP = 2.65;
const SHOVE = 3;

/** A câmera sobe para a guarita. */
const LOOK_UP = 1.4;

const TOWER_FOCUS = new THREE.Vector3(0, 0, DOOR_Z + 3);
const MENU_FOCUS = new THREE.Vector3(0, 0, -26);

/** O pátio da Linha de Tiro. O atirador vê pela luneta; os outros, por trás de quem corre. */
export class YardArena extends Arena {
  private readonly yard: Yard;
  private doorAngle = 0;
  private hatchAngle = 0;
  /** Para onde a luz da lua e os refletores de verdade se concentram. */
  private readonly focus = new THREE.Vector3();
  private readonly lamps: { light: THREE.SpotLight; at: number }[] = [];
  private readonly nest: THREE.Group;
  private readonly rifle: THREE.Group;
  private readonly tall: Tall[];
  /** Pessoa que a câmera acompanha por trás, ou -1. */
  private following = -1;
  private readonly moon = new THREE.DirectionalLight(0xa9c1e0, 2.6);
  private readonly beam = new THREE.SpotLight(0xffe6bd, 0, 0, 0.13, 0.7, 0.3);
  /** Distância até onde a mira bate, sem os saltos de quando ela cruza a beirada de uma cobertura. */
  private reach = 30;
  /** Brilho do ponto da mira, de 0 a 1. */
  private lit = 0;
  private readonly doorLight = new THREE.PointLight(0xff3a1c, 30, 13, 1.7);
  private readonly spot = new THREE.SpotLight(0xffdfb0, 0, 16, 0.4, 0.7, 1.4);
  private readonly laser: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly dot: THREE.Sprite;
  /** O mesmo ponto, fraco, por cima de tudo: atrás de uma cobertura ainda se sabe onde a mira está. */
  private readonly ghost: THREE.Sprite;
  private readonly tracer: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly muzzle = new THREE.PointLight(0xffb060, 0, 16, 1.6);
  private readonly look = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly aim = { yaw: 0, pitch: -0.2 };
  private kick = 0;
  private turn = -1;
  /** Segundos desde que a vez acabou, ou -1. */
  private ended = -1;
  private arrived = -1;
  private falling = false;
  private landed = false;
  private snap = true;
  /** A câmera acabou de cortar: o que sumia aos poucos na frente dela troca na hora. */
  private cut = true;
  private scoped = false;

  constructor(shared: Shared) {
    super(shared);
    this.scene.environmentIntensity = 0.16;
    this.scene.background = new THREE.Color(0x0a0f16);
    this.scene.fog = new THREE.FogExp2(0x0c121a, 0.0066);
    const yard = buildYard(this.kit, shared.pixelsPerMeter);
    this.yard = yard;
    this.nest = yard.nest;
    this.tall = yard.tall;
    this.rifle = buildRifle(this.kit);
    this.rifle.rotation.order = 'YXZ';
    this.rifle.position.set(EYE.x, EYE.y, EYE.z);
    this.scene.add(yard.root, this.rifle);

    const { shadow } = this.moon;
    this.moon.castShadow = true;
    Object.assign(shadow.camera, { left: -23, right: 23, top: 19, bottom: -19, near: 2, far: 70 });
    shadow.bias = -0.0008;
    shadow.normalBias = 0.05;
    this.beam.position.set(BEAM.x, BEAM.y, BEAM.z + 0.1);
    this.beam.castShadow = true;
    this.beam.shadow.bias = -0.0006;
    this.beam.shadow.normalBias = 0.05;
    Object.assign(this.beam.shadow.camera, { near: 1.5, far: 126 });
    this.doorLight.position.set(0, 3, DOOR_Z + 1.3);
    this.scene.add(new THREE.HemisphereLight(0x8fa6c4, 0x34302a, 1.55), this.moon, this.moon.target, this.beam, this.beam.target, this.doorLight, this.spot, this.spot.target, this.muzzle);
    // Três luzes de verdade acompanham a ação pelos refletores dos muros.
    for (let i = 0; i < 3; i++) {
      // Para baixo e para dentro do pátio, como o refletor: solta para todo lado, ela queimava o muro atrás.
      const light = new THREE.SpotLight(0xffa04a, 0, 19, 1.3, 0.8, 1.6);
      this.lamps.push({ light, at: -1 });
      this.scene.add(light, light.target);
    }
    const doorLamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 0.6, 0.2) }));
    doorLamp.position.set(0, 2.72, DOOR_Z + 0.1);
    this.nest.add(doorLamp);

    const streak = (r: number, near = r) => new THREE.CylinderGeometry(r, near, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const glow = (color: THREE.Color, opacity: number) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    // Mais grosso na torre: de longe, um fio fino some entre um pixel e outro.
    this.laser = new THREE.Mesh(streak(0.013, 0.036), glow(new THREE.Color(3.4, 0.05, 0.03), 0.75));
    this.tracer = new THREE.Mesh(streak(0.022), glow(new THREE.Color(6, 4, 2), 0));
    const point = (depthTest: boolean) =>
      new THREE.Sprite(new THREE.SpriteMaterial({ map: shared.soft, color: new THREE.Color(9, 0.5, 0.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest, fog: false }));
    this.dot = point(true);
    this.ghost = point(false);
    this.ghost.renderOrder = this.dot.renderOrder = 20;
    for (const o of [this.laser, this.tracer]) o.frustumCulled = false;
    this.scene.add(this.laser, this.tracer, this.dot, this.ghost);
  }

  repaint(): void {
    this.yard.words.map?.dispose();
    this.yard.words.map = yardWord(say('oRun'));
  }

  override setQuality(quality: Quality): void {
    super.setQuality(quality);
    this.muzzle.visible = quality !== 'low';
    const high = quality === 'high';
    for (const [light, size] of [[this.moon, high ? 2048 : 1024], [this.beam, high ? 1024 : 512]] as const) {
      light.shadow.mapSize.setScalar(size);
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
  }

  snapCamera(): void {
    this.snap = true;
  }

  override reset(session: PlaySession): void {
    super.reset(session);
    if (this.fresh) for (const v of this.people) v.person.attachCollar(this.collar());
    this.turn = -1;
    this.startTurn(session.state as LinhaState);
  }

  /** Coleira com carga: é ela que mata quem não chega a tempo. */
  private collar(): THREE.Group {
    const g = new THREE.Group();
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(0, y, z);
      g.add(mesh);
    };
    add(COLLAR.ring, this.kit.darkSteel, 0.02, 0);
    add(COLLAR.box, this.kit.rubber, 0.02, -0.11);
    add(COLLAR.light, this.led, 0.03, -0.142);
    return g;
  }
  private readonly led = new THREE.MeshBasicMaterial({ color: RED.clone() });

  private startTurn(state: LinhaState): void {
    this.turn = state.turn;
    this.ended = -1;
    this.arrived = -1;
    this.falling = this.landed = false;
    this.fellAt.length = 0;
    this.doorAngle = this.hatchAngle = 0;
    this.snap = true;
    this.kick = 0;
    for (const v of this.people) {
      v.mode = 'alive';
      v.missing = 0;
      v.person.root.visible = true;
      v.person.stand();
      v.person.root.rotation.set(0, Math.PI, 0);
    }
  }

  private muzzleAt(): THREE.Vector3 {
    this.rifle.updateMatrixWorld();
    return new THREE.Vector3(0, -0.1, 1.6).applyMatrix4(this.rifle.matrixWorld);
  }

  /** O corpo cai solto, com a velocidade que tinha. */
  private die(index: number, state: LinhaState): Ragdoll | null {
    const v = this.people[index];
    if (!v || v.mode !== 'alive') return null;
    v.mode = 'dead';
    if (v.missing === 0) this.fellAt[index] = this.time;
    const p = state.players[index]!;
    if (v.missing > 0) v.person.root.position.set(p.x, 0, p.z);
    const doll = v.person.fall(p.walkX * 0.8, 0, p.walkZ * 0.8);
    doll.solids = LINHA.COVERS;
    return doll;
  }

  handle(all: readonly AnyEvent[], session: PlaySession): void {
    const state = session.state as LinhaState;
    const isYou = (i: number) => session.roster[i]?.you ?? false;
    for (const e of all as readonly LinhaEvent[]) {
      switch (e.type) {
        case 'phase':
          if (e.phase === 'end') this.ended = Math.max(0, this.ended);
          break;
        case 'dive':
          this.puff(state.players[e.player]!.x, state.players[e.player]!.z, 7, 1.6);
          break;
        case 'push':
          this.people[e.player]?.person.playLunge();
          break;
        case 'shove': {
          const { x, z } = this.placeOf(session, e.target);
          const from = this.placeOf(session, e.player);
          const far = Math.hypot(x - from.x, z - from.z) || 1;
          this.puff(x, z, 8, 1.8);
          this.people[e.target]?.person.playHit((x - from.x) / far, (z - from.z) / far, 1.3);
          if (isYou(e.target)) this.shake = Math.max(this.shake, 0.5);
          break;
        }
        case 'wound': {
          const { x, z } = this.placeOf(session, e.player);
          const away = new THREE.Vector3(x - EYE.x, 0, z - EYE.z).normalize();
          this.spray(new THREE.Vector3(x, Math.min(1.1, bodyHeight(state.players[e.player]!) * 0.7), z), 26, [away.x * 3, 1.6, away.z * 3], 1);
          this.stainFloor(x + away.x * 0.4, z + away.z * 0.4, 0.8);
          this.people[e.player]?.person.playHit(away.x, away.z, 1.8);
          if (isYou(e.player)) {
            this.shake = 0.8;
            this.danger = 1;
          }
          break;
        }
        case 'shot': {
          const from = this.muzzleAt();
          const at = new THREE.Vector3(e.x, e.y, e.z);
          this.stretch(this.tracer, from, at);
          this.tracer.material.opacity = this.scoped ? 0 : 1;
          this.muzzle.position.copy(from);
          this.muzzle.intensity = this.scoped ? 40 : 160;
          this.kick = 1;
          if (!this.scoped) this.burst(from, 12, FIRE, 3);
          this.burst(at, 16, SPARK, 3.5);
          this.puff(at.x, at.z, 9, 1.8, at.y);
          const you = session.roster.findIndex((c) => c.you);
          const me = state.players[you];
          const near = me && !isYou(e.player) ? Math.max(0, 1 - Math.hypot(me.x - e.x, me.z - e.z) / 5) : 0;
          this.shake = Math.max(this.shake, isYou(e.player) ? 0.5 : 0.18 + near * 0.6);
          break;
        }
        case 'hit': {
          const { x, z } = this.placeOf(session, e.player);
          const chest = new THREE.Vector3(x, Math.min(1.35, bodyHeight(state.players[e.player]!) * 0.8), z);
          const away = new THREE.Vector3(x - EYE.x, 0, z - EYE.z).normalize();
          this.spray(chest, 60, [away.x * 4.5, 2.2, away.z * 4.5], 1.5);
          this.stainFloor(x + away.x * 0.5, z + away.z * 0.5, 1.5);
          for (let i = 0; i < 5; i++) this.stainFloor(x + away.x * (1 + Math.random() * 2.2) + (Math.random() - 0.5), z + away.z * (1 + Math.random() * 2.2) + (Math.random() - 0.5), 0.2 + Math.random() * 0.5);
          const doll = this.die(e.player, state);
          doll?.shove(away.x * 5.4, 1.5, away.z * 5.4, ['neck', 'head', 'shL', 'shR']);
          doll?.shove(away.x * 1.8, 0.4, away.z * 1.8, ['hipL', 'hipR']);
          if (isYou(e.player)) {
            this.shake = 1;
            this.danger = 1;
          }
          break;
        }
        case 'boom': {
          const { x, z } = this.placeOf(session, e.player);
          const neck = new THREE.Vector3(x, 1.55, z);
          this.burst(neck, 40, FIRE, 5);
          this.spray(neck, 80, [0, 4.5, 0], 2.2);
          for (let i = 0; i < 5; i++) this.stainFloor(x + (Math.random() - 0.5) * 2.4, z + (Math.random() - 0.5) * 2.4, 0.3 + Math.random() * 0.9);
          this.people[e.player]?.person.loseHead();
          this.die(e.player, state)?.shove((Math.random() - 0.5) * 2.4, 1.6, (Math.random() - 0.5) * 2.4, ['neck', 'shL', 'shR']);
          this.flash = Math.max(this.flash, 0.5);
          this.shake = Math.max(this.shake, isYou(e.player) ? 1 : 0.6);
          break;
        }
        case 'arrive':
          this.arrived = e.player;
          this.ended = 0;
          break;
        default:
          break;
      }
    }
  }

  private stretch(mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3): void {
    mesh.position.copy(from);
    mesh.lookAt(to);
    mesh.scale.set(1, 1, Math.max(0.01, from.distanceTo(to)));
  }

  private updatePeople(session: PlaySession, dt: number): void {
    const state = session.state as LinhaState;
    const shooter = shooterOf(state);
    this.youRing.visible = false;
    const pose = (over: Partial<PersonPose>): PersonPose => ({ speed: 0, action: 'free', holding: false, fear: 0.6, lunging: false, tired: false, stunned: false, ...over });
    state.players.forEach((p, i) => {
      const v = this.people[i];
      if (!v) return;
      const { root } = v.person;
      if (state.phase === 'over') {
        const winner = i === state.winner;
        root.visible = winner;
        v.shadow.visible = false;
        if (!winner) return;
        if (v.mode !== 'alive' || v.person.doll) v.person.stand();
        v.mode = 'alive';
        // Quem venceu fica no alto da torre, com o alçapão já fechado.
        this.hatchAngle = 0;
        root.position.set(0, NEST_Y, EYE.z - 0.1);
        root.rotation.set(0, 0.12, 0);
        v.person.update(dt, pose({ fear: 0 }));
        // De fuzil atravessado no peito, dono do pátio.
        this.rifle.position.set(-0.2, NEST_Y + 1.33, EYE.z + 0.2);
        this.rifle.rotation.set(-0.5, 1.3, 0);
        this.shoulder(v.person);
        return;
      }
      if (i === shooter) {
        v.shadow.visible = false;
        root.visible = !this.scoped;
        if (this.falling) return this.updateFall(i, dt);
        const spooked = this.arrived >= 0 && this.ended > HATCH_OPEN + 0.22;
        const saved = this.arrived < 0 && this.ended > 1.2;
        // Ouve o alçapão, larga o fuzil e se vira: tarde demais.
        const to = spooked ? Math.PI * 0.86 : saved ? 0.2 : this.aim.yaw;
        const step = spooked ? 1 - Math.exp(-dt * 11) : saved ? 1 - Math.exp(-dt * 6) : 1;
        root.rotation.set(0, root.rotation.y + (to - root.rotation.y) * step, 0);
        // Atrás do fuzil, com a coronha no ombro direito e o olho na luneta.
        const { yaw } = this.aim;
        const side = saved || spooked ? 0 : 0.07;
        const spot = new THREE.Vector3(EYE.x + side * Math.cos(yaw) - STANCE * Math.sin(yaw), NEST_Y, EYE.z - side * Math.sin(yaw) - STANCE * Math.cos(yaw));
        root.position.lerp(spot, this.ended >= 0 ? 1 - Math.exp(-dt * 8) : 1);
        v.person.update(dt, pose(spooked ? { fear: 1 } : saved ? { action: 'won' } : { action: 'aim', fear: 0.2 }));
        if (!spooked && !saved) {
          this.shoulder(v.person);
        } else v.person.hold('rest', 'rest');
        return;
      }
      if (i === this.arrived && this.ended >= 0) return this.updateArrival(i, session, dt);
      if (v.mode === 'alive' && !p.alive) {
        // Entrou para assistir depois da morte: não houve cena para mostrar.
        v.missing += dt;
        if (v.missing > 0.6) this.die(i, state);
      }
      const { x, z } = this.placeOf(session, i);
      root.visible = true;
      if (v.mode === 'dead') {
        v.person.update(dt, pose({}));
        this.landing(v.person, i);
        v.shadow.visible = false;
        return;
      }
      v.shadow.visible = true;
      root.position.set(x, 0, z);
      v.shadow.position.set(x, 0.012, z);
      const turn = Math.atan2(Math.sin(p.face - root.rotation.y), Math.cos(p.face - root.rotation.y));
      root.rotation.set(0, root.rotation.y + turn * (1 - Math.exp(-dt * 18)), 0);
      if ((session.roster[i]?.you ?? false) && !this.menu) {
        this.youRing.visible = true;
        this.youRing.position.set(x, 0.02, z);
      }
      const down = p.dive > 0 || p.down > 0.08;
      const lowered = down ? 1.4 : p.low * 0.75;
      this.heights[i] = (this.heights[i] ?? 0) + (lowered - (this.heights[i] ?? 0)) * Math.min(1, dt * 12);
      // O desenho corre entre um passo e outro da simulação.
      const lag = session.alpha / SIM_HZ;
      const dive = p.dive > 0 ? 1 - (p.dive - lag) / LINHA.DIVE_SECONDS : p.down > 0 ? 2 - (p.down - lag) / LINHA.DOWN_SECONDS : undefined;
      v.person.update(dt, pose({ speed: down ? 0 : Math.hypot(p.walkX, p.walkZ), low: p.low, stunned: p.stun > 0 && !down, hurt: p.hurt, fear: 0.7, dive: dive === undefined ? undefined : Math.max(0, Math.min(2, dive)) }));
      if (p.hurt) this.bleed(i, x, z);
      if (p.dive <= 0 && p.down > 0 && this.slid[i] !== true) {
        this.slid[i] = true;
        this.puff(x, z, 14, 2.2);
      } else if (p.down <= 0) this.slid[i] = false;
    });
  }

  /** Quem está ferido deixa um rastro de gotas: dá para seguir pelo pátio. */
  private bleed(index: number, x: number, z: number): void {
    const last = (this.dripped[index] ??= { x, z });
    if (Math.hypot(x - last.x, z - last.z) < 0.85) return;
    Object.assign(last, { x, z });
    this.stainFloor(x + (Math.random() - 0.5) * 0.35, z + (Math.random() - 0.5) * 0.35, 0.12 + Math.random() * 0.22);
  }
  private readonly dripped: { x: number; z: number }[] = [];

  /** As duas mãos no fuzil, onde quer que ele esteja. */
  private shoulder(person: Person): void {
    this.rifle.updateMatrixWorld();
    person.hold('cradle', 'trigger');
    for (const side of ['L', 'R'] as const) {
      const { at, thumb, fingers } = GRIP[side];
      person.grasp(side, at.clone().applyMatrix4(this.rifle.matrixWorld), thumb.clone().applyQuaternion(this.rifle.quaternion), fingers.clone().applyQuaternion(this.rifle.quaternion));
    }
  }

  /** Quem já levantou poeira neste mergulho. */
  private readonly slid: boolean[] = [];

  /** Mancha e poeira quando um corpo bate no chão. */
  private landing(person: Person, index: number): void {
    const doll = person.doll;
    if (!doll || doll.impact < 2.2 || this.time - (this.thud[index] ?? 0) < 0.25) return;
    this.thud[index] = this.time;
    const { x, z } = doll.point('neck');
    this.puff(x, z, 8, 1.6);
    this.stainFloor(x, z, 0.5 + Math.random() * 0.5);
  }
  private readonly thud: number[] = [];
  private readonly fellAt: number[] = [];

  /** Corre até a porta, arromba, some lá dentro, sai pelo alçapão e empurra o atirador. */
  private updateArrival(index: number, session: PlaySession, dt: number): void {
    const v = this.people[index]!;
    const { root } = v.person;
    const t = this.ended;
    const base: PersonPose = { speed: 0, action: 'free', holding: false, fear: 0.2, lunging: false, tired: false, stunned: false };
    const once = (at: number) => t >= at && t - dt < at;
    v.shadow.visible = t < INSIDE;
    if (once(KICK)) {
      this.onBeat('door');
      this.shake = Math.max(this.shake, 0.45);
      this.puff(0, DOOR_Z + 0.3, 14, 2.4, 0.4);
      this.burst(new THREE.Vector3(0.45, 1.2, DOOR_Z + 0.1), 12, SPARK, 3);
    }
    if (once(HATCH_OPEN)) {
      this.onBeat('hatch');
      this.puff(0, HATCH_Z, 10, 1.4, NEST_Y + 0.1);
    }
    if (t < REACH) {
      const { x, z } = this.placeOf(session, index);
      const k = t / REACH;
      const goal = DOOR_Z + 0.95;
      root.visible = true;
      root.position.set(x * (1 - k), 0, z + (goal - z) * k);
      root.rotation.set(0, Math.atan2(-x, goal - z) * (1 - k * k) + Math.PI * k * k * (x > 0 ? -1 : 1), 0);
      v.shadow.position.set(root.position.x, 0.012, root.position.z);
      v.person.update(dt, { ...base, speed: 5 });
      return;
    }
    if (t < INSIDE) {
      const run = Math.max(0, (t - KICK - 0.18) / (INSIDE - KICK - 0.18));
      root.position.set(0, run > 0 ? 0.05 : 0, DOOR_Z + 0.95 - run * 2.6);
      root.rotation.set(0, Math.PI, 0);
      v.shadow.position.set(0, 0.012, root.position.z);
      v.person.update(dt, run > 0 ? { ...base, speed: 5 } : { ...base, action: 'kick', pull: Math.min(1, (t - REACH) / (KICK - REACH)) });
      return;
    }
    if (t < HATCH_OPEN - 0.05) {
      root.visible = false;
      return;
    }
    root.visible = true;
    const up = ease((t - HATCH_OPEN) / (UP - HATCH_OPEN));
    const walk = ease((t - UP) / (SHOVE - UP));
    const rim = HATCH_Z + 0.5;
    root.position.set(EYE.x, NEST_Y - 2.05 * (1 - up), THREE.MathUtils.lerp(HATCH_Z - 0.05 + up * 0.5, EYE.z - STANCE - 0.58, walk));
    root.rotation.set(0, 0, 0);
    if (once(SHOVE) || (t > SHOVE && !this.falling)) {
      const shooter = this.people[shooterOf(session.state as LinhaState)]!;
      this.falling = true;
      this.landed = false;
      shooter.mode = 'victim';
      v.person.playLunge();
      throwOff(shooter.person.fall(0, 0.4, 1.2));
      this.onBeat('shove');
      this.shake = Math.max(this.shake, 0.3);
    }
    if (up < 1) {
      v.person.update(dt, { ...base, action: 'climb', pull: up });
      const hold = 1 - ease((up - 0.62) / 0.3);
      v.person.hold('flat', 'flat');
      const ahead = new THREE.Vector3(0, 0, 1);
      for (const [side, x] of [['L', 0.32], ['R', -0.32]] as const) v.person.grasp(side, new THREE.Vector3(x, NEST_Y + 0.012, rim), new THREE.Vector3(-Math.sign(x), 0, 0), ahead, hold);
    } else v.person.update(dt, { ...base, speed: walk < 1 ? 3.4 : 0, action: t > SHOVE + 1.5 ? 'won' : 'free', lunging: t > SHOVE - 0.1 && t < SHOVE + 0.35 });
  }

  private updateFall(index: number, dt: number): void {
    const v = this.people[index]!;
    v.person.update(dt, { speed: 0, action: 'free', holding: false, fear: 1, lunging: false, tired: false, stunned: false });
    const doll = v.person.doll!;
    if (this.ended > SHOVE + 0.7) nudgeOff(doll, dt);
    if (this.landed || doll.point('hipL').y > 0.7) return;
    this.landed = true;
    v.mode = 'dead';
    const { x, z } = doll.point('neck');
    this.spray(new THREE.Vector3(x, 0.3, z), 70, [0, 3.4, 0], 2.8);
    this.stainFloor(x, z, 2.2);
    for (let i = 0; i < 6; i++) this.stainFloor(x + (Math.random() - 0.5) * 3, z + (Math.random() - 0.5) * 3, 0.2 + Math.random() * 0.7);
    this.puff(x, z, 16, 3.4);
    this.shake = 1;
    this.onBeat('splat');
  }

  /** Porta e alçapão nas dobradiças. */
  private swing(dt: number): void {
    const t = this.arrived >= 0 ? this.ended : -1;
    // Abre com o chute e volta batendo.
    const open = t < KICK ? 0 : 1.95 * (1 - Math.exp(-(t - KICK) * 15) * Math.cos((t - KICK) * 15)) - 0.25 * Math.max(0, Math.min(1, (t - KICK - 0.3) * 1.2));
    this.doorAngle = t < 0 ? this.doorAngle * Math.exp(-dt * 6) : open;
    if (t >= HATCH_OPEN - 0.06) this.hatchAngle += (1.85 - this.hatchAngle) * (1 - Math.exp(-dt * 16));
    else if (t < 0) this.hatchAngle *= Math.exp(-dt * 6);
    this.yard.door.rotation.y = this.doorAngle;
    this.yard.hatch.rotation.x = -this.hatchAngle;
  }

  /** A lua e os refletores acesos ficam onde a ação está. */
  private updateLights(target: THREE.Vector3, dt: number): void {
    this.focus.lerp(target, this.snap ? 1 : 1 - Math.exp(-dt * 7));
    // Em passos inteiros, para a sombra não tremer.
    const z = Math.round(this.focus.z);
    this.moon.target.position.set(0, 0, z);
    this.moon.position.set(-11, 20, z - 13);
    const near = LAMPS.map((lamp, i) => ({ i, d: Math.abs(lamp.z - this.focus.z) })).sort((a, b) => a.d - b.d).slice(0, 3).map((l) => l.i);
    const free = near.filter((i) => !this.lamps.some((l) => l.at === i));
    for (const lamp of this.lamps) {
      if (!near.includes(lamp.at)) lamp.at = free.shift() ?? lamp.at;
      const { x, z: at } = LAMPS[lamp.at]!;
      lamp.light.position.set(x, LAMP_Y - 0.1, at);
      lamp.light.target.position.set(x - Math.sign(x) * 1.2, 0, at);
      // Apaga antes de trocar de poste.
      lamp.light.intensity = 62 * Math.max(0, Math.min(1, (16.5 - Math.abs(at - this.focus.z)) / 5));
    }
  }

  private updateCamera(session: PlaySession, dt: number): void {
    const state = session.state as LinhaState;
    const shooter = shooterOf(state);
    const you = session.roster.findIndex((c) => c.you);
    this.shake = Math.max(0, this.shake - dt * 1.9);
    this.scoped = !this.menu && you === shooter && (state.phase === 'ready' || state.phase === 'run');
    let fov = 40;
    const eye = new THREE.Vector3();
    const look = new THREE.Vector3();
    let speed = 5;
    this.following = -1;
    if (this.menu) {
      const a = Math.sin(this.time * 0.06);
      eye.set(this.narrow ? 1 + a : 4.4 + a * 0.8, 2.4, -13.4 + a);
      look.set(this.narrow ? 0 : -5.4, this.narrow ? 5 : 3.4, -36);
    } else if (this.scoped) {
      // Encostado na luneta: o coice levanta a mira e a recarga a deixa cair.
      const up = this.kick * 0.05;
      const { yaw, pitch } = this.aim;
      eye.set(EYE.x, EYE.y, EYE.z);
      look.set(eye.x + Math.sin(yaw) * Math.cos(pitch + up), eye.y + Math.sin(pitch + up), eye.z + Math.cos(yaw) * Math.cos(pitch + up));
      // Aproxima conforme a mira vai mais longe, pelo ângulo e não pelo que está na frente, para não dar saltos.
      const far = EYE.y / Math.tan(Math.max(0.05, -pitch));
      this.zoom = 1 - 0.4 * Math.max(0, Math.min(1, (far - 26) / 74));
      fov = (this.narrow ? 38 : 27) * this.zoom;
      this.snap = true;
    } else if (state.phase === 'over') {
      // De baixo para cima, chegando devagar.
      const push = ease(state.t / 3.2) * 0.5;
      eye.set(1.25 - push * 0.4, NEST_Y + 0.95, EYE.z + 3.5 - push);
      look.set(this.narrow ? 0 : 0.62, NEST_Y + 1.36, EYE.z);
      fov = this.narrow ? 44 : 38;
      speed = 60;
    } else if (this.ended >= 0 && this.arrived >= 0 && this.ended < LOOK_UP) {
      // Ao lado de quem arromba a porta.
      eye.set(2.5, 1.75, DOOR_Z + 5.2);
      look.set(0, 1.25, DOOR_Z);
      speed = this.ended < 0.05 ? 60 : 9;
      fov = this.narrow ? 58 : 42;
    } else if (this.ended >= 0 && (this.arrived >= 0 || this.ended > 1.1)) {
      // Ao lado da guarita, vendo o alçapão; depois acompanha a queda até o chão.
      const doll = this.falling ? this.people[shooter]!.person.doll : null;
      eye.set(this.narrow ? -4.6 : -4.9, NEST_Y + 2.1, DOOR_Z + 4.1);
      if (doll) look.copy(doll.point('neck'));
      else look.set(0, NEST_Y + 0.85, EYE.z - 0.35);
      speed = !this.falling && this.ended < (this.arrived < 0 ? 1.2 : LOOK_UP + 0.05) ? 60 : 9;
      fov = this.narrow ? 54 : 38;
    } else {
      // Quem morreu acompanha quem está mais perto da torre.
      let follow = you;
      // Um instante olhando para o próprio corpo antes de seguir os outros.
      const mourning = this.time - (this.fellAt[you] ?? -9) < 1.9;
      if (you < 0 || you === shooter || (!state.players[you]!.alive && !mourning)) {
        let best = Infinity;
        state.players.forEach((p, i) => {
          if (i !== shooter && p.alive && p.z < best) {
            best = p.z;
            follow = i;
          }
        });
      }
      this.following = follow;
      const body = mourning && follow === you ? this.people[you]?.person.doll?.point('hipL') : null;
      const at = body ?? (follow >= 0 && follow !== shooter ? this.placeOf(session, follow) : { x: 0, z: 0 });
      const back = this.narrow ? 7 : 6.3;
      // Em pé a tela é estreita: a câmera acompanha de lado, senão quem corre pela beirada sai do quadro.
      eye.set(at.x * (this.narrow ? 0.96 : 0.86), this.narrow ? 4.6 : 3.7, at.z + back);
      // Perto da torre a câmera olha mais para cima, para o laser continuar à vista.
      const close = Math.max(0, Math.min(1, (-12 - at.z) / 22));
      look.set(at.x * (this.narrow ? 0.88 : 0.55), 0.85 + close * 1.1, at.z - 7);
      fov = this.narrow ? 58 : 50;
      speed = 9;
    }
    this.cut = this.snap || speed >= 60;
    const k = this.cut ? 1 : 1 - Math.exp(-dt * speed);
    this.snap = this.scoped;
    this.eye.lerp(eye, k);
    this.look.lerp(look, k);
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const rattle = this.shake * this.shake * this.calm * (this.scoped ? 0.012 : 0.22);
    const jitter = () => (Math.random() - 0.5) * rattle;
    this.camera.position.copy(this.eye);
    if (!this.scoped) this.camera.position.add(new THREE.Vector3(jitter(), jitter(), jitter()));
    this.camera.lookAt(this.look.x + jitter(), this.look.y + jitter(), this.look.z);
  }

  /** Deixa ver através do contêiner que estiver na frente de quem está jogando. */
  private fadeCovers(dt: number): void {
    const target = this.people[this.following]?.person.root.position;
    const from = this.camera.position;
    for (const t of this.tall) {
      const { cover } = t;
      let hide = false;
      if (target && crosses(from, target, cover, 0.25)) {
        // Altura da linha de visão até o peito na parte da cobertura mais perto da câmera.
        const k = Math.max(0, Math.min(1, (from.z - cover.z) / Math.max(0.01, from.z - target.z)));
        hide = from.y + (1 - from.y) * k < cover.height + 0.25;
      }
      const goal = hide ? 0.16 : 1;
      if (t.opacity === goal) continue;
      t.opacity += (goal - t.opacity) * (this.cut ? 1 : Math.min(1, dt * 12));
      if (Math.abs(goal - t.opacity) < 0.01) t.opacity = goal;
      for (const { mesh, solid, faded } of t.parts) {
        faded.opacity = t.opacity;
        mesh.material = t.opacity < 1 ? faded : solid;
      }
    }
  }

  update(session: PlaySession, dt: number): void {
    this.time += dt;
    const state = session.state as LinhaState;
    if (state.turn !== this.turn) this.startTurn(state);
    if (this.ended >= 0) this.ended += dt;
    const shooter = shooterOf(state);
    const live = state.phase === 'ready' || state.phase === 'run';

    // Largado, o fuzil tomba sobre os sacos de areia.
    const dropped = this.ended >= 0 && (this.arrived < 0 ? this.ended > 1.2 : this.ended > HATCH_OPEN + 0.22);
    const rest = this.ended < 0 ? 1 : 1 - Math.exp(-dt * 9);
    this.rifle.position.y += ((dropped ? PARAPET + 0.13 : EYE.y) - this.rifle.position.y) * rest;
    this.rifle.position.z += ((dropped ? EYE.z + 0.3 : EYE.z) - this.rifle.position.z) * rest;
    const to = dropped ? { yaw: 0.35, pitch: -0.02 } : this.ended >= 0 && this.arrived >= 0 ? { yaw: this.aim.yaw, pitch: Math.max(-0.4, this.aim.pitch + dt) } : rifleAim(state);
    const own = live && !this.menu && session.roster[shooter]?.you ? this.sight : null;
    if (own) {
      // Só o balanço da respiração vem da simulação: o resto é a mão, no mesmo quadro.
      to.yaw += own.yaw - state.yaw;
      to.pitch += own.tilt - state.pitch;
    }
    const smooth = this.snap || own ? 1 : 1 - Math.exp(-dt * (this.ended >= 0 ? 9 : 40));
    this.aim.yaw += (to.yaw - this.aim.yaw) * smooth;
    this.aim.pitch += (to.pitch - this.aim.pitch) * smooth;
    this.kick = Math.max(0, this.kick - dt * 2.6);
    this.rifle.rotation.set(-this.aim.pitch - this.kick * this.kick * 0.12, this.aim.yaw, 0);

    this.updatePeople(session, dt);
    this.updateCamera(session, dt);
    this.fadeCovers(dt);
    this.nest.visible = !this.scoped;
    this.rifle.visible = !this.scoped;
    this.swing(dt);

    // O laser só acende com a arma carregada: apagado, dá para correr.
    const armed = state.phase === 'run' && state.reload <= 0;
    const hit = trace(state, this.aim.yaw, this.aim.pitch);
    const end = new THREE.Vector3(hit.x, hit.y, hit.z);
    this.lit += ((armed ? 1 : 0) - this.lit) * (1 - Math.exp(-dt * 26));
    this.laser.visible = this.lit > 0.02 && !this.scoped;
    if (this.laser.visible) {
      this.stretch(this.laser, this.muzzleAt(), end);
      this.laser.material.opacity = (0.6 + Math.random() * 0.25) * this.lit;
    }
    this.aimPoint(end, live);
    const over = state.phase === 'over';
    const tower = this.ended >= 0 || over;
    // O holofote segue a mira. Na luneta ele fica junto do olho: a sombra de cada coisa se esconde atrás dela.
    const eye = new THREE.Vector3(EYE.x, EYE.y, EYE.z);
    const far = Math.max(6, eye.distanceTo(end));
    this.reach *= (far / this.reach) ** (this.snap && !this.scoped ? 1 : 1 - Math.exp(-dt * 9));
    if (this.scoped) this.beam.position.set(EYE.x + 0.16, EYE.y + 0.3, EYE.z + 0.5);
    else this.beam.position.set(BEAM.x, BEAM.y, BEAM.z + 0.1);
    const { yaw, pitch } = this.aim;
    this.beam.target.position.copy(eye).addScaledVector(new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)), this.reach);
    this.sharpen(tower ? 0 : this.reach);
    // Facho do mesmo tamanho e brilho no chão, perto ou longe.
    this.beam.angle = Math.max(0.03, Math.min(0.34, Math.atan(3.3 / this.reach)));
    // Quem corre olha quase de frente para ele: mais forte do que isto, chapa e chão viram um clarão.
    this.beam.intensity = (live ? (this.scoped ? 5 : 1) : 1) * this.reach ** 0.3;
    this.tracer.material.opacity = Math.max(0, this.tracer.material.opacity - dt * 7);
    this.tracer.visible = this.tracer.material.opacity > 0;
    this.muzzle.intensity = Math.max(0, this.muzzle.intensity - dt * 1500);
    this.doorLight.intensity = 34 + Math.sin(this.time * 3) * 9;
    // No fim da vez, a luz vai para a guarita e o holofote para o chão na frente dela.
    this.spot.intensity = over ? 150 : tower ? 190 : 0;
    if (over) this.doorLight.intensity = 6;
    if (tower) {
      this.spot.position.set(3.4, NEST_Y + 2.6, DOOR_Z + 8);
      this.spot.target.position.set(0, NEST_Y + 0.9, EYE.z);
      this.beam.target.position.set(0.3, 0, DOOR_Z + 2.6);
      this.beam.angle = 0.34;
      // Quase não perde força com a distância: aqui vale o mesmo brilho de quando ele segue a mira.
      this.beam.intensity = 6;
    }

    const watched = this.people[this.following]?.person.root.position;
    this.updateLights(this.menu ? MENU_FOCUS : tower ? TOWER_FOCUS : this.scoped ? end : (watched ?? end), dt);

    // A luz da coleira fica acesa, fraca. Só pisca nos últimos segundos, e cada vez mais rápido.
    const left = state.duration - state.t;
    const late = state.phase === 'run' && left < 10;
    this.led.color.setRGB(late ? (Math.sin(this.time * (4 + (10 - left) * 0.8) * Math.PI * 2) > 0 ? 4 : 0.25) : 1.1, 0.05, 0.02);

    this.flash = Math.max(0, this.flash - dt * 3.2);
    const you = session.roster.findIndex((c) => c.you);
    const me = state.players[you];
    let scared = 0;
    if (!this.menu && me?.alive && you !== shooter && state.phase === 'run') {
      const near = armed ? Math.max(0, 1 - Math.hypot(me.x - hit.x, me.z - hit.z) / 3.4) : 0;
      scared = Math.max(near, left < 8 ? 0.35 + 0.35 * Math.sin(this.time * 9) : 0);
    }
    const fade = me && !me.alive && this.danger > scared ? 1.1 : 9;
    this.danger += (scared - this.danger) * Math.min(1, dt * fade);
    this.updateEffects(dt);
  }

  /**
   * A sombra do holofote guarda distâncias com mais detalhe perto do começo do alcance dela. Começando no pé da
   * torre, a 80 m a folga passava de seis metros e a luz atravessava as caixas. Até quase metade do caminho o facho
   * ainda passa por cima de tudo, então ela pode começar ali.
   */
  private sharpen(reach: number): void {
    const { camera } = this.beam.shadow;
    camera.near = Math.max(1.5, reach * 0.42);
    camera.updateProjectionMatrix();
  }

  /** O ponto vermelho onde o tiro vai bater, do mesmo tamanho na tela a qualquer distância razoável. */
  private aimPoint(end: THREE.Vector3, live: boolean): void {
    const { dot, ghost, lit } = this;
    const from = this.camera.position;
    const away = from.distanceTo(end);
    dot.visible = !this.scoped && lit > 0.02;
    // Só o atirador vê o ponto através das coisas: para os outros, ele denunciaria a luz do outro lado do muro.
    ghost.visible = this.scoped && live;
    if (this.scoped) {
      // Na luneta nada o cobre. Fraco na recarga, aceso quando dá para atirar.
      ghost.position.copy(end);
      ghost.scale.setScalar(away * 0.0085 * (0.72 + 0.28 * lit));
      ghost.material.opacity = 0.22 + 0.78 * lit;
      return;
    }
    const size = Math.max(0.42, away * 0.013) + Math.sin(this.time * 30) * 0.03;
    // Sai da superfície pelo lado de onde o laser vem, senão ela corta o brilho ao meio. Na direção da câmera
    // ele atravessaria o muro e apareceria do lado de cá.
    dot.position.copy(this.muzzleAt()).sub(end).setLength(0.2).add(end);
    if (end.y < 0.05) dot.position.y = Math.max(dot.position.y, size * 0.4);
    dot.scale.setScalar(size);
    dot.material.opacity = lit;
  }

  private readonly heights: number[] = [];
  private lowered(index: number): number {
    return this.heights[index] ?? 0;
  }

  /** O atirador não ganha etiquetas: elas entregariam quem está escondido. */
  override labelAt(index: number, out: { x: number; y: number; visible: boolean }): void {
    super.labelAt(index, out, 2.3 - this.lowered(index));
    if (this.scoped || this.ended >= 0) out.visible = false;
  }
}

