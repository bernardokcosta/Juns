/** Medidas em metros e segundos. O desenho usa os mesmos números da simulação. */

/** O galpão é um retângulo; x para os lados, z para o fundo (negativo) e para a câmera. */
export const ARENA = { halfX: 8, halfZ: 5.6 } as const;

export interface Block {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
}

/** Obstáculos baixos: dão para contornar e despistar, sem beco sem saída. */
export const BLOCKS: readonly Block[] = [
  { x: -3.9, z: -1.9, halfX: 1.05, halfZ: 0.7 },
  { x: 3.9, z: 1.9, halfX: 1.05, halfZ: 0.7 },
  { x: 4.1, z: -2.3, halfX: 0.6, halfZ: 0.6 },
  { x: -4.1, z: 2.3, halfX: 0.6, halfZ: 0.6 },
];

/** Boca do triturador, no meio da parede do fundo. */
export const CRUSHER = { x: 0, z: -7.9 } as const;

export const PLAYER_RADIUS = 0.42;
export const RUN_SPEED = 5.2;
/** Quem está com o peso corre um pouco mais: senão nunca alcançaria ninguém. */
export const HOLDER_SPEED = 6.5;

/** Encostou a esta distância, o peso passa. */
export const TOUCH_RANGE = PLAYER_RADIUS * 2 + 0.08;
/** No bote, o alcance à frente é maior. */
export const LUNGE_REACH = 1.2;
export const LUNGE_ARC = 1.0;
export const LUNGE_SPEED = 12;
export const LUNGE_SECONDS = 0.2;
export const LUNGE_COOLDOWN = 1.15;
/** Depois do bote a pessoa fica lenta por um instante: errar custa. */
export const TIRED_SECONDS = 0.32;
export const TIRED_FACTOR = 0.45;
export const LUNGE_ASSIST_RAD = 0.6;
export const LUNGE_ASSIST_RANGE = 3.2;

export const SHOVE_KNOCKBACK = 10;
export const SHOVE_STUN = 0.35;
/** Quem recebe o peso trava um instante, e quem passou não pode receber de volta. */
export const RECEIVE_STUN = 0.5;
export const SAFE_SECONDS = 1.7;

export const INTRO_SECONDS = 3.2;
export const PICK_SECONDS = 1.6;
export const STRIKE_SECONDS = 3.5;
export const OUTRO_SECONDS = 3.6;

/** Menor e maior espera até o ímã ligar. Ninguém vê o tempo certo. */
export function fuseRange(alive: number): readonly [number, number] {
  if (alive >= 5) return [6, 10];
  if (alive >= 3) return [8, 14];
  return [9, 16];
}
