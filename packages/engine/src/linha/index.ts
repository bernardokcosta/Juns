import type { Minigame } from '../types';
import { createLinhaBot, linhaBotInput, type LinhaBotMemory } from './bot';
import { createLinha, LINHA_PHASES, linhaPlacements, predictLinha, stepLinha, type LinhaEvent, type LinhaState } from './sim';
import { packLinha, readLinhaEvent, unpackLinha } from './wire';

export const linha: Minigame<LinhaState, LinhaEvent, LinhaBotMemory> = {
  id: 'linha',
  rounds: 1,
  create: createLinha,
  step: stepLinha,
  predict: predictLinha,
  isOwnNow: (e, player) => (e.type === 'shot' || e.type === 'dive' || e.type === 'push') && e.player === player,
  mark: (s) => s.turn * LINHA_PHASES.length + LINHA_PHASES.indexOf(s.phase),
  readEvent: readLinhaEvent,
  placements: linhaPlacements,
  createBot: createLinhaBot,
  botInput: linhaBotInput,
  pack: packLinha,
  unpack: unpackLinha,
};
