import { hashSeed, rand, randRange } from '../rng';
import { createPaths, distance, wrapAngle, type Point } from '../space';
import { SIM_DT, type PlayerInput } from '../types';
import * as C from './constants';
import { aimAtPoint, bodyHeight, exposed, pushTarget, rifleAim, shooterOf, trace, type LinhaPlayer, type LinhaState } from './sim';

/** O bot só usa o que uma pessoa vê: corpos à mostra, laser e recarga. */
export interface LinhaBotMemory {
  rng: number;
  /** 0 a 1: disposição para se expor. */
  nerve: number;
  turn: number;
  /** Faixa do pátio por onde pretende subir nesta vez. */
  lane: number;
  goalX: number;
  goalZ: number;
  /** Segundos parado na cobertura atual e quanto aguenta esperar. */
  waited: number;
  patience: number;
  going: boolean;
  /** Segundos correndo sem sair do lugar, e onde estava no passo anterior: há alguém na frente. */
  stuck: number;
  wasX: number;
  wasZ: number;
  /** Próxima quina do caminho, recalculada algumas vezes por segundo, e o comprimento dele. */
  nextX: number;
  nextZ: number;
  length: number;
  routeIn: number;
  /** Atirador: alvo, erro da mira em metros e tempo com ele na mira. */
  target: number;
  errX: number;
  errY: number;
  errIn: number;
  settled: number;
  reaction: number;
}

export function createLinhaBot(seed: string | number): LinhaBotMemory {
  const memory: LinhaBotMemory = {
    rng: hashSeed(`linha:${seed}`),
    nerve: 0,
    turn: -1,
    lane: 0,
    goalX: 0,
    goalZ: 0,
    waited: 0,
    patience: 1,
    going: false,
    stuck: 0,
    wasX: 0,
    wasZ: 0,
    nextX: 0,
    nextZ: 0,
    length: 0,
    routeIn: 0,
    target: -1,
    errX: 0,
    errY: 0,
    errIn: 0,
    settled: 0,
    reaction: 0.5,
  };
  memory.nerve = rand(memory);
  return memory;
}

const inField = (p: Point) => Math.abs(p.x) < C.FIELD.halfX - C.RADIUS && p.z < C.FIELD.startZ - C.RADIUS;
const { route } = createPaths(C.COVERS, C.RADIUS, inField, 24);

/** Lugares atrás das coberturas onde uma pessoa abaixada fica fora da mira. */
const SPOTS: readonly Point[] = C.COVERS.flatMap((b) =>
  [-0.5, 0, 0.5].map((k) => ({ x: b.x + b.halfX * k, z: b.z + b.halfZ + C.RADIUS + 0.12 })),
).filter((p) => inField(p) && !exposed(p.x, p.z, C.LOW) && !exposed(p.x - 0.2, p.z, C.LOW) && !exposed(p.x + 0.2, p.z, C.LOW));

/** O braço do bot: persegue o alvo com atraso e não gira mais depressa do que isto, em radianos por segundo. */
const ARM_RATE = 34;
const ARM_SPEED = 3.4;
const swing = (from: number, to: number) => {
  const most = ARM_SPEED * SIM_DT;
  return from + Math.max(-most, Math.min(most, wrapAngle(to - from) * ARM_RATE * SIM_DT));
};

const GOAL: number = C.GOAL_Z - 0.2;
const WIDE = C.FIELD.halfX - 1;
/** Mais perto do que isto, dois dividem a mesma cobertura. */
const CROWD = 1.9;
/** Quanto pesa cada metro fora da própria faixa. */
const LANE_PULL = 0.5;

/** Quem larga à esquerda sobe pela esquerda, e assim por diante: cada um tem a sua faixa. */
function pickLane(state: LinhaState, index: number, me: LinhaPlayer, memory: LinhaBotMemory): void {
  const shooter = shooterOf(state);
  const left = state.players.filter((p, i) => i !== shooter && (p.x < me.x || (p.x === me.x && i < index))).length;
  memory.lane = ((left + rand(memory)) / (state.players.length - 1)) * 2 * WIDE - WIDE;
}

/** Quantos já estão nesta cobertura ou correm para ela, até onde dá para ver. */
function crowdAt(state: LinhaState, index: number, spot: Point): number {
  const shooter = shooterOf(state);
  return state.players.filter((p, i) => {
    if (i === index || i === shooter || !p.alive) return false;
    const d = distance(p, spot);
    if (d < CROWD) return true;
    const speed = Math.hypot(p.walkX, p.walkZ);
    return speed > 1 && d < 9 && ((spot.x - p.x) * p.walkX + (spot.z - p.z) * p.walkZ) / (d * speed) > 0.93;
  }).length;
}

function pickSpot(state: LinhaState, index: number, me: LinhaPlayer, memory: LinhaBotMemory): void {
  let best: Point = { x: Math.max(-WIDE, Math.min(WIDE, me.x)), z: GOAL };
  // Da última fileira em diante, a torre já é o próximo destino.
  let bestCost = me.z < C.GOAL_Z + 9.5 ? 6 - memory.nerve * 3 : me.z < C.GOAL_Z + 14 ? 15 : Infinity;
  for (const s of SPOTS) {
    const ahead = me.z - s.z;
    if (ahead < 1.5 || ahead > 9.5) continue;
    const away = crowdAt(state, index, s) * 5 + Math.abs(s.x - memory.lane) * LANE_PULL;
    const cost = route(me, s).length * 1.25 - ahead * (0.7 + memory.nerve * 0.5) + away + rand(memory) * 3.5;
    if (cost < bestCost) {
      best = s;
      bestCost = cost;
    }
  }
  memory.goalX = best.x;
  memory.goalZ = best.z;
  memory.routeIn = 0;
}

function follow(me: LinhaPlayer, memory: LinhaBotMemory): void {
  memory.routeIn -= SIM_DT;
  if (memory.routeIn > 0 && Math.hypot(memory.nextX - me.x, memory.nextZ - me.z) > 0.2) return;
  const { next, length } = route(me, { x: memory.goalX, z: memory.goalZ });
  memory.nextX = next.x;
  memory.nextZ = next.z;
  memory.length = length;
  memory.routeIn = 0.15;
}

/** Empurra quem atrapalha o caminho e, de vez em quando, quem divide a cobertura com o laser aceso. */
function shoveMaybe(state: LinhaState, index: number, me: LinhaPlayer, memory: LinhaBotMemory, input: PlayerInput): void {
  if (me.pushIn > 0 || me.prevPush) return;
  const chance = memory.stuck > 0.25 ? 0.2 : state.reload < 0.3 ? 0.004 + memory.nerve * 0.012 : 0;
  if (chance > 0 && pushTarget(state, index) >= 0 && rand(memory) < chance) input.push = true;
}

function runner(state: LinhaState, index: number, me: LinhaPlayer, memory: LinhaBotMemory, input: PlayerInput): void {
  if (state.phase !== 'run') return;
  if (memory.turn !== state.turn) {
    memory.turn = state.turn;
    memory.waited = 0;
    memory.patience = randRange(memory, 0.2, 2.2);
    memory.going = false;
    pickLane(state, index, me, memory);
    pickSpot(state, index, me, memory);
  }
  const { yaw, pitch } = rifleAim(state);
  const dot = trace(state, yaw, pitch, true);
  const laser = distance(dot, me);
  const left = state.duration - state.t;
  const pace = C.RUN * (me.hurt ? C.HURT_RUN : 1);
  const moved = Math.hypot(me.x - memory.wasX, me.z - memory.wasZ);
  memory.stuck = memory.going && moved < pace * SIM_DT * 0.25 ? memory.stuck + SIM_DT : 0;
  memory.wasX = me.x;
  memory.wasZ = me.z;
  shoveMaybe(state, index, me, memory, input);
  if (memory.stuck > 0.9) {
    memory.stuck = 0;
    pickSpot(state, index, me, memory);
  }
  if (!memory.going) {
    memory.waited += SIM_DT;
    follow(me, memory);
    const calm = state.reload > Math.min(1.5, (memory.length / pace) * 0.75);
    const away = laser > 7 - memory.nerve * 3;
    // Reage à recarga com o atraso de uma pessoa.
    const noticed = memory.waited > 0.25;
    if (noticed && ((calm && rand(memory) < 0.12) || (away && rand(memory) < 0.02 + memory.nerve * 0.02) || memory.waited > memory.patience * 2.6 || left < 8 + (me.z - C.GOAL_Z) / pace)) {
      memory.going = true;
      // Enquanto esperava, outro pode ter ido para lá.
      if (memory.goalZ !== GOAL && crowdAt(state, index, { x: memory.goalX, z: memory.goalZ }) > 0) pickSpot(state, index, me, memory);
    }
    return;
  }
  const goal = { x: memory.goalX, z: memory.goalZ };
  const d = distance(goal, me);
  if (goal.z !== GOAL && d < 0.22) {
    memory.going = false;
    memory.waited = 0;
    memory.patience = randRange(memory, 0.5, 2.6 - memory.nerve);
    pickSpot(state, index, me, memory);
    return;
  }
  follow(me, memory);
  const next = { x: memory.nextX, z: memory.nextZ };
  const n = distance(next, me) || 1;
  input.moveX = (next.x - me.x) / n;
  input.moveZ = (next.z - me.z) / n;
  // Laser em cima e arma carregada: mergulha.
  if (state.reload <= 0 && laser < 1.5 && me.coolIn <= 0 && n > 2.2 && rand(memory) < 0.05 + memory.nerve * 0.06) {
    input.action = !me.prevAction;
  }
}

function shooter(state: LinhaState, me: LinhaPlayer, memory: LinhaBotMemory, input: PlayerInput): void {
  const self = shooterOf(state);
  if (memory.turn !== state.turn) {
    memory.turn = state.turn;
    memory.target = -1;
    memory.settled = 0;
  }
  const seen = state.players.map((p, i) => i !== self && p.alive && exposed(p.x, p.z, bodyHeight(p)));
  memory.errIn -= SIM_DT;
  if (memory.errIn <= 0) {
    memory.errIn = randRange(memory, 0.18, 0.4);
    // Presa em movimento é mais difícil; longe também.
    let best = -1;
    let bestScore = -Infinity;
    state.players.forEach((p, i) => {
      if (i === self || !p.alive) return;
      const score = (seen[i] ? 6 : 0) - p.z * 0.08 + (i === memory.target ? 1.6 : 0) + (p.hurt ? 1.2 : 0) + rand(memory) * 2.5;
      if (score > bestScore) {
        best = i;
        bestScore = score;
      }
    });
    if (best !== memory.target) {
      memory.target = best;
      memory.settled = 0;
      memory.reaction = randRange(memory, 0.3, 0.8) - memory.nerve * 0.15;
    }
    const p = state.players[best];
    const speed = p ? Math.hypot(p.walkX, p.walkZ) : 0;
    const far = p ? distance(p, C.EYE) / 75 : 0;
    // São poucos tiros por vez: ele mira com calma.
    const spread = 0.06 + speed * 0.028 + far * 0.09;
    memory.errX = randRange(memory, -spread, spread) + randRange(memory, -spread, spread);
    memory.errY = randRange(memory, -spread, spread) * 0.8;
  }
  const p = state.players[memory.target];
  if (!p) return;
  const height = seen[memory.target] ? bodyHeight(p) * 0.6 : 1.1;
  // Persegue com um pouco de atraso, como a mão no mouse.
  const lag = 0.02;
  const { yaw, pitch } = aimAtPoint(p.x - p.walkX * lag + memory.errX, height + memory.errY, p.z - p.walkZ * lag);
  input.aim = swing(state.yaw, yaw);
  input.tilt = swing(state.pitch, pitch);
  const on = Math.abs(wrapAngle(yaw - state.yaw)) < 0.02 && Math.abs(pitch - state.pitch) < 0.03;
  memory.settled = seen[memory.target] && on ? memory.settled + SIM_DT : Math.max(0, memory.settled - SIM_DT * 2);
  if (state.phase === 'run' && state.reload <= 0 && memory.settled > memory.reaction * 0.45) {
    input.action = !me.prevAction;
    memory.settled = 0;
  }
}

export function linhaBotInput(state: LinhaState, playerId: string, memory: LinhaBotMemory): PlayerInput {
  const input: PlayerInput = { moveX: 0, moveZ: 0, aim: null, tilt: 0, action: false, push: false };
  const index = state.players.findIndex((p) => p.id === playerId);
  const me = state.players[index];
  if (!me?.alive || state.phase === 'over' || state.phase === 'end') return input;
  if (shooterOf(state) === index) shooter(state, me, memory, input);
  else runner(state, index, me, memory, input);
  return input;
}
