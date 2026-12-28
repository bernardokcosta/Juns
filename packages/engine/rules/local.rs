//! Uma partida calculada inteira na página: sozinho contra bots, ou bots jogando atrás do menu.

use crate::{
    event::Event,
    input::{IDLE, Input},
    party::{Party, Plan},
    world::{Bot, Game, Mix, Seen, Step, World},
};

pub struct Local {
    pub party: Party,
    pub world: World,
    before: Game,
    bots: Vec<Option<Bot>>,
    you: Option<usize>,
    inputs: Vec<Input>,
    pub is_settled: bool,
    pub events: Vec<Event>,
}

impl Local {
    /// `you` é o lugar da pessoa, se houver uma. Os outros são bots.
    pub fn new(plan: &Plan, players: usize, you: Option<usize>, seed: &str) -> Self {
        let party = Party::new(plan, players, seed);
        let world = Self::open(&party, players);
        let mut local = Self {
            before: world.game.clone(),
            world,
            party,
            bots: Vec::new(),
            you,
            inputs: vec![IDLE; players],
            is_settled: false,
            events: Vec::new(),
        };
        local.seat_bots();
        local
    }

    fn open(party: &Party, players: usize) -> World {
        World::new(party.next_game(), players, &party.round_seed(), party.poster())
    }

    fn seat_bots(&mut self) {
        let seed = self.party.round_seed();
        let id = self.world.game.id();
        crate::prepare(id);
        self.bots = (0..self.inputs.len())
            .map(|i| (Some(i) != self.you).then(|| Bot::new(id, &format!("{seed}:{i}"))))
            .collect();
    }

    pub fn next_round(&mut self) {
        if !self.is_settled || self.party.is_over() {
            return;
        }
        self.world = Self::open(&self.party, self.inputs.len());
        self.before = self.world.game.clone();
        self.is_settled = false;
        self.seat_bots();
    }

    /// Anda um passo com o que a pessoa está fazendo.
    pub fn step(&mut self, input: Input) {
        if self.is_settled {
            return;
        }
        for (i, (slot, bot)) in self.inputs.iter_mut().zip(&mut self.bots).enumerate() {
            *slot = match bot {
                // No cartaz ninguém pensa ainda.
                Some(bot) if self.world.hold == 0 => bot.input(&self.world.game, i),
                Some(_) => IDLE,
                None => Input { lag: 0, late: 0, ..input },
            };
        }
        self.before.clone_from(&self.world.game);
        self.world.step(&mut Step {
            inputs: &self.inputs,
            seen: &Seen::default(),
            predicts: None,
            events: &mut self.events,
        });
        if self.world.game.is_done() {
            self.party.settle(&self.world.game.ranking());
            self.is_settled = true;
        }
    }

    /// A partida entre o passo anterior e o último: `k` de 0 a 1.
    pub fn draw(&self, k: f64, out: &mut World) {
        out.clone_from(&self.world);
        if self.before.scene() != self.world.game.scene() {
            return;
        }
        for player in 0..out.game.players() {
            out.game.blend(player, &self.before, &self.world.game, Mix(k));
        }
        out.game.see(&self.before, &self.world.game, Mix(k), None);
        out.game.roll_to(Mix(k).number(self.before.travel(), self.world.game.travel()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn joga_a_partida_inteira_e_soma_o_xp() {
        let mut plan = Plan::default();
        plan.rounds.eletroima = 2;
        plan.rounds.triagem = 1;
        let mut local = Local::new(&plan, 3, Some(0), "9");
        let mut rounds = 0;
        while !local.party.is_over() {
            assert!(local.world.hold > 0 || local.party.next_spot().round > 0);
            for _ in 0..crate::HZ * 700 {
                local.step(IDLE);
            }
            assert!(local.is_settled);
            rounds += 1;
            local.next_round();
        }
        assert_eq!(rounds, 4);
        let xp: u32 = local.party.players.iter().map(|p| p.xp).sum();
        assert_eq!(xp, 3 * (100 + 40 + 10));
    }
}
