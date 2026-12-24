import type { Minigame } from '../types';
import { createImaBot, imaBotInput, type ImaBotMemory } from './bot';
import {
  createEletroima,
  eletroimaPlacements,
  IMA_PHASES,
  predictEletroima,
  stepEletroima,
  type EletroimaEvent,
  type EletroimaState,
} from './sim';
import { packEletroima, readImaEvent, unpackEletroima } from './wire';

export const eletroima: Minigame<EletroimaState, EletroimaEvent, ImaBotMemory> = {
  id: 'eletroima',
  rounds: 3,
  create: createEletroima,
  step: stepEletroima,
  predict: predictEletroima,
  // O próprio bote aparece na hora, sem esperar a resposta do anfitrião.
  isOwnNow: (e, player) => e.type === 'lunge' && e.player === player,
  mark: (s) => s.cycle * IMA_PHASES.length + IMA_PHASES.indexOf(s.phase),
  readEvent: readImaEvent,
  placements: eletroimaPlacements,
  createBot: createImaBot,
  botInput: imaBotInput,
  pack: packEletroima,
  unpack: unpackEletroima,
};
