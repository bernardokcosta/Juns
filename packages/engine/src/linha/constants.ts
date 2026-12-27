import type { Block } from '../space';

/** Medidas em metros e segundos. A torre fica no fundo (z negativo) e a largada na frente. */
export const FIELD = { halfX: 12, startZ: 73 } as const;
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
  cover('container', -7.5, 69.6, 1.6, 0.5, 2.6),
  cover('container', 0, 69.6, 1.6, 0.5, 2.6),
  cover('container', 7.5, 69.6, 1.6, 0.5, 2.6),
  cover('wall', -10.4, 64.5, 1.51, 0.3, 1.2),
  cover('car', -4.3, 65, 1.81, 0.8, 1.35),
  cover('pipe', 4.2, 65.4, 1.22, 0.5, 1.3),
  cover('crates', 9.9, 65.8, 0.91, 0.7, 1.9),
  cover('car', -6.8, 60.6, 1.62, 0.8, 1.35),
  cover('wall', 0.2, 60.4, 1.44, 0.3, 1.2),
  cover('container', 8.4, 60.7, 1.18, 0.85, 2.5),
  cover('pipe', -9.6, 55.2, 1.21, 0.5, 1.3),
  cover('wall', -3, 54.3, 1.48, 0.3, 1.2),
  cover('crates', 4, 55.7, 0.94, 0.7, 1.9),
  cover('car', 9.1, 55.9, 1.78, 0.8, 1.35),
  cover('wall', -7.5, 51, 1.38, 0.3, 1.2),
  cover('pipe', 0, 49.6, 1.27, 0.5, 1.3),
  cover('container', 7.4, 50.1, 0.9, 1.3, 2.5),
  cover('wall', -10.6, 45.9, 1.33, 0.3, 1.2),
  cover('car', -3.4, 46, 1.76, 0.8, 1.35),
  cover('pipe', 3.2, 45.6, 1.35, 0.5, 1.3),
  cover('crates', 9.2, 44.8, 0.95, 0.7, 1.9),
  cover('car', -6.9, 40.6, 1.84, 0.8, 1.35),
  cover('wall', 0, 40.7, 1.45, 0.3, 1.2),
  cover('container', 7.2, 40.6, 0.9, 1.3, 2.5),
  cover('pipe', -9.5, 35.5, 1.3, 0.5, 1.3),
  cover('wall', -4.4, 36.7, 1.29, 0.3, 1.2),
  cover('crates', 2.9, 36.7, 0.91, 0.7, 1.9),
  cover('car', 9.2, 37.1, 1.62, 0.8, 1.35),
  cover('wall', -7.3, 30.7, 1.47, 0.3, 1.2),
  cover('pipe', -0.1, 32.4, 1.37, 0.5, 1.3),
  cover('container', 8.1, 31.4, 1.28, 0.85, 2.5),
  cover('wall', -9.5, 26.1, 1.35, 0.3, 1.2),
  cover('car', -3.5, 26.5, 1.63, 0.8, 1.35),
  cover('pipe', 3.8, 26.8, 1.33, 0.5, 1.3),
  cover('crates', 9.9, 27.3, 0.96, 0.7, 1.9),
  cover('car', -7.4, 22, 1.67, 0.8, 1.35),
  cover('wall', 0.2, 21.4, 1.36, 0.3, 1.25),
  cover('container', 8.4, 22.1, 1.22, 0.85, 2.5),
  cover('wall', -9.3, 17.1, 1.43, 0.3, 1.25),
  cover('crates', -4.2, 16.5, 0.87, 0.7, 1.9),
  cover('car', 4.3, 18, 1.67, 0.8, 1.35),
  cover('wall', 10.6, 17.5, 1.38, 0.3, 1.25),
  cover('container', -6.7, 13.4, 1.32, 0.85, 2.5),
  cover('crates', -0.7, 12.1, 0.96, 0.7, 1.9),
  cover('wall', 8.4, 12, 1.41, 0.3, 1.25),
  cover('car', -9.2, 8.3, 1.63, 0.8, 1.4),
  cover('container', -3.4, 7.5, 1.34, 0.85, 2.5),
  cover('pipe', 3.1, 8.3, 1.21, 0.5, 1.4),
  cover('wall', 9.4, 8.7, 1.46, 0.3, 1.3),
  cover('crates', -8.4, 3.1, 0.93, 0.7, 1.9),
  cover('car', -0.6, 3.5, 1.62, 0.8, 1.45),
  cover('wall', 6.9, 3.5, 1.45, 0.3, 1.3),
  cover('container', -11, -2.1, 0.9, 1.3, 2.5),
  cover('crates', -4.3, -2, 0.97, 0.7, 1.95),
  cover('wall', 3.9, -1.3, 1.35, 0.3, 1.35),
  cover('car', 9.1, -0.7, 1.71, 0.8, 1.45),
  cover('container', -8.5, -5.9, 1.27, 0.85, 2.5),
  cover('pipe', 0, -6.6, 1.23, 0.5, 1.6),
  cover('wall', 7.6, -5.8, 1.34, 0.3, 1.5),
  cover('crates', -9.6, -10.1, 0.83, 0.7, 2.1),
  cover('car', -3.1, -11.6, 1.83, 0.8, 1.65),
  cover('wall', 4.3, -10.3, 1.33, 0.3, 1.65),
  cover('container', 9.7, -11.4, 1.19, 0.85, 2.5),
  cover('crates', -8.1, -14.8, 0.93, 0.7, 2.25),
  cover('wall', 0.6, -15.4, 1.46, 0.3, 1.9),
  cover('container', 7.9, -15.4, 1.17, 0.85, 2.5),
  cover('wall', -9.3, -20.2, 1.51, 0.35, 2.15),
  cover('crates', -4, -21.1, 0.89, 0.7, 2.45),
  cover('wall', 3.4, -20.5, 1.35, 0.35, 2.15),
  cover('crates', 9.9, -19.7, 0.92, 0.7, 2.4),
  cover('wall', -8.2, -25.7, 1.41, 0.35, 2.4),
  cover('container', -0.7, -24.7, 1.21, 0.85, 2.65),
  cover('wall', 7, -24.1, 1.48, 0.35, 2.35),
  cover('crates', -9.5, -28.9, 0.92, 0.7, 2.7),
  cover('wall', -3.6, -29.1, 1.42, 0.35, 2.4),
  cover('crates', 3.8, -29.4, 0.95, 0.7, 2.7),
  cover('wall', 10.4, -30.1, 1.5, 0.35, 2.4),
];

export const RADIUS = 0.42;
export const RUN = 5.2;
/** O primeiro tiro fere: daí em diante a pessoa corre e mergulha com esta parte da velocidade. O segundo mata. */
export const HURT_RUN = 0.6;
export const HURT_DIVE = 0.8;

/** Distância em que dois corpos se encostam. Menor que a do corpo inteiro: dá para passar ombro a ombro. */
export const TOUCH = 0.6;
/** Quanto da sobra vai para quem está parado. O resto é de quem veio andando, que para ou desvia. */
export const YIELD = 0.06;
/** Velocidade com que dois parados um dentro do outro se afastam. */
export const PART = 0.9;

/** Empurrão: alcança quem está em volta, joga uns dois metros e deixa sem controle por um instante. */
export const PUSH_REACH = 1.45;
export const PUSH_SPEED = 11;
export const PUSH_FADE = 4.6;
export const PUSH_STUN = 0.42;
export const PUSH_COOLDOWN = 1.6;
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
const RELOADS = [14.9, 7.9, 5.5, 4.2, 3.35] as const;
export function reloadFor(runners: number): number {
  return RELOADS[Math.max(1, Math.min(RELOADS.length, runners)) - 1]!;
}

/** O fuzil começa descarregado: quem corre tem este tempo para sair da largada. */
export const FIRST_LOAD = 1.9;

/** Lugares de largada, sempre atrás de um contêiner, pelo número de corredores. */
export const START_Z = 71.6;
export const STARTS: readonly (readonly number[])[] = [
  [0],
  [-7.5, 7.5],
  [-7.5, 0, 7.5],
  [-7.5, -0.6, 0.6, 7.5],
  [-8.1, -6.9, 0, 6.9, 8.1],
];

/** Limites da mira: até as laterais e do pé da torre até a largada. */
export const YAW_LIMIT = 1.2;
export const PITCH_MIN = -1.2;
export const PITCH_MAX = -0.04;
/** A mira vai aonde a mão manda, no mesmo instante. O teto só impede atravessar o pátio em um passo. */
export const AIM_SPEED = 14;
export const SWAY = 0.0016;

/** Segundos até a coleira de quem não chegou explodir. */
export const RUN_SECONDS = 80;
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
