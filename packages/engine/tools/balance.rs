//! Relatório de equilíbrio, só com bots: `pnpm --filter @juns/engine balance`. `N=4` mostra só partidas com quatro e
//! `GAME=linha` só um minijogo.

use std::collections::HashMap;

use juns_engine::{
    HZ,
    event::{Event, Kind},
    input::Input,
    linha, triagem,
    world::{Bot, Game, Id, Seen, Step, World},
};

const PLAYERS: [usize; 4] = [2, 3, 4, 6];

fn at(list: &mut [f64], k: f64) -> f64 {
    list.sort_unstable_by(f64::total_cmp);
    list.get((list.len() as f64 * k) as usize).copied().unwrap_or(f64::NAN)
}

fn spread(list: &mut [f64]) -> String {
    [0.1, 0.5, 0.9].map(|k| format!("{:.0}", at(list, k))).join("/")
}

/// Joga uma rodada inteira e conta cada passo a quem chamou.
fn play(id: Id, n: usize, seed: usize, mut on_step: impl FnMut(&World, &[Event])) -> f64 {
    let mut world = World::new(id, n, &seed.to_string(), 0);
    let mut bots: Vec<Bot> = (0..n).map(|i| Bot::new(id, &format!("{seed}:b{i}"))).collect();
    let mut events = Vec::new();
    let mut inputs: Vec<Input> = Vec::new();
    while !world.game.is_done() {
        inputs.clear();
        inputs.extend(bots.iter_mut().enumerate().map(|(i, bot)| bot.input(&world.game, i)));
        events.clear();
        world.step(&mut Step { inputs: &inputs, seen: &Seen::default(), predicts: None, events: &mut events });
        on_step(&world, &events);
    }
    f64::from(world.tick) / f64::from(HZ)
}

fn seconds(ticks: u32) -> f64 {
    f64::from(ticks) / f64::from(HZ)
}

#[derive(Default)]
struct Count(HashMap<Kind, f64>);

impl Count {
    fn add(&mut self, events: &[Event]) {
        for e in events {
            *self.0.entry(e.kind).or_default() += 1.0;
        }
    }
    fn of(&self, kind: Kind) -> f64 {
        self.0.get(&kind).copied().unwrap_or_default()
    }
}

fn ima(n: usize) {
    let (mut total, mut holds, mut count) = (Vec::new(), Vec::new(), Count::default());
    let (mut first_dies, mut untouched) = (0.0, 0.0);
    for seed in 0..150 {
        let (mut chosen, mut passes, mut since) = (0, 0, 0);
        total.push(play(Id::Ima, n, seed, |world, events| {
            count.add(events);
            for e in events {
                match e.kind {
                    Kind::Chosen => (chosen, passes, since) = (e.player(), 0, world.tick),
                    Kind::Pass => {
                        passes += 1;
                        holds.push(seconds(world.tick - since));
                        since = world.tick;
                    }
                    Kind::Caught => {
                        first_dies += f64::from(e.player() == chosen);
                        untouched += f64::from(passes == 0);
                    }
                    _ => {}
                }
            }
        }));
    }
    let deaths = count.of(Kind::Caught);
    println!(
        "eletroímã, {n} bots: {}s p10/p50/p90 | trocas por morte {:.1}, tempo com o peso {:.1}s (p90 {:.1}s) | \
         sorteado morre {:.0}%, sem nenhuma troca {:.0}% | empurrões por morte {:.1}",
        spread(&mut total),
        count.of(Kind::Pass) / deaths,
        at(&mut holds, 0.5),
        at(&mut holds, 0.9),
        100.0 * first_dies / deaths,
        100.0 * untouched / deaths,
        count.of(Kind::Shove) / deaths,
    );
}

fn yard(n: usize) {
    let (mut total, mut turns, mut deaths, mut count) = (Vec::new(), Vec::new(), Vec::new(), Count::default());
    let mut winner_points = 0;
    const RUNS: usize = 60;
    for seed in 0..RUNS {
        let mut since = 0;
        let mut points = 0;
        total.push(play(Id::Linha, n, seed, |world, events| {
            count.add(events);
            let Game::Linha(game) = &world.game else { return };
            for e in events {
                match e.kind {
                    Kind::Phase if e.numbers[0] == linha::Phase::Run as i32 => since = world.tick,
                    Kind::Phase if e.numbers[0] == linha::Phase::End as i32 => turns.push(seconds(world.tick - since)),
                    Kind::Hit => deaths.push(game.players[e.player()].at.z),
                    _ => {}
                }
            }
            points = game.winner.map_or(0, |i| game.players[i].points);
        }));
        winner_points += points;
    }
    let played = turns.len() as f64;
    let runners = played * (n - 1) as f64;
    let shots = count.of(Kind::Shot);
    println!(
        "linha de tiro, {n} bots: {}s p10/p50/p90, vez {:.0}s (p90 {:.0}s) | corredor vence a vez {:.2} | \
         baleados {:.2}, tempo {:.2} | tiros por vez {:.2}, acerto {:.2}, feridos {:.2}, empurrões {:.2} | \
         morte em z {} (torre {}) | pontos do 1º {:.2}",
        spread(&mut total),
        at(&mut turns, 0.5),
        at(&mut turns, 0.9),
        count.of(Kind::Arrive) / played,
        count.of(Kind::Hit) / runners,
        count.of(Kind::Boom) / runners,
        shots / played,
        (count.of(Kind::Hit) + count.of(Kind::Wound)) / shots,
        count.of(Kind::Wound) / runners,
        count.of(Kind::Shove) / played,
        spread(&mut deaths),
        linha::constants::GOAL_Z,
        f64::from(winner_points) / RUNS as f64,
    );
}

fn furnace(n: usize) {
    let (mut total, mut first_error, mut first_death, mut count) =
        (Vec::new(), Vec::new(), Vec::new(), Count::default());
    let mut wrong = 0;
    for seed in 0..200 {
        let (mut erred, mut died) = (false, false);
        // O relógio da fase recomeça quando a partida acaba.
        let mut clock = 0.0;
        total.push(play(Id::Triagem, n, seed, |world, events| {
            count.add(events);
            let Game::Triagem(game) = &world.game else { return };
            for e in events {
                let bad_burn = e.kind == Kind::Burn && e.numbers[2] == 0;
                wrong += i32::from(bad_burn);
                if !erred && (bad_burn || e.kind == Kind::Miss) {
                    erred = true;
                    first_error.push(clock);
                }
                if !died && e.kind == Kind::Doom {
                    died = true;
                    first_death.push(clock);
                }
            }
            clock = seconds(game.t);
        }));
    }
    let end = at(&mut total, 0.5) - triagem::constants::READY_SECONDS - triagem::constants::OUTRO_SECONDS;
    println!(
        "triagem, {n} bots: {}s p10/p50/p90 | 1º erro {:.0}s, 1ª morte {:.0}s | ritmo no fim {:.1}/s | \
         queimou errado {wrong}, deixou passar {}, à toa {}, de {}",
        spread(&mut total),
        at(&mut first_error, 0.5),
        at(&mut first_death, 0.5),
        triagem::rate_at(end),
        count.of(Kind::Miss),
        count.of(Kind::Pull),
        count.of(Kind::Burn),
    );
}

type Report = fn(usize);

fn main() {
    let only = std::env::var("N").ok().and_then(|n| n.parse::<usize>().ok());
    let game = std::env::var("GAME").unwrap_or_default();
    const REPORTS: [(&str, Report); 3] = [("eletroima", ima), ("linha", yard), ("triagem", furnace)];
    for (_, report) in REPORTS.iter().filter(|(name, _)| game.is_empty() || game == *name) {
        for n in PLAYERS.into_iter().filter(|n| only.is_none_or(|only| only == *n)) {
            report(n);
        }
    }
}
