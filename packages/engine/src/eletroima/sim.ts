import { hashSeed, randInt, randRange } from '../rng';
import { IDLE_INPUT, SIM_DT, type InputMap, type MinigameState, type PlayerInput } from '../types';
import * as C from './constants';

/**
 * Batata quente: quem estiver preso ao peso de ferro quando o ímã ligar, morre.
 * `pick` sorteia o próximo, `chase` é a perseguição, `strike` é a morte.
 */
export type ImaPhase = 'intro' | 'pick' | 'chase' | 'strike' | 'over';

export interface ImaPlayer {
  id: string;
  x: number;
  z: number;
  /** Velocidade de corrida (já suavizada). */
  walkX: number;
  walkZ: number;
  /** Velocidade de trombadas, que some sozinha. */
  knockX: number;
  knockZ: number;
  face: number;
  alive: boolean;
  stun: number;
  /** Tempo de bote que ainda falta. */
  lunge: number;
  /** Tempo até poder dar outro bote. */
  coolIn: number;
  tired: number;
  /** Acabou de passar o peso: ainda não pode receber de volta. */
  safeIn: number;
  prevAction: boolean;
  /** 0 enquanto vivo. */
  place: number;
}

export interface EletroimaState extends MinigameState {
  rng: number;
  players: ImaPlayer[];
  phase: ImaPhase;
  /** Segundos dentro da fase e duração dela. */
  t: number;
  duration: number;
  cycle: number;
  /** Índice de quem está preso ao peso, ou -1. Continua apontando para a vítima no `strike`. */
  holder: number;
  /** Índice do próximo sorteado, durante o `pick`. */
  picked: number;
  winner: number;
}

export type EletroimaEvent =
  | { type: 'phase'; phase: ImaPhase }
  | { type: 'chosen'; player: number }
  | { type: 'lunge'; player: number }
  | { type: 'pass'; player: number; target: number }
  | { type: 'shove'; player: number; target: number }
  | { type: 'caught'; player: number }
  | { type: 'win'; player: number };

export function aliveCount(state: EletroimaState): number {
  return state.players.reduce((n, p) => n + (p.alive ? 1 : 0), 0);
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Ângulo 0 aponta para +Z, como o corpo das pessoas. */
export function headingTo(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

/**
 * Quanto a tensão já subiu, de 0 a 1, contando pelo maior tempo possível.
 * Serve para luz e som sem entregar a hora certa.
 */
export function dread(state: EletroimaState): number {
  if (state.phase === 'strike') return 1;
  if (state.phase !== 'chase') return 0;
  return Math.min(1, state.t / C.fuseRange(aliveCount(state))[1]);
}

export function createEletroima(playerIds: readonly string[], seed: string | number): EletroimaState {
  const state: EletroimaState = {
    tick: 0,
    done: false,
    rng: hashSeed(seed),
    players: [],
    phase: 'intro',
    t: 0,
    duration: C.INTRO_SECONDS,
    cycle: 0,
    holder: -1,
    picked: -1,
    winner: -1,
  };
  const spin = randRange(state, 0, Math.PI * 2);
  playerIds.forEach((id, i) => {
    const a = spin + (i / playerIds.length) * Math.PI * 2;
    state.players.push({
      id,
      x: Math.sin(a) * 5.9,
      z: Math.cos(a) * 4.2,
      walkX: 0,
      walkZ: 0,
      knockX: 0,
      knockZ: 0,
      face: wrapAngle(a + Math.PI),
      alive: true,
      stun: 0,
      lunge: 0,
      coolIn: 0,
      tired: 0,
      safeIn: 0,
      prevAction: false,
      place: 0,
    });
  });
  collide(state);
  return state;
}

function setPhase(state: EletroimaState, phase: ImaPhase, duration: number, events: EletroimaEvent[]): void {
  state.phase = phase;
  state.t = 0;
  state.duration = duration;
  events.push({ type: 'phase', phase });
}

function startPick(state: EletroimaState, events: EletroimaEvent[]): void {
  const alive = state.players.map((p, i) => (p.alive ? i : -1)).filter((i) => i >= 0);
  state.holder = -1;
  state.picked = alive[randInt(state, 0, alive.length - 1)]!;
  setPhase(state, 'pick', C.PICK_SECONDS, events);
}

function stepPhase(state: EletroimaState, events: EletroimaEvent[]): void {
  state.t += SIM_DT;
  if (state.t < state.duration) return;
  switch (state.phase) {
    case 'intro':
      startPick(state, events);
      break;
    case 'pick': {
      state.holder = state.picked;
      state.picked = -1;
      state.players[state.holder]!.stun = C.RECEIVE_STUN;
      events.push({ type: 'chosen', player: state.holder });
      const [min, max] = C.fuseRange(aliveCount(state));
      setPhase(state, 'chase', randRange(state, min, max), events);
      break;
    }
    case 'chase': {
      const victim = state.players[state.holder]!;
      victim.place = aliveCount(state);
      victim.alive = false;
      setPhase(state, 'strike', C.STRIKE_SECONDS, events);
      events.push({ type: 'caught', player: state.holder });
      break;
    }
    case 'strike':
      state.cycle++;
      if (aliveCount(state) > 1) {
        startPick(state, events);
        break;
      }
      state.holder = -1;
      state.winner = state.players.findIndex((p) => p.alive);
      setPhase(state, 'over', C.OUTRO_SECONDS, events);
      if (state.winner >= 0) {
        state.players[state.winner]!.place = 1;
        events.push({ type: 'win', player: state.winner });
      }
      break;
    case 'over':
      state.done = true;
      break;
  }
}

/** Quem está na frente, dentro do arco e do alcance. */
function inFront(state: EletroimaState, index: number, angle: number, reach: number, arc: number, skipSafe: boolean): number {
  const p = state.players[index]!;
  let best = -1;
  let bestDistance = reach;
  state.players.forEach((q, i) => {
    if (i === index || !q.alive || (skipSafe && q.safeIn > 0)) return;
    const distance = Math.hypot(q.x - p.x, q.z - p.z);
    if (distance >= bestDistance) return;
    if (Math.abs(wrapAngle(headingTo(q.x - p.x, q.z - p.z) - angle)) > arc) return;
    best = i;
    bestDistance = distance;
  });
  return best;
}

function startLunge(state: EletroimaState, index: number, input: PlayerInput, events: EletroimaEvent[]): void {
  const p = state.players[index]!;
  let angle = input.aim ?? p.face;
  // Ajuda de mira: vira para quem está mais ou menos na frente.
  const near = inFront(state, index, angle, C.LUNGE_ASSIST_RANGE, C.LUNGE_ASSIST_RAD, state.holder === index);
  if (near >= 0) {
    const q = state.players[near]!;
    angle = headingTo(q.x + q.walkX * 0.1 - p.x, q.z + q.walkZ * 0.1 - p.z);
  }
  p.face = angle;
  p.lunge = C.LUNGE_SECONDS;
  p.coolIn = C.LUNGE_COOLDOWN;
  events.push({ type: 'lunge', player: index });
}

function shove(state: EletroimaState, index: number, target: number, events: EletroimaEvent[]): void {
  const p = state.players[index]!;
  const q = state.players[target]!;
  const angle = headingTo(q.x - p.x, q.z - p.z);
  q.knockX = Math.sin(angle) * C.SHOVE_KNOCKBACK;
  q.knockZ = Math.cos(angle) * C.SHOVE_KNOCKBACK;
  q.stun = Math.max(q.stun, C.SHOVE_STUN);
  q.lunge = 0;
  p.lunge = 0;
  p.walkX *= 0.2;
  p.walkZ *= 0.2;
  events.push({ type: 'shove', player: index, target });
}

function stepPlayer(state: EletroimaState, index: number, input: PlayerInput, events: EletroimaEvent[]): void {
  const p = state.players[index]!;
  const holding = state.holder === index;
  p.stun = Math.max(0, p.stun - SIM_DT);
  p.coolIn = Math.max(0, p.coolIn - SIM_DT);
  p.tired = Math.max(0, p.tired - SIM_DT);
  p.safeIn = Math.max(0, p.safeIn - SIM_DT);

  const pressed = input.action && !p.prevAction;
  p.prevAction = input.action;
  // No golpe a vítima não sai mais do lugar; no fim, quem venceu também para.
  const frozen = state.phase === 'intro' || state.phase === 'over' || (state.phase === 'strike' && holding);
  const canAct = !frozen && p.stun <= 0;

  let mx = canAct ? input.moveX : 0;
  let mz = canAct ? input.moveZ : 0;
  const length = Math.hypot(mx, mz);
  if (length > 1) {
    mx /= length;
    mz /= length;
  }

  if (canAct && pressed && p.coolIn <= 0) startLunge(state, index, input, events);

  if (canAct && p.lunge > 0) {
    p.lunge = Math.max(0, p.lunge - SIM_DT);
    p.walkX = Math.sin(p.face) * C.LUNGE_SPEED;
    p.walkZ = Math.cos(p.face) * C.LUNGE_SPEED;
    // Quem está com o peso não empurra: encostar já passa.
    const hit = holding ? -1 : inFront(state, index, p.face, C.LUNGE_REACH, C.LUNGE_ARC, false);
    if (hit >= 0) shove(state, index, hit, events);
    if (p.lunge <= 0) p.tired = C.TIRED_SECONDS;
  } else {
    p.lunge = 0;
    const top = (holding ? C.HOLDER_SPEED : C.RUN_SPEED) * (p.tired > 0 ? C.TIRED_FACTOR : 1);
    const blend = Math.min(1, 12 * SIM_DT);
    p.walkX += (mx * top - p.walkX) * blend;
    p.walkZ += (mz * top - p.walkZ) * blend;
    if (length > 0.1 && canAct) {
      const turn = wrapAngle(headingTo(mx, mz) - p.face);
      p.face = wrapAngle(p.face + turn * Math.min(1, 15 * SIM_DT));
    }
  }

  const decay = Math.exp(-5 * SIM_DT);
  p.knockX *= decay;
  p.knockZ *= decay;
  p.x += (p.walkX + p.knockX) * SIM_DT;
  p.z += (p.walkZ + p.knockZ) * SIM_DT;
}

/** Tira um círculo de dentro de um bloco pelo lado mais perto. */
function pushOut(p: ImaPlayer, b: C.Block): void {
  const r = C.PLAYER_RADIUS;
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const nx = Math.max(-b.halfX, Math.min(b.halfX, dx));
  const nz = Math.max(-b.halfZ, Math.min(b.halfZ, dz));
  const ox = dx - nx;
  const oz = dz - nz;
  const d = Math.hypot(ox, oz);
  if (d >= r) return;
  if (d > 1e-6) {
    p.x = b.x + nx + (ox / d) * r;
    p.z = b.z + nz + (oz / d) * r;
    return;
  }
  const outX = b.halfX - Math.abs(dx);
  const outZ = b.halfZ - Math.abs(dz);
  if (outX < outZ) p.x = b.x + (dx < 0 ? -1 : 1) * (b.halfX + r);
  else p.z = b.z + (dz < 0 ? -1 : 1) * (b.halfZ + r);
}

function collide(state: EletroimaState): void {
  const { players } = state;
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
      a.x -= (nx * overlap) / 2;
      a.z -= (nz * overlap) / 2;
      b.x += (nx * overlap) / 2;
      b.z += (nz * overlap) / 2;
    }
  }
  const maxX = C.ARENA.halfX - C.PLAYER_RADIUS;
  const maxZ = C.ARENA.halfZ - C.PLAYER_RADIUS;
  for (const p of players) {
    if (!p.alive) continue;
    for (const b of C.BLOCKS) pushOut(p, b);
    p.x = Math.max(-maxX, Math.min(maxX, p.x));
    p.z = Math.max(-maxZ, Math.min(maxZ, p.z));
  }
}

/** Encostou, passou. Uma troca por passo, para o peso nunca pular duas pessoas de uma vez. */
function passWeight(state: EletroimaState, events: EletroimaEvent[]): void {
  if (state.phase !== 'chase') return;
  const from = state.holder;
  const p = state.players[from]!;
  let to = p.lunge > 0 ? inFront(state, from, p.face, C.LUNGE_REACH, C.LUNGE_ARC, true) : -1;
  if (to < 0) to = inFront(state, from, 0, C.TOUCH_RANGE, Math.PI + 1, true);
  if (to < 0) return;
  const q = state.players[to]!;
  const angle = headingTo(q.x - p.x, q.z - p.z);
  state.holder = to;
  p.safeIn = C.SAFE_SECONDS;
  p.lunge = 0;
  p.tired = 0;
  q.lunge = 0;
  q.stun = C.RECEIVE_STUN;
  q.knockX += Math.sin(angle) * 3;
  q.knockZ += Math.cos(angle) * 3;
  events.push({ type: 'pass', player: from, target: to });
}

export function stepEletroima(state: EletroimaState, inputs: InputMap): EletroimaEvent[] {
  const events: EletroimaEvent[] = [];
  if (state.done) return events;
  state.tick++;
  stepPhase(state, events);
  state.players.forEach((p, i) => {
    if (p.alive) stepPlayer(state, i, inputs[p.id] ?? IDLE_INPUT, events);
  });
  collide(state);
  passWeight(state, events);
  return events;
}

export function eletroimaPlacements(state: EletroimaState): string[] {
  return [...state.players].sort((a, b) => a.place - b.place).map((p) => p.id);
}
