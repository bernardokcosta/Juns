//! As regras do JUNS: uma vez só, em um módulo que o servidor calcula e que a página usa para mostrar na hora o que a
//! pessoa faz. Nada aqui lê relógio, sorte, arquivo ou rede.

mod abi;
pub mod event;
pub mod fields;
pub mod ima;
pub mod input;
pub mod linha;
pub mod local;
pub mod math;
pub mod net;
pub mod page;
pub mod party;
pub mod rng;
pub mod room;
pub mod space;
pub mod triagem;
pub mod world;

/// Passos por segundo.
pub const HZ: u32 = 128;
pub const DT: f64 = 1.0 / HZ as f64;

/// Quanto a velocidade se aproxima da pedida a cada passo: 12 por segundo, com 60 passos.
pub const BLEND_RUN: f64 = 0.099_313_960_278_938_77;
/// O mesmo para a direção do corpo: 15 por segundo.
pub const BLEND_TURN: f64 = 0.126_153_870_003_939_4;

/// O que o atirador via vale até 200 ms no passado.
pub const REWIND_SHOT: u32 = 26;
/// Encostar, dar o bote e empurrar, até 100 ms: mais do que isso, quem fugiu acharia injusto.
pub const REWIND_TOUCH: u32 = 13;

/// Deixa pronto o que os bots deste minijogo vão precisar: a conta demora mais que um passo.
pub fn prepare(id: world::Id) {
    if id == world::Id::Linha {
        linha::bot::prepare();
    }
}

#[cfg(test)]
#[path = "../tests/golden.rs"]
mod golden;
