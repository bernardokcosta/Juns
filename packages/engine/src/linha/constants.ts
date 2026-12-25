import type { Block } from '../space';

/** Medidas em metros e segundos. A torre fica no fundo (z negativo) e a largada na frente. */
export const FIELD = { halfX: 8.75, startZ: 37 } as const;
/** Passou desta linha, chegou à torre. */
export const GOAL_Z = -35;
/** Olho do atirador, no alto da torre. */
export const EYE = { x: 0, y: 8.6, z: -38.4 } as const;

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
  cover('container', -5.6, 33.6, 1.6, 0.5, 2.6),
  cover('container', 0, 33.6, 1.6, 0.5, 2.6),
  cover('container', 5.6, 33.6, 1.6, 0.5, 2.6),
  cover('wall', -3.4, 28.4, 1.4, 0.3, 1.2),
  cover('car', 3.6, 27.6, 1.75, 0.8, 1.35),
  cover('pipe', -7.1, 24.6, 1.2, 0.5, 1.3),
  cover('container', 0.2, 23.2, 1.3, 0.9, 2.5),
  cover('wall', 6.7, 22.4, 1.3, 0.3, 1.2),
  cover('car', -3.9, 18.6, 1.75, 0.8, 1.35),
  cover('crates', 3.4, 17.6, 0.9, 0.7, 1.9),
  cover('crates', -7.4, 14.2, 0.8, 0.7, 1.9),
  cover('wall', 0, 13, 1.6, 0.3, 1.25),
  cover('container', 6.6, 12.2, 0.9, 1.3, 2.5),
  cover('pipe', -4.2, 8.4, 1.4, 0.5, 1.4),
  cover('car', 2.7, 7.6, 1.75, 0.8, 1.4),
  cover('crates', 7.5, 3.6, 0.8, 0.7, 1.9),
  cover('container', -1.2, 2.8, 1.3, 0.8, 2.4),
  cover('wall', -6.6, 1.8, 1.4, 0.3, 1.3),
  cover('wall', 3.4, -2.4, 1.5, 0.3, 1.4),
  cover('car', -4.3, -4.2, 1.75, 0.8, 1.5),
  cover('crates', 0.4, -7.6, 1, 0.7, 2),
  cover('pipe', 6.6, -8, 1.3, 0.6, 1.6),
  cover('container', -6.6, -10.2, 1.1, 0.8, 2.4),
  cover('car', 2.8, -13.2, 1.75, 0.8, 1.7),
  cover('wall', -2.7, -14.6, 1.3, 0.3, 1.8),
  cover('crates', 7.2, -17.4, 0.8, 0.7, 2.3),
  cover('crates', -6, -19.2, 0.9, 0.7, 2.3),
  cover('container', 0.3, -20, 1.2, 0.7, 2.5),
  cover('wall', 4.7, -23.4, 1.2, 0.35, 2.3),
  cover('wall', -3.9, -25, 1.2, 0.35, 2.4),
  cover('crates', 1.5, -28.6, 0.9, 0.7, 2.7),
  cover('container', -6.4, -29.4, 1, 0.7, 2.8),
  cover('container', 6.2, -29.6, 1, 0.7, 2.8),
];

export const RADIUS = 0.42;
export const RUN = 5.2;
/** Altura do corpo em pé, abaixado e no mergulho. Quem para de andar se abaixa sozinho. */
export const TALL = 1.75;
export const LOW = 0.95;
export const FLAT = 0.6;
export const CROUCH_RATE = 7;

export const DIVE_SPEED = 9.5;
export const DIVE_SECONDS = 0.42;
/** Tempo no chão depois do mergulho. */
export const DOWN_SECONDS = 0.46;
/** Quanto do embalo sobra a cada passo, escorregando de barriga. */
export const SLIDE = 0.88;
export const DIVE_COOLDOWN = 1.7;

/** Recarga pelo número de corredores: contra um só, ele precisa de tempo; contra cinco, o atirador precisa de tiros. */
const RELOADS = [7.6, 4.6, 3.1, 2.5, 2.1] as const;
export function reloadFor(runners: number): number {
  return RELOADS[Math.max(1, Math.min(RELOADS.length, runners)) - 1]!;
}

/** O fuzil começa descarregado: quem corre tem este tempo para sair da largada. */
export const FIRST_LOAD = 1.9;

/** Lugares de largada, sempre atrás de um contêiner, pelo número de corredores. */
export const START_Z = 35.6;
export const STARTS: readonly (readonly number[])[] = [
  [0],
  [-5.6, 5.6],
  [-5.6, 0, 5.6],
  [-5.6, -0.6, 0.6, 5.6],
  [-6.2, -5, 0, 5, 6.2],
];

/** Limites da mira: até as laterais e do pé da torre até a largada. */
export const YAW_LIMIT = 1.2;
export const PITCH_MIN = -1.2;
export const PITCH_MAX = -0.04;
/** A mira vai aonde a mão manda, no mesmo instante. O teto só impede atravessar o pátio em um passo. */
export const AIM_SPEED = 14;
export const SWAY = 0.0022;

/** Segundos até a coleira de quem não chegou explodir. */
export const RUN_SECONDS = 60;
export const READY_SECONDS = 3.4;
/** Da segunda vez em diante todos já conhecem a regra. */
export const NEXT_READY_SECONDS = 2.6;
export const END_SECONDS = 3.2;
/** Quando alguém chega: arrombar a porta, subir e empurrar leva mais tempo. */
export const ARRIVE_SECONDS = 5.4;
export const OUTRO_SECONDS = 3.4;

export const KILL_POINTS = 2;
/** Ninguém chegou à torre. */
export const CLEAR_POINTS = 2;
export const ARRIVE_POINTS = 3;
export const SPARED_POINTS = 1;
