//! O bot olha a peça que chega, às vezes se engana, e aperta com o tempo de uma pessoa.

use super::{Phase, Triagem, constants::*, item_at, item_z, rate_at};
use crate::{
    DT,
    input::{IDLE, Input},
    math::seconds,
    rng::Rng,
};

#[derive(Clone)]
pub struct Bot {
    rng: Rng,
    /// 0 a 1: o quanto aguenta a pressa.
    skill: f64,
    /// Peça para a qual já se decidiu.
    item: Option<i32>,
    /// Onde a peça estará quando ele apertar, ou nada para deixar passar.
    press_at: Option<f64>,
}

impl Bot {
    pub fn new(seed: &str) -> Self {
        let mut rng = Rng::new(&format!("triagem:{seed}"));
        let skill = rng.roll();
        Self { rng, skill, item: None, press_at: None }
    }

    pub fn input(&mut self, game: &Triagem, index: usize) -> Input {
        let Some(me) = game.players.get(index).filter(|p| p.alive) else { return IDLE };
        if game.phase != Phase::Run {
            return IDLE;
        }
        let rate = rate_at(seconds(game.t));
        let speed = rate * SPACING;
        if self.item != Some(me.next) {
            self.item = Some(me.next);
            let item = item_at(game.seed, me.next as usize);
            // Acima de um certo ritmo o olho não acompanha.
            let rush = (rate - 1.0 - self.skill * 0.45).max(0.0);
            let trick = if item.look >= FIRST_TRICK { 0.07 } else { 0.0 };
            let slips = self.rng.roll() < 0.012 + trick + rush * 0.2;
            // Mira o meio do alçapão, com um erro em segundos que na esteira rápida vira distância.
            let wobble = (self.rng.range(-1.0, 1.0) + self.rng.range(-1.0, 1.0)) * (0.1 - self.skill * 0.03);
            self.press_at = (item.burn != slips).then_some((GATE_FROM + GATE_TO) / 2.0 - 0.1 + wobble * speed);
        }
        let Some(press_at) = self.press_at else { return IDLE };
        let far = item_z(game.travel, me.next) + speed * DT < press_at;
        if far || me.cool > 0 || me.wait > 0 || me.was_action {
            return IDLE;
        }
        // Se apertou cedo demais, tenta outra vez assim que notar.
        self.press_at = Some(press_at + 0.16 * speed);
        Input { action: true, ..IDLE }
    }
}
