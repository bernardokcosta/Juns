import { hashSeed, randInt } from '../rng';
import { crosses, headingTo, pushOut, wrapAngle } from '../space';
import { IDLE_INPUT, SIM_DT, type InputMap, type MinigameState, type PlayerInput } from '../types';
import * as C from './constants';

/**
 * Um tem o fuzil, os outros precisam chegar até ele. Cada pessoa é atiradora uma vez.
 * `ready` mostra os papéis, `run` é a travessia, `end` é o desfecho da vez.
 */
export const LINHA_PHASES = ['ready', 'run', 'end', 'over'] as const;
export type LinhaPhase = (typeof LINHA_PHASES)[number];

export interface LinhaPlayer {
  id: string;
  x: number;
  z: number;
  walkX: number;
  walkZ: number;
  /** Velocidade que sobrou de um empurrão, e o tempo sem controle. */
  knockX: number;
  knockZ: number;
  stun: number;
  face: number;
  alive: boolean;
  /** Já levou um tiro nesta vez: está lento, e o próximo mata. */
  hurt: boolean;
  /** 0 em pé, 1 abaixado. */
  low: number;
  /** Tempo de mergulho e de chão que ainda falta. */
  dive: number;
  down: number;
  coolIn: number;
  prevAction: boolean;
  /** Espera até poder empurrar de novo. */
  pushIn: number;
  prevPush: boolean;
  /** Pontos deste minijogo, somados por todas as vezes. */
  points: number;
  /** O mais longe que chegou nesta vez, e a soma das vezes anteriores. Desempata. */
  reach: number;
  progress: number;
}

export interface LinhaState extends MinigameState {
  rng: number;
  players: LinhaPlayer[];
  /** Ordem em que cada um será o atirador. */
  order: number[];
  turn: number;
  phase: LinhaPhase;
  t: number;
  duration: number;
  yaw: number;
  pitch: number;
  /** Segundos até poder atirar de novo. */
  reload: number;
  /** Quem chegou à torre nesta vez, ou -1. */
  arrived: number;
  winner: number;
}

export type LinhaEvent =
  | { type: 'phase'; phase: LinhaPhase }
  | { type: 'dive'; player: number }
  /** O tiro parou em (x, y, z). */
  | { type: 'shot'; player: number; x: number; y: number; z: number }
  /** O primeiro tiro fere, o segundo mata. */
  | { type: 'wound'; player: number }
  | { type: 'hit'; player: number }
  /** O gesto de empurrar, tenha pegado alguém ou não. */
  | { type: 'push'; player: number }
  | { type: 'shove'; player: number; target: number }
  /** O tempo acabou e a coleira explodiu. */
  | { type: 'boom'; player: number }
  | { type: 'arrive'; player: number }
  | { type: 'cleared'; player: number }
  | { type: 'win'; player: number };

export function shooterOf(state: LinhaState): number {
  return state.order[state.turn] ?? state.order[0]!;
}

export function bodyHeight(p: LinhaPlayer): number {
  if (p.dive > 0 || p.down > 0) return C.FLAT;
  return C.TALL + (C.LOW - C.TALL) * p.low;
}

export interface Hit {
  x: number;
  y: number;
  z: number;
  /** Índice da pessoa atingida, ou -1. */
  player: number;
}

/** Balanço da respiração: a mira nunca fica parada de todo. */
export function rifleAim(state: LinhaState): { yaw: number; pitch: number } {
  const t = state.tick * SIM_DT;
  return {
    yaw: state.yaw + Math.sin(t * 1.3) * C.SWAY,
    pitch: state.pitch + Math.sin(t * 2.1 + 1) * C.SWAY * 0.7,
  };
}

/** Distância até a primeira cobertura no caminho, ou `reach` se não houver nenhuma antes. */
const FAR = 140;
function untilCover(dx: number, dy: number, dz: number, reach: number): number {
  let end = reach;
  for (const b of C.COVERS) {
    let from = 0;
    let to = end;
    for (const [o, d, low, high] of [
      [C.EYE.x, dx, b.x - b.halfX, b.x + b.halfX],
      [C.EYE.y, dy, 0, b.height],
      [C.EYE.z, dz, b.z - b.halfZ, b.z + b.halfZ],
    ] as const) {
      if (Math.abs(d) < 1e-9) {
        if (o < low || o > high) to = -1;
        continue;
      }
      const t1 = (low - o) / d;
      const t2 = (high - o) / d;
      from = Math.max(from, Math.min(t1, t2));
      to = Math.min(to, Math.max(t1, t2));
    }
    if (from < to) end = from;
  }
  return end;
}

/** Segue uma linha reta a partir do olho do atirador até bater em algo. */
export function trace(state: LinhaState, yaw: number, pitch: number, ignorePeople = false): Hit {
  const dx = Math.sin(yaw) * Math.cos(pitch);
  const dy = Math.sin(pitch);
  const dz = Math.cos(yaw) * Math.cos(pitch);
  let end = untilCover(dx, dy, dz, dy < -1e-6 ? Math.min(FAR, -C.EYE.y / dy) : FAR);
  let player = -1;
  if (!ignorePeople) {
    const shooter = shooterOf(state);
    const flat = Math.hypot(dx, dz);
    state.players.forEach((p, i) => {
      if (i === shooter || !p.alive) return;
      const ox = p.x - C.EYE.x;
      const oz = p.z - C.EYE.z;
      const along = (ox * dx + oz * dz) / flat;
      const miss = Math.abs(ox * dz - oz * dx) / flat;
      if (along <= 0 || miss >= C.RADIUS) return;
      const half = Math.sqrt(C.RADIUS * C.RADIUS - miss * miss);
      const near = (along - half) / flat;
      const far = (along + half) / flat;
      // Entra pela lateral, ou passa por cima da borda e desce dentro do corpo.
      const top = bodyHeight(p);
      if (C.EYE.y + dy * far > top) return;
      const y = C.EYE.y + dy * near;
      const at = y <= top ? near : (top - C.EYE.y) / dy;
      if (at >= end) return;
      end = at;
      player = i;
    });
  }
  return { x: C.EYE.x + dx * end, y: Math.max(0, C.EYE.y + dy * end), z: C.EYE.z + dz * end, player };
}

/** Mira que aponta para um ponto do pátio. */
export function aimAtPoint(x: number, y: number, z: number): { yaw: number; pitch: number } {
  const dx = x - C.EYE.x;
  const dz = z - C.EYE.z;
  return { yaw: Math.atan2(dx, dz), pitch: Math.atan2(y - C.EYE.y, Math.hypot(dx, dz)) };
}

/** O atirador consegue acertar alguém desta altura neste ponto? */
export function exposed(x: number, z: number, height: number): boolean {
  const { yaw, pitch } = aimAtPoint(x, height * 0.92, z);
  const flat = Math.cos(pitch);
  const reach = Math.hypot(x - C.EYE.x, z - C.EYE.z) / flat;
  return untilCover(Math.sin(yaw) * flat, Math.sin(pitch), Math.cos(yaw) * flat, reach) >= reach;
}

function runnersAlive(state: LinhaState): number {
  const shooter = shooterOf(state);
  return state.players.reduce((n, p, i) => n + (p.alive && i !== shooter ? 1 : 0), 0);
}

function setPhase(state: LinhaState, phase: LinhaPhase, duration: number, events: LinhaEvent[]): void {
  state.phase = phase;
  state.t = 0;
  state.duration = duration;
  events.push({ type: 'phase', phase });
}

function setUpTurn(state: LinhaState): void {
  const shooter = shooterOf(state);
  const runners = state.players.length - 1;
  state.arrived = -1;
  state.reload = 0;
  state.yaw = 0;
  state.pitch = aimAtPoint(0, 1, C.START_Z - 10).pitch;
  let slot = 0;
  state.players.forEach((p, i) => {
    p.progress += p.reach;
    Object.assign(p, { walkX: 0, walkZ: 0, knockX: 0, knockZ: 0, stun: 0, alive: true, hurt: false, low: 0, dive: 0, down: 0, coolIn: 0, pushIn: 0, reach: 0 });
    if (i === shooter) {
      p.x = C.EYE.x;
      p.z = C.EYE.z;
      p.face = 0;
      return;
    }
    // Troca o lugar de largada a cada vez, para ninguém ficar sempre no canto.
    p.x = C.STARTS[runners - 1]![(slot++ + state.turn) % runners]!;
    p.z = C.START_Z;
    p.face = Math.PI;
  });
}

export function createLinha(playerIds: readonly string[], seed: string | number): LinhaState {
  const state: LinhaState = {
    tick: 0,
    done: false,
    rng: hashSeed(seed),
    players: playerIds.map((id) => ({
      id,
      x: 0,
      z: 0,
      walkX: 0,
      walkZ: 0,
      knockX: 0,
      knockZ: 0,
      stun: 0,
      face: 0,
      alive: true,
      hurt: false,
      low: 0,
      dive: 0,
      down: 0,
      coolIn: 0,
      prevAction: false,
      pushIn: 0,
      prevPush: false,
      points: 0,
      reach: 0,
      progress: 0,
    })),
    order: playerIds.map((_, i) => i),
    turn: 0,
    phase: 'ready',
    t: 0,
    duration: C.READY_SECONDS,
    yaw: 0,
    pitch: 0,
    reload: 0,
    arrived: -1,
    winner: -1,
  };
  for (let i = state.order.length - 1; i > 0; i--) {
    const j = randInt(state, 0, i);
    [state.order[i], state.order[j]] = [state.order[j]!, state.order[i]!];
  }
  setUpTurn(state);
  return state;
}

function finishTurn(state: LinhaState, events: LinhaEvent[]): void {
  const shooter = shooterOf(state);
  if (state.arrived >= 0) {
    state.players.forEach((p, i) => {
      if (i !== shooter && p.alive) p.points += i === state.arrived ? C.ARRIVE_POINTS : C.SPARED_POINTS;
    });
    state.players[shooter]!.alive = false;
    events.push({ type: 'arrive', player: state.arrived });
  } else {
    state.players[shooter]!.points += C.CLEAR_POINTS;
    events.push({ type: 'cleared', player: shooter });
  }
  setPhase(state, 'end', state.arrived >= 0 ? C.ARRIVE_SECONDS : C.END_SECONDS, events);
}

function stepPhase(state: LinhaState, events: LinhaEvent[], decides: boolean): void {
  state.t += SIM_DT;
  if (state.t < state.duration) return;
  switch (state.phase) {
    case 'ready':
      setPhase(state, 'run', C.RUN_SECONDS, events);
      state.reload = C.FIRST_LOAD;
      break;
    case 'run': {
      if (!decides) break;
      const shooter = shooterOf(state);
      state.players.forEach((p, i) => {
        if (i === shooter || !p.alive) return;
        p.alive = false;
        events.push({ type: 'boom', player: i });
      });
      finishTurn(state, events);
      break;
    }
    case 'end':
      if (state.turn + 1 < state.order.length) {
        state.turn++;
        setUpTurn(state);
        setPhase(state, 'ready', C.NEXT_READY_SECONDS, events);
        break;
      }
      if (!decides) break;
      state.winner = ranking(state)[0]!;
      setPhase(state, 'over', C.OUTRO_SECONDS, events);
      events.push({ type: 'win', player: state.winner });
      break;
    case 'over':
      if (decides) state.done = true;
      break;
  }
}

function clamp(v: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, v));
}

function stepShooter(state: LinhaState, input: PlayerInput, events: LinhaEvent[], decides: boolean): void {
  const index = shooterOf(state);
  const p = state.players[index]!;
  const pressed = input.action && !p.prevAction;
  p.prevAction = input.action;
  state.reload = Math.max(0, state.reload - SIM_DT);
  if (state.phase !== 'ready' && state.phase !== 'run') return;
  const most = C.AIM_SPEED * SIM_DT;
  const toYaw = clamp(wrapAngle(input.aim ?? state.yaw), -C.YAW_LIMIT, C.YAW_LIMIT);
  const toPitch = input.aim === null ? state.pitch : clamp(input.tilt, C.PITCH_MIN, C.PITCH_MAX);
  state.yaw += clamp(toYaw - state.yaw, -most, most);
  state.pitch += clamp(toPitch - state.pitch, -most, most);
  p.face = state.yaw;
  if (state.phase !== 'run' || !pressed || state.reload > 0) return;
  state.reload = C.reloadFor(state.players.length - 1);
  const { yaw, pitch } = rifleAim(state);
  const hit = trace(state, yaw, pitch);
  events.push({ type: 'shot', player: index, x: hit.x, y: hit.y, z: hit.z });
  if (!decides || hit.player < 0) return;
  const prey = state.players[hit.player]!;
  if (!prey.hurt) {
    prey.hurt = true;
    events.push({ type: 'wound', player: hit.player });
    return;
  }
  prey.alive = false;
  p.points += C.KILL_POINTS;
  events.push({ type: 'hit', player: hit.player });
}

/** Quem o empurrão alcança: o mais perto, com preferência para o lado em que a pessoa está virada. Muro protege. */
export function pushTarget(state: LinhaState, index: number): number {
  const p = state.players[index]!;
  const shooter = shooterOf(state);
  let best = -1;
  let bestScore = Infinity;
  state.players.forEach((q, i) => {
    if (i === index || i === shooter || !q.alive) return;
    const d = Math.hypot(q.x - p.x, q.z - p.z);
    if (d > C.PUSH_REACH || C.COVERS.some((b) => crosses(p, q, b, 0))) return;
    const score = d + Math.abs(wrapAngle(headingTo(q.x - p.x, q.z - p.z) - p.face)) * 0.35;
    if (score >= bestScore) return;
    best = i;
    bestScore = score;
  });
  return best;
}

function push(state: LinhaState, index: number, events: LinhaEvent[]): void {
  const p = state.players[index]!;
  p.pushIn = C.PUSH_COOLDOWN;
  events.push({ type: 'push', player: index });
  const target = pushTarget(state, index);
  if (target < 0) return;
  const q = state.players[target]!;
  const angle = Math.hypot(q.x - p.x, q.z - p.z) > 1e-6 ? headingTo(q.x - p.x, q.z - p.z) : p.face;
  p.face = angle;
  q.knockX = Math.sin(angle) * C.PUSH_SPEED;
  q.knockZ = Math.cos(angle) * C.PUSH_SPEED;
  q.stun = C.PUSH_STUN;
  q.dive = 0;
  q.down = 0;
  events.push({ type: 'shove', player: index, target });
}

function stepRunner(state: LinhaState, index: number, input: PlayerInput, events: LinhaEvent[]): void {
  const p = state.players[index]!;
  p.coolIn = Math.max(0, p.coolIn - SIM_DT);
  p.pushIn = Math.max(0, p.pushIn - SIM_DT);
  p.stun = Math.max(0, p.stun - SIM_DT);
  const pressed = input.action && !p.prevAction;
  p.prevAction = input.action;
  const shoves = input.push && !p.prevPush;
  p.prevPush = input.push;
  const running = state.phase === 'run';
  const canMove = running && p.stun <= 0;
  let mx = canMove ? input.moveX : 0;
  let mz = canMove ? input.moveZ : 0;
  const length = Math.hypot(mx, mz);
  if (length > 1) {
    mx /= length;
    mz /= length;
  }
  if (canMove && pressed && p.coolIn <= 0 && p.dive <= 0 && p.down <= 0) {
    if (length > 0.1) p.face = headingTo(mx, mz);
    p.dive = C.DIVE_SECONDS;
    p.coolIn = C.DIVE_COOLDOWN;
    events.push({ type: 'dive', player: index });
  }
  if (canMove && shoves && p.pushIn <= 0 && p.dive <= 0 && p.down <= 0) push(state, index, events);
  if (p.dive > 0) {
    p.dive = Math.max(0, p.dive - SIM_DT);
    const speed = C.DIVE_SPEED * (p.hurt ? C.HURT_DIVE : 1);
    p.walkX = Math.sin(p.face) * speed;
    p.walkZ = Math.cos(p.face) * speed;
    if (p.dive <= 0) p.down = C.DOWN_SECONDS;
  } else if (p.down > 0) {
    p.down = Math.max(0, p.down - SIM_DT);
    p.walkX *= C.SLIDE;
    p.walkZ *= C.SLIDE;
    p.low = 1;
  } else {
    const blend = Math.min(1, 12 * SIM_DT);
    const top = C.RUN * (p.hurt ? C.HURT_RUN : 1);
    p.walkX += (mx * top - p.walkX) * blend;
    p.walkZ += (mz * top - p.walkZ) * blend;
    if (length > 0.1) {
      const turn = wrapAngle(headingTo(mx, mz) - p.face);
      p.face = wrapAngle(p.face + turn * Math.min(1, 15 * SIM_DT));
    }
    // Empurrado, levanta aos tropeços: é o que o tira de trás da cobertura.
    const toLow = length > 0.1 || !canMove ? 0 : 1;
    const most = C.CROUCH_RATE * SIM_DT;
    p.low += clamp(toLow - p.low, -most, most);
  }
  const fade = Math.exp(-C.PUSH_FADE * SIM_DT);
  p.knockX = Math.abs(p.knockX) < 0.05 ? 0 : p.knockX * fade;
  p.knockZ = Math.abs(p.knockZ) < 0.05 ? 0 : p.knockZ * fade;
  p.x += (p.walkX + p.knockX) * SIM_DT;
  p.z += (p.walkZ + p.knockZ) * SIM_DT;
}

/**
 * Encostar não empurra ninguém para fora da cobertura: quem vem andando para ou desvia, e quem está parado
 * quase não sai do lugar. Para tirar alguém dali existe o empurrão.
 */
function brush(people: readonly LinhaPlayer[]): void {
  for (let i = 0; i < people.length; i++) {
    const a = people[i]!;
    for (let j = i + 1; j < people.length; j++) {
      const b = people[j]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const overlap = C.TOUCH - d;
      if (overlap <= 0) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const nz = d > 1e-6 ? dz / d : 0;
      const fromA = Math.max(0, (a.walkX + a.knockX) * nx + (a.walkZ + a.knockZ) * nz);
      const fromB = Math.max(0, -(b.walkX + b.knockX) * nx - (b.walkZ + b.knockZ) * nz);
      const both = fromA + fromB;
      const moving = both > 0.2;
      const back = moving ? overlap : Math.min(overlap, C.PART * SIM_DT);
      const share = moving ? C.YIELD + (1 - 2 * C.YIELD) * (fromA / both) : 0.5;
      a.x -= nx * back * share;
      a.z -= nz * back * share;
      b.x += nx * back * (1 - share);
      b.z += nz * back * (1 - share);
    }
  }
}

function collide(state: LinhaState): void {
  const shooter = shooterOf(state);
  const runners = state.players.filter((p, i) => i !== shooter && p.alive);
  brush(runners);
  const maxX = C.FIELD.halfX - C.RADIUS;
  for (const p of runners) {
    for (const b of C.COVERS) pushOut(p, b, C.RADIUS);
    p.x = clamp(p.x, -maxX, maxX);
    p.z = clamp(p.z, C.GOAL_Z - 0.3, C.FIELD.startZ - C.RADIUS);
  }
}

function advance(state: LinhaState, inputs: InputMap, decides: boolean): LinhaEvent[] {
  const events: LinhaEvent[] = [];
  if (state.done) return events;
  state.tick++;
  stepPhase(state, events, decides);
  const shooter = shooterOf(state);
  stepShooter(state, inputs[state.players[shooter]!.id] ?? IDLE_INPUT, events, decides);
  state.players.forEach((p, i) => {
    if (i !== shooter && p.alive) stepRunner(state, i, inputs[p.id] ?? IDLE_INPUT, events);
  });
  collide(state);
  if (state.phase !== 'run') return events;
  state.players.forEach((p, i) => {
    if (i === shooter || !p.alive) return;
    p.reach = Math.max(p.reach, C.FIELD.startZ - p.z);
    if (decides && state.arrived < 0 && p.z <= C.GOAL_Z) state.arrived = i;
  });
  if (decides && (state.arrived >= 0 || runnersAlive(state) === 0)) finishTurn(state, events);
  return events;
}

export function stepLinha(state: LinhaState, inputs: InputMap): LinhaEvent[] {
  return advance(state, inputs, true);
}

/** O convidado vê o próprio tiro sair, mas quem morreu e quem chegou é o anfitrião que diz. */
export function predictLinha(state: LinhaState, inputs: InputMap): LinhaEvent[] {
  return advance(state, inputs, false);
}

/** Do melhor ao pior: pontos, depois quem avançou mais como corredor. */
function ranking(state: LinhaState): number[] {
  const total = (i: number) => state.players[i]!.progress + state.players[i]!.reach;
  return state.players
    .map((_, i) => i)
    .sort((a, b) => state.players[b]!.points - state.players[a]!.points || total(b) - total(a) || a - b);
}

export function linhaPlacements(state: LinhaState): string[] {
  return ranking(state).map((i) => state.players[i]!.id);
}
