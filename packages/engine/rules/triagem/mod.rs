//! Triagem: quadros se queimam, ferramentas passam. Quem erra três vezes vai para a fornalha. A sequência é a mesma
//! para todos, e a esteira só acelera.

pub mod bot;
pub mod constants;
#[cfg(test)]
mod tests;

use crate::{
    DT,
    event::{Event, Kind},
    fields::Fields,
    ima::someone,
    math::{PI, seconds, ticks},
    rng::{Rng, hash_seed},
    space::{Point, point},
    world::Step,
};
use constants::*;

pub const PHASES: &[&str] = &["ready", "run", "over"];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(i32)]
pub enum Phase {
    Ready,
    Run,
    Over,
}

impl Phase {
    const ALL: [Self; 3] = [Self::Ready, Self::Run, Self::Over];
}

/// Quanto a esteira andou precisa de casas: soma dez mil passos.
const TRAVEL: f64 = 65_536.0;

#[derive(Clone, Debug, PartialEq)]
pub struct Player {
    pub at: Point,
    pub face: f64,
    pub alive: bool,
    /// Primeira peça ainda sem destino.
    pub next: i32,
    /// Um bit por peça já decidida, a mais recente no bit 0: 1 se caiu no fogo.
    pub burnt: i32,
    pub hits: i32,
    pub errors: i32,
    /// Quanto demorou para queimar, somado. Desempata, e só o servidor precisa saber.
    pub pace: f64,
    pub cool: u32,
    /// Apertou com o quadro quase no alçapão: quanto ainda espera por ele.
    pub wait: u32,
    /// Há quantos passos foi para a fornalha.
    pub fell: u32,
    pub was_action: bool,
    lane: (i32, i32),
}

impl Player {
    pub fn fields(&mut self, f: &mut dyn Fields) {
        f.int("errors", &mut self.errors, 0, MAX_ERRORS);
        if f.writes() {
            self.stand();
        }
        f.derived("x", self.at.x);
        f.derived("z", self.at.z);
        f.derived("face", self.face);
        f.flag("alive", &mut self.alive);
        f.int("next", &mut self.next, 0, 100_000);
        f.int("burnt", &mut self.burnt, 0, 255);
        f.int("hits", &mut self.hits, 0, 100_000);
        f.left("coolIn", &mut self.cool);
        f.left("wait", &mut self.wait);
        f.flag("prevAction", &mut self.was_action);
    }

    /// Ao lado da esteira, e mais perto do fogo a cada erro.
    fn stand(&mut self) {
        let (index, count) = self.lane;
        self.at = point(lane_x(index, count) - LEASH[self.errors.min(MAX_ERRORS) as usize], STAND_Z);
        self.face = PI * 0.62;
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Triagem {
    pub done: bool,
    /// Semente das peças. Não muda durante a rodada.
    pub seed: u32,
    pub players: Vec<Player>,
    pub phase: Phase,
    pub t: u32,
    pub duration: u32,
    /// Quanto as esteiras já andaram.
    pub travel: f64,
    pub winner: Option<usize>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Item {
    pub burn: bool,
    /// De 0 a LOOKS - 1.
    pub look: usize,
}

const BLOCK: usize = 6;

fn block_of(seed: u32, index: usize) -> [Item; BLOCK] {
    let mut rng = Rng(hash_seed(&format!("peças:{seed}:{index}")));
    let mut kinds: [bool; BLOCK] = std::array::from_fn(|i| i % 2 == 0);
    // As duas primeiras ensinam: um quadro e depois uma ferramenta.
    let taught = if index == 0 { 2 } else { 0 };
    rng.shuffle(&mut kinds[taught..]);
    // Cada bloco roda pelas aparências a partir de um ponto sorteado: nada se repete em seguida.
    let mut from = [rng.below(FIRST_TRICK), rng.below(FIRST_TRICK)];
    let mut items = [Item::default(); BLOCK];
    for (i, (item, burn)) in items.iter_mut().zip(kinds).enumerate() {
        let trick = index * BLOCK + i >= TRICKS_AFTER && rng.roll() < TRICK_CHANCE;
        let turn = &mut from[usize::from(!burn)];
        let usual = *turn % FIRST_TRICK;
        *turn += 1;
        let look = if trick { FIRST_TRICK + rng.below(LOOKS - FIRST_TRICK) } else { usual };
        *item = Item { burn, look };
    }
    items
}

pub fn item_at(seed: u32, k: usize) -> Item {
    thread_local! {
        /// Só evita refazer a conta: o resultado depende apenas da semente.
        static LAST: std::cell::Cell<Option<(u32, usize, [Item; BLOCK])>> = const { std::cell::Cell::new(None) };
    }
    let index = k / BLOCK;
    let items = match LAST.get() {
        Some((s, i, items)) if (s, i) == (seed, index) => items,
        _ => {
            let items = block_of(seed, index);
            LAST.set(Some((seed, index, items)));
            items
        }
    };
    items[k % BLOCK]
}

/// 0 a 1: a esteira está disparando?
pub fn surge_at(t: f64) -> f64 {
    let since = t - SURGE_FIRST;
    if since < 0.0 {
        return 0.0;
    }
    let at = since % SURGE_EVERY;
    if at > SURGE_SECONDS { 0.0 } else { (at / 0.35).min((SURGE_SECONDS - at) / 0.35).min(1.0) }
}

/// Peças por segundo.
pub fn rate_at(t: f64) -> f64 {
    (RATE + RATE_GROWTH * t) * (1.0 + SURGE_BOOST * surge_at(t))
}

/// Metros por segundo da esteira.
pub fn belt_speed(t: f64) -> f64 {
    rate_at(t) * SPACING
}

pub fn lane_x(index: i32, count: i32) -> f64 {
    (f64::from(index) - f64::from(count - 1) / 2.0) * LANE_WIDTH
}

/// Onde está o meio da peça `k`, com a esteira tendo andado `travel`.
pub fn item_z(travel: f64, k: i32) -> f64 {
    GATE_FROM - HEAD_START + travel - f64::from(k) * SPACING
}

impl Triagem {
    pub fn new(players: usize, seed: &str) -> Self {
        let count = players as i32;
        let players = (0..count)
            .map(|i| {
                let mut p = Player {
                    at: Point::default(),
                    face: 0.0,
                    alive: true,
                    next: 0,
                    burnt: 0,
                    hits: 0,
                    errors: 0,
                    pace: 0.0,
                    cool: 0,
                    wait: 0,
                    fell: 0,
                    was_action: false,
                    lane: (i, count),
                };
                p.stand();
                p
            })
            .collect();
        Self {
            done: false,
            seed: hash_seed(seed),
            players,
            phase: Phase::Ready,
            t: 0,
            duration: ticks(READY_SECONDS),
            travel: 0.0,
            winner: None,
        }
    }

    pub fn globals(&mut self, f: &mut dyn Fields) {
        let players = self.players.len();
        let mut phase = self.phase as i32;
        f.int("phase", &mut phase, 0, 2);
        self.phase = Phase::ALL[phase as usize];
        f.flag("done", &mut self.done);
        f.since("t", &mut self.t);
        f.span("duration", &mut self.duration, 200);
        let mut seed = self.seed as i32;
        f.int("rng", &mut seed, i32::MIN, i32::MAX);
        self.seed = seed as u32;
        f.real("travel", &mut self.travel, TRAVEL);
        someone(f, "winner", &mut self.winner, players);
    }

    fn set_phase(&mut self, phase: Phase, duration: u32, step: &mut Step) {
        self.phase = phase;
        self.t = 0;
        self.duration = duration;
        step.events.push(Event::new(Kind::Phase, &[phase as i32]));
    }

    fn is_picture(&self, k: i32) -> bool {
        item_at(self.seed, k as usize).burn
    }

    /// Dá destino à próxima peça. Só o servidor conta acerto e erro.
    fn decide(&mut self, index: usize, burned: bool, step: &mut Step) {
        let item = self.players[index].next;
        let ok = self.is_picture(item) == burned;
        let p = &mut self.players[index];
        p.next += 1;
        p.burnt = ((p.burnt << 1) | i32::from(burned)) & 0xff;
        if !p.alive {
            return;
        }
        if burned {
            step.events.push(Event::new(Kind::Burn, &[index as i32, item, i32::from(ok)]));
        } else if !ok {
            step.events.push(Event::new(Kind::Miss, &[index as i32, item]));
        }
        if !step.decides() {
            return;
        }
        if ok {
            p.hits += 1;
        } else {
            p.errors += 1;
        }
    }

    fn step_player(&mut self, index: usize, step: &mut Step) {
        let input = step.input(index);
        let speed = rate_at(seconds(self.t)) * SPACING;
        let running = self.phase == Phase::Run;
        let is_picture = self.is_picture(self.players[index].next);
        let p = &mut self.players[index];
        let pressed = input.action && !p.was_action;
        p.was_action = input.action;
        p.cool = p.cool.saturating_sub(1);
        let waiting = p.wait > 0;
        p.wait = p.wait.saturating_sub(1);
        if running && p.alive && (waiting || (pressed && p.cool == 0)) {
            // Um aperto que a rede atrasou vale onde a peça estava quando a pessoa apertou.
            let at = item_z(self.travel, p.next) - speed * f64::from(input.late) * DT;
            if at >= GATE_FROM {
                p.wait = 0;
                p.cool = ticks(COOLDOWN);
                p.pace += ((at - GATE_FROM) / (GATE_TO - GATE_FROM)).min(1.0);
                self.decide(index, true, step);
            } else if !waiting && at + speed * EARLY >= GATE_FROM && is_picture {
                p.wait = ticks(EARLY) + 1;
            } else if p.wait == 0 {
                p.cool = ticks(COOLDOWN);
                step.tell(Kind::Pull, index);
            }
        }
        loop {
            let next = self.players[index].next;
            let late = if running && self.is_picture(next) { speed * LATE } else { 0.0 };
            if item_z(self.travel, next) <= GATE_TO + late {
                break;
            }
            self.decide(index, false, step);
        }
    }

    /// Do melhor ao pior: quem durou mais, errou menos, acertou mais e foi mais rápido.
    pub fn ranking(&self) -> Vec<usize> {
        let mut order: Vec<usize> = (0..self.players.len()).collect();
        order.sort_by(|i, j| {
            let (a, b) = (&self.players[*i], &self.players[*j]);
            // Quem caiu há menos tempo durou mais.
            (!a.alive)
                .cmp(&!b.alive)
                .then(a.fell.cmp(&b.fell))
                .then(a.errors.cmp(&b.errors))
                .then(b.hits.cmp(&a.hits))
                .then(a.pace.total_cmp(&b.pace))
                .then(i.cmp(j))
        });
        order
    }

    /// Leva para o fogo quem errou demais. Se seriam todos juntos, o melhor deles é poupado.
    fn judge(&mut self, step: &mut Step) {
        let order: Vec<usize> = self.ranking().into_iter().filter(|i| self.players[*i].alive).collect();
        let mut doomed: Vec<usize> = order.iter().copied().filter(|i| self.players[*i].errors >= MAX_ERRORS).collect();
        if doomed.len() == order.len() {
            doomed.remove(0);
        }
        for i in &doomed {
            self.players[*i].alive = false;
            step.tell(Kind::Doom, *i);
        }
        if order.len() - doomed.len() > 1 && self.t < self.duration {
            return;
        }
        let winner = self.ranking()[0];
        self.winner = Some(winner);
        self.set_phase(Phase::Over, ticks(OUTRO_SECONDS), step);
        step.tell(Kind::Win, winner);
    }

    pub fn step(&mut self, step: &mut Step) {
        self.t += 1;
        if self.phase == Phase::Ready && self.t >= self.duration {
            self.set_phase(Phase::Run, ticks(RUN_SECONDS), step);
        }
        if self.phase == Phase::Over {
            self.done |= step.decides() && self.t >= self.duration;
            return;
        }
        if self.phase == Phase::Run {
            self.travel += rate_at(seconds(self.t)) * SPACING * DT;
        }
        for i in 0..self.players.len() {
            if !self.players[i].alive {
                self.players[i].fell += 1;
            }
            // O que os outros fazem na esteira deles, só o servidor sabe.
            if step.predicts.is_none_or(|you| you == i) {
                self.step_player(i, step);
            }
            self.players[i].stand();
        }
        if step.decides() && self.phase == Phase::Run {
            self.judge(step);
        }
    }
}
