/** Medidas em metros e segundos. Cada pessoa tem uma esteira, que vem do fundo (z negativo) até ela. */
export const LANE_WIDTH = 3.1;
export const BELT = { startZ: -11, endZ: 2.4, halfX: 0.5, height: 0.92 } as const;
/** Trecho em cima da fornalha: aqui o botão abre o alçapão. */
export const GATE = { from: -0.7, to: 0.7 } as const;
/** Distância entre peças: uma de cada vez no alçapão, com esteira vazia entre elas. */
export const SPACING = 2.5;
/** O quanto a primeira peça já andou quando a esteira liga. */
export const HEAD_START = 4.6;

/** Peças por segundo no começo, e o quanto isso cresce a cada segundo. */
export const RATE = 0.72;
export const RATE_GROWTH = 0.03;
/** De tempos em tempos a esteira dispara. */
export const SURGE = { first: 13, every: 11, seconds: 2.6, boost: 0.4 } as const;

export const MAX_ERRORS = 3;
export const COOLDOWN = 0.13;
/**
 * Folga para um quadro, em segundos: apertar um instante antes espera ele chegar, e um instante depois ainda
 * vale. Sem ela, um tremor da rede na beirada do alçapão devolveria à esteira o que a pessoa já viu cair.
 */
export const EARLY = 0.1;
export const LATE = 0.06;
/** Quem viu o quadro já no alçapão tem este tempo para ele chegar também no relógio do anfitrião. */
export const SEEN = 0.5;

/** De quão longe do alçapão a corrente deixa ficar, com 0, 1, 2 e 3 erros. */
export const LEASH = [1.72, 1.5, 1.28, 1.05] as const;
export const STAND_Z = 0.1;

export const READY_SECONDS = 3.2;
/** Trava de segurança: aqui vence quem errou menos. */
export const RUN_SECONDS = 100;
export const OUTRO_SECONDS = 4.4;

/** Aparências de quadro e de ferramenta, e a partir de qual delas é pegadinha. */
export const LOOKS = 8;
export const FIRST_TRICK = 6;
/** As pegadinhas só começam depois que todos entenderam. */
export const TRICKS_AFTER = 7;
export const TRICK_CHANCE = 0.3;
