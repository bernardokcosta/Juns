//! Linha de Tiro: um tem o fuzil, os outros precisam chegar até ele. Cada pessoa é atiradora uma vez.

pub mod bot;
pub mod constants;
#[cfg(test)]
mod tests;

use crate::{
    BLEND_RUN, BLEND_TURN, DT,
    event::{Event, Kind, SHOT_GRID},
    fields::{FINE, Fields, PLACE, SPEED},
    ima::someone,
    input::{AIM_GRID, Input},
    math::{PI, atan2, cos, hypot, seconds, sin, ticks},
    rng::Rng,
    space::{Point, crosses, heading_to, point, push_out, wrap_angle},
    world::{Body, Seen, Step},
};
use constants::*;

pub const PHASES: &[&str] = &["ready", "run", "end", "over"];

/// `Ready` mostra os papéis, `Run` é a travessia, `End` é o desfecho da vez.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i32)]
pub enum Phase {
    Ready,
    Run,
    End,
    Over,
}

impl Phase {
    const ALL: [Self; 4] = [Self::Ready, Self::Run, Self::End, Self::Over];
}

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Player {
    pub at: Point,
    pub walk: Point,
    /// Velocidade que sobrou de um empurrão, e o tempo sem controle.
    pub knock: Point,
    pub stun: u32,
    pub face: f64,
    pub alive: bool,
    /// Já levou um tiro nesta vez: está lento, e o próximo mata.
    pub hurt: bool,
    /// 0 em pé, 1 abaixado.
    pub low: f64,
    /// Mergulho e chão que ainda faltam.
    pub dive: u32,
    pub down: u32,
    pub cool: u32,
    pub was_action: bool,
    /// Espera até poder empurrar de novo.
    pub push_in: u32,
    pub was_push: bool,
    /// Pontos deste minijogo, somados por todas as vezes.
    pub points: i32,
    /// O mais longe que chegou nesta vez, e a soma das vezes anteriores. Desempata, e só o servidor precisa saber.
    pub reach: f64,
    pub progress: f64,
}

impl Player {
    pub fn fields(&mut self, f: &mut dyn Fields) {
        f.real("x", &mut self.at.x, PLACE);
        f.real("z", &mut self.at.z, PLACE);
        f.real("walkX", &mut self.walk.x, SPEED);
        f.real("walkZ", &mut self.walk.z, SPEED);
        f.real("knockX", &mut self.knock.x, SPEED);
        f.real("knockZ", &mut self.knock.z, SPEED);
        // O atirador olha para onde mira: precisa da mesma grade.
        f.real("face", &mut self.face, FINE);
        f.flag("alive", &mut self.alive);
        f.flag("hurt", &mut self.hurt);
        f.flag("prevAction", &mut self.was_action);
        f.flag("prevPush", &mut self.was_push);
        f.real("low", &mut self.low, FINE);
        f.left("stun", &mut self.stun);
        f.left("dive", &mut self.dive);
        f.left("down", &mut self.down);
        f.left("coolIn", &mut self.cool);
        f.left("pushIn", &mut self.push_in);
        f.int("points", &mut self.points, 0, 1000);
    }

    pub fn height(&self) -> f64 {
        if self.dive > 0 || self.down > 0 { FLAT } else { TALL + (LOW - TALL) * self.low }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Linha {
    pub done: bool,
    /// Passos desde o começo da rodada: a respiração do atirador segue este relógio.
    pub age: u32,
    pub rng: Rng,
    pub players: Vec<Player>,
    /// Ordem em que cada um será o atirador.
    pub order: Vec<usize>,
    pub turn: i32,
    pub phase: Phase,
    pub t: u32,
    pub duration: u32,
    pub yaw: f64,
    pub pitch: f64,
    /// Até poder atirar de novo.
    pub reload: u32,
    /// Quem chegou à torre nesta vez.
    pub arrived: Option<usize>,
    pub winner: Option<usize>,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hit {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub player: Option<usize>,
}

const FAR: f64 = 140.0;

/// Distância até a primeira cobertura no caminho, ou `reach` se não houver nenhuma antes.
fn until_cover(dx: f64, dy: f64, dz: f64, reach: f64) -> f64 {
    let mut end = reach;
    for Cover { block: b, height, .. } in &COVERS {
        let mut from = 0.0f64;
        let mut to = end;
        for (o, d, low, high) in [
            (EYE.0, dx, b.x - b.half_x, b.x + b.half_x),
            (EYE.1, dy, 0.0, *height),
            (EYE.2, dz, b.z - b.half_z, b.z + b.half_z),
        ] {
            if d.abs() < 1e-9 {
                if o < low || o > high {
                    to = -1.0;
                }
                continue;
            }
            let t1 = (low - o) / d;
            let t2 = (high - o) / d;
            from = from.max(t1.min(t2));
            to = to.min(t1.max(t2));
        }
        if from < to {
            end = from;
        }
    }
    end
}

/// Segue uma linha reta a partir do olho do atirador até bater em algo. `bodies` são os que podem ser atingidos.
pub fn trace(yaw: f64, pitch: f64, bodies: impl Iterator<Item = (usize, Body)>) -> Hit {
    let dx = sin(yaw) * cos(pitch);
    let dy = sin(pitch);
    let dz = cos(yaw) * cos(pitch);
    let ground = if dy < -1e-6 { FAR.min(-EYE.1 / dy) } else { FAR };
    let mut end = until_cover(dx, dy, dz, ground);
    let mut player = None;
    let flat = hypot(dx, dz);
    for (i, body) in bodies {
        let ox = body.at.x - EYE.0;
        let oz = body.at.z - EYE.2;
        let along = (ox * dx + oz * dz) / flat;
        let miss = (ox * dz - oz * dx).abs() / flat;
        if along <= 0.0 || miss >= RADIUS {
            continue;
        }
        let half = (RADIUS * RADIUS - miss * miss).sqrt();
        let near = (along - half) / flat;
        let far = (along + half) / flat;
        // Entra pela lateral, ou passa por cima da borda e desce dentro do corpo.
        let top = body.height;
        if EYE.1 + dy * far > top {
            continue;
        }
        let at = if EYE.1 + dy * near <= top { near } else { (top - EYE.1) / dy };
        if at < end {
            end = at;
            player = Some(i);
        }
    }
    Hit { x: EYE.0 + dx * end, y: (EYE.1 + dy * end).max(0.0), z: EYE.2 + dz * end, player }
}

/// Mira que aponta para um ponto do pátio.
pub fn aim_at(x: f64, y: f64, z: f64) -> (f64, f64) {
    let dx = x - EYE.0;
    let dz = z - EYE.2;
    (atan2(dx, dz), atan2(y - EYE.1, hypot(dx, dz)))
}

/// O atirador consegue acertar alguém desta altura neste ponto?
pub fn exposed(at: Point, height: f64) -> bool {
    let (yaw, pitch) = aim_at(at.x, height * 0.92, at.z);
    let flat = cos(pitch);
    let reach = hypot(at.x - EYE.0, at.z - EYE.2) / flat;
    until_cover(sin(yaw) * flat, sin(pitch), cos(yaw) * flat, reach) >= reach
}

impl Linha {
    pub fn new(players: usize, seed: &str) -> Self {
        let mut rng = Rng::new(seed);
        let mut order: Vec<usize> = (0..players).collect();
        rng.shuffle(&mut order);
        let mut game = Self {
            done: false,
            age: 0,
            rng,
            players: vec![Player::default(); players],
            order,
            turn: 0,
            phase: Phase::Ready,
            t: 0,
            duration: ticks(READY_SECONDS),
            yaw: 0.0,
            pitch: 0.0,
            reload: 0,
            arrived: None,
            winner: None,
        };
        game.set_up_turn();
        game
    }

    pub fn globals(&mut self, f: &mut dyn Fields) {
        const NAMES: [&str; 6] = ["order0", "order1", "order2", "order3", "order4", "order5"];
        let players = self.players.len();
        let mut phase = self.phase as i32;
        f.int("phase", &mut phase, 0, 3);
        self.phase = Phase::ALL[phase as usize];
        f.flag("done", &mut self.done);
        f.since("t", &mut self.t);
        f.since("age", &mut self.age);
        let mut duration = self.duration as i32;
        f.int("duration", &mut duration, 0, 120 * crate::HZ as i32);
        self.duration = duration as u32;
        for (name, player) in NAMES.iter().zip(&mut self.order) {
            let mut n = *player as i32;
            f.int(name, &mut n, 0, players as i32 - 1);
            *player = n as usize;
        }
        f.int("turn", &mut self.turn, 0, players as i32 - 1);
        f.real("yaw", &mut self.yaw, AIM_GRID);
        f.real("pitch", &mut self.pitch, AIM_GRID);
        f.left("reload", &mut self.reload);
        someone(f, "arrived", &mut self.arrived, players);
        someone(f, "winner", &mut self.winner, players);
    }

    pub fn shooter(&self) -> usize {
        self.order[self.turn as usize]
    }

    /// Balanço da respiração: a mira nunca fica parada de todo.
    pub fn rifle_aim(&self) -> (f64, f64) {
        let t = seconds(self.age);
        (self.yaw + sin(t * 1.3) * SWAY, self.pitch + sin(t * 2.1 + 1.0) * SWAY * 0.7)
    }

    /// Todos os que o fuzil pode acertar, onde o atirador os via.
    pub fn targets<'a>(&'a self, seen: &'a Seen) -> impl Iterator<Item = (usize, Body)> + 'a {
        let shooter = self.shooter();
        self.players
            .iter()
            .enumerate()
            .filter(move |(i, p)| *i != shooter && p.alive)
            .map(move |(i, p)| (i, seen.of(shooter, i).unwrap_or(Body { at: p.at, height: p.height() })))
    }

    fn set_phase(&mut self, phase: Phase, duration: u32, step: &mut Step) {
        self.phase = phase;
        self.t = 0;
        self.duration = duration;
        step.events.push(Event::new(Kind::Phase, &[phase as i32]));
    }

    fn set_up_turn(&mut self) {
        let shooter = self.shooter();
        let runners = self.players.len() - 1;
        self.arrived = None;
        self.reload = 0;
        self.yaw = 0.0;
        self.pitch = aim_at(0.0, 1.0, START_Z - 10.0).1;
        let mut slot = self.turn as usize;
        for (i, p) in self.players.iter_mut().enumerate() {
            *p = Player {
                alive: true,
                progress: p.progress + p.reach,
                points: p.points,
                was_action: p.was_action,
                was_push: p.was_push,
                ..Player::default()
            };
            if i == shooter {
                p.at = point(EYE.0, EYE.2);
                continue;
            }
            // Troca o lugar de largada a cada vez, para ninguém ficar sempre no canto.
            p.at = point(STARTS[runners - 1][slot % runners], START_Z);
            p.face = PI;
            slot += 1;
        }
    }

    fn finish_turn(&mut self, step: &mut Step) {
        let shooter = self.shooter();
        if let Some(arrived) = self.arrived {
            for (i, p) in self.players.iter_mut().enumerate() {
                if i != shooter && p.alive {
                    p.points += if i == arrived { ARRIVE_POINTS } else { SPARED_POINTS };
                }
            }
            self.players[shooter].alive = false;
            step.tell(Kind::Arrive, arrived);
            self.set_phase(Phase::End, ticks(ARRIVE_SECONDS), step);
        } else {
            self.players[shooter].points += CLEAR_POINTS;
            step.tell(Kind::Cleared, shooter);
            self.set_phase(Phase::End, ticks(END_SECONDS), step);
        }
    }

    fn step_phase(&mut self, step: &mut Step) {
        self.t += 1;
        if self.t < self.duration {
            return;
        }
        match self.phase {
            Phase::Ready => {
                self.set_phase(Phase::Run, ticks(RUN_SECONDS), step);
                self.reload = ticks(FIRST_LOAD);
            }
            Phase::Run => {
                if !step.decides() {
                    return;
                }
                let shooter = self.shooter();
                for (i, p) in self.players.iter_mut().enumerate() {
                    if i != shooter && p.alive {
                        p.alive = false;
                        step.tell(Kind::Boom, i);
                    }
                }
                self.finish_turn(step);
            }
            Phase::End if self.turn as usize + 1 < self.order.len() => {
                self.turn += 1;
                self.set_up_turn();
                self.set_phase(Phase::Ready, ticks(NEXT_READY_SECONDS), step);
            }
            Phase::End if step.decides() => {
                let winner = self.ranking()[0];
                self.winner = Some(winner);
                self.set_phase(Phase::Over, ticks(OUTRO_SECONDS), step);
                step.tell(Kind::Win, winner);
            }
            Phase::End => {}
            Phase::Over => self.done |= step.decides(),
        }
    }

    fn step_shooter(&mut self, step: &mut Step) {
        let index = self.shooter();
        let input = step.input(index);
        let p = &mut self.players[index];
        let pressed = input.action && !p.was_action;
        p.was_action = input.action;
        self.reload = self.reload.saturating_sub(1);
        if !matches!(self.phase, Phase::Ready | Phase::Run) {
            return;
        }
        if let Some(aim) = input.aim_angle() {
            let to_yaw = wrap_angle(aim).clamp(-YAW_LIMIT, YAW_LIMIT);
            let to_pitch = input.tilt_angle().clamp(PITCH_MIN, PITCH_MAX);
            self.yaw += (to_yaw - self.yaw).clamp(-AIM_STEP, AIM_STEP);
            self.pitch += (to_pitch - self.pitch).clamp(-AIM_STEP, AIM_STEP);
        }
        p.face = self.yaw;
        if self.phase != Phase::Run || !pressed || self.reload > 0 {
            return;
        }
        self.reload = ticks(reload_for(self.players.len() - 1));
        let (yaw, pitch) = self.rifle_aim();
        let hit = trace(yaw, pitch, self.targets(step.seen));
        let at = [hit.x, hit.y, hit.z].map(|v| (v * SHOT_GRID).round() as i32);
        step.events.push(Event::new(Kind::Shot, &[index as i32, at[0], at[1], at[2]]));
        let Some(hit) = hit.player.filter(|_| step.decides()) else { return };
        let prey = &mut self.players[hit];
        if !prey.hurt {
            prey.hurt = true;
            step.tell(Kind::Wound, hit);
            return;
        }
        prey.alive = false;
        self.players[index].points += KILL_POINTS;
        step.tell(Kind::Hit, hit);
    }

    /// Quem o empurrão alcança: o mais perto, com preferência para o lado em que a pessoa está virada. Muro protege.
    pub fn push_target(&self, index: usize, seen: &Seen) -> Option<usize> {
        let me = &self.players[index];
        let shooter = self.shooter();
        let mut best = None;
        let mut best_score = f64::INFINITY;
        for (i, q) in self.players.iter().enumerate() {
            if i == index || i == shooter || !q.alive {
                continue;
            }
            for at in [Some(q.at), seen.of(index, i).map(|body| body.at)].into_iter().flatten() {
                let (dx, dz) = (at.x - me.at.x, at.z - me.at.z);
                let d = hypot(dx, dz);
                if d > PUSH_REACH || COVERS.iter().any(|b| crosses(me.at, at, &b.block, 0.0)) {
                    continue;
                }
                let score = d + wrap_angle(heading_to(dx, dz) - me.face).abs() * 0.35;
                if score < best_score {
                    best = Some(i);
                    best_score = score;
                }
            }
        }
        best
    }

    fn push(&mut self, index: usize, step: &mut Step) {
        self.players[index].push_in = ticks(PUSH_COOLDOWN);
        step.tell(Kind::Push, index);
        let Some(target) = self.push_target(index, step.seen) else { return };
        let me = &self.players[index];
        let (dx, dz) = (self.players[target].at.x - me.at.x, self.players[target].at.z - me.at.z);
        let angle = if hypot(dx, dz) > 1e-6 { heading_to(dx, dz) } else { me.face };
        self.players[index].face = angle;
        if !step.decides() {
            return;
        }
        let q = &mut self.players[target];
        q.knock = point(sin(angle) * PUSH_SPEED, cos(angle) * PUSH_SPEED);
        q.stun = ticks(PUSH_STUN);
        q.dive = 0;
        q.down = 0;
        step.events.push(Event::new(Kind::Shove, &[index as i32, target as i32]));
    }

    fn step_runner(&mut self, index: usize, step: &mut Step) {
        let input: Input = step.input(index);
        let running = self.phase == Phase::Run;
        let p = &mut self.players[index];
        p.cool = p.cool.saturating_sub(1);
        p.push_in = p.push_in.saturating_sub(1);
        p.stun = p.stun.saturating_sub(1);
        let pressed = input.action && !p.was_action;
        p.was_action = input.action;
        let shoves = input.push && !p.was_push;
        p.was_push = input.push;
        let can_move = running && p.stun == 0;
        let (x, z, length) = if can_move { input.direction() } else { (0.0, 0.0, 0.0) };
        let is_up = |p: &Player| p.dive == 0 && p.down == 0;
        if can_move && pressed && p.cool == 0 && is_up(p) {
            if length > 0.1 {
                p.face = heading_to(x, z);
            }
            p.dive = ticks(DIVE_SECONDS);
            p.cool = ticks(DIVE_COOLDOWN);
            step.tell(Kind::Dive, index);
        }
        if can_move && shoves && p.push_in == 0 && is_up(p) {
            self.push(index, step);
        }
        let p = &mut self.players[index];
        if p.dive > 0 {
            p.dive -= 1;
            let speed = DIVE_SPEED * if p.hurt { HURT_DIVE } else { 1.0 };
            p.walk = point(sin(p.face) * speed, cos(p.face) * speed);
            if p.dive == 0 {
                p.down = ticks(DOWN_SECONDS);
            }
        } else if p.down > 0 {
            p.down -= 1;
            p.walk.x *= SLIDE;
            p.walk.z *= SLIDE;
            p.low = 1.0;
        } else {
            let top = RUN * if p.hurt { HURT_RUN } else { 1.0 };
            p.walk.x += (x * top - p.walk.x) * BLEND_RUN;
            p.walk.z += (z * top - p.walk.z) * BLEND_RUN;
            if length > 0.1 {
                let turn = wrap_angle(heading_to(x, z) - p.face);
                p.face = wrap_angle(p.face + turn * BLEND_TURN);
            }
            // Empurrado, levanta aos tropeços: é o que o tira de trás da cobertura.
            let to_low = if length > 0.1 || !can_move { 0.0 } else { 1.0 };
            let most = CROUCH_RATE * DT;
            p.low += (to_low - p.low).clamp(-most, most);
        }
        self.drift(index);
    }

    fn drift(&mut self, index: usize) {
        let p = &mut self.players[index];
        for knock in [&mut p.knock.x, &mut p.knock.z] {
            *knock = if knock.abs() < 0.05 { 0.0 } else { *knock * PUSH_KEEP };
        }
        p.at.x += (p.walk.x + p.knock.x) * DT;
        p.at.z += (p.walk.z + p.knock.z) * DT;
    }

    /// Encostar não empurra ninguém para fora da cobertura: quem vem andando para ou desvia, e quem está parado quase
    /// não sai do lugar. Para tirar alguém dali existe o empurrão.
    fn brush(&mut self) {
        let shooter = self.shooter();
        for i in 1..self.players.len() {
            let (before, rest) = self.players.split_at_mut(i);
            let b = &mut rest[0];
            for (j, a) in before.iter_mut().enumerate() {
                if i == shooter || j == shooter || !a.alive || !b.alive {
                    continue;
                }
                let dx = b.at.x - a.at.x;
                let dz = b.at.z - a.at.z;
                let d = hypot(dx, dz);
                let overlap = TOUCH - d;
                if overlap <= 0.0 {
                    continue;
                }
                let (nx, nz) = if d > 1e-6 { (dx / d, dz / d) } else { (1.0, 0.0) };
                let from_a = ((a.walk.x + a.knock.x) * nx + (a.walk.z + a.knock.z) * nz).max(0.0);
                let from_b = (-(b.walk.x + b.knock.x) * nx - (b.walk.z + b.knock.z) * nz).max(0.0);
                let both = from_a + from_b;
                let moving = both > 0.2;
                let back = if moving { overlap } else { overlap.min(PART * DT) };
                let share = if moving { YIELD + (1.0 - 2.0 * YIELD) * (from_a / both) } else { 0.5 };
                a.at.x -= nx * back * share;
                a.at.z -= nz * back * share;
                b.at.x += nx * back * (1.0 - share);
                b.at.z += nz * back * (1.0 - share);
            }
        }
    }

    fn collide(&mut self) {
        self.brush();
        let shooter = self.shooter();
        let max_x = FIELD_HALF_X - RADIUS;
        for (i, p) in self.players.iter_mut().enumerate() {
            if i == shooter || !p.alive {
                continue;
            }
            for cover in &COVERS {
                push_out(&mut p.at, &cover.block, RADIUS);
            }
            p.at.x = p.at.x.clamp(-max_x, max_x);
            p.at.z = p.at.z.clamp(GOAL_Z - 0.3, FIELD_START_Z - RADIUS);
        }
    }

    pub fn step(&mut self, step: &mut Step) {
        self.age += 1;
        self.step_phase(step);
        let shooter = self.shooter();
        // Quem prevê não sabe o que os outros vão fazer: eles seguem na mesma direção, e a mira fica onde está.
        if step.predicts.is_none_or(|you| you == shooter) {
            self.step_shooter(step);
        } else {
            self.reload = self.reload.saturating_sub(1);
        }
        for i in 0..self.players.len() {
            if i == shooter || !self.players[i].alive {
                continue;
            }
            if step.predicts.is_some_and(|you| you != i) {
                self.drift(i);
            } else {
                self.step_runner(i, step);
            }
        }
        self.collide();
        if self.phase != Phase::Run || !step.decides() {
            return;
        }
        for (i, p) in self.players.iter_mut().enumerate() {
            if i == shooter || !p.alive {
                continue;
            }
            p.reach = p.reach.max(FIELD_START_Z - p.at.z);
            if self.arrived.is_none() && p.at.z <= GOAL_Z {
                self.arrived = Some(i);
            }
        }
        let nobody_left = !self.players.iter().enumerate().any(|(i, p)| i != shooter && p.alive);
        if self.arrived.is_some() || nobody_left {
            self.finish_turn(step);
        }
    }

    /// Do melhor ao pior: pontos, depois quem avançou mais como corredor.
    pub fn ranking(&self) -> Vec<usize> {
        let mut order: Vec<usize> = (0..self.players.len()).collect();
        let total = |i: usize| self.players[i].progress + self.players[i].reach;
        order.sort_by(|a, b| {
            let (p, q) = (&self.players[*a], &self.players[*b]);
            q.points.cmp(&p.points).then(total(*b).total_cmp(&total(*a))).then(a.cmp(b))
        });
        order
    }
}
