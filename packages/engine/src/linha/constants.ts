import type { Block } from '../space';

/** Medidas em metros e segundos. A torre fica no fundo (z negativo) e a largada na frente. */
export const FIELD = { halfX: 7, startZ: 19.6 } as const;
/** Passou desta linha, chegou à torre. */
export const GOAL_Z = -17;
/** Olho do atirador, no alto da torre. */
export const EYE = { x: 0, y: 6.4, z: -20.4 } as const;

export interface Cover extends Block {
  height: number;
  kind: 'wall' | 'car' | 'container' | 'crates' | 'pipe';
}

const cover = (kind: Cover['kind'], x: number, z: number, halfX: number, halfZ: number, height: number): Cover => ({
  kind,
  x,
  z,
  halfX,
  halfZ,
  height,
});

/**
 * As baixas só escondem quem está abaixado. Perto da torre o tiro vem de cima, então
 * lá as coberturas são mais altas.
 */
export const COVERS: readonly Cover[] = [
  cover('container', -4.6, 16.4, 1.5, 0.5, 2.6),
  cover('container', 0, 16.4, 1.5, 0.5, 2.6),
  cover('container', 4.6, 16.4, 1.5, 0.5, 2.6),
  cover('wall', -3.1, 12.2, 1.3, 0.3, 1.2),
  cover('car', 3.2, 11.6, 1.75, 0.8, 1.35),
  cover('container', 0, 8, 1.2, 0.9, 2.5),
  cover('pipe', -5.2, 7.6, 1.2, 0.5, 1.2),
  cover('wall', 5.1, 7.2, 1.1, 0.3, 1.2),
  cover('car', -2.7, 3.6, 1.75, 0.8, 1.35),
  cover('crates', 3, 3.4, 0.8, 0.7, 1.9),
  cover('wall', 0.4, 0, 1.4, 0.3, 1.3),
  cover('crates', -5, -0.6, 0.8, 0.7, 1.9),
  cover('pipe', 5.2, -1, 1.1, 0.5, 1.4),
  cover('container', -2.5, -4.9, 1.1, 0.8, 2.3),
  cover('car', 2.9, -5.2, 1.75, 0.8, 1.6),
  cover('crates', 0, -9.4, 1, 0.7, 2.2),
  cover('wall', -4.9, -9, 1, 0.3, 2),
  cover('wall', 4.9, -9, 1, 0.3, 2),
  cover('crates', -2.7, -12.9, 0.8, 0.6, 2.4),
  cover('crates', 2.7, -12.9, 0.8, 0.6, 2.4),
];

export const RADIUS = 0.42;
export const RUN = 5.2;
/** Altura do corpo em pé, abaixado e no mergulho. Quem para de andar se abaixa sozinho. */
export const TALL = 1.75;
export const LOW = 0.95;
export const FLAT = 0.6;
export const CROUCH_RATE = 7;

export const DIVE_SPEED = 9.5;
export const DIVE_SECONDS = 0.38;
/** Tempo no chão depois do mergulho. */
export const DOWN_SECONDS = 0.35;
export const DIVE_COOLDOWN = 1.7;

/** Recarga pelo número de corredores: contra um só, ele precisa de tempo; contra cinco, o atirador precisa de tiros. */
const RELOADS = [4.6, 3.3, 2.5, 1.9, 1.5] as const;
export function reloadFor(runners: number): number {
  return RELOADS[Math.max(1, Math.min(RELOADS.length, runners)) - 1]!;
}

/** O fuzil começa descarregado: quem corre tem este tempo para sair da largada. */
export const FIRST_LOAD = 1.9;

/** Lugares de largada, sempre atrás de um contêiner, pelo número de corredores. */
export const START_Z = 18.3;
export const STARTS: readonly (readonly number[])[] = [
  [0],
  [-4.6, 4.6],
  [-4.6, 0, 4.6],
  [-4.6, -0.6, 0.6, 4.6],
  [-5.1, -4, 0, 4, 5.1],
];

/** Limites da mira: até as laterais e do pé da torre até a largada. */
export const YAW_LIMIT = 0.8;
export const PITCH_MIN = -1.05;
export const PITCH_MAX = -0.05;
/** A arma é pesada: a mira persegue o comando em vez de saltar. */
export const AIM_RATE = 16;
export const AIM_SPEED = 1.7;
export const SWAY = 0.0035;

/** Segundos até a coleira de quem não chegou explodir. */
export const RUN_SECONDS = 40;
export const READY_SECONDS = 3.4;
/** Da segunda vez em diante todos já conhecem a regra. */
export const NEXT_READY_SECONDS = 2.6;
export const END_SECONDS = 3.2;
export const OUTRO_SECONDS = 3.4;

export const KILL_POINTS = 2;
/** Ninguém chegou à torre. */
export const CLEAR_POINTS = 2;
export const ARRIVE_POINTS = 3;
export const SPARED_POINTS = 1;
