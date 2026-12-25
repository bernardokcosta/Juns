import type { Minigame } from '../types';
import { createTriagemBot, triagemBotInput, type TriagemBotMemory } from './bot';
import { claimTriagem, createTriagem, predictTriagem, stepTriagem, TRIAGEM_PHASES, triagemPlacements, type TriagemEvent, type TriagemState } from './sim';
import { packTriagem, readTriagemEvent, unpackTriagem } from './wire';

export const triagem: Minigame<TriagemState, TriagemEvent, TriagemBotMemory> = {
  id: 'triagem',
  rounds: 3,
  create: createTriagem,
  step: stepTriagem,
  predict: predictTriagem,
  claim: claimTriagem,
  isOwnNow: (e, player) => (e.type === 'burn' || e.type === 'pull') && e.player === player,
  mark: (s) => TRIAGEM_PHASES.indexOf(s.phase),
  readEvent: readTriagemEvent,
  placements: triagemPlacements,
  createBot: createTriagemBot,
  botInput: triagemBotInput,
  pack: packTriagem,
  unpack: unpackTriagem,
};
