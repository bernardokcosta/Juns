//! Medidas em metros e segundos. Cada pessoa tem uma esteira, que vem do fundo (z negativo) até ela.

pub const LANE_WIDTH: f64 = 3.1;
pub const BELT_START_Z: f64 = -11.0;
pub const BELT_END_Z: f64 = 2.4;
pub const BELT_HALF_X: f64 = 0.5;
pub const BELT_HEIGHT: f64 = 0.92;
/// Trecho em cima da fornalha: aqui o botão abre o alçapão.
pub const GATE_FROM: f64 = -0.7;
pub const GATE_TO: f64 = 0.7;
/// Distância entre peças: uma de cada vez no alçapão, com esteira vazia entre elas.
pub const SPACING: f64 = 2.5;
/// O quanto a primeira peça já andou quando a esteira liga.
pub const HEAD_START: f64 = 4.6;

/// Peças por segundo no começo, e o quanto isso cresce a cada segundo.
pub const RATE: f64 = 0.72;
pub const RATE_GROWTH: f64 = 0.03;
/// De tempos em tempos a esteira dispara.
pub const SURGE_FIRST: f64 = 13.0;
pub const SURGE_EVERY: f64 = 11.0;
pub const SURGE_SECONDS: f64 = 2.6;
pub const SURGE_BOOST: f64 = 0.4;

pub const MAX_ERRORS: i32 = 3;
pub const COOLDOWN: f64 = 0.13;
/// Folga para um quadro, em segundos: apertar um instante antes espera ele chegar, e um instante depois ainda vale.
pub const EARLY: f64 = 0.1;
pub const LATE: f64 = 0.06;

/// De quão longe do alçapão a corrente deixa ficar, com 0, 1, 2 e 3 erros.
pub const LEASH: [f64; 4] = [1.72, 1.5, 1.28, 1.05];
pub const STAND_Z: f64 = 0.1;

pub const READY_SECONDS: f64 = 3.2;
/// Trava de segurança: aqui vence quem errou menos.
pub const RUN_SECONDS: f64 = 100.0;
pub const OUTRO_SECONDS: f64 = 4.4;

/// Aparências de quadro e de ferramenta, e a partir de qual delas é pegadinha.
pub const LOOKS: usize = 8;
pub const FIRST_TRICK: usize = 6;
/// As pegadinhas só começam depois que todos entenderam.
pub const TRICKS_AFTER: usize = 7;
pub const TRICK_CHANCE: f64 = 0.3;
