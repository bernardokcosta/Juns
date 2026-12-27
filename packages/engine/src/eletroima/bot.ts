import { hashSeed, rand, randRange } from '../rng';
import { SIM_DT, type PlayerInput } from '../types';
import { createPaths, crosses, distance, headingTo, wrapAngle, type Point } from '../space';
import * as C from './constants';
import { type EletroimaState, type ImaPlayer } from './sim';

/**
 * O bot só enxerga o que uma pessoa vê na tela e decide com atraso de reação.
 * Ele devolve o mesmo PlayerInput de uma pessoa: não tem atalho nas regras.
 */
export interface ImaBotMemory {
  rng: number;
  /** 0 a 1: vontade de dar bote e empurrar. */
  nerve: number;
  thinkIn: number;
  goalX: number;
  goalZ: number;
  /** Quem está perseguindo, ou -1. */
  prey: number;
  /** Direção do bote assim que puder, ou null. */
  actAim: number | null;
  actIn: number;
}

export function createImaBot(seed: string | number): ImaBotMemory {
  const memory: ImaBotMemory = {
    rng: hashSeed(`bot:${seed}`),
    nerve: 0,
    thinkIn: 0,
    goalX: 0,
    goalZ: 0,
    prey: -1,
    actAim: null,
    actIn: 0,
  };
  memory.nerve = randRange(memory, 0.3, 0.95);
  return memory;
}

const { sees, route } = createPaths(C.BLOCKS, C.PLAYER_RADIUS);

function planLunge(memory: ImaBotMemory, me: ImaPlayer, at: Point, noise: number): void {
  if (memory.actAim !== null) return;
  memory.actAim = headingTo(at.x - me.x, at.z - me.z) + randRange(memory, -noise, noise);
  memory.actIn = randRange(memory, 0.04, 0.18);
}

function hunt(state: EletroimaState, index: number, memory: ImaBotMemory): void {
  const me = state.players[index]!;
  let best = -1;
  let bestCost = Infinity;
  state.players.forEach((p, i) => {
    if (i === index || !p.alive) return;
    const cornered = Math.min(C.ARENA.halfX - Math.abs(p.x), C.ARENA.halfZ - Math.abs(p.z));
    const cost =
      route(me, p).length + cornered * 0.35 + p.safeIn * 5 - (i === memory.prey ? 0.9 : 0) + rand(memory) * 0.5;
    if (cost < bestCost) {
      best = i;
      bestCost = cost;
    }
  });
  memory.prey = best;
  const prey = state.players[best];
  if (!prey) return;
  const d = distance(prey, me);
  const lead = Math.min(0.45, d / 9);
  memory.goalX = prey.x + prey.walkX * lead;
  memory.goalZ = prey.z + prey.walkZ * lead;
  if (d < 2.6 && sees(me, prey) && prey.safeIn <= 0 && me.coolIn <= 0 && rand(memory) < 0.35 + memory.nerve * 0.5) {
    planLunge(memory, me, { x: memory.goalX, z: memory.goalZ }, 0.18);
  }
}

function flee(state: EletroimaState, index: number, memory: ImaBotMemory, threat: ImaPlayer): void {
  const me = state.players[index]!;
  const near = distance(threat, me);
  // Longe do perigo só anda à toa, como quem espera.
  if (near > 6.2) {
    if (Math.hypot(memory.goalX - me.x, memory.goalZ - me.z) < 0.6 || rand(memory) < 0.08) {
      memory.goalX = me.x + randRange(memory, -2, 2);
      memory.goalZ = me.z + randRange(memory, -1.6, 1.6);
    }
  } else {
    const ahead = { x: threat.x + threat.walkX * 0.25, z: threat.z + threat.walkZ * 0.25 };
    let bestScore = -Infinity;
    for (let n = 0; n < 14; n++) {
      const a = (n / 14) * Math.PI * 2;
      const to = { x: me.x + Math.sin(a) * 2.4, z: me.z + Math.cos(a) * 2.4 };
      const room = Math.min(C.ARENA.halfX - Math.abs(to.x), C.ARENA.halfZ - Math.abs(to.z));
      let score = distance(to, ahead) * 1.5 + Math.min(0, room - 1.3) * 1.5 - (Math.abs(to.x) / C.ARENA.halfX + Math.abs(to.z) / C.ARENA.halfZ) * 0.5;
      if (C.BLOCKS.some((b) => crosses(me, to, b, C.PLAYER_RADIUS))) score -= 2.6;
      if (C.BLOCKS.some((b) => crosses(ahead, to, b, C.PLAYER_RADIUS * 0.6))) score += 1.1;
      score += (Math.sin(a) * me.walkX + Math.cos(a) * me.walkZ) * 0.11 + rand(memory) * 0.9;
      if (score > bestScore) {
        bestScore = score;
        memory.goalX = to.x;
        memory.goalZ = to.z;
      }
    }
  }
  if (me.coolIn > 0 || memory.actAim !== null) return;
  // Empurra quem está com o peso para longe, ou um vizinho para cima dele.
  if (near < 1.75 && me.safeIn <= 0 && rand(memory) < memory.nerve * 0.32) {
    planLunge(memory, me, threat, 0.25);
    return;
  }
  const decoy = state.players.find((q, i) => {
    if (i === index || !q.alive || q === threat || distance(q, me) > 1.6) return false;
    const toThreat = headingTo(threat.x - q.x, threat.z - q.z);
    return distance(q, threat) < 4 && Math.abs(wrapAngle(toThreat - headingTo(q.x - me.x, q.z - me.z))) < 0.7;
  });
  if (decoy && rand(memory) < memory.nerve * 0.4) planLunge(memory, me, decoy, 0.12);
}

function think(state: EletroimaState, index: number, memory: ImaBotMemory): void {
  const me = state.players[index]!;
  if (state.phase === 'chase') {
    if (state.holder === index) hunt(state, index, memory);
    else flee(state, index, memory, state.players[state.holder]!);
    return;
  }
  // Entre uma vítima e outra: espalha.
  const crowd = state.players.find((p, i) => i !== index && p.alive && distance(p, me) < 2.6);
  if (crowd) {
    memory.goalX = me.x + (me.x - crowd.x);
    memory.goalZ = me.z + (me.z - crowd.z);
  } else if (rand(memory) < 0.3) {
    memory.goalX = me.x + randRange(memory, -1.5, 1.5);
    memory.goalZ = me.z + randRange(memory, -1.5, 1.5);
  }
}

export function imaBotInput(state: EletroimaState, playerId: string, memory: ImaBotMemory): PlayerInput {
  const input: PlayerInput = { moveX: 0, moveZ: 0, aim: null, tilt: 0, action: false, push: false };
  const index = state.players.findIndex((p) => p.id === playerId);
  const me = state.players[index];
  if (!me?.alive || state.phase === 'intro' || state.phase === 'over') return input;

  memory.thinkIn -= SIM_DT;
  if (memory.thinkIn <= 0) {
    memory.thinkIn = randRange(memory, 0.12, 0.3);
    think(state, index, memory);
  }

  if (memory.actAim !== null) {
    memory.actIn -= SIM_DT;
    if (memory.actIn <= 0) {
      input.aim = wrapAngle(memory.actAim);
      input.action = !me.prevAction;
      memory.actAim = null;
    }
  }

  const goal = {
    x: Math.max(-C.ARENA.halfX + 0.6, Math.min(C.ARENA.halfX - 0.6, memory.goalX)),
    z: Math.max(-C.ARENA.halfZ + 0.6, Math.min(C.ARENA.halfZ - 0.6, memory.goalZ)),
  };
  if (distance(goal, me) > 0.3) {
    const { next } = route(me, goal);
    const d = distance(next, me) || 1;
    // Longe do perigo anda em vez de correr.
    const calm = state.phase === 'chase' && state.holder !== index && distance(state.players[state.holder]!, me) > 6.2;
    const pace = calm ? 0.45 : 1;
    input.moveX = ((next.x - me.x) / d) * pace;
    input.moveZ = ((next.z - me.z) / d) * pace;
  }
  return input;
}
