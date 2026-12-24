/** Contrato comum a todos os minijogos. */

export const SIM_HZ = 60;
export const SIM_DT = 1 / SIM_HZ;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 6;

/** O que um jogador (gente ou bot) está fazendo neste instante. */
export interface PlayerInput {
  /** Direção de movimento no plano do chão, módulo até 1. */
  moveX: number;
  moveZ: number;
  /** Direção da mira em radianos, ou null para usar a direção do corpo. */
  aim: number | null;
  /** Botão de ação: pegar, arremessar ou empurrar. Vale a borda de subida. */
  action: boolean;
  /** Botão de segurar. Vale enquanto apertado. */
  hold: boolean;
}

export const IDLE_INPUT: Readonly<PlayerInput> = {
  moveX: 0,
  moveZ: 0,
  aim: null,
  action: false,
  hold: false,
};

export type InputMap = Readonly<Record<string, PlayerInput | undefined>>;

/** Todo estado de minijogo é JSON puro. */
export interface MinigameState {
  tick: number;
  /** true quando a rodada acabou e a animação final já passou. */
  done: boolean;
}

export interface Minigame<S extends MinigameState, E, M> {
  id: string;
  create(playerIds: readonly string[], seed: string | number): S;
  /** Avança um passo fixo de SIM_DT e devolve o que aconteceu nele. */
  step(state: S, inputs: InputMap): E[];
  /** Ids do 1º ao último lugar. Só faz sentido com `done`. */
  placements(state: S): string[];
  createBot(seed: string | number): M;
  botInput(state: S, playerId: string, memory: M): PlayerInput;
  /** Versão curta do estado para a rede: listas de números, com 3 casas. */
  pack(state: S): unknown;
  /** Refaz o estado. Lança erro se `data` não for um pacote válido. */
  unpack(data: unknown, playerIds: readonly string[]): S;
}
