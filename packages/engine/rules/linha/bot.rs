//! O bot só usa o que uma pessoa vê: corpos à mostra, laser e recarga.

use std::sync::OnceLock;

use super::{Linha, Phase, Player, aim_at, constants::*, exposed, trace};
use crate::{
    DT, HZ,
    input::{IDLE, Input},
    math::{hypot, per_tick, seconds, ticks},
    rng::Rng,
    space::{Goal, Paths, Point, distance, point, wrap_angle},
    world::Seen,
};

#[derive(Clone)]
pub struct Bot {
    rng: Rng,
    /// 0 a 1: disposição para se expor.
    nerve: f64,
    turn: Option<i32>,
    /// Faixa do pátio por onde pretende subir nesta vez.
    lane: f64,
    /// Cobertura para onde vai, ou a torre.
    goal: Point,
    spot: Option<usize>,
    /// Segundos parado na cobertura atual e quanto aguenta esperar.
    waited: f64,
    patience: f64,
    going: bool,
    /// Segundos correndo sem sair do lugar, e onde estava no passo anterior: há alguém na frente.
    stuck: f64,
    was: Point,
    /// Próxima quina do caminho, recalculada algumas vezes por segundo, e o comprimento dele.
    next: Point,
    length: f64,
    route_in: u32,
    /// Atirador: alvo, erro da mira em metros e tempo com ele na mira.
    target: Option<usize>,
    err: (f64, f64),
    err_in: u32,
    settled: f64,
    reaction: f64,
}

struct Yard {
    paths: Paths,
    /// Lugares atrás das coberturas onde uma pessoa abaixada fica fora da mira.
    spots: Vec<Goal>,
}

fn in_field(p: Point) -> bool {
    p.x.abs() < FIELD_HALF_X - RADIUS && p.z < FIELD_START_Z - RADIUS
}

fn yard() -> &'static Yard {
    static YARD: OnceLock<Yard> = OnceLock::new();
    YARD.get_or_init(|| {
        let paths = Paths::new(COVERS.iter().map(|c| c.block), RADIUS, in_field, 24.0);
        let hidden = |p: Point| [0.0, -0.2, 0.2].iter().all(|dx| !exposed(point(p.x + dx, p.z), LOW));
        let spots = COVERS
            .iter()
            .flat_map(|Cover { block: b, .. }| {
                [-0.5, 0.0, 0.5].map(|k| point(b.x + b.half_x * k, b.z + b.half_z + RADIUS + 0.12))
            })
            .filter(|p| in_field(*p) && hidden(*p))
            .map(|p| paths.goal(p))
            .collect();
        Yard { paths, spots }
    })
}

/// Deixa o mapa dos caminhos pronto: a conta demora mais que um passo.
pub fn prepare() {
    yard();
}

/// O braço do bot persegue o alvo com atraso: a cada passo anda esta parte do que falta (34 por segundo, com 60 passos).
const ARM_BLEND: f64 = 0.324_289_981_267_791_4;
/// E não gira mais depressa do que isto, em radianos por segundo.
const ARM_SPEED: f64 = 3.4;
fn swing(from: f64, to: f64) -> f64 {
    let most = ARM_SPEED * DT;
    from + (wrap_angle(to - from) * ARM_BLEND).clamp(-most, most)
}

const TOWER: f64 = GOAL_Z - 0.2;
const WIDE: f64 = FIELD_HALF_X - 1.0;
/// Mais perto do que isto, dois dividem a mesma cobertura.
const CROWD: f64 = 1.9;
/// Quanto pesa cada metro fora da própria faixa.
const LANE_PULL: f64 = 0.5;

/// Quantos já estão nesta cobertura ou correm para ela, até onde dá para ver.
fn crowd_at(game: &Linha, index: usize, spot: Point) -> usize {
    let shooter = game.shooter();
    let there = |(i, p): &(usize, &Player)| {
        if *i == index || *i == shooter || !p.alive {
            return false;
        }
        let d = distance(p.at, spot);
        if d < CROWD {
            return true;
        }
        let speed = hypot(p.walk.x, p.walk.z);
        speed > 1.0 && d < 9.0 && ((spot.x - p.at.x) * p.walk.x + (spot.z - p.at.z) * p.walk.z) / (d * speed) > 0.93
    };
    game.players.iter().enumerate().filter(there).count()
}

impl Bot {
    pub fn new(seed: &str) -> Self {
        let mut rng = Rng::new(&format!("linha:{seed}"));
        let nerve = rng.roll();
        Self {
            rng,
            nerve,
            turn: None,
            lane: 0.0,
            goal: Point::default(),
            spot: None,
            waited: 0.0,
            patience: 1.0,
            going: false,
            stuck: 0.0,
            was: Point::default(),
            next: Point::default(),
            length: 0.0,
            route_in: 0,
            target: None,
            err: (0.0, 0.0),
            err_in: 0,
            settled: 0.0,
            reaction: 0.5,
        }
    }

    fn chance(&mut self, at_60: f64) -> bool {
        self.rng.roll() < per_tick(at_60)
    }

    /// Quem larga à esquerda sobe pela esquerda, e assim por diante: cada um tem a sua faixa.
    fn pick_lane(&mut self, game: &Linha, index: usize) {
        let shooter = game.shooter();
        let me = game.players[index].at;
        let is_left = |(i, p): &(usize, &Player)| *i != shooter && (p.at.x < me.x || (p.at.x == me.x && *i < index));
        let left = game.players.iter().enumerate().filter(is_left).count();
        self.lane = (left as f64 + self.rng.roll()) / (game.players.len() - 1) as f64 * 2.0 * WIDE - WIDE;
    }

    fn pick_spot(&mut self, game: &Linha, index: usize) {
        let me = game.players[index].at;
        let mut best = (None, point(me.x.clamp(-WIDE, WIDE), TOWER));
        // Da última fileira em diante, a torre já é o próximo destino.
        let mut best_cost = if me.z < GOAL_Z + 9.5 {
            6.0 - self.nerve * 3.0
        } else if me.z < GOAL_Z + 14.0 {
            15.0
        } else {
            f64::INFINITY
        };
        let Yard { paths, spots } = yard();
        for (i, spot) in spots.iter().enumerate() {
            let s = spot.at;
            let ahead = me.z - s.z;
            if !(1.5..=9.5).contains(&ahead) {
                continue;
            }
            let away = crowd_at(game, index, s) as f64 * 5.0 + (s.x - self.lane).abs() * LANE_PULL;
            let rest = away - ahead * (0.7 + self.nerve * 0.5) + self.rng.roll() * 3.5;
            // O caminho nunca é menor que a linha reta: sem chance de ganhar, nem procura.
            if distance(me, s) * 1.25 + rest >= best_cost {
                continue;
            }
            let cost = paths.route_to(me, spot).length * 1.25 + rest;
            if cost < best_cost {
                best = (Some(i), s);
                best_cost = cost;
            }
        }
        (self.spot, self.goal) = best;
        self.route_in = 0;
    }

    fn follow(&mut self, me: Point) {
        self.route_in = self.route_in.saturating_sub(1);
        if self.route_in > 0 && distance(self.next, me) > 0.2 {
            return;
        }
        let Yard { paths, spots } = yard();
        let way = match self.spot {
            Some(spot) => paths.route_to(me, &spots[spot]),
            None => paths.route(me, self.goal),
        };
        self.next = way.next;
        self.length = way.length;
        self.route_in = ticks(0.15);
    }

    /// Empurra quem atrapalha o caminho e, de vez em quando, quem divide a cobertura com o laser aceso.
    fn shoves(&mut self, game: &Linha, index: usize) -> bool {
        let me = &game.players[index];
        if me.push_in > 0 || me.was_push {
            return false;
        }
        let chance = if self.stuck > 0.25 {
            0.2
        } else if seconds(game.reload) < 0.3 {
            0.004 + self.nerve * 0.012
        } else {
            return false;
        };
        game.push_target(index, &Seen::default()).is_some() && self.chance(chance)
    }

    fn run(&mut self, game: &Linha, index: usize) -> Input {
        let me = &game.players[index];
        if game.phase != Phase::Run {
            return IDLE;
        }
        if self.turn != Some(game.turn) {
            self.turn = Some(game.turn);
            self.waited = 0.0;
            self.patience = self.rng.range(0.2, 2.2);
            self.going = false;
            self.pick_lane(game, index);
            self.pick_spot(game, index);
        }
        let (yaw, pitch) = game.rifle_aim();
        let dot = trace(yaw, pitch, std::iter::empty());
        let laser = distance(point(dot.x, dot.z), me.at);
        let left = seconds(game.duration.saturating_sub(game.t));
        let pace = RUN * if me.hurt { HURT_RUN } else { 1.0 };
        let moved = distance(me.at, self.was);
        self.stuck = if self.going && moved < pace * DT * 0.25 { self.stuck + DT } else { 0.0 };
        self.was = me.at;
        let push = self.shoves(game, index);
        if self.stuck > 0.9 {
            self.stuck = 0.0;
            self.pick_spot(game, index);
        }
        let reload = seconds(game.reload);
        if !self.going {
            self.waited += DT;
            self.follow(me.at);
            let calm = reload > (self.length / pace * 0.75).min(1.5);
            let away = laser > 7.0 - self.nerve * 3.0;
            // Reage à recarga com o atraso de uma pessoa.
            let noticed = self.waited > 0.25;
            let hurry = left < 8.0 + (me.at.z - GOAL_Z) / pace;
            if noticed
                && ((calm && self.chance(0.12))
                    || (away && self.chance(0.02 + self.nerve * 0.02))
                    || self.waited > self.patience * 2.6
                    || hurry)
            {
                self.going = true;
                // Enquanto esperava, outro pode ter ido para lá.
                if self.spot.is_some() && crowd_at(game, index, self.goal) > 0 {
                    self.pick_spot(game, index);
                }
            }
            return Input { push, ..IDLE };
        }
        if self.spot.is_some() && distance(self.goal, me.at) < 0.22 {
            self.going = false;
            self.waited = 0.0;
            self.patience = self.rng.range(0.5, 2.6 - self.nerve);
            self.pick_spot(game, index);
            return Input { push, ..IDLE };
        }
        self.follow(me.at);
        let (dx, dz) = (self.next.x - me.at.x, self.next.z - me.at.z);
        let n = hypot(dx, dz).max(1e-9);
        // Laser em cima e arma carregada: mergulha.
        let dives = game.reload == 0 && laser < 1.5 && me.cool == 0 && n > 2.2 && self.chance(0.05 + self.nerve * 0.06);
        Input { push, action: dives && !me.was_action, ..Input::moving(dx / n, dz / n) }
    }

    fn pick_target(&mut self, game: &Linha, me: usize, seen: &[bool]) {
        // Presa em movimento é mais difícil; longe também.
        let mut best = None;
        let mut best_score = f64::NEG_INFINITY;
        for (i, p) in game.players.iter().enumerate() {
            if i == me || !p.alive {
                continue;
            }
            let score = if seen[i] { 6.0 } else { 0.0 } - p.at.z * 0.08
                + if self.target == Some(i) { 1.6 } else { 0.0 }
                + if p.hurt { 1.2 } else { 0.0 }
                + self.rng.roll() * 2.5;
            if score > best_score {
                best = Some(i);
                best_score = score;
            }
        }
        if best != self.target {
            self.target = best;
            self.settled = 0.0;
            self.reaction = self.rng.range(0.3, 0.8) - self.nerve * 0.15;
        }
        let (speed, far) = best.map_or((0.0, 0.0), |i| {
            let p = &game.players[i];
            (hypot(p.walk.x, p.walk.z), distance(p.at, point(EYE.0, EYE.2)) / 75.0)
        });
        // São poucos tiros por vez: ele mira com calma.
        let spread = 0.06 + speed * 0.028 + far * 0.09;
        self.err =
            (self.rng.range(-spread, spread) + self.rng.range(-spread, spread), self.rng.range(-spread, spread) * 0.8);
    }

    fn shoot(&mut self, game: &Linha, index: usize) -> Input {
        if self.turn != Some(game.turn) {
            self.turn = Some(game.turn);
            self.target = None;
            self.settled = 0.0;
        }
        self.err_in = self.err_in.saturating_sub(1);
        let see = |i: usize| {
            let p = &game.players[i];
            i != index && p.alive && exposed(p.at, p.height())
        };
        if self.err_in == 0 {
            self.err_in = ticks(self.rng.range(0.18, 0.4));
            let seen: Vec<bool> = (0..game.players.len()).map(see).collect();
            self.pick_target(game, index, &seen);
        }
        let Some(target) = self.target else { return IDLE };
        let p = &game.players[target];
        let is_seen = see(target);
        let height = if is_seen { p.height() * 0.6 } else { 1.1 };
        // Persegue com um pouco de atraso, como a mão no mouse.
        const LAG: f64 = 0.02;
        let (yaw, pitch) = aim_at(p.at.x - p.walk.x * LAG + self.err.0, height + self.err.1, p.at.z - p.walk.z * LAG);
        let on = wrap_angle(yaw - game.yaw).abs() < 0.02 && (pitch - game.pitch).abs() < 0.03;
        self.settled = if is_seen && on { self.settled + DT } else { (self.settled - DT * 2.0).max(0.0) };
        let mut action = false;
        if game.phase == Phase::Run && game.reload == 0 && self.settled > self.reaction * 0.45 {
            action = !game.players[index].was_action;
            self.settled = 0.0;
        }
        Input { action, ..IDLE.aimed(swing(game.yaw, yaw), swing(game.pitch, pitch)) }
    }

    pub fn input(&mut self, game: &Linha, index: usize) -> Input {
        let is_alive = game.players.get(index).is_some_and(|p| p.alive);
        if !is_alive || matches!(game.phase, Phase::Over | Phase::End) {
            return IDLE;
        }
        if game.shooter() == index { self.shoot(game, index) } else { self.run(game, index) }
    }
}

const _: () = assert!(HZ == 128, "ARM_BLEND, SLIDE e os outros fatores por passo valem para 128 passos por segundo");
