//! Medidas em metros e segundos. A torre fica no fundo (z negativo) e a largada na frente.

use crate::space::Block;

pub const FIELD_HALF_X: f64 = 12.0;
pub const FIELD_START_Z: f64 = 73.0;
/// Passou desta linha, chegou à torre.
pub const GOAL_Z: f64 = -35.0;
/// Olho do atirador, no alto da torre: x, altura e z.
pub const EYE: (f64, f64, f64) = (0.0, 8.6, -38.4);

#[derive(Clone, Copy, Debug, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Wall,
    Car,
    Container,
    Crates,
    Pipe,
}

#[derive(Clone, Copy, Debug, serde::Serialize)]
pub struct Cover {
    pub kind: Kind,
    #[serde(flatten)]
    pub block: Block,
    pub height: f64,
}

const fn cover(kind: Kind, x: f64, z: f64, half_x: f64, half_z: f64, height: f64) -> Cover {
    Cover { kind, block: Block { x, z, half_x, half_z }, height }
}

/// As baixas só escondem quem está abaixado. Perto da torre o tiro vem de cima, então lá as coberturas são mais altas.
pub const COVERS: [Cover; 77] = [
    cover(Kind::Container, -7.5, 69.6, 1.6, 0.5, 2.6),
    cover(Kind::Container, 0.0, 69.6, 1.6, 0.5, 2.6),
    cover(Kind::Container, 7.5, 69.6, 1.6, 0.5, 2.6),
    cover(Kind::Wall, -10.4, 64.5, 1.51, 0.3, 1.2),
    cover(Kind::Car, -4.3, 65.0, 1.81, 0.8, 1.35),
    cover(Kind::Pipe, 4.2, 65.4, 1.22, 0.5, 1.3),
    cover(Kind::Crates, 9.9, 65.8, 0.91, 0.7, 1.9),
    cover(Kind::Car, -6.8, 60.6, 1.62, 0.8, 1.35),
    cover(Kind::Wall, 0.2, 60.4, 1.44, 0.3, 1.2),
    cover(Kind::Container, 8.4, 60.7, 1.18, 0.85, 2.5),
    cover(Kind::Pipe, -9.6, 55.2, 1.21, 0.5, 1.3),
    cover(Kind::Wall, -3.0, 54.3, 1.48, 0.3, 1.2),
    cover(Kind::Crates, 4.0, 55.7, 0.94, 0.7, 1.9),
    cover(Kind::Car, 9.1, 55.9, 1.78, 0.8, 1.35),
    cover(Kind::Wall, -7.5, 51.0, 1.38, 0.3, 1.2),
    cover(Kind::Pipe, 0.0, 49.6, 1.27, 0.5, 1.3),
    cover(Kind::Container, 7.4, 50.1, 0.9, 1.3, 2.5),
    cover(Kind::Wall, -10.6, 45.9, 1.33, 0.3, 1.2),
    cover(Kind::Car, -3.4, 46.0, 1.76, 0.8, 1.35),
    cover(Kind::Pipe, 3.2, 45.6, 1.35, 0.5, 1.3),
    cover(Kind::Crates, 9.2, 44.8, 0.95, 0.7, 1.9),
    cover(Kind::Car, -6.9, 40.6, 1.84, 0.8, 1.35),
    cover(Kind::Wall, 0.0, 40.7, 1.45, 0.3, 1.2),
    cover(Kind::Container, 7.2, 40.6, 0.9, 1.3, 2.5),
    cover(Kind::Pipe, -9.5, 35.5, 1.3, 0.5, 1.3),
    cover(Kind::Wall, -4.4, 36.7, 1.29, 0.3, 1.2),
    cover(Kind::Crates, 2.9, 36.7, 0.91, 0.7, 1.9),
    cover(Kind::Car, 9.2, 37.1, 1.62, 0.8, 1.35),
    cover(Kind::Wall, -7.3, 30.7, 1.47, 0.3, 1.2),
    cover(Kind::Pipe, -0.1, 32.4, 1.37, 0.5, 1.3),
    cover(Kind::Container, 8.1, 31.4, 1.28, 0.85, 2.5),
    cover(Kind::Wall, -9.5, 26.1, 1.35, 0.3, 1.2),
    cover(Kind::Car, -3.5, 26.5, 1.63, 0.8, 1.35),
    cover(Kind::Pipe, 3.8, 26.8, 1.33, 0.5, 1.3),
    cover(Kind::Crates, 9.9, 27.3, 0.96, 0.7, 1.9),
    cover(Kind::Car, -7.4, 22.0, 1.67, 0.8, 1.35),
    cover(Kind::Wall, 0.2, 21.4, 1.36, 0.3, 1.25),
    cover(Kind::Container, 8.4, 22.1, 1.22, 0.85, 2.5),
    cover(Kind::Wall, -9.3, 17.1, 1.43, 0.3, 1.25),
    cover(Kind::Crates, -4.2, 16.5, 0.87, 0.7, 1.9),
    cover(Kind::Car, 4.3, 18.0, 1.67, 0.8, 1.35),
    cover(Kind::Wall, 10.6, 17.5, 1.38, 0.3, 1.25),
    cover(Kind::Container, -6.7, 13.4, 1.32, 0.85, 2.5),
    cover(Kind::Crates, -0.7, 12.1, 0.96, 0.7, 1.9),
    cover(Kind::Wall, 8.4, 12.0, 1.41, 0.3, 1.25),
    cover(Kind::Car, -9.2, 8.3, 1.63, 0.8, 1.4),
    cover(Kind::Container, -3.4, 7.5, 1.34, 0.85, 2.5),
    cover(Kind::Pipe, 3.1, 8.3, 1.21, 0.5, 1.4),
    cover(Kind::Wall, 9.4, 8.7, 1.46, 0.3, 1.3),
    cover(Kind::Crates, -8.4, 3.1, 0.93, 0.7, 1.9),
    cover(Kind::Car, -0.6, 3.5, 1.62, 0.8, 1.45),
    cover(Kind::Wall, 6.9, 3.5, 1.45, 0.3, 1.3),
    cover(Kind::Container, -11.0, -2.1, 0.9, 1.3, 2.5),
    cover(Kind::Crates, -4.3, -2.0, 0.97, 0.7, 1.95),
    cover(Kind::Wall, 3.9, -1.3, 1.35, 0.3, 1.35),
    cover(Kind::Car, 9.1, -0.7, 1.71, 0.8, 1.45),
    cover(Kind::Container, -8.5, -5.9, 1.27, 0.85, 2.5),
    cover(Kind::Pipe, 0.0, -6.6, 1.23, 0.5, 1.6),
    cover(Kind::Wall, 7.6, -5.8, 1.34, 0.3, 1.5),
    cover(Kind::Crates, -9.6, -10.1, 0.83, 0.7, 2.1),
    cover(Kind::Car, -3.1, -11.6, 1.83, 0.8, 1.65),
    cover(Kind::Wall, 4.3, -10.3, 1.33, 0.3, 1.65),
    cover(Kind::Container, 9.7, -11.4, 1.19, 0.85, 2.5),
    cover(Kind::Crates, -8.1, -14.8, 0.93, 0.7, 2.25),
    cover(Kind::Wall, 0.6, -15.4, 1.46, 0.3, 1.9),
    cover(Kind::Container, 7.9, -15.4, 1.17, 0.85, 2.5),
    cover(Kind::Wall, -9.3, -20.2, 1.51, 0.35, 2.15),
    cover(Kind::Crates, -4.0, -21.1, 0.89, 0.7, 2.45),
    cover(Kind::Wall, 3.4, -20.5, 1.35, 0.35, 2.15),
    cover(Kind::Crates, 9.9, -19.7, 0.92, 0.7, 2.4),
    cover(Kind::Wall, -8.2, -25.7, 1.41, 0.35, 2.4),
    cover(Kind::Container, -0.7, -24.7, 1.21, 0.85, 2.65),
    cover(Kind::Wall, 7.0, -24.1, 1.48, 0.35, 2.35),
    cover(Kind::Crates, -9.5, -28.9, 0.92, 0.7, 2.7),
    cover(Kind::Wall, -3.6, -29.1, 1.42, 0.35, 2.4),
    cover(Kind::Crates, 3.8, -29.4, 0.95, 0.7, 2.7),
    cover(Kind::Wall, 10.4, -30.1, 1.5, 0.35, 2.4),
];

pub const RADIUS: f64 = 0.42;
pub const RUN: f64 = 5.2;
/// O primeiro tiro fere: daí em diante a pessoa corre e mergulha com esta parte da velocidade. O segundo mata.
pub const HURT_RUN: f64 = 0.6;
pub const HURT_DIVE: f64 = 0.8;

/// Distância em que dois corpos se encostam. Menor que a do corpo inteiro: dá para passar ombro a ombro.
pub const TOUCH: f64 = 0.6;
/// Quanto da sobra vai para quem está parado. O resto é de quem veio andando, que para ou desvia.
pub const YIELD: f64 = 0.06;
/// Velocidade com que dois parados um dentro do outro se afastam.
pub const PART: f64 = 0.9;

/// Empurrão: alcança quem está em volta, joga uns dois metros e deixa sem controle por um instante.
pub const PUSH_REACH: f64 = 1.45;
pub const PUSH_SPEED: f64 = 11.0;
/// Quanto do empurrão sobra a cada passo: exp(-4,6 / 128).
pub const PUSH_KEEP: f64 = 0.964_700_585_385_568;
pub const PUSH_STUN: f64 = 0.42;
pub const PUSH_COOLDOWN: f64 = 1.6;
/// Altura do corpo em pé, abaixado e no mergulho. Quem para de andar se abaixa sozinho.
pub const TALL: f64 = 1.75;
pub const LOW: f64 = 0.95;
pub const FLAT: f64 = 0.6;
pub const CROUCH_RATE: f64 = 7.0;

pub const DIVE_SPEED: f64 = 9.5;
pub const DIVE_SECONDS: f64 = 0.42;
/// Tempo no chão depois do mergulho.
pub const DOWN_SECONDS: f64 = 0.46;
/// Quanto do embalo sobra a cada passo, escorregando de barriga: 0,88 a cada 60 avos de segundo.
pub const SLIDE: f64 = 0.941_838_094_958_110_8;
pub const DIVE_COOLDOWN: f64 = 1.7;

/// Recarga pelo número de corredores: contra um só, ele precisa de tempo; contra cinco, o atirador precisa de tiros.
const RELOADS: [f64; 5] = [14.9, 7.9, 5.5, 4.2, 3.35];
pub fn reload_for(runners: usize) -> f64 {
    RELOADS[runners.clamp(1, RELOADS.len()) - 1]
}

/// O fuzil começa descarregado: quem corre tem este tempo para sair da largada.
pub const FIRST_LOAD: f64 = 1.9;

/// Lugares de largada, sempre atrás de um contêiner, pelo número de corredores.
pub const START_Z: f64 = 71.6;
pub const STARTS: [&[f64]; 5] =
    [&[0.0], &[-7.5, 7.5], &[-7.5, 0.0, 7.5], &[-7.5, -0.6, 0.6, 7.5], &[-8.1, -6.9, 0.0, 6.9, 8.1]];

/// Limites da mira: até as laterais e do pé da torre até a largada.
pub const YAW_LIMIT: f64 = 1.2;
pub const PITCH_MIN: f64 = -1.2;
pub const PITCH_MAX: f64 = -0.04;
/// A mira vai aonde a mão manda, no mesmo instante. O teto, por passo, só impede atravessar o pátio de uma vez.
pub const AIM_STEP: f64 = 14.0 / 60.0;
pub const SWAY: f64 = 0.0016;

/// Segundos até a coleira de quem não chegou explodir.
pub const RUN_SECONDS: f64 = 80.0;
pub const READY_SECONDS: f64 = 3.4;
/// Da segunda vez em diante todos já conhecem a regra.
pub const NEXT_READY_SECONDS: f64 = 2.6;
pub const END_SECONDS: f64 = 3.2;
/// Quando alguém chega: arrombar a porta, subir e empurrar leva mais tempo.
pub const ARRIVE_SECONDS: f64 = 5.4;
pub const OUTRO_SECONDS: f64 = 3.4;

pub const KILL_POINTS: i32 = 2;
/// Ninguém chegou à torre.
pub const CLEAR_POINTS: i32 = 2;
pub const ARRIVE_POINTS: i32 = 3;
pub const SPARED_POINTS: i32 = 1;
