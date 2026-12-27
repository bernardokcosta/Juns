import { hashSeed, rand, randRange } from '../rng';
import { SIM_DT, type PlayerInput } from '../types';
import * as C from './constants';
import { itemAt, itemZ, rateAt, type TriagemState } from './sim';

/** O bot olha a peça que chega, às vezes se engana, e aperta com o tempo de uma pessoa. */
export interface TriagemBotMemory {
  rng: number;
  /** 0 a 1: o quanto aguenta a pressa. */
  skill: number;
  /** Peça para a qual já se decidiu. */
  item: number;
  /** Onde a peça estará quando ele apertar, ou null para deixar passar. */
  pressAt: number | null;
}

export function createTriagemBot(seed: string | number): TriagemBotMemory {
  const memory: TriagemBotMemory = { rng: hashSeed(`triagem:${seed}`), skill: 0, item: -1, pressAt: null };
  memory.skill = rand(memory);
  return memory;
}

export function triagemBotInput(state: TriagemState, playerId: string, memory: TriagemBotMemory): PlayerInput {
  const input: PlayerInput = { moveX: 0, moveZ: 0, aim: null, tilt: 0, action: false, push: false };
  const me = state.players.find((p) => p.id === playerId);
  if (!me?.alive || state.phase !== 'run') return input;
  const rate = rateAt(state.t);
  const speed = rate * C.SPACING;
  if (memory.item !== me.next) {
    memory.item = me.next;
    const { burn, look } = itemAt(state.rng, me.next);
    // Acima de um certo ritmo o olho não acompanha.
    const rush = Math.max(0, rate - 1 - memory.skill * 0.45);
    const slip = 0.012 + (look >= C.FIRST_TRICK ? 0.07 : 0) + rush * 0.2;
    const wants = rand(memory) < slip ? !burn : burn;
    // Mira o meio do alçapão, com um erro em segundos que na esteira rápida vira distância.
    const wobble = (randRange(memory, -1, 1) + randRange(memory, -1, 1)) * (0.1 - memory.skill * 0.03);
    memory.pressAt = wants ? (C.GATE.from + C.GATE.to) / 2 - 0.1 + wobble * speed : null;
  }
  if (memory.pressAt === null || itemZ(state, me.next) + speed * SIM_DT < memory.pressAt) return input;
  if (me.coolIn > 0 || me.wait > 0 || me.prevAction) return input;
  input.action = true;
  // Se apertou cedo demais, tenta outra vez assim que notar.
  memory.pressAt += 0.16 * speed;
  return input;
}
