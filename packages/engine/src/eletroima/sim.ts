import { hashSeed, rand, randInt, randRange } from '../rng';
import { IDLE_INPUT, SIM_DT, type InputMap, type MinigameState, type PlayerInput } from '../types';
import * as C from './constants';

export type MagnetPhase = 'intro' | 'scavenge' | 'aim' | 'pull' | 'dump';

export interface ImaPlayer {
  id: string;
  x: number;
  z: number;
  /** Velocidade de caminhada (já suavizada). */
  walkX: number;
  walkZ: number;
  /** Velocidade de empurrões, que some sozinha. */
  knockX: number;
  knockZ: number;
  face: number;
  alive: boolean;
  /** Peças grudadas no corpo, pelo tipo. */
  stuck: number[];
  /** Tipo da peça na mão, ou -1. */
  carry: number;
  /** Índice do poste que está segurando, ou -1. */
  post: number;
  grip: number;
  regrabIn: number;
  stun: number;
  shoveIn: number;
  /** 0 a 1: força do ímã sobre este jogador agora. */
  pull: number;
  prevAction: boolean;
  /** 0 enquanto vivo. */
  place: number;
}

export interface ImaScrap {
  id: number;
  kind: number;
  mode: 'fall' | 'floor' | 'fly' | 'lift';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  owner: number;
}

export interface ImaPost {
  x: number;
  z: number;
  up: boolean;
}

export interface ImaMagnet {
  phase: MagnetPhase;
  /** Segundos dentro da fase e duração dela. */
  t: number;
  duration: number;
  cycle: number;
  x: number;
  y: number;
  z: number;
  /** Índice do jogador na mira, ou -1. */
  target: number;
  locked: boolean;
  /** Jogadores e quantidade de peças presos no ímã. */
  caught: number[];
  lifted: number;
  released: boolean;
}

export interface EletroimaState extends MinigameState {
  rng: number;
  players: ImaPlayer[];
  scraps: ImaScrap[];
  posts: ImaPost[];
  magnet: ImaMagnet;
  nextScrapId: number;
  nextDropIn: number;
  /** Índice do vencedor, ou -1. */
  winner: number;
  overFor: number;
}

export type EletroimaEvent =
  | { type: 'phase'; phase: MagnetPhase }
  | { type: 'target'; player: number }
  | { type: 'lock' }
  | { type: 'pickup'; player: number }
  | { type: 'throw'; player: number }
  | { type: 'stick'; player: number; by: number; x: number; y: number; z: number }
  | { type: 'land'; x: number; z: number }
  | { type: 'shove'; player: number; target: number; passed: boolean }
  | { type: 'whiff'; player: number }
  | { type: 'grab'; player: number }
  | { type: 'slip'; player: number }
  | { type: 'strip'; player: number; count: number }
  | { type: 'caught'; player: number }
  | { type: 'release'; players: number[] }
  | { type: 'postDown'; post: number }
  | { type: 'win'; player: number };

export function metalOf(player: ImaPlayer): number {
  return player.stuck.length + (player.carry >= 0 ? 1 : 0);
}

export function aliveCount(state: EletroimaState): number {
  return state.players.reduce((n, p) => n + (p.alive ? 1 : 0), 0);
}

export function postHolder(state: EletroimaState, post: number): number {
  return state.players.findIndex((p) => p.alive && p.post === post);
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Ângulo 0 aponta para +Z, como o corpo dos bonecos. */
export function headingTo(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/** Velocidade com que o ímã arrasta alguém solto a esta distância. */
export function pullSpeed(metal: number, distance: number, cycle: number): number {
  const radius = C.pullRadius(cycle);
  if (distance >= radius) return 0;
  const reach = distance / radius;
  return C.pullStrength(cycle) * (0.5 + metal * C.METAL_PULL) * (1 - 0.55 * reach * reach);
}

export function createEletroima(playerIds: readonly string[], seed: string | number): EletroimaState {
  const count = playerIds.length;
  const state: EletroimaState = {
    tick: 0,
    done: false,
    rng: hashSeed(seed),
    players: [],
    scraps: [],
    posts: [],
    magnet: {
      phase: 'intro',
      t: 0,
      duration: C.INTRO_SECONDS,
      cycle: 0,
      x: 0,
      y: C.MAGNET_REST_Y,
      z: 0,
      target: -1,
      locked: false,
      caught: [],
      lifted: 0,
      released: false,
    },
    nextScrapId: 1,
    nextDropIn: 0,
    winner: -1,
    overFor: 0,
  };

  const spin = randRange(state, 0, Math.PI * 2);
  playerIds.forEach((id, i) => {
    const a = spin + (i / count) * Math.PI * 2;
    state.players.push({
      id,
      x: Math.sin(a) * 6.4,
      z: Math.cos(a) * 6.4,
      walkX: 0,
      walkZ: 0,
      knockX: 0,
      knockZ: 0,
      face: wrapAngle(a + Math.PI),
      alive: true,
      stuck: [],
      carry: -1,
      post: -1,
      grip: 1,
      regrabIn: 0,
      stun: 0,
      shoveIn: 0,
      pull: 0,
      prevAction: false,
      place: 0,
    });
  });

  // Sempre um poste a menos do que jogadores vivos.
  const posts = count - 1;
  const postSpin = spin + Math.PI / count;
  for (let i = 0; i < posts; i++) {
    const a = postSpin + (i / posts) * Math.PI * 2;
    const r = posts === 1 ? 0 : 4.3;
    state.posts.push({ x: Math.sin(a) * r, z: Math.cos(a) * r, up: true });
  }

  for (let i = 0; i < count + 1; i++) spawnScrap(state, true);
  return state;
}

function spawnScrap(state: EletroimaState, onFloor: boolean): void {
  let x = 0;
  let z = 0;
  // Longe dos postes, para o botão de ação não ficar ambíguo.
  for (let attempt = 0; attempt < 8; attempt++) {
    const a = randRange(state, 0, Math.PI * 2);
    const r = Math.sqrt(rand(state)) * (C.ARENA_RADIUS - 1.2);
    x = Math.sin(a) * r;
    z = Math.cos(a) * r;
    if (state.posts.every((p) => Math.hypot(p.x - x, p.z - z) > 1.1)) break;
  }
  state.scraps.push({
    id: state.nextScrapId++,
    kind: randInt(state, 0, C.SCRAP_KINDS - 1),
    mode: onFloor ? 'floor' : 'fall',
    x,
    y: onFloor ? 0 : 12,
    z,
    vx: 0,
    vy: 0,
    vz: 0,
    owner: -1,
  });
}

function setPhase(
  state: EletroimaState,
  phase: MagnetPhase,
  duration: number,
  events: EletroimaEvent[],
): void {
  state.magnet.phase = phase;
  state.magnet.t = 0;
  state.magnet.duration = duration;
  events.push({ type: 'phase', phase });
}

function approach(value: number, target: number, maxDelta: number): number {
  return value + Math.max(-maxDelta, Math.min(maxDelta, target - value));
}

function moveMagnet(magnet: ImaMagnet, x: number, z: number, speed: number): void {
  const dx = x - magnet.x;
  const dz = z - magnet.z;
  const d = Math.hypot(dx, dz);
  const step = Math.min(d, speed * SIM_DT);
  if (d > 1e-6) {
    magnet.x += (dx / d) * step;
    magnet.z += (dz / d) * step;
  }
}

/** Quem tem mais metal. Em empate, fica o alvo atual; senão, o mais perto do ímã. */
function chooseTarget(state: EletroimaState): number {
  const { magnet, players } = state;
  let best = -1;
  let bestMetal = -1;
  let bestDistance = Infinity;
  players.forEach((p, i) => {
    if (!p.alive) return;
    const metal = metalOf(p);
    const distance = i === magnet.target ? -1 : Math.hypot(p.x - magnet.x, p.z - magnet.z);
    if (metal > bestMetal || (metal === bestMetal && distance < bestDistance)) {
      best = i;
      bestMetal = metal;
      bestDistance = distance;
    }
  });
  return best;
}

function dropCarried(state: EletroimaState, player: ImaPlayer, mode: 'floor' | 'lift'): void {
  if (player.carry < 0) return;
  state.scraps.push({
    id: state.nextScrapId++,
    kind: player.carry,
    mode,
    x: player.x + Math.sin(player.face) * 0.5,
    y: mode === 'lift' ? 1.1 : 0,
    z: player.z + Math.cos(player.face) * 0.5,
    vx: 0,
    vy: 0,
    vz: 0,
    owner: -1,
  });
  player.carry = -1;
}

function stepMagnet(state: EletroimaState, events: EletroimaEvent[]): void {
  const { magnet } = state;
  magnet.t += SIM_DT;
  const ended = magnet.t >= magnet.duration;

  switch (magnet.phase) {
    case 'intro':
      if (ended) setPhase(state, 'scavenge', C.scavengeSeconds(0), events);
      break;

    case 'scavenge': {
      const a = state.tick * 0.006;
      // Espera fora da plataforma: não tapa ninguém, e a entrada dele avisa do perigo.
      moveMagnet(magnet, C.MAGNET_PARK.x + Math.sin(a * 1.3) * 0.5, C.MAGNET_PARK.z + Math.cos(a) * 0.4, 9);
      magnet.y = approach(magnet.y, C.MAGNET_PARK.y, 3 * SIM_DT);
      if (ended && state.winner < 0) {
        magnet.target = -1;
        magnet.locked = false;
        setPhase(state, 'aim', C.AIM_SECONDS, events);
      }
      break;
    }

    case 'aim': {
      const locking = magnet.t >= magnet.duration - C.AIM_LOCK_SECONDS;
      if (!locking) {
        const next = chooseTarget(state);
        if (next !== magnet.target) {
          magnet.target = next;
          events.push({ type: 'target', player: next });
        }
        const target = state.players[magnet.target];
        if (target) moveMagnet(magnet, target.x, target.z, 15);
      } else if (!magnet.locked) {
        magnet.locked = true;
        events.push({ type: 'lock' });
      }
      magnet.y = approach(magnet.y, locking ? C.MAGNET_PULL_Y : C.MAGNET_AIM_Y, (locking ? 7 : 4) * SIM_DT);
      if (ended) {
        magnet.caught = [];
        magnet.lifted = 0;
        magnet.released = false;
        const radius = C.pullRadius(magnet.cycle);
        for (const p of state.players) {
          if (p.alive && Math.hypot(p.x - magnet.x, p.z - magnet.z) < radius) {
            dropCarried(state, p, 'lift');
          }
        }
        setPhase(state, 'pull', C.PULL_SECONDS, events);
      }
      break;
    }

    case 'pull': {
      magnet.y = approach(magnet.y, C.MAGNET_PULL_Y, 7 * SIM_DT);
      if (ended || (state.winner >= 0 && magnet.t > 0.5 && state.overFor > 0.7)) {
        const radius = C.pullRadius(magnet.cycle);
        state.players.forEach((p, i) => {
          if (!p.alive || p.stuck.length === 0) return;
          if (Math.hypot(p.x - magnet.x, p.z - magnet.z) >= radius) return;
          // Prêmio de quem aguentou: o ímã leva o metal embora.
          events.push({ type: 'strip', player: i, count: p.stuck.length });
          magnet.lifted += p.stuck.length;
          p.stuck = [];
        });
        const loaded = magnet.caught.length > 0 || magnet.lifted > 0;
        setPhase(state, 'dump', loaded ? C.DUMP_SECONDS : C.EMPTY_DUMP_SECONDS, events);
        retractPosts(state, events);
      }
      break;
    }

    case 'dump': {
      const loaded = magnet.duration === C.DUMP_SECONDS;
      if (loaded) {
        const dx = C.CRUSHER.x - magnet.x;
        const dz = C.CRUSHER.z - magnet.z;
        if (!magnet.released) {
          const left = Math.max(SIM_DT, C.DUMP_RELEASE_AT - 0.15 - magnet.t);
          moveMagnet(magnet, C.CRUSHER.x, C.CRUSHER.z, Math.max(9, Math.hypot(dx, dz) / left));
          magnet.y = approach(magnet.y, C.MAGNET_REST_Y, 7 * SIM_DT);
          if (magnet.t >= C.DUMP_RELEASE_AT) {
            magnet.released = true;
            events.push({ type: 'release', players: [...magnet.caught] });
          }
        }
      } else {
        magnet.y = approach(magnet.y, C.MAGNET_REST_Y, 5 * SIM_DT);
      }
      if (ended) {
        magnet.cycle++;
        magnet.caught = [];
        magnet.lifted = 0;
        magnet.released = false;
        magnet.target = -1;
        setPhase(state, 'scavenge', C.scavengeSeconds(magnet.cycle), events);
        retractPosts(state, events);
      }
      break;
    }
  }
}

function retractPosts(state: EletroimaState, events: EletroimaEvent[]): void {
  const extra = Math.max(0, state.magnet.cycle - C.SUDDEN_DEATH_CYCLE + 1);
  const wanted = Math.max(0, aliveCount(state) - 1 - extra);
  const up = state.posts.map((p, i) => (p.up ? i : -1)).filter((i) => i >= 0);
  while (up.length > wanted) {
    const free = up.filter((i) => postHolder(state, i) < 0);
    const pool = free.length > 0 ? free : up;
    const index = pool[randInt(state, 0, pool.length - 1)]!;
    state.posts[index]!.up = false;
    const holder = postHolder(state, index);
    if (holder >= 0) state.players[holder]!.post = -1;
    up.splice(up.indexOf(index), 1);
    events.push({ type: 'postDown', post: index });
  }
}

function throwScrap(state: EletroimaState, index: number, input: PlayerInput): void {
  const p = state.players[index]!;
  let angle = input.aim ?? p.face;
  // Ajuda de mira: puxa para o rival mais alinhado, já contando o movimento dele.
  let bestOff = C.THROW_ASSIST_RAD;
  let assisted = angle;
  state.players.forEach((q, i) => {
    if (i === index || !q.alive) return;
    const distance = Math.hypot(q.x - p.x, q.z - p.z);
    if (distance > C.THROW_ASSIST_RANGE) return;
    const lead = (distance / C.THROW_SPEED) * 0.8;
    const to = headingTo(q.x + q.walkX * lead - p.x, q.z + q.walkZ * lead - p.z);
    const off = Math.abs(wrapAngle(to - angle));
    if (off < bestOff) {
      bestOff = off;
      assisted = to;
    }
  });
  angle = assisted;
  p.face = angle;
  state.scraps.push({
    id: state.nextScrapId++,
    kind: p.carry,
    mode: 'fly',
    x: p.x + Math.sin(angle) * 0.5,
    y: 1.15,
    z: p.z + Math.cos(angle) * 0.5,
    vx: Math.sin(angle) * C.THROW_SPEED,
    vy: 2.4,
    vz: Math.cos(angle) * C.THROW_SPEED,
    owner: index,
  });
  p.carry = -1;
}

function shove(state: EletroimaState, index: number, events: EletroimaEvent[]): boolean {
  const p = state.players[index]!;
  let best = -1;
  let bestDistance = C.SHOVE_RANGE;
  state.players.forEach((q, i) => {
    if (i === index || !q.alive) return;
    const distance = Math.hypot(q.x - p.x, q.z - p.z);
    const off = Math.abs(wrapAngle(headingTo(q.x - p.x, q.z - p.z) - p.face));
    if (distance < bestDistance && (off < 1.05 || distance < 0.95)) {
      best = i;
      bestDistance = distance;
    }
  });
  if (best < 0) return false;

  const q = state.players[best]!;
  const angle = headingTo(q.x - p.x, q.z - p.z);
  p.face = angle;
  p.shoveIn = C.SHOVE_COOLDOWN;
  q.knockX = Math.sin(angle) * C.SHOVE_KNOCKBACK;
  q.knockZ = Math.cos(angle) * C.SHOVE_KNOCKBACK;
  q.stun = 0.32;
  if (q.post >= 0) {
    q.post = -1;
    q.regrabIn = 0.75;
    events.push({ type: 'slip', player: best });
  }
  dropCarried(state, q, 'floor');
  let passed = false;
  if (p.stuck.length > 0 && q.stuck.length < C.MAX_STUCK) {
    q.stuck.push(p.stuck.pop()!);
    passed = true;
  }
  events.push({ type: 'shove', player: index, target: best, passed });
  return true;
}

function act(
  state: EletroimaState,
  index: number,
  input: PlayerInput,
  events: EletroimaEvent[],
): void {
  const p = state.players[index]!;
  if (p.carry >= 0) {
    throwScrap(state, index, input);
    events.push({ type: 'throw', player: index });
    return;
  }
  if (input.aim !== null) p.face = input.aim;
  if (p.shoveIn <= 0 && shove(state, index, events)) return;

  let best = -1;
  let bestDistance = C.PICKUP_RANGE;
  state.scraps.forEach((s, i) => {
    if (s.mode !== 'floor') return;
    const distance = Math.hypot(s.x - p.x, s.z - p.z);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  if (best >= 0) {
    p.carry = state.scraps[best]!.kind;
    state.scraps.splice(best, 1);
    events.push({ type: 'pickup', player: index });
  } else if (p.shoveIn <= 0) {
    p.shoveIn = C.SHOVE_COOLDOWN * 0.6;
    events.push({ type: 'whiff', player: index });
  }
}

function stepPlayer(
  state: EletroimaState,
  index: number,
  input: PlayerInput,
  events: EletroimaEvent[],
): void {
  const p = state.players[index]!;
  const { magnet } = state;
  p.stun = Math.max(0, p.stun - SIM_DT);
  p.shoveIn = Math.max(0, p.shoveIn - SIM_DT);
  p.regrabIn = Math.max(0, p.regrabIn - SIM_DT);

  const pressed = input.action && !p.prevAction;
  p.prevAction = input.action;
  // Quem venceu só comemora.
  const frozen = magnet.phase === 'intro' || state.winner >= 0;
  const canAct = !frozen && p.stun <= 0;

  const dx = magnet.x - p.x;
  const dz = magnet.z - p.z;
  const distance = Math.hypot(dx, dz);
  const metal = metalOf(p);
  const pulling = magnet.phase === 'pull' && state.winner < 0;
  const drag = pulling ? pullSpeed(metal, distance, magnet.cycle) : 0;
  p.pull = Math.min(1, drag / 6);

  if (canAct && input.hold && p.post < 0 && p.regrabIn <= 0 && p.grip > 0.12) {
    let best = -1;
    let bestDistance = C.GRAB_RANGE;
    state.posts.forEach((post, i) => {
      if (!post.up || postHolder(state, i) >= 0) return;
      const d = Math.hypot(post.x - p.x, post.z - p.z);
      if (d < bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    if (best >= 0) {
      dropCarried(state, p, 'floor');
      p.post = best;
      p.knockX = 0;
      p.knockZ = 0;
      events.push({ type: 'grab', player: index });
    }
  }

  if (p.post >= 0) {
    const post = state.posts[p.post]!;
    p.grip -= (drag > 0 ? C.gripDrain(metal, magnet.cycle) : 0.13) * SIM_DT;
    if (!input.hold || !post.up || p.grip <= 0) {
      if (p.grip <= 0) {
        p.grip = 0;
        p.regrabIn = 1.2;
        events.push({ type: 'slip', player: index });
      }
      p.post = -1;
    } else {
      // Gira em volta do poste até ficar do lado do ímã, como uma bandeira.
      let angle = headingTo(p.x - post.x, p.z - post.z);
      if (drag > 0) {
        const to = headingTo(magnet.x - post.x, magnet.z - post.z);
        angle += wrapAngle(to - angle) * Math.min(1, 7 * SIM_DT);
      }
      const k = Math.min(1, 14 * SIM_DT);
      p.x += (post.x + Math.sin(angle) * C.HOLD_DISTANCE - p.x) * k;
      p.z += (post.z + Math.cos(angle) * C.HOLD_DISTANCE - p.z) * k;
      p.face = wrapAngle(angle + Math.PI);
      p.walkX = 0;
      p.walkZ = 0;
      return;
    }
  } else {
    p.grip = Math.min(1, p.grip + 0.28 * SIM_DT);
  }

  let mx = canAct ? input.moveX : 0;
  let mz = canAct ? input.moveZ : 0;
  const length = Math.hypot(mx, mz);
  if (length > 1) {
    mx /= length;
    mz /= length;
  }
  const speed = C.WALK_SPEED * (1 - C.METAL_SLOWDOWN * metal);
  const blend = Math.min(1, 13 * SIM_DT);
  p.walkX += (mx * speed - p.walkX) * blend;
  p.walkZ += (mz * speed - p.walkZ) * blend;
  if (length > 0.1 && canAct) {
    const turn = wrapAngle(headingTo(mx, mz) - p.face);
    p.face = wrapAngle(p.face + turn * Math.min(1, 16 * SIM_DT));
  }

  if (pressed && canAct) act(state, index, input, events);

  const decay = Math.exp(-5.5 * SIM_DT);
  p.knockX *= decay;
  p.knockZ *= decay;
  let vx = p.walkX + p.knockX;
  let vz = p.walkZ + p.knockZ;
  if (drag > 0 && distance > 1e-6) {
    vx += (dx / distance) * drag;
    vz += (dz / distance) * drag;
  }
  p.x += vx * SIM_DT;
  p.z += vz * SIM_DT;
}

function collide(state: EletroimaState): void {
  const { players, posts } = state;
  for (let i = 0; i < players.length; i++) {
    const a = players[i]!;
    if (!a.alive) continue;
    for (let j = i + 1; j < players.length; j++) {
      const b = players[j]!;
      if (!b.alive) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const overlap = C.PLAYER_RADIUS * 2 - d;
      if (overlap <= 0) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const nz = d > 1e-6 ? dz / d : 0;
      // Quem está no poste não sai do lugar com esbarrão, só com empurrão.
      const shareA = a.post >= 0 ? 0 : b.post >= 0 ? 1 : 0.5;
      const shareB = b.post >= 0 ? 0 : 1 - shareA;
      a.x -= nx * overlap * shareA;
      a.z -= nz * overlap * shareA;
      b.x += nx * overlap * shareB;
      b.z += nz * overlap * shareB;
    }
  }
  for (const p of players) {
    if (!p.alive || p.post >= 0) continue;
    for (const post of posts) {
      if (!post.up) continue;
      const dx = p.x - post.x;
      const dz = p.z - post.z;
      const d = Math.hypot(dx, dz);
      const min = C.POST_RADIUS + C.PLAYER_RADIUS * 0.8;
      if (d >= min) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const nz = d > 1e-6 ? dz / d : 0;
      p.x = post.x + nx * min;
      p.z = post.z + nz * min;
    }
    const r = Math.hypot(p.x, p.z);
    const max = C.ARENA_RADIUS - C.PLAYER_RADIUS;
    if (r > max) {
      p.x *= max / r;
      p.z *= max / r;
    }
  }
}

function stepScraps(state: EletroimaState, events: EletroimaEvent[]): void {
  const { magnet, players } = state;
  const pulling = magnet.phase === 'pull';
  const radius = C.pullRadius(magnet.cycle);

  state.scraps = state.scraps.filter((s) => {
    if (pulling && s.mode !== 'lift' && s.mode !== 'fall') {
      if (Math.hypot(s.x - magnet.x, s.z - magnet.z) < radius) s.mode = 'lift';
    }

    if (s.mode === 'lift') {
      if (!pulling) {
        s.mode = 'fall';
        s.vx = 0;
        s.vy = 0;
        s.vz = 0;
        return true;
      }
      const dx = magnet.x - s.x;
      const dy = magnet.y - 0.35 - s.y;
      const dz = magnet.z - s.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.6) {
        magnet.lifted++;
        return false;
      }
      const accel = 30 * SIM_DT;
      s.vx = (s.vx + (dx / d) * accel) * 0.97;
      s.vy = (s.vy + (dy / d) * accel) * 0.97;
      s.vz = (s.vz + (dz / d) * accel) * 0.97;
      s.x += s.vx * SIM_DT;
      s.y = Math.max(0, s.y + s.vy * SIM_DT);
      s.z += s.vz * SIM_DT;
      return true;
    }

    if (s.mode === 'floor') return true;

    s.vy -= (s.mode === 'fall' ? 16 : 9) * SIM_DT;
    s.x += s.vx * SIM_DT;
    s.y += s.vy * SIM_DT;
    s.z += s.vz * SIM_DT;
    const r = Math.hypot(s.x, s.z);
    if (r > C.ARENA_RADIUS - 0.3) {
      const nx = s.x / r;
      const nz = s.z / r;
      const out = s.vx * nx + s.vz * nz;
      if (out > 0) {
        s.vx = (s.vx - 2 * out * nx) * 0.35;
        s.vz = (s.vz - 2 * out * nz) * 0.35;
      }
      s.x = nx * (C.ARENA_RADIUS - 0.3);
      s.z = nz * (C.ARENA_RADIUS - 0.3);
    }

    const fast = s.mode === 'fall' || Math.hypot(s.vx, s.vz) > 4;
    if (fast && s.y < 1.8 && state.winner < 0) {
      const hit = players.findIndex(
        (p, i) =>
          p.alive &&
          i !== s.owner &&
          p.stuck.length < C.MAX_STUCK &&
          Math.hypot(p.x - s.x, p.z - s.z) < C.PLAYER_RADIUS + (s.mode === 'fly' ? 0.27 : 0),
      );
      if (hit >= 0) {
        const p = players[hit]!;
        p.stuck.push(s.kind);
        if (p.post < 0) {
          p.knockX += s.vx * 0.32;
          p.knockZ += s.vz * 0.32;
        }
        events.push({ type: 'stick', player: hit, by: s.owner, x: s.x, y: s.y, z: s.z });
        return false;
      }
    }

    if (s.y <= 0) {
      events.push({ type: 'land', x: s.x, z: s.z });
      s.y = 0;
      s.vx = 0;
      s.vy = 0;
      s.vz = 0;
      s.mode = 'floor';
      s.owner = -1;
    }
    return true;
  });

  if (magnet.phase === 'scavenge' && state.winner < 0) {
    state.nextDropIn -= SIM_DT;
    const wanted = Math.ceil(aliveCount(state) * C.SCRAP_PER_PLAYER) + 1;
    if (state.nextDropIn <= 0 && state.scraps.length < wanted) {
      spawnScrap(state, false);
      state.nextDropIn = randRange(state, 0.3, 0.8);
    }
  }
}

function eliminate(state: EletroimaState, index: number, events: EletroimaEvent[]): void {
  const p = state.players[index]!;
  p.place = aliveCount(state);
  p.alive = false;
  p.post = -1;
  p.pull = 1;
  state.magnet.caught.push(index);
  events.push({ type: 'caught', player: index });
  if (aliveCount(state) === 1) {
    state.winner = state.players.findIndex((q) => q.alive);
    const winner = state.players[state.winner]!;
    winner.place = 1;
    winner.pull = 0;
    events.push({ type: 'win', player: state.winner });
  }
}

function catchPlayers(state: EletroimaState, events: EletroimaEvent[]): void {
  const { magnet } = state;
  if (magnet.phase !== 'pull') return;
  // No mesmo instante, quem tem mais metal sobe primeiro. Assim nunca há empate.
  const near = state.players
    .map((p, i) => ({ p, i }))
    .filter(
      ({ p }) =>
        p.alive && p.post < 0 && Math.hypot(p.x - magnet.x, p.z - magnet.z) < C.CATCH_RADIUS,
    )
    .sort((a, b) => metalOf(b.p) - metalOf(a.p) || a.i - b.i);
  for (const { i } of near) {
    if (state.winner >= 0) return;
    eliminate(state, i, events);
  }
}

export function stepEletroima(state: EletroimaState, inputs: InputMap): EletroimaEvent[] {
  const events: EletroimaEvent[] = [];
  if (state.done) return events;
  state.tick++;
  stepMagnet(state, events);
  state.players.forEach((p, i) => {
    if (p.alive) stepPlayer(state, i, inputs[p.id] ?? IDLE_INPUT, events);
  });
  collide(state);
  stepScraps(state, events);
  catchPlayers(state, events);
  if (state.winner >= 0) {
    state.overFor += SIM_DT;
    if (state.overFor >= C.OUTRO_SECONDS) state.done = true;
  }
  return events;
}

export function eletroimaPlacements(state: EletroimaState): string[] {
  return [...state.players].sort((a, b) => a.place - b.place).map((p) => p.id);
}
