//! O bot só enxerga o que uma pessoa vê na tela e decide com atraso de reação. Ele devolve a mesma entrada de uma
//! pessoa: não tem atalho nas regras.

use std::sync::OnceLock;

use super::{Ima, Phase, Player, constants::*};
use crate::{
    input::{IDLE, Input},
    math::{TAU, cos, hypot, sin, ticks},
    rng::Rng,
    space::{Paths, Point, crosses, distance, heading_to, point, wrap_angle},
};

#[derive(Clone)]
pub struct Bot {
    rng: Rng,
    /// 0 a 1: vontade de dar bote e empurrar.
    nerve: f64,
    think_in: u32,
    goal: Point,
    prey: Option<usize>,
    /// Direção do bote, e quando.
    act: Option<(f64, u32)>,
}

fn paths() -> &'static Paths {
    static PATHS: OnceLock<Paths> = OnceLock::new();
    PATHS.get_or_init(|| Paths::new(BLOCKS, PLAYER_RADIUS, |_| true, f64::INFINITY))
}

fn near(a: &Player, b: &Player) -> f64 {
    distance(a.at, b.at)
}

impl Bot {
    pub fn new(seed: &str) -> Self {
        let mut rng = Rng::new(&format!("bot:{seed}"));
        let nerve = rng.range(0.3, 0.95);
        Self { rng, nerve, think_in: 0, goal: Point::default(), prey: None, act: None }
    }

    fn plan_lunge(&mut self, me: Point, at: Point, noise: f64) {
        if self.act.is_none() {
            let angle = heading_to(at.x - me.x, at.z - me.z) + self.rng.range(-noise, noise);
            self.act = Some((angle, ticks(self.rng.range(0.04, 0.18))));
        }
    }

    fn hunt(&mut self, game: &Ima, index: usize) {
        let me = &game.players[index];
        let mut best = None;
        let mut best_cost = f64::INFINITY;
        for (i, p) in game.players.iter().enumerate() {
            if i == index || !p.alive {
                continue;
            }
            let cornered = (ARENA.0 - p.at.x.abs()).min(ARENA.1 - p.at.z.abs());
            let safe = f64::from(p.safe) * crate::DT;
            let keep = if self.prey == Some(i) { 0.9 } else { 0.0 };
            let cost = paths().route(me.at, p.at).length + cornered * 0.35 + safe * 5.0 - keep + self.rng.roll() * 0.5;
            if cost < best_cost {
                best = Some(i);
                best_cost = cost;
            }
        }
        self.prey = best;
        let Some(prey) = best.map(|i| &game.players[i]) else { return };
        let d = near(prey, me);
        let lead = (d / 9.0).min(0.45);
        self.goal = point(prey.at.x + prey.walk.x * lead, prey.at.z + prey.walk.z * lead);
        if d < 2.6
            && paths().sees(me.at, prey.at)
            && prey.safe == 0
            && me.cool == 0
            && self.rng.roll() < 0.35 + self.nerve * 0.5
        {
            self.plan_lunge(me.at, self.goal, 0.18);
        }
    }

    fn flee(&mut self, game: &Ima, index: usize, holder: usize) {
        let me = &game.players[index];
        let threat = &game.players[holder];
        let gap = near(threat, me);
        // Longe do perigo só anda à toa, como quem espera.
        if gap > 6.2 {
            if distance(self.goal, me.at) < 0.6 || self.rng.roll() < 0.08 {
                self.goal = point(me.at.x + self.rng.range(-2.0, 2.0), me.at.z + self.rng.range(-1.6, 1.6));
            }
        } else {
            self.goal = self.way_out(me, threat);
        }
        if me.cool > 0 || self.act.is_some() {
            return;
        }
        // Empurra quem está com o peso para longe, ou um vizinho para cima dele.
        if gap < 1.75 && me.safe == 0 && self.rng.roll() < self.nerve * 0.32 {
            self.plan_lunge(me.at, threat.at, 0.25);
            return;
        }
        let decoy = game.players.iter().enumerate().find(|(i, q)| {
            if *i == index || *i == holder || !q.alive || near(q, me) > 1.6 {
                return false;
            }
            let to_threat = heading_to(threat.at.x - q.at.x, threat.at.z - q.at.z);
            let to_decoy = heading_to(q.at.x - me.at.x, q.at.z - me.at.z);
            near(q, threat) < 4.0 && wrap_angle(to_threat - to_decoy).abs() < 0.7
        });
        if let Some((_, decoy)) = decoy
            && self.rng.roll() < self.nerve * 0.4
        {
            self.plan_lunge(me.at, decoy.at, 0.12);
        }
    }

    fn way_out(&mut self, me: &Player, threat: &Player) -> Point {
        const WAYS: u32 = 14;
        let ahead = point(threat.at.x + threat.walk.x * 0.25, threat.at.z + threat.walk.z * 0.25);
        let mut best = self.goal;
        let mut best_score = f64::NEG_INFINITY;
        for n in 0..WAYS {
            let a = f64::from(n) / f64::from(WAYS) * TAU;
            let to = point(me.at.x + sin(a) * 2.4, me.at.z + cos(a) * 2.4);
            let room = (ARENA.0 - to.x.abs()).min(ARENA.1 - to.z.abs());
            let mut score = distance(to, ahead) * 1.5 + (room - 1.3).min(0.0) * 1.5
                - (to.x.abs() / ARENA.0 + to.z.abs() / ARENA.1) * 0.5;
            if BLOCKS.iter().any(|b| crosses(me.at, to, b, PLAYER_RADIUS)) {
                score -= 2.6;
            }
            if BLOCKS.iter().any(|b| crosses(ahead, to, b, PLAYER_RADIUS * 0.6)) {
                score += 1.1;
            }
            score += (sin(a) * me.walk.x + cos(a) * me.walk.z) * 0.11 + self.rng.roll() * 0.9;
            if score > best_score {
                best_score = score;
                best = to;
            }
        }
        best
    }

    fn think(&mut self, game: &Ima, index: usize) {
        if let (Phase::Chase, Some(holder)) = (game.phase, game.holder) {
            if holder == index {
                self.hunt(game, index)
            } else {
                self.flee(game, index, holder)
            }
            return;
        }
        // Entre uma vítima e outra: espalha.
        let me = &game.players[index];
        let crowd = game.players.iter().enumerate().find(|(i, p)| *i != index && p.alive && near(p, me) < 2.6);
        if let Some((_, crowd)) = crowd {
            self.goal = point(me.at.x * 2.0 - crowd.at.x, me.at.z * 2.0 - crowd.at.z);
        } else if self.rng.roll() < 0.3 {
            self.goal = point(me.at.x + self.rng.range(-1.5, 1.5), me.at.z + self.rng.range(-1.5, 1.5));
        }
    }

    pub fn input(&mut self, game: &Ima, index: usize) -> Input {
        let Some(me) = game.players.get(index).filter(|p| p.alive) else { return IDLE };
        if matches!(game.phase, Phase::Intro | Phase::Over) {
            return IDLE;
        }
        self.think_in = self.think_in.saturating_sub(1);
        if self.think_in == 0 {
            self.think_in = ticks(self.rng.range(0.12, 0.3));
            self.think(game, index);
        }

        let mut action = false;
        let mut aim = f64::NAN;
        if let Some((angle, wait)) = self.act.take() {
            if wait > 1 {
                self.act = Some((angle, wait - 1));
            } else {
                aim = wrap_angle(angle);
                action = !me.was_action;
            }
        }

        let goal =
            point(self.goal.x.clamp(-ARENA.0 + 0.6, ARENA.0 - 0.6), self.goal.z.clamp(-ARENA.1 + 0.6, ARENA.1 - 0.6));
        let mut input = IDLE;
        if distance(goal, me.at) > 0.3 {
            let next = paths().route(me.at, goal).next;
            let (dx, dz) = (next.x - me.at.x, next.z - me.at.z);
            let d = hypot(dx, dz).max(1e-9);
            // Longe do perigo anda em vez de correr.
            let calm = game.phase == Phase::Chase
                && game.holder.is_some_and(|holder| holder != index && near(&game.players[holder], me) > 6.2);
            let pace = if calm { 0.45 } else { 1.0 };
            input = Input::moving(dx / d * pace, dz / d * pace);
        }
        Input { action, ..input.aimed(aim, 0.0) }
    }
}
