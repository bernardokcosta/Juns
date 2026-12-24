import type { Minigame } from '../types';
import { createImaBot, imaBotInput, type ImaBotMemory } from './bot';
import {
  createEletroima,
  eletroimaPlacements,
  stepEletroima,
  type EletroimaEvent,
  type EletroimaState,
} from './sim';
import { packEletroima, unpackEletroima } from './wire';

export const eletroima: Minigame<EletroimaState, EletroimaEvent, ImaBotMemory> = {
  id: 'eletroima',
  create: createEletroima,
  step: stepEletroima,
  placements: eletroimaPlacements,
  createBot: createImaBot,
  botInput: imaBotInput,
  pack: packEletroima,
  unpack: unpackEletroima,
};
