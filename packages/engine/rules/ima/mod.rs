//! Eletroímã, uma batata quente: quem estiver preso ao peso de ferro quando o ímã ligar, morre.

pub mod bot;
pub mod constants;
#[cfg(test)]
mod tests;

use crate::{
    BLEND_RUN, BLEND_TURN, DT,
    event::{Event, Kind},
    fields::{FINE, Fields, PLACE, SPEED},
    input::Input,
    math::{PI, TAU, cos, hypot, seconds, sin, ticks},
    rng::Rng,
    space::{Point, heading_to, push_out, wrap_angle},
    world::Step,
};
use constants::*;

pub const PHASES: &[&str] = &["intro", "pick", "chase", "strike", "over"];

/// `Pick` sorteia o próximo, `Chase` é a perseguição, `Strike` é a morte.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i32)]
pub enum Phase {
    Intro,
    Pick,
    Chase,
    Strike,
    Over,
}

impl Phase {
    const ALL: [Self; 5] = [Self::Intro, Self::Pick, Self::Chase, Self::Strike, Self::Over];
}

#[derive(Clone, Debug, PartialEq)]
pub struct Player {
    pub at: Point,
    /// Velocidade de corrida (já suavizada).
    pub walk: Point,
    /// Velocidade de trombadas, que some sozinha.
    pub knock: Point,
    pub face: f64,
    pub alive: bool,
    pub stun: u32,
    /// Bote que ainda falta.
    pub lunge: u32,
    /// Até poder dar outro bote.
    pub cool: u32,
    pub tired: u32,
    /// Acabou de passar o peso: ainda não pode receber de volta.
    pub safe: u32,
    pub was_action: bool,
    /// 0 enquanto vivo.
    pub place: i32,
}

impl Player {
    pub fn fields(&mut self, f: &mut dyn Fields) {
        f.real("x", &mut self.at.x, PLACE);
        f.real("z", &mut self.at.z, PLACE);
        f.real("walkX", &mut self.walk.x, SPEED);
        f.real("walkZ", &mut self.walk.z, SPEED);
        f.real("knockX", &mut self.knock.x, SPEED);
        f.real("knockZ", &mut self.knock.z, SPEED);
        f.real("face", &mut self.face, FINE);
        f.flag("alive", &mut self.alive);
        f.flag("prevAction", &mut self.was_action);
        f.left("stun", &mut self.stun);
        f.left("lunge", &mut self.lunge);
        f.left("coolIn", &mut self.cool);
        f.left("tired", &mut self.tired);
        f.left("safeIn", &mut self.safe);
        f.int("place", &mut self.place, 0, 6);
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Ima {
    pub done: bool,
    /// Só o servidor sabe: quem recebe o estado pela rede não tem como adivinhar o próximo sorteio.
    pub rng: Rng,
    pub players: Vec<Player>,
    pub phase: Phase,
    /// Passos dentro da fase e duração dela.
    pub t: u32,
    pub duration: u32,
    pub cycle: i32,
    /// Quem está preso ao peso. Continua sendo a vítima no `Strike`.
    pub holder: Option<usize>,
    /// O próximo sorteado, durante o `Pick`.
    pub picked: Option<usize>,
    pub winner: Option<usize>,
}

/// Percorre um "ninguém ou um dos jogadores" como número, com -1 para ninguém.
pub fn someone(f: &mut dyn Fields, name: &'static str, who: &mut Option<usize>, players: usize) {
    let mut n = who.map_or(-1, |i| i as i32);
    f.int(name, &mut n, -1, players as i32 - 1);
    *who = usize::try_from(n).ok();
}

impl Ima {
    pub fn new(players: usize, seed: &str) -> Self {
        let mut rng = Rng::new(seed);
        let spin = rng.range(0.0, TAU);
        let players = (0..players)
            .map(|i| {
                let a = spin + (i as f64 / players as f64) * TAU;
                Player {
                    at: Point { x: sin(a) * 5.9, z: cos(a) * 4.2 },
                    walk: Point::default(),
                    knock: Point::default(),
                    face: wrap_angle(a + PI),
                    alive: true,
                    stun: 0,
                    lunge: 0,
                    cool: 0,
                    tired: 0,
                    safe: 0,
                    was_action: false,
                    place: 0,
                }
            })
            .collect();
        let mut game = Self {
            done: false,
            rng,
            players,
            phase: Phase::Intro,
            t: 0,
            duration: ticks(INTRO_SECONDS),
            cycle: 0,
            holder: None,
            picked: None,
            winner: None,
        };
        game.collide();
        game
    }

    pub fn globals(&mut self, f: &mut dyn Fields) {
        let players = self.players.len();
        let mut phase = self.phase as i32;
        f.int("phase", &mut phase, 0, 4);
        self.phase = Phase::ALL[phase as usize];
        f.flag("done", &mut self.done);
        f.since("t", &mut self.t);
        // Na perseguição a duração é segredo: quem a visse saberia a hora em que o ímã liga.
        let is_secret = self.phase == Phase::Chase;
        let mut shown = if is_secret { 0 } else { self.duration as i32 };
        f.int("duration", &mut shown, 0, 60 * crate::HZ as i32);
        if f.writes() {
            self.duration = if is_secret { u32::MAX } else { shown as u32 };
        }
        f.int("cycle", &mut self.cycle, 0, 10_000);
        someone(f, "holder", &mut self.holder, players);
        someone(f, "picked", &mut self.picked, players);
        someone(f, "winner", &mut self.winner, players);
    }

    /// Quanto a tensão já subiu, de 0 a 1, contando pelo maior tempo possível. Serve para luz e som sem entregar a hora
    /// certa.
    pub fn dread(&self) -> f64 {
        match self.phase {
            Phase::Strike => 1.0,
            Phase::Chase => (seconds(self.t) / fuse_range(self.alive()).1).min(1.0),
            _ => 0.0,
        }
    }

    pub fn alive(&self) -> usize {
        self.players.iter().filter(|p| p.alive).count()
    }

    fn set_phase(&mut self, phase: Phase, duration: u32, step: &mut Step) {
        self.phase = phase;
        self.t = 0;
        self.duration = duration;
        step.events.push(Event::new(Kind::Phase, &[phase as i32]));
    }

    fn start_pick(&mut self, step: &mut Step) {
        self.holder = None;
        self.picked = None;
        // Quem prevê espera o servidor dizer quem saiu no sorteio.
        if step.decides() {
            let alive: Vec<usize> = (0..self.players.len()).filter(|i| self.players[*i].alive).collect();
            self.picked = Some(alive[self.rng.below(alive.len())]);
        }
        self.set_phase(Phase::Pick, ticks(PICK_SECONDS), step);
    }

    fn step_phase(&mut self, step: &mut Step) {
        self.t += 1;
        if self.t < self.duration {
            return;
        }
        match self.phase {
            Phase::Intro => self.start_pick(step),
            Phase::Pick => {
                let Some(holder) = self.picked.take() else { return };
                self.holder = Some(holder);
                self.players[holder].stun = ticks(RECEIVE_STUN);
                step.tell(Kind::Chosen, holder);
                let (min, max) = fuse_range(self.alive());
                let fuse = if step.decides() { ticks(self.rng.range(min, max)) } else { u32::MAX };
                self.set_phase(Phase::Chase, fuse, step);
            }
            Phase::Chase => {
                let Some(victim) = self.holder else { return };
                self.players[victim].place = self.alive() as i32;
                self.players[victim].alive = false;
                self.set_phase(Phase::Strike, ticks(STRIKE_SECONDS), step);
                step.tell(Kind::Caught, victim);
            }
            Phase::Strike => {
                if self.alive() > 1 {
                    self.cycle += 1;
                    self.start_pick(step);
                    return;
                }
                if !step.decides() {
                    return;
                }
                self.cycle += 1;
                self.holder = None;
                self.winner = self.players.iter().position(|p| p.alive);
                self.set_phase(Phase::Over, ticks(OUTRO_SECONDS), step);
                if let Some(winner) = self.winner {
                    self.players[winner].place = 1;
                    step.tell(Kind::Win, winner);
                }
            }
            Phase::Over => self.done |= step.decides(),
        }
    }

    /// Quem está na frente, dentro do arco e do alcance: onde está mesmo, ou onde a pessoa o via.
    fn in_front(&self, index: usize, angle: f64, reach: f64, arc: f64, skip_safe: bool, step: &Step) -> Option<usize> {
        let me = self.players[index].at;
        let mut best = None;
        let mut nearest = reach;
        for (i, q) in self.players.iter().enumerate() {
            if i == index || !q.alive || (skip_safe && q.safe > 0) {
                continue;
            }
            for at in [Some(q.at), step.seen.of(index, i).map(|body| body.at)].into_iter().flatten() {
                let (dx, dz) = (at.x - me.x, at.z - me.z);
                let distance = hypot(dx, dz);
                if distance >= nearest || (arc < PI && wrap_angle(heading_to(dx, dz) - angle).abs() > arc) {
                    continue;
                }
                best = Some(i);
                nearest = distance;
            }
        }
        best
    }

    fn start_lunge(&mut self, index: usize, input: Input, step: &mut Step) {
        let holding = self.holder == Some(index);
        let me = self.players[index].at;
        let mut angle = input.aim_angle().unwrap_or(self.players[index].face);
        // Ajuda de mira: vira para quem está mais ou menos na frente.
        if let Some(near) = self.in_front(index, angle, LUNGE_ASSIST_RANGE, LUNGE_ASSIST_RAD, holding, step) {
            let q = &self.players[near];
            let at = step.seen.of(index, near).map_or(q.at, |body| body.at);
            angle = heading_to(at.x + q.walk.x * 0.1 - me.x, at.z + q.walk.z * 0.1 - me.z);
        }
        let p = &mut self.players[index];
        p.face = angle;
        p.lunge = ticks(LUNGE_SECONDS);
        p.cool = ticks(LUNGE_COOLDOWN);
        step.tell(Kind::Lunge, index);
    }

    fn shove(&mut self, index: usize, target: usize, step: &mut Step) {
        let me = &mut self.players[index];
        me.lunge = 0;
        me.walk.x *= 0.2;
        me.walk.z *= 0.2;
        let from = me.at;
        let q = &mut self.players[target];
        let angle = heading_to(q.at.x - from.x, q.at.z - from.z);
        q.knock = Point { x: sin(angle) * SHOVE_KNOCKBACK, z: cos(angle) * SHOVE_KNOCKBACK };
        q.stun = q.stun.max(ticks(SHOVE_STUN));
        q.lunge = 0;
        step.events.push(Event::new(Kind::Shove, &[index as i32, target as i32]));
    }

    fn step_player(&mut self, index: usize, step: &mut Step) {
        let input = step.input(index);
        let holding = self.holder == Some(index);
        let p = &mut self.players[index];
        p.stun = p.stun.saturating_sub(1);
        p.cool = p.cool.saturating_sub(1);
        p.tired = p.tired.saturating_sub(1);
        p.safe = p.safe.saturating_sub(1);

        let pressed = input.action && !p.was_action;
        p.was_action = input.action;
        // No golpe a vítima não sai mais do lugar; no fim, quem venceu também para.
        let frozen = match self.phase {
            Phase::Intro | Phase::Over => true,
            Phase::Strike => holding,
            _ => false,
        };
        let can_act = !frozen && p.stun == 0;
        let (x, z, length) = if can_act { input.direction() } else { (0.0, 0.0, 0.0) };

        if can_act && pressed && p.cool == 0 {
            self.start_lunge(index, input, step);
        }
        let p = &mut self.players[index];
        if can_act && p.lunge > 0 {
            p.lunge -= 1;
            p.walk = Point { x: sin(p.face) * LUNGE_SPEED, z: cos(p.face) * LUNGE_SPEED };
            let face = p.face;
            // Quem está com o peso não empurra: encostar já passa.
            if !holding && let Some(hit) = self.in_front(index, face, LUNGE_REACH, LUNGE_ARC, false, step) {
                // Quem prevê não joga ninguém longe: espera o servidor.
                if step.decides() {
                    self.shove(index, hit, step);
                } else {
                    let p = &mut self.players[index];
                    p.lunge = 0;
                    p.walk = Point { x: p.walk.x * 0.2, z: p.walk.z * 0.2 };
                }
            }
            let p = &mut self.players[index];
            if p.lunge == 0 {
                p.tired = ticks(TIRED_SECONDS);
            }
        } else {
            p.lunge = 0;
            let top = if holding { HOLDER_SPEED } else { RUN_SPEED } * if p.tired > 0 { TIRED_FACTOR } else { 1.0 };
            p.walk.x += (x * top - p.walk.x) * BLEND_RUN;
            p.walk.z += (z * top - p.walk.z) * BLEND_RUN;
            if length > 0.1 {
                let turn = wrap_angle(heading_to(x, z) - p.face);
                p.face = wrap_angle(p.face + turn * BLEND_TURN);
            }
        }
        self.drift(index);
    }

    fn drift(&mut self, index: usize) {
        let p = &mut self.players[index];
        p.knock.x *= KNOCK_KEEP;
        p.knock.z *= KNOCK_KEEP;
        p.at.x += (p.walk.x + p.knock.x) * DT;
        p.at.z += (p.walk.z + p.knock.z) * DT;
    }

    fn collide(&mut self) {
        separate(&mut self.players, PLAYER_RADIUS);
        let max_x = ARENA.0 - PLAYER_RADIUS;
        let max_z = ARENA.1 - PLAYER_RADIUS;
        for p in self.players.iter_mut().filter(|p| p.alive) {
            for b in &BLOCKS {
                push_out(&mut p.at, b, PLAYER_RADIUS);
            }
            p.at.x = p.at.x.clamp(-max_x, max_x);
            p.at.z = p.at.z.clamp(-max_z, max_z);
        }
    }

    /// Encostou, passou. Uma troca por passo, para o peso nunca pular duas pessoas de uma vez.
    fn pass_weight(&mut self, step: &mut Step) {
        let (Phase::Chase, Some(from), true) = (self.phase, self.holder, step.decides()) else { return };
        let p = &self.players[from];
        let reached = (p.lunge > 0)
            .then(|| self.in_front(from, p.face, LUNGE_REACH, LUNGE_ARC, true, step))
            .flatten()
            .or_else(|| self.in_front(from, 0.0, TOUCH_RANGE, TAU, true, step));
        let Some(to) = reached else { return };
        let me = p.at;
        self.holder = Some(to);
        let p = &mut self.players[from];
        p.safe = ticks(SAFE_SECONDS);
        p.lunge = 0;
        p.tired = 0;
        let q = &mut self.players[to];
        let angle = heading_to(q.at.x - me.x, q.at.z - me.z);
        q.lunge = 0;
        q.stun = ticks(RECEIVE_STUN);
        q.knock.x += sin(angle) * 3.0;
        q.knock.z += cos(angle) * 3.0;
        step.events.push(Event::new(Kind::Pass, &[from as i32, to as i32]));
    }

    pub fn step(&mut self, step: &mut Step) {
        self.step_phase(step);
        for i in 0..self.players.len() {
            if !self.players[i].alive {
                continue;
            }
            // Quem prevê não sabe o que os outros vão fazer: eles seguem na mesma direção.
            if step.predicts.is_some_and(|you| you != i) {
                self.drift(i);
            } else {
                self.step_player(i, step);
            }
        }
        self.collide();
        self.pass_weight(step);
    }

    pub fn ranking(&self) -> Vec<usize> {
        let mut order: Vec<usize> = (0..self.players.len()).collect();
        order.sort_by_key(|i| self.players[*i].place);
        order
    }
}

/// Afasta pessoas que estão uma dentro da outra.
fn separate(people: &mut [Player], radius: f64) {
    for i in 1..people.len() {
        let (before, rest) = people.split_at_mut(i);
        let b = &mut rest[0];
        for a in before {
            if !a.alive || !b.alive {
                continue;
            }
            let dx = b.at.x - a.at.x;
            let dz = b.at.z - a.at.z;
            let d = hypot(dx, dz);
            let overlap = radius * 2.0 - d;
            if overlap <= 0.0 {
                continue;
            }
            let (nx, nz) = if d > 1e-6 { (dx / d, dz / d) } else { (1.0, 0.0) };
            a.at.x -= nx * overlap / 2.0;
            a.at.z -= nz * overlap / 2.0;
            b.at.x += nx * overlap / 2.0;
            b.at.z += nz * overlap / 2.0;
        }
    }
}
