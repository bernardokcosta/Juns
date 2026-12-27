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
  /** Inclinação da mira em radianos, negativa para baixo. Só vale para quem mira em primeira pessoa. */
  tilt: number;
  /** O botão principal. Vale a borda de subida, como no outro. */
  action: boolean;
  /** Empurrar quem está perto. Só a Linha de Tiro usa. */
  push: boolean;
}

export const IDLE_INPUT: Readonly<PlayerInput> = {
  moveX: 0,
  moveZ: 0,
  aim: null,
  tilt: 0,
  action: false,
  push: false,
};

export type InputMap = Readonly<Record<string, PlayerInput | undefined>>;

/** Todo estado de minijogo é JSON puro. */
export interface MinigameState {
  tick: number;
  phase: string;
  /** true quando a rodada acabou e a animação final já passou. */
  done: boolean;
}

export interface MinigameEvent {
  type: string;
}

export type MinigameId = 'eletroima' | 'linha' | 'triagem';

export interface Minigame<S extends MinigameState, E extends MinigameEvent, M> {
  id: MinigameId;
  /** Quantas rodadas equilibram a duração com a dos outros minijogos. */
  rounds: number;
  create(playerIds: readonly string[], seed: string | number): S;
  /** Avança um passo fixo de SIM_DT e devolve o que aconteceu nele. */
  step(state: S, inputs: InputMap): E[];
  /**
   * O passo de um convidado, à frente do anfitrião: anda e reage igual, mas não decide
   * morte, pontos nem vitória. Muda o estado sem nunca deixá-lo inválido para `step`.
   */
  predict(state: S, inputs: InputMap): E[];
  /** Acrescenta ao toque o que a pessoa via quando apertou, para um tremor da rede não mudar o que ela fez. */
  claim?(state: S, player: number, input: PlayerInput): PlayerInput;
  /** Eventos da própria pessoa que o convidado mostra na hora, sem esperar o anfitrião. */
  isOwnNow(event: E, player: number): boolean;
  /** Número que cresce a cada troca de fase. */
  mark(state: S): number;
  /** Lê um evento vindo da rede. Devolve null ou lança erro se não servir. */
  readEvent(data: unknown, players: number): E | null;
  /** Ids do 1º ao último lugar. Só faz sentido com `done`. */
  placements(state: S): string[];
  createBot(seed: string | number): M;
  botInput(state: S, playerId: string, memory: M): PlayerInput;
  /** Versão curta do estado para a rede: listas de números, com 3 casas. */
  pack(state: S): unknown;
  /** Refaz o estado. Lança erro se `data` não for um pacote válido. */
  unpack(data: unknown, playerIds: readonly string[]): S;
}
