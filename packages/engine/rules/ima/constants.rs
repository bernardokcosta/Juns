//! Medidas em metros e segundos. O desenho usa os mesmos números da simulação.

use crate::space::{Block, Point, point};

/// O galpão é um retângulo; x para os lados, z para o fundo (negativo) e para a câmera.
pub const ARENA: (f64, f64) = (8.0, 5.6);

const fn block(x: f64, z: f64, half_x: f64, half_z: f64) -> Block {
    Block { x, z, half_x, half_z }
}

/// Obstáculos baixos: dão para contornar e despistar, sem beco sem saída.
pub const BLOCKS: [Block; 4] =
    [block(-3.9, -1.9, 1.05, 0.7), block(3.9, 1.9, 1.05, 0.7), block(4.1, -2.3, 0.6, 0.6), block(-4.1, 2.3, 0.6, 0.6)];

/// Boca do triturador, no meio da parede do fundo.
pub const CRUSHER: Point = point(0.0, -7.9);

pub const PLAYER_RADIUS: f64 = 0.42;
pub const RUN_SPEED: f64 = 5.2;
/// Quem está com o peso corre um pouco mais: senão nunca alcançaria ninguém.
pub const HOLDER_SPEED: f64 = 6.5;

/// Encostou a esta distância, o peso passa.
pub const TOUCH_RANGE: f64 = PLAYER_RADIUS * 2.0 + 0.08;
/// No bote, o alcance à frente é maior.
pub const LUNGE_REACH: f64 = 1.2;
pub const LUNGE_ARC: f64 = 1.0;
pub const LUNGE_SPEED: f64 = 12.0;
pub const LUNGE_SECONDS: f64 = 0.2;
pub const LUNGE_COOLDOWN: f64 = 1.15;
/// Depois do bote a pessoa fica lenta por um instante: errar custa.
pub const TIRED_SECONDS: f64 = 0.32;
pub const TIRED_FACTOR: f64 = 0.45;
pub const LUNGE_ASSIST_RAD: f64 = 0.6;
pub const LUNGE_ASSIST_RANGE: f64 = 3.2;

pub const SHOVE_KNOCKBACK: f64 = 10.0;
pub const SHOVE_STUN: f64 = 0.35;
/// Quanto do impulso de uma trombada sobra a cada passo: some com constante de um quinto de segundo.
pub const KNOCK_KEEP: f64 = 0.961_690_601_605_425_4;
/// Quem recebe o peso trava um instante, e quem passou não pode receber de volta.
pub const RECEIVE_STUN: f64 = 0.5;
pub const SAFE_SECONDS: f64 = 1.7;

pub const INTRO_SECONDS: f64 = 3.2;
pub const PICK_SECONDS: f64 = 1.6;
pub const STRIKE_SECONDS: f64 = 3.5;
pub const OUTRO_SECONDS: f64 = 3.6;

/// Menor e maior espera até o ímã ligar. Ninguém vê o tempo certo.
pub fn fuse_range(alive: usize) -> (f64, f64) {
    match alive {
        5.. => (6.0, 10.0),
        3..=4 => (8.0, 14.0),
        _ => (9.0, 16.0),
    }
}
