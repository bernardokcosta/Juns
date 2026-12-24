import { hashSeed, rand, randRange } from '../rng';
import { SIM_DT, type PlayerInput } from '../types';
import * as C from './constants';
import { headingTo, metalOf, postHolder, wrapAngle, type EletroimaState, type ImaPlayer } from './sim';

/**
 * O bot só enxerga o que um jogador vê na tela e decide com atraso de reação.
 * Ele devolve o mesmo PlayerInput de uma pessoa: não tem atalho nas regras.
 */
export interface ImaBotMemory {
  rng: number;
  /** 0 a 1: vontade de brigar em vez de só sobreviver. */
  nerve: number;
  thinkIn: number;
  goalX: number;
  goalZ: number;
  hold: boolean;
  /** Direção para agir assim que puder, ou null. */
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
    hold: false,
    actAim: null,
    actIn: 0,
  };
  memory.nerve = randRange(memory, 0.25, 0.95);
  return memory;
}

function distanceTo(a: { x: number; z: number }, b: { x: number; z: number }): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function planAct(memory: ImaBotMemory, me: ImaPlayer, at: { x: number; z: number }, noise: number): void {
  if (memory.actAim !== null) return;
  memory.actAim = headingTo(at.x - me.x, at.z - me.z) + randRange(memory, -noise, noise);
  memory.actIn = randRange(memory, 0.05, 0.22);
}

function think(state: EletroimaState, index: number, memory: ImaBotMemory): void {
  const me = state.players[index]!;
  const { magnet } = state;
  const rivals = state.players
    .filter((p, i) => i !== index && p.alive)
    .sort((a, b) => distanceTo(a, me) - distanceTo(b, me));
  const nearest = rivals[0];
  if (!nearest) {
    memory.hold = false;
    memory.goalX = 0;
    memory.goalZ = 0;
    return;
  }
  const near = distanceTo(nearest, me);
  const metal = metalOf(me);
  const canShove = me.carry < 0 && me.shoveIn <= 0;

  const freePost = state.posts
    .map((post, i) => ({ post, i }))
    .filter(({ post, i }) => post.up && (postHolder(state, i) < 0 || i === me.post))
    .sort((a, b) => distanceTo(a.post, me) - distanceTo(b.post, me))[0];
  const goTo = (p: { x: number; z: number }) => {
    memory.goalX = p.x;
    memory.goalZ = p.z;
  };
  const fleeMagnet = () => {
    // Foge escorregando pela grade, em vez de ficar preso num canto.
    const away = headingTo(me.x - magnet.x, me.z - magnet.z);
    const r = C.ARENA_RADIUS - 0.8;
    let x = me.x + Math.sin(away) * 4;
    let z = me.z + Math.cos(away) * 4;
    const d = Math.hypot(x, z);
    if (d > r) {
      x *= r / d;
      z *= r / d;
    }
    goTo({ x, z });
  };

  memory.hold = false;

  if (magnet.phase === 'aim' || magnet.phase === 'pull') {
    const targeted = magnet.phase === 'aim' && magnet.target === index;
    const danger = distanceTo(me, magnet) < C.pullRadius(magnet.cycle) + 1;

    if (magnet.phase === 'aim' && me.carry >= 0) {
      planAct(memory, me, nearest, 0.4);
    } else if (canShove && me.post < 0 && near < C.SHOVE_RANGE * 0.92) {
      if (rand(memory) < memory.nerve * (me.stuck.length > 0 ? 0.8 : 0.2)) planAct(memory, me, nearest, 0.1);
    }

    if (me.post >= 0) {
      memory.hold = danger || magnet.phase === 'aim';
      return;
    }
    if (targeted && me.stuck.length > 0 && !magnet.locked && near < 3 && memory.nerve > 0.4) {
      goTo(nearest);
      return;
    }
    if (freePost && (danger || targeted) && distanceTo(freePost.post, me) < 5.5 && me.grip > 0.25) {
      goTo(freePost.post);
      memory.hold = true;
      return;
    }
    const holder = rivals.find((r) => r.post >= 0 && distanceTo(r, me) < 3);
    if (danger && metal >= 2 && holder && canShove) {
      goTo(holder);
      return;
    }
    if (danger) fleeMagnet();
    else goTo(me);
    return;
  }

  // Coleta: arremessar em quem já está carregado rende mais.
  if (me.carry >= 0) {
    const victim = rivals.reduce((best, r) => {
      const score = metalOf(r) * 1.6 - distanceTo(r, me) * 0.45;
      return score > metalOf(best) * 1.6 - distanceTo(best, me) * 0.45 ? r : best;
    }, nearest);
    const d = distanceTo(victim, me);
    if (d < 5.5) planAct(memory, me, victim, 0.16 + d * 0.06);
    goTo(victim);
    return;
  }
  if (canShove && near < C.SHOVE_RANGE * 0.9 && rand(memory) < memory.nerve * (me.stuck.length > 0 ? 0.5 : 0.08)) {
    planAct(memory, me, nearest, 0.1);
  }
  if (me.stuck.length >= 2 && near < 5) {
    goTo(nearest);
    return;
  }
  const scrap = state.scraps
    .filter((s) => s.mode === 'floor')
    .sort((a, b) => distanceTo(a, me) - distanceTo(b, me))[0];
  if (scrap) {
    goTo(scrap);
    if (distanceTo(scrap, me) < C.PICKUP_RANGE * 0.7) planAct(memory, me, scrap, 0);
    return;
  }
  goTo({ x: me.x + randRange(memory, -2, 2), z: me.z + randRange(memory, -2, 2) });
}

export function imaBotInput(state: EletroimaState, playerId: string, memory: ImaBotMemory): PlayerInput {
  const input: PlayerInput = { moveX: 0, moveZ: 0, aim: null, action: false, hold: false };
  const index = state.players.findIndex((p) => p.id === playerId);
  const me = state.players[index];
  if (!me?.alive || state.magnet.phase === 'intro') return input;

  memory.thinkIn -= SIM_DT;
  if (memory.thinkIn <= 0) {
    memory.thinkIn = randRange(memory, 0.14, 0.34);
    think(state, index, memory);
  }

  input.hold = memory.hold;
  if (memory.actAim !== null) {
    memory.actIn -= SIM_DT;
    if (memory.actIn <= 0) {
      input.aim = wrapAngle(memory.actAim);
      input.action = !me.prevAction;
      memory.actAim = null;
    }
  }

  const dx = memory.goalX - me.x;
  const dz = memory.goalZ - me.z;
  const d = Math.hypot(dx, dz);
  if (d > 0.35) {
    let mx = dx / d;
    let mz = dz / d;
    // Contorna postes no caminho, menos o que ele quer agarrar.
    for (const post of state.posts) {
      if (!post.up || Math.hypot(post.x - memory.goalX, post.z - memory.goalZ) < 0.9) continue;
      const px = me.x - post.x;
      const pz = me.z - post.z;
      const pd = Math.hypot(px, pz);
      if (pd < 1.1 && pd > 1e-6 && mx * px + mz * pz < 0) {
        const side = mx * pz - mz * px > 0 ? 1 : -1;
        mx += (pz / pd) * side * 0.9;
        mz += (-px / pd) * side * 0.9;
      }
    }
    const length = Math.hypot(mx, mz) || 1;
    input.moveX = mx / length;
    input.moveZ = mz / length;
  }
  return input;
}
