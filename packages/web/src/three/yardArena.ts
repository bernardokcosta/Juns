import * as THREE from 'three';
import { bodyHeight, crosses, LINHA, rifleAim, shooterOf, trace, type AnyEvent, type LinhaEvent, type LinhaState } from '@juns/engine';
import type { PlaySession } from '../game/session';
import { Arena, ease, SPARK, type Shared } from './arena';
import type { PersonPose } from './person';
import type { Quality } from './quality';
import { repaintFloor } from './textures';
import { buildRifle, buildYard, DOOR_Z, NEST_Y, paintedYard, type Tall } from './yard';

const { EYE } = LINHA;
const FIRE = new THREE.Color(1, 0.7, 0.35);
const RED = new THREE.Color(1, 0.08, 0.03);

const COLLAR = {
  ring: new THREE.TorusGeometry(0.092, 0.021, 8, 24).rotateX(Math.PI / 2),
  box: new THREE.BoxGeometry(0.09, 0.06, 0.05),
  light: new THREE.SphereGeometry(0.016, 8, 6),
};

/** Roteiro de quando alguém chega à torre, em segundos. */
const ENTER = 0.45;
const BEHIND = 0.8;
const SHOVE = 1.1;

interface Fall {
  velocity: THREE.Vector3;
  spin: number;
  landed: boolean;
}

/** O pátio da Linha de Tiro. O atirador vê pela luneta; os outros, por trás de quem corre. */
export class YardArena extends Arena {
  private readonly pixelsPerMeter: number;
  private readonly floor: THREE.MeshStandardMaterial;
  private readonly nest: THREE.Group;
  private readonly rifle: THREE.Group;
  private readonly tall: Tall[];
  /** Pessoa que a câmera acompanha por trás, ou -1. */
  private following = -1;
  private readonly moon = new THREE.DirectionalLight(0xa9c1e0, 2.6);
  private readonly beam = new THREE.SpotLight(0xffe6bd, 0, 60, 0.13, 0.6, 1.4);
  private readonly doorLight = new THREE.PointLight(0xff3a1c, 30, 13, 1.7);
  private readonly spot = new THREE.SpotLight(0xffdfb0, 0, 16, 0.4, 0.7, 1.4);
  private readonly laser: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly dot: THREE.Sprite;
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
  private fall: Fall | null = null;
  private snap = true;
  private scoped = false;

  constructor(shared: Shared) {
    super(shared);
    this.scene.environmentIntensity = 0.16;
    this.scene.background = new THREE.Color(0x0a0f16);
    this.scene.fog = new THREE.FogExp2(0x0c121a, 0.011);
    const yard = buildYard(this.kit, shared.pixelsPerMeter);
    this.pixelsPerMeter = shared.pixelsPerMeter;
    this.floor = yard.floor;
    this.nest = yard.nest;
    this.tall = yard.tall;
    this.rifle = buildRifle(this.kit);
    this.rifle.rotation.order = 'YXZ';
    this.rifle.position.set(EYE.x, EYE.y, EYE.z);
    this.scene.add(yard.root, this.rifle);

    const { shadow } = this.moon;
    this.moon.position.set(-11, 20, -13);
    this.moon.target.position.set(0, 0, 0);
    this.moon.castShadow = true;
    Object.assign(shadow.camera, { left: -24, right: 24, top: 17, bottom: -17, near: 2, far: 60 });
    shadow.bias = -0.0008;
    shadow.normalBias = 0.05;
    this.beam.position.set(EYE.x + 0.5, EYE.y + 0.9, EYE.z + 0.6);
    this.beam.castShadow = true;
    this.beam.shadow.bias = -0.0015;
    this.beam.shadow.normalBias = 0.05;
    Object.assign(this.beam.shadow.camera, { near: 1.5, far: 48 });
    this.doorLight.position.set(0, 3, DOOR_Z + 1.3);
    this.scene.add(new THREE.HemisphereLight(0x8fa6c4, 0x34302a, 1.55), this.moon, this.moon.target, this.beam, this.beam.target, this.doorLight, this.spot, this.spot.target, this.muzzle);
    // Refletores de sódio nos muros.
    for (const [x, z] of [[-7, 11], [7, 2], [-7, -8]] as const) {
      const lamp = new THREE.PointLight(0xffa04a, 34, 15, 1.6);
      lamp.position.set(x, 4.6, z);
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.4, 0.8) }));
      bulb.position.set(x * 1.055, 4.72, z);
      this.scene.add(lamp, bulb);
    }
    const doorLamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.16, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 0.6, 0.2) }));
    doorLamp.position.set(0, 2.72, DOOR_Z + 0.08);
    this.nest.add(doorLamp);

    const streak = (r: number) => new THREE.CylinderGeometry(r, r, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const glow = (color: THREE.Color, opacity: number) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.laser = new THREE.Mesh(streak(0.012), glow(new THREE.Color(5, 0.2, 0.1), 0.75));
    this.tracer = new THREE.Mesh(streak(0.022), glow(new THREE.Color(6, 4, 2), 0));
    this.dot = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: shared.soft, color: new THREE.Color(9, 0.5, 0.3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    for (const o of [this.laser, this.tracer]) o.frustumCulled = false;
    this.scene.add(this.laser, this.tracer, this.dot);
  }

  repaint(): void {
    repaintFloor(this.floor, paintedYard(this.pixelsPerMeter));
    this.trim();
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
    for (const v of this.people) v.person.attachCollar(this.collar());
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
    this.fall = null;
    this.snap = true;
    this.kick = 0;
    for (const v of this.people) {
      v.mode = 'alive';
      v.missing = 0;
      v.person.root.visible = true;
      v.person.root.rotation.set(0, 0, 0);
      v.person.keepHead();
    }
  }

  private muzzleAt(): THREE.Vector3 {
    this.rifle.updateMatrixWorld();
    return new THREE.Vector3(0, -0.1, 1.6).applyMatrix4(this.rifle.matrixWorld);
  }

  private die(index: number, state: LinhaState): void {
    const v = this.people[index];
    if (!v || v.mode !== 'alive') return;
    v.mode = 'dead';
    // Cai para trás, de costas para a torre.
    const p = state.players[index]!;
    v.person.root.rotation.y = Math.atan2(EYE.x - p.x, EYE.z - p.z) + (Math.random() - 0.5) * 0.9;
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
          this.die(e.player, state);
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
          this.die(e.player, state);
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
    const pose = (over: Partial<PersonPose>): PersonPose => ({
      speed: 0,
      action: 'free',
      holding: false,
      fear: 0.6,
      lunging: false,
      tired: false,
      stunned: false,
      ...over,
    });
    state.players.forEach((p, i) => {
      const v = this.people[i];
      if (!v) return;
      const { root } = v.person;
      if (state.phase === 'over') {
        const winner = i === state.winner;
        root.visible = winner;
        v.shadow.visible = false;
        if (!winner) return;
        if (v.mode !== 'alive') v.person.keepHead();
        v.mode = 'alive';
        // Quem venceu fica no alto da torre.
        root.position.set(0, NEST_Y, EYE.z + 0.2);
        root.rotation.set(0, 0.2, 0);
        v.person.update(dt, pose({ action: 'won' }));
        return;
      }
      if (i === shooter) {
        v.shadow.visible = false;
        if (this.fall) return this.updateFall(i, dt);
        root.visible = !this.scoped;
        root.position.set(EYE.x, NEST_Y, EYE.z - 0.12);
        root.rotation.set(0, this.aim.yaw, 0);
        v.person.update(dt, pose({ action: 'aim', fear: 0.2 }));
        return;
      }
      if (i === this.arrived && this.ended >= 0) return this.updateArrival(i, session, dt);
      if (v.mode === 'alive' && !p.alive) {
        // Entrou para assistir depois da morte: não houve cena para mostrar.
        v.missing += dt;
        if (v.missing > 0.6) this.die(i, state);
      }
      const { x, z } = this.placeOf(session, i);
      root.visible = v.shadow.visible = true;
      root.position.set(x, 0, z);
      v.shadow.position.set(x, 0.012, z);
      if (v.mode === 'dead') {
        v.person.update(dt, pose({ action: 'dead', fear: 0 }));
        return;
      }
      const turn = Math.atan2(Math.sin(p.face - root.rotation.y), Math.cos(p.face - root.rotation.y));
      root.rotation.set(0, root.rotation.y + turn * (1 - Math.exp(-dt * 18)), 0);
      if ((session.roster[i]?.you ?? false) && !this.menu) {
        this.youRing.visible = true;
        this.youRing.position.set(x, 0.02, z);
      }
      const down = p.dive > 0 || p.down > 0.08;
      const lowered = down ? 1.4 : p.low * 0.75;
      this.heights[i] = (this.heights[i] ?? 0) + (lowered - (this.heights[i] ?? 0)) * Math.min(1, dt * 12);
      v.person.update(dt, pose({ speed: down ? 0 : Math.hypot(p.walkX, p.walkZ), action: down ? 'dive' : 'free', low: p.low, fear: 0.7 }));
    });
  }

  /** Entra pela porta, aparece atrás do atirador e o empurra. */
  private updateArrival(index: number, session: PlaySession, dt: number): void {
    const v = this.people[index]!;
    const { root } = v.person;
    const t = this.ended;
    const base: PersonPose = { speed: 0, action: 'free', holding: false, fear: 0.2, lunging: false, tired: false, stunned: false };
    v.shadow.visible = t < ENTER;
    if (t < ENTER) {
      const { x, z } = this.placeOf(session, index);
      const k = t / ENTER;
      root.visible = true;
      root.position.set(x * (1 - k), 0, z + (DOOR_Z + 0.1 - z) * k);
      root.rotation.set(0, Math.PI, 0);
      v.shadow.position.set(root.position.x, 0.012, root.position.z);
      v.person.update(dt, { ...base, speed: 5 });
      return;
    }
    root.visible = t > BEHIND;
    if (!root.visible) return;
    const k = ease((t - BEHIND) / (SHOVE - BEHIND));
    root.position.set(EYE.x, NEST_Y, EYE.z - 1.35 + k * 0.6 + (this.fall ? 0.35 : 0));
    root.rotation.set(0, 0, 0);
    if (t >= SHOVE && !this.fall) {
      const shooter = this.people[shooterOf(session.state as LinhaState)]!;
      this.fall = { velocity: new THREE.Vector3(0.1, 2.6, 3.5), spin: 0, landed: false };
      shooter.mode = 'victim';
      v.person.playLunge();
      shooter.person.playHit();
      this.onBeat('shove');
      this.shake = Math.max(this.shake, 0.3);
    }
    v.person.update(dt, { ...base, speed: this.fall ? 0 : 3, action: t > SHOVE + 0.7 ? 'won' : 'free' });
  }

  private updateFall(index: number, dt: number): void {
    const v = this.people[index]!;
    const fall = this.fall!;
    const { root } = v.person;
    root.visible = true;
    const base: PersonPose = { speed: 0, action: 'hang', holding: false, fear: 1, lunging: false, tired: false, stunned: false };
    if (!fall.landed) {
      fall.velocity.y -= 13 * dt;
      root.position.addScaledVector(fall.velocity, dt);
      fall.spin += dt * 1.5;
      root.rotation.set(fall.spin, 0, 0);
      v.person.update(dt, base);
      if (root.position.y > 0.15) return;
      fall.landed = true;
      v.mode = 'dead';
      root.position.y = 0;
      root.rotation.set(0, 0.7, 0);
      const { x, z } = root.position;
      this.spray(new THREE.Vector3(x, 0.3, z), 70, [0, 3.4, 0], 2.8);
      this.stainFloor(x, z, 2.2);
      for (let i = 0; i < 6; i++) this.stainFloor(x + (Math.random() - 0.5) * 3, z + (Math.random() - 0.5) * 3, 0.2 + Math.random() * 0.7);
      this.puff(x, z, 16, 3.4);
      this.shake = 1;
      this.onBeat('splat');
    }
    v.person.update(dt, { ...base, action: 'dead' });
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
      eye.set(this.narrow ? 1 + a : 4.6 + a * 0.8, 2.6, 14 + a);
      look.set(this.narrow ? 0 : -4.6, this.narrow ? 4 : 2.2, -10);
    } else if (this.scoped) {
      // Encostado na luneta: o coice levanta a mira e a recarga a deixa cair.
      const up = this.kick * 0.05;
      const { yaw, pitch } = this.aim;
      eye.set(EYE.x, EYE.y, EYE.z);
      look.set(eye.x + Math.sin(yaw) * Math.cos(pitch + up), eye.y + Math.sin(pitch + up), eye.z + Math.cos(yaw) * Math.cos(pitch + up));
      fov = this.narrow ? 38 : 27;
      this.snap = true;
    } else if (state.phase === 'over') {
      eye.set(0.9, 5.7, -14.6);
      look.set(this.narrow ? 0 : 1, 5.75, -20);
      fov = this.narrow ? 46 : 36;
      speed = 60;
    } else if (this.ended >= 0 && (this.arrived >= 0 || this.ended > 1.1)) {
      // Entre as pilhas de caixas, para ver a guarita e o chão na frente dela.
      eye.set(1.5, 1.9, -10.9);
      const faller = this.fall ? this.people[shooter]!.person.root.position : null;
      look.set(0, faller ? Math.max(1.6, faller.y * 0.72 + 0.8) : 4.2, DOOR_Z + 0.4);
      speed = this.ended < 1.2 ? 60 : 7;
      fov = this.narrow ? 66 : 50;
    } else {
      // Quem morreu acompanha quem está mais perto da torre.
      let follow = you;
      if (you < 0 || you === shooter || (!state.players[you]!.alive && this.people[you]!.missing + this.danger < 0.9)) {
        let best = Infinity;
        state.players.forEach((p, i) => {
          if (i !== shooter && p.alive && p.z < best) {
            best = p.z;
            follow = i;
          }
        });
      }
      this.following = follow;
      const at = follow >= 0 && follow !== shooter ? this.placeOf(session, follow) : { x: 0, z: 0 };
      const back = this.narrow ? 7 : 6.3;
      eye.set(at.x * 0.86, this.narrow ? 4.6 : 3.7, at.z + back);
      // Perto da torre a câmera olha mais para cima, para o laser continuar à vista.
      const close = Math.max(0, Math.min(1, (6 - at.z) / 22));
      look.set(at.x * 0.55, 0.85 + close * 1.1, at.z - 7);
      fov = this.narrow ? 58 : 50;
      speed = 9;
    }
    const k = this.snap || speed >= 60 ? 1 : 1 - Math.exp(-dt * speed);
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
      t.opacity += (goal - t.opacity) * Math.min(1, dt * 12);
      if (Math.abs(goal - t.opacity) < 0.01) t.opacity = goal;
      for (const m of t.materials) {
        m.opacity = t.opacity;
        if (m.transparent !== t.opacity < 1) {
          m.transparent = t.opacity < 1;
          m.depthWrite = !m.transparent;
          m.needsUpdate = true;
        }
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

    const to = rifleAim(state);
    const smooth = this.snap ? 1 : 1 - Math.exp(-dt * 38);
    this.aim.yaw += (to.yaw - this.aim.yaw) * smooth;
    this.aim.pitch += (to.pitch - this.aim.pitch) * smooth;
    this.kick = Math.max(0, this.kick - dt * 2.6);
    this.rifle.rotation.set(-this.aim.pitch - this.kick * this.kick * 0.12, this.aim.yaw, 0);

    this.updatePeople(session, dt);
    this.updateCamera(session, dt);
    this.fadeCovers(dt);
    this.nest.visible = !this.scoped;
    this.rifle.visible = !this.scoped && live;

    // O laser só acende com a arma carregada: apagado, dá para correr.
    const armed = state.phase === 'run' && state.reload <= 0;
    const hit = trace(state, this.aim.yaw, this.aim.pitch);
    const end = new THREE.Vector3(hit.x, hit.y, hit.z);
    this.laser.visible = armed && !this.scoped;
    this.dot.visible = armed;
    if (armed) {
      this.stretch(this.laser, this.muzzleAt(), end);
      this.laser.material.opacity = 0.6 + Math.random() * 0.25;
      this.dot.position.copy(end).addScaledVector(new THREE.Vector3(EYE.x, EYE.y, EYE.z).sub(end).normalize(), 0.08);
      this.dot.scale.setScalar(this.scoped ? 0.16 : 0.42 + Math.sin(this.time * 30) * 0.04);
    }
    this.beam.target.position.copy(end);
    this.beam.intensity = live ? 780 : 220;
    this.tracer.material.opacity = Math.max(0, this.tracer.material.opacity - dt * 7);
    this.tracer.visible = this.tracer.material.opacity > 0;
    this.muzzle.intensity = Math.max(0, this.muzzle.intensity - dt * 1500);
    this.doorLight.intensity = 34 + Math.sin(this.time * 3) * 9;
    // No fim da vez, a luz vai para a guarita e o holofote para o chão na frente dela.
    const over = state.phase === 'over';
    const tower = this.ended >= 0 || over;
    this.spot.intensity = over ? 190 : tower ? 330 : 0;
    if (over) this.doorLight.intensity = 6;
    if (tower) {
      this.spot.position.set(3, over ? 7 : 8.2, -11);
      this.spot.target.position.set(0, over ? 5.6 : 5, -19.6);
      this.beam.target.position.set(0.3, 0, -15.6);
      this.beam.intensity = 420;
    }

    // As coleiras piscam cada vez mais rápido.
    const left = state.duration - state.t;
    const rate = state.phase === 'run' ? (left < 10 ? 4 + (10 - left) * 0.8 : 1.2) : 1;
    this.led.color.setRGB(Math.sin(this.time * rate * Math.PI * 2) > 0 ? 7 : 0.3, 0.05, 0.02);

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

