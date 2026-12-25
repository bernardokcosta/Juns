import * as THREE from 'three';
import { itemAt, itemZ, laneX, rateAt, SIM_DT, surgeAt, TRIAGEM, type AnyEvent, type TriagemEvent, type TriagemState } from '@juns/engine';
import type { PlaySession } from '../game/session';
import { Arena, ease, type Beat, type Shared } from './arena';
import { BELT_Y, buildHall, CRATE_Z, Lanes, MID, MOUTH_Z, PIT_Y, RAMP } from './furnace';
import { Items, type Placed } from './items';
import { HAUL, haulAt, type Person } from './person';
import type { Quality } from './quality';

const { BELT, GATE, MAX_ERRORS, SPACING } = TRIAGEM;
const KEY = 235;
const FLAME = new THREE.Color(1, 0.42, 0.09);
const HOT = new THREE.Color(1, 0.75, 0.32);
const SMOKE = new THREE.Color(0.035, 0.032, 0.03);

/** A corrente começa a recolher, e o alçapão bate atrás de quem caiu. */
const YANK = HAUL.yanks[0]!;
const GONE = 2.7;
/** Beirada da carcaça onde as mãos se agarram: distância do meio da esteira e altura. */
const RIM = { x: -0.635, y: BELT_Y + 0.115 } as const;
/** Inclinação da rampa. */
const SLOPE = Math.atan2(BELT_Y - RAMP.low, RAMP.to - RAMP.from);
/** Do fim da rampa ao fundo da caixa, em metros de esteira. */
const TOSS = 0.8;
/** Segundos que uma peça que caiu fica fora da esteira, mesmo que a rede ainda não tenha confirmado. */
const CONFIRM = 1.5;
/** Peças que ainda aparecem na caixa: as que o estado lembra. */
const REMEMBERED = 8;

interface Falling extends Placed {
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  lane: number;
  lit: boolean;
}

/** Número entre 0 e 1 que depende só da peça. */
const chance = (k: number, salt: number) => {
  const v = Math.sin(k * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

interface Doomed {
  index: number;
  t: number;
  from: THREE.Vector3;
  yaw: number;
}

/** O incinerador da Triagem: uma esteira por pessoa, vista por trás de quem joga. */
export class FurnaceArena extends Arena {
  private readonly items: Items;
  private lanes!: Lanes;
  private count = 0;
  private falling: Falling[] = [];
  private doomed: Doomed[] = [];
  /** Última peça que entrou na esteira de quem já foi, e as que caíram no poço aberto. */
  private readonly lastItem = new Map<number, number>();
  private readonly swallowed = new Set<string>();
  /** Peças que a tela já mostrou caindo, e até quando esperar o estado da partida confirmar. */
  private readonly dropped = new Map<string, number>();
  private readonly key = new THREE.SpotLight(0xf3e2c4, KEY, 40, 0.86, 0.6, 1.35);
  private readonly sky = new THREE.HemisphereLight(0x8d9aa0, 0x3a2418, 0.85);
  /** Clarão da fornalha mais importante do momento. */
  private readonly blaze = new THREE.PointLight(0xff6a20, 0, 9, 1.5);
  private readonly beacon = new THREE.PointLight(0xff1c0c, 0, 26, 1.2);
  private readonly look = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private snap = true;
  private you = -1;
  private surge = 0;
  /** Quanto as esteiras já andaram na tela. */
  private rolled = 0;
  private heat = 0;

  constructor(private readonly shared: Shared) {
    super(shared);
    this.items = new Items(64, this.kit);
    this.scene.environmentIntensity = 0.16;
    this.scene.background = new THREE.Color(0x070504);
    this.scene.fog = new THREE.FogExp2(0x120b07, 0.022);
    this.scene.add(buildHall(this.kit), this.items.group, this.key, this.key.target, this.sky, this.blaze, this.beacon);
    this.key.position.set(2.5, 12, 5.5);
    this.key.target.position.set(0, 0, -2);
    this.key.castShadow = true;
    this.key.shadow.bias = -0.0015;
    this.key.shadow.normalBias = 0.05;
    this.key.shadow.camera.near = 3;
    this.key.shadow.camera.far = 28;
    this.key.shadow.radius = 4;
    this.beacon.position.set(0, 5, -4);
    this.build(6);
  }

  private build(count: number): void {
    if (this.count === count) return;
    this.count = count;
    if (this.lanes) {
      this.scene.remove(this.lanes.root);
      this.lanes.dispose();
    }
    this.lanes = new Lanes(this.kit, this.shared.soft, Array.from({ length: count }, (_, i) => laneX(i, count)));
    this.scene.add(this.lanes.root);
  }

  /** Nada escrito no cenário. */
  repaint(): void {}

  override setQuality(quality: Quality): void {
    super.setQuality(quality);
    const { shadow } = this.key;
    shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024);
    shadow.map?.dispose();
    shadow.map = null;
  }

  snapCamera(): void {
    this.snap = true;
  }

  override reset(session: PlaySession): void {
    this.falling = [];
    this.doomed = [];
    this.lastItem.clear();
    this.swallowed.clear();
    this.dropped.clear();
    this.build(session.roster.length);
    super.reset(session);
    if (this.fresh) for (const v of this.people) v.person.prepare(['rest', 'fist'], ['flat', 'flat']);
  }

  private flames(x: number, count: number, power: number): void {
    for (let i = 0; i < count; i++) {
      this.sparks.emit(x + (Math.random() - 0.5) * 0.8, BELT_Y - 0.7 + Math.random() * 0.5, MID + (Math.random() - 0.5) * 0.9, [(Math.random() - 0.5) * 0.7, (1.2 + Math.random() * 2.4) * power, (Math.random() - 0.5) * 0.7], {
        life: 0.22 + Math.random() * 0.4,
        size: 0.14 + Math.random() * 0.26 * power,
        grow: -0.12,
        color: Math.random() < 0.35 ? HOT : FLAME,
        alpha: 0.24 * power,
        drag: 1.2,
      });
    }
  }

  private smoke(x: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.dust.emit(x + (Math.random() - 0.5) * 0.7, BELT_Y + 0.2, MID + (Math.random() - 0.5) * 0.7, [(Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 1.1, (Math.random() - 0.5) * 0.4], {
        life: 0.8 + Math.random() * 0.9,
        size: 0.35,
        grow: 1.1,
        color: SMOKE,
        alpha: 0.5,
        drag: 0.8,
      });
    }
  }

  handle(all: readonly AnyEvent[], session: PlaySession): void {
    const state = session.state as TriagemState;
    const you = session.roster.findIndex((c) => c.you);
    for (const e of all as readonly TriagemEvent[]) {
      if (e.type === 'phase' || e.type === 'win') continue;
      const x = laneX(e.player, this.count);
      const mine = e.player === you;
      if (e.type === 'pull') {
        this.lanes.drop(e.player, 0.16);
        if (mine) this.flames(x, 4, 0.7);
      } else if (e.type === 'burn') {
        this.lanes.drop(e.player);
        this.dropped.set(`${e.player}:${e.item}`, this.time + CONFIRM);
        this.sink(state, e.player, e.item, x);
        if (!e.ok) this.punish(e.player, mine);
      } else if (e.type === 'miss') this.punish(e.player, mine);
      else if (e.type === 'doom') this.doom(e.player, state);
    }
  }

  private punish(index: number, mine: boolean): void {
    this.people[index]?.person.playHit();
    if (!mine) return;
    this.shake = Math.max(this.shake, 0.55);
    this.flash = Math.max(this.flash, 0.25);
  }

  /** O chão some debaixo da peça: ela tomba para a frente, com a pressa da esteira. */
  private sink(state: TriagemState, lane: number, k: number, x: number): void {
    const item = itemAt(state.rng, k);
    const z = THREE.MathUtils.clamp(itemZ(state, k), GATE.from, GATE.to);
    const speed = state.phase === 'run' ? rateAt(state.t) * SPACING : 0.6;
    // Perto da borda, a peça tomba para o lado do vão.
    const off = (z - MID) / (GATE.to - GATE.from);
    this.falling.push({
      ...item,
      ...this.poseAt(x, z, k, item.burn),
      char: 0,
      lane,
      lit: false,
      velocity: new THREE.Vector3((chance(k, 5) - 0.5) * 0.5, -0.5, speed * 0.35 - off * 1.6),
      spin: new THREE.Vector3(1.5 + chance(k, 6) * 2.5 - off * 5, (chance(k, 7) - 0.5) * 2, (chance(k, 8) - 0.5) * 4.5),
    });
  }

  private doom(index: number, state: TriagemState): void {
    const v = this.people[index];
    if (!v || v.mode !== 'alive') return;
    v.mode = 'victim';
    this.doomed.push({ index, t: 0, from: v.person.root.position.clone(), yaw: v.person.root.rotation.y });
    v.person.hold('flat', 'flat');
    // Nada de novo entra na esteira; o que já saiu da parede segue até o fim.
    this.lastItem.set(index, Math.floor((itemZ(state, 0) - MOUTH_Z + 0.5) / SPACING));
  }

  /** Lugar e giro de uma peça pela posição na esteira: reta, rampa, voo curto e monte na caixa. */
  private poseAt(x: number, z: number, k: number, wide: boolean): { position: THREE.Vector3; rotation: THREE.Euler } {
    const position = new THREE.Vector3(x + (chance(k, 1) - 0.5) * 0.1, BELT_Y + 0.006, z);
    // Cada peça chega um pouco torta.
    const rotation = new THREE.Euler(0, (chance(k, 2) - 0.5) * 0.36, 0, 'YXZ');
    if (z <= RAMP.from) return { position, rotation };
    const down = Math.min(1, (z - RAMP.from) / (RAMP.to - RAMP.from));
    position.y += (RAMP.low - BELT_Y) * down;
    rotation.x = SLOPE * Math.min(1, down * 5);
    if (z <= RAMP.to) return { position, rotation };
    const f = Math.min(1, (z - RAMP.to) / TOSS);
    // Quanto mais peças chegam, mais fundo esta fica no monte.
    const buried = Math.max(0, z - RAMP.to - TOSS) * 0.021;
    const bed = 0.4 - buried;
    position.y += (bed - position.y) * f * f;
    position.z = THREE.MathUtils.lerp(RAMP.to, CRATE_Z + (chance(k, 3) - 0.5) * (wide ? 0.04 : 0.24), f);
    // O quadro mal cabe na caixa: cai reto.
    position.x += (chance(k, 4) - 0.5) * (wide ? 0.08 : 0.3) * f;
    rotation.x += (chance(k, 5) * 0.5 - 0.25 - SLOPE) * f + Math.sin(f * Math.PI) * 0.5;
    rotation.z = (chance(k, 6) - 0.5) * 0.6 * f;
    rotation.y += (chance(k, 7) - 0.5) * (wide ? 0.1 : 2.2) * f;
    return { position, rotation };
  }

  /**
   * A esteira nunca anda para trás: quando a rede corrige o relógio, ela só segue um pouco mais devagar
   * ou mais depressa até acertar.
   */
  private roll(target: number, speed: number, dt: number): number {
    const next = this.rolled + speed * dt;
    const off = target - next;
    this.rolled = this.snap || Math.abs(off) > SPACING ? target : Math.max(this.rolled, next + off * (1 - Math.exp(-dt * 10)));
    return this.rolled;
  }

  private updateItems(state: TriagemState, travel: number, dt: number): number[] {
    const out: Placed[] = [];
    const near: number[] = [];
    const ahead = travel - state.travel;
    state.players.forEach((p, i) => {
      const x = laneX(i, this.count);
      const last = this.lastItem.get(i) ?? Infinity;
      near[i] = -9;
      for (let k = Math.max(0, p.next - REMEMBERED); k <= last; k++) {
        const z = itemZ(state, k) + ahead;
        if (z < MOUTH_Z - 1.9) break;
        const out0 = z - MOUTH_Z;
        if (Math.abs(out0) < 0.62) near[i] = out0;
        const back = p.next - 1 - k;
        if (back >= 0 && (p.burnt >> back) & 1) continue;
        const name = `${i}:${k}`;
        if (this.swallowed.has(name) || (this.dropped.get(name) ?? 0) > this.time) continue;
        // Com o poço aberto para a pessoa, o que chega cai junto.
        if (!p.alive && z > GATE.from && z < GATE.to && this.lanes.openness(i) > 0.5) {
          this.swallowed.add(name);
          this.sink(state, i, k, x);
          continue;
        }
        const item = itemAt(state.rng, k);
        out.push({ ...item, ...this.poseAt(x, z, k, item.burn), char: 0 });
      }
    });
    this.falling = this.falling.filter((f) => {
      const { position: at, velocity: v } = f;
      const x = laneX(f.lane, this.count);
      v.y -= 13 * dt;
      at.addScaledVector(v, dt);
      f.rotation.x += f.spin.x * dt;
      f.rotation.y += f.spin.y * dt;
      f.rotation.z += f.spin.z * dt;
      // Bate nas paredes do poço em vez de atravessar.
      for (const [axis, mid, room] of [['x', x, 0.12], ['z', MID, 0.26]] as const) {
        if (Math.abs(at[axis] - mid) <= room) continue;
        at[axis] = mid + Math.sign(at[axis] - mid) * room;
        v[axis] *= -0.35;
        f.spin.multiplyScalar(0.8);
      }
      const deep = (BELT_Y - at.y) / (BELT_Y - PIT_Y);
      f.char = Math.min(1, Math.max(f.char, (deep - 0.4) * 1.8));
      if (!f.lit && deep > 0.5) {
        // A fornalha responde: o quadro vira labareda, a ferramenta só cospe faísca.
        f.lit = true;
        const mine = this.people[f.lane]?.person !== undefined && f.lane === this.you;
        this.lanes.feed(f.lane, f.burn ? 1 : 0.35);
        this.flames(x, (f.burn ? 16 : 5) * (mine ? 1 : 0.5), f.burn ? 1.1 : 0.7);
        if (f.burn) this.smoke(x, 2);
        else this.burst(new THREE.Vector3(x, BELT_Y - 0.5, MID), 26, HOT, 6);
      }
      out.push(f);
      return at.y > PIT_Y + 0.05;
    });
    this.items.draw(out);
    return near;
  }

  private beat(beat: Beat, before: number, now: number, at: number): boolean {
    if (before >= at || now < at) return false;
    this.onBeat(beat);
    return true;
  }

  private updateDoomed(dt: number): void {
    for (const d of this.doomed) {
      const v = this.people[d.index]!;
      const { person } = v;
      const before = d.t;
      d.t += dt;
      const { t } = d;
      const x = laneX(d.index, this.count);
      const loud = d.index === this.you ? 1 : 0.5;
      for (const at of HAUL.yanks) {
        if (!this.beat('yank', before, t, at)) continue;
        this.shake = Math.max(this.shake, (at === YANK ? 0.8 : 0.6) * loud);
        this.spray(person.neck(new THREE.Vector3()), at === YANK ? 14 : 8, [1.4, 1, 0], 0.9);
        this.puff(person.root.position.x, d.from.z, 5, 1.2);
      }
      if (this.beat('drop', before, t, HAUL.over)) this.shake = Math.max(this.shake, 0.6 * loud);
      if (this.beat('roast', before, t, HAUL.over + 0.42)) {
        this.shake = Math.max(this.shake, loud);
        this.flash = Math.max(this.flash, 0.45 * loud);
        this.flames(x, 80, 1.9);
        this.smoke(x, 14);
      }
      if (t > YANK && t < GONE) this.lanes.hold(d.index, ease((t - YANK) / 0.3));
      if (t < GONE) {
        const settled = ease(t / 0.3);
        const { root } = person;
        // Sai de onde estava, vira de frente para a boca e segue o roteiro.
        root.position.set(THREE.MathUtils.lerp(d.from.x, x + haulAt(t, HAUL.x), settled), 0, THREE.MathUtils.lerp(d.from.z, MID, settled));
        root.rotation.set(0, THREE.MathUtils.lerp(d.yaw, Math.PI / 2, settled), 0);
        person.update(dt, { speed: 0, action: 'haul', pull: t, holding: false, fear: 1, lunging: false, tired: false, stunned: false });
        this.cling(person, x, t);
        const burning = Math.max(0, (t - HAUL.over - 0.3) / (GONE - HAUL.over - 0.5));
        person.char(Math.min(1, burning * 1.3));
        if (t > HAUL.over + 0.2) {
          this.lanes.feed(d.index, 1.25);
          if (Math.random() < dt * 60) this.flames(x, 4, 1.5);
          if (Math.random() < dt * 14) this.smoke(x, 1);
        }
        root.updateMatrixWorld(true);
        this.lanes.chain(d.index, person.neck(new THREE.Vector3()));
      } else if (v.mode !== 'gone') {
        v.mode = 'gone';
        person.root.visible = v.shadow.visible = false;
        this.onBeat('slam');
        this.shake = Math.max(this.shake, 0.5 * loud);
        this.burst(new THREE.Vector3(x, BELT_Y, MID), 26, HOT, 5);
      }
      v.shadow.visible = t < HAUL.slip.L;
      v.shadow.position.set(person.root.position.x, 0.012, person.root.position.z);
    }
    this.doomed = this.doomed.filter((d) => d.t < GONE + 0.3);
  }

  /** Mãos na beirada da carcaça até escaparem, uma de cada vez; a esquerda ainda pega a borda de dentro ao passar. */
  private cling(person: Person, x: number, t: number): void {
    const ahead = new THREE.Vector3(1, 0, 0);
    for (const [side, z] of [['L', -0.3], ['R', 0.24]] as const) {
      const slip = HAUL.slip[side];
      const inward = new THREE.Vector3(0, 0, -Math.sign(z));
      const first = ease((t - 0.34) / 0.16) * (1 - ease((t - slip) / 0.12));
      // Os dedos arrastam um pouco a cada tranco.
      const drag = 0.05 * ease((t - 0.8) / 0.12) + 0.05 * ease((t - 1.14) / 0.1);
      if (first > 0) person.grasp(side, new THREE.Vector3(x + RIM.x + drag, RIM.y, MID + z), inward, ahead, first);
      else if (side === 'L') {
        const last = ease((t - 1.62) / 0.14) * (1 - ease((t - 2.04) / 0.1));
        if (last > 0) person.grasp(side, new THREE.Vector3(x - BELT.halfX - 0.05, RIM.y, MID - 0.34), new THREE.Vector3(1, 0, 0.3), new THREE.Vector3(-0.3, 0, -1), last);
      }
    }
  }

  private updatePeople(session: PlaySession, dt: number): void {
    const state = session.state as TriagemState;
    this.youRing.visible = false;
    state.players.forEach((p, i) => {
      const v = this.people[i];
      if (!v) return;
      if (v.mode === 'alive' && !p.alive && (v.missing += dt) > 0.6) v.mode = 'gone';
      const { root } = v.person;
      if (v.mode === 'gone') {
        root.visible = v.shadow.visible = false;
        this.lanes.chain(i, null);
        return;
      }
      if (v.mode === 'alive') {
        const { x, z } = this.placeOf(session, i);
        // Cada puxão da corrente arrasta em vez de teleportar.
        const slide = v.missing === 0 && root.position.lengthSq() > 0 && !this.snap ? 1 - Math.exp(-dt * 9) : 1;
        root.position.set(root.position.x + (x - root.position.x) * slide, 0, root.position.z + (z - root.position.z) * slide);
        const won = state.winner === i;
        const face = won && this.doomed.length === 0 ? Math.atan2(this.camera.position.x - x, this.camera.position.z - z) + 0.6 : p.face;
        root.rotation.set(0, root.rotation.y + Math.atan2(Math.sin(face - root.rotation.y), Math.cos(face - root.rotation.y)) * (1 - Math.exp(-dt * 6)), 0);
        v.shadow.visible = true;
        v.shadow.position.set(root.position.x, 0.012, root.position.z);
        v.person.update(dt, {
          speed: 0,
          action: won && this.doomed.length === 0 ? 'won' : 'lever',
          pull: this.lanes.pulled(i),
          holding: false,
          fear: Math.min(1, 0.25 + p.errors * 0.3 + this.surge * 0.3),
          lunging: false,
          tired: false,
          stunned: false,
        });
        const working = !won || this.doomed.length > 0;
        v.person.hold('rest', working ? 'fist' : 'rest');
        // A empunhadura é uma barra atravessada: palma para baixo, polegar para dentro.
        if (working) v.person.grasp('R', this.lanes.grip(i, new THREE.Vector3()), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0.25 - this.lanes.pulled(i) * 0.6, 0));
        if (session.roster[i]?.you && !this.menu && !won) {
          this.youRing.visible = true;
          this.youRing.position.set(root.position.x, 0.02, root.position.z);
          this.youRing.material.color.setHex(p.errors >= MAX_ERRORS - 1 ? 0xff3a20 : 0xe8e2d0);
        }
      }
      root.updateMatrixWorld(true);
      this.lanes.chain(i, v.person.neck(new THREE.Vector3()));
    });
  }

  private updateCamera(session: PlaySession, dt: number): void {
    const state = session.state as TriagemState;
    this.shake = Math.max(0, this.shake - dt * 1.9);
    const { eye, look } = this;
    const at = new THREE.Vector3();
    const to = new THREE.Vector3();
    const wide = laneX(this.count - 1, this.count);
    if (this.menu) {
      const a = Math.sin(this.time * 0.09);
      at.set(a * wide * 0.7 + 2.6, this.narrow ? 3.6 : 2.5, this.narrow ? 6.4 : 5);
      to.set(a * wide * 0.7 - (this.narrow ? 0 : 1.6), 1.1, -2);
      this.camera.fov = 44;
    } else {
      const you = session.roster.findIndex((c) => c.you);
      const focus = state.winner >= 0 ? state.winner : this.people[you] && this.people[you].mode !== 'gone' ? you : -1;
      this.camera.fov = this.narrow ? 52 : 40;
      if (state.winner >= 0 && !this.doomed.some((d) => d.t < GONE)) {
        const x = laneX(focus, this.count);
        at.set(x - 0.9, 2, this.narrow ? 6 : 4.9);
        to.set(x - (this.narrow ? 1.5 : 1.1), 1.1, 0);
      } else if (focus >= 0) {
        const x = laneX(focus, this.count);
        // A própria esteira manda no quadro; as vizinhas aparecem dos lados.
        const side = this.narrow ? 0.5 : 0.15;
        at.set(x - side, this.narrow ? 6.4 : 5.2, this.narrow ? 5.9 : 5.7);
        to.set(x - side, 0.5, this.narrow ? -1.5 : -1.35);
      } else {
        const far = this.narrow ? 2.1 : 1;
        at.set(0, 5.6 + wide * 0.62 * far, 6 + wide * 0.95 * far);
        to.set(0, 0.4, -1.2);
      }
    }
    this.camera.updateProjectionMatrix();
    const k = this.snap || this.menu ? 1 : 1 - Math.exp(-dt * 3.2);
    eye.lerp(at, k);
    look.lerp(to, k);
    this.snap = false;
    const rattle = (this.shake * this.shake * 0.26 + this.surge * 0.012) * this.calm;
    const jitter = () => (Math.random() - 0.5) * rattle;
    this.camera.position.set(eye.x + jitter(), eye.y + jitter(), eye.z + jitter());
    this.camera.lookAt(look);
  }

  update(session: PlaySession, dt: number): void {
    this.time += dt;
    const state = session.state as TriagemState;
    const running = state.phase === 'run';
    this.you = session.roster.findIndex((c) => c.you);
    const speed = running ? rateAt(state.t) * SPACING : 0;
    const travel = this.roll(state.travel + speed * SIM_DT * (session.alpha - 1), speed, dt);
    this.surge = running ? surgeAt(state.t) : 0;
    this.updatePeople(session, dt);
    this.updateDoomed(dt);
    const near = this.updateItems(state, travel, dt);
    this.lanes.update(dt, this.time, travel, state.players.map((p) => p.errors), near);

    // O clarão fica na sua fornalha, ou em quem está morrendo.
    const { you } = this;
    const hot = this.doomed.at(-1)?.index ?? (you >= 0 ? you : Math.floor(this.count / 2));
    const open = this.lanes.openness(hot);
    this.heat += (open - this.heat) * Math.min(1, dt * 16);
    this.blaze.position.set(laneX(hot, this.count), BELT_Y + 0.5, MID);
    this.blaze.intensity = 6 + (this.doomed.length > 0 ? 46 : 24) * this.heat + Math.sin(this.time * 23) * 1.5;
    const spin = 0.5 + 0.5 * Math.sin(this.time * 11);
    this.beacon.intensity = this.surge * 130 * spin;
    this.key.intensity = KEY * (1 - this.surge * 0.5);
    this.flash = Math.max(0, this.flash - dt * 3.2);

    this.updateEffects(dt);
    this.updateCamera(session, dt);
    const me = state.players[you];
    const scared = !this.menu && me?.alive && running ? (me.errors / MAX_ERRORS) * (0.55 + 0.45 * Math.abs(Math.sin(this.time * 5))) : 0;
    this.danger += (scared - this.danger) * Math.min(1, dt * 8);
  }
}
