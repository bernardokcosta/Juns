import { eletroima } from './eletroima/index';
import type { EletroimaEvent, EletroimaState } from './eletroima/sim';
import { linha } from './linha/index';
import type { LinhaEvent, LinhaState } from './linha/sim';
import { triagem } from './triagem/index';
import type { TriagemEvent, TriagemState } from './triagem/sim';
import type { Minigame, MinigameId } from './types';

export type AnyState = EletroimaState | LinhaState | TriagemState;
export type AnyEvent = EletroimaEvent | LinhaEvent | TriagemEvent;
/** Quem guarda a partida não precisa saber qual é o minijogo: só devolve o estado que ele mesmo criou. */
export type AnyMinigame = Minigame<AnyState, AnyEvent, unknown>;

export const MINIGAMES: Readonly<Record<MinigameId, AnyMinigame>> = {
  eletroima: eletroima as unknown as AnyMinigame,
  linha: linha as unknown as AnyMinigame,
  triagem: triagem as unknown as AnyMinigame,
};

export const MINIGAME_IDS = Object.keys(MINIGAMES) as readonly MinigameId[];

export function isMinigameId(id: unknown): id is MinigameId {
  return MINIGAME_IDS.includes(id as MinigameId);
}
