//! A sala e várias pessoas ligadas por uma rede de mentira, com atraso, perda e relógios que não combinam.

use serde_json::{Value, json};

use super::{
    bytes::Writer,
    client::{Client, FIRST_LEAD},
    inbox::Inbox,
};
use crate::{
    HZ,
    event::{Event, Kind},
    input::Input,
    math::ticks,
    rng::Rng,
    room::{Outside, PROTOCOL, Room},
    world::{Bot, Game, Id, World},
};

#[derive(Clone, Copy)]
struct Net {
    /// Ida ou volta, em segundos, e quanto varia.
    delay: f64,
    jitter: f64,
    /// Parte dos pacotes que some, e quantos somem de cada vez.
    loss: f64,
    burst: f64,
    /// Bytes que saem da página por passo: o resto espera na fila.
    rate: f64,
}

const CLEAN: Net = Net { delay: 0.002, jitter: 0.001, loss: 0.0, burst: 1.0, rate: f64::INFINITY };
const HOME: Net = Net { delay: 0.03, jitter: 0.004, loss: 0.02, burst: 1.0, rate: f64::INFINITY };
const ROUGH: Net = Net { delay: 0.06, jitter: 0.008, loss: 0.05, burst: 4.0, rate: f64::INFINITY };
/// O navegador só deixa sair 18 KiB por segundo, como quando a rede perde pacotes.
const NARROW: Net = Net { rate: 140.0, ..ROUGH };

struct Pipe {
    net: Net,
    rng: Rng,
    is_losing: bool,
    free_at: f64,
    sent: u32,
    packets: Vec<(f64, Vec<u8>)>,
}

impl Pipe {
    fn new(net: Net, seed: &str) -> Self {
        Self { net, rng: Rng::new(seed), is_losing: false, free_at: 0.0, sent: 0, packets: Vec::new() }
    }

    fn push(&mut self, now: f64, bytes: &[u8]) {
        let Net { delay, jitter, loss, burst, rate } = self.net;
        self.sent += 1;
        // Cada datagrama leva uns 40 bytes de cabeçalho.
        self.free_at = self.free_at.max(now) + (bytes.len() + 40) as f64 / rate;
        // Entra e sai da fase ruim de modo que a perda média seja `loss`.
        let turn = if self.is_losing { 1.0 / burst } else { loss / (1.0 - loss) / burst };
        self.is_losing ^= self.rng.roll() < turn;
        if !self.is_losing {
            let at = self.free_at + (delay + jitter * self.rng.roll()) * f64::from(HZ);
            self.packets.push((at, bytes.to_vec()));
        }
    }

    /// Tira o próximo pacote que já chegou.
    fn pull(&mut self, now: f64) -> Option<(f64, Vec<u8>)> {
        let (index, _) = self.packets.iter().enumerate().min_by(|a, b| a.1.0.total_cmp(&b.1.0))?;
        (self.packets[index].0 <= now).then(|| self.packets.remove(index))
    }
}

type Brain = Box<dyn FnMut(&World, usize) -> Input>;

struct Person {
    client: Client,
    drawn: World,
    up: Pipe,
    down: Pipe,
    /// O relógio da página não é o do servidor.
    clock: f64,
    /// Passos entre duas imagens, e a hora da próxima.
    frame: f64,
    next_frame: f64,
    brain: Brain,
    events: Vec<Event>,
    /// Pausado: a página não roda, e o que chega espera na fila.
    is_frozen: bool,
    was_frozen: bool,
}

#[derive(Default)]
struct Wires {
    fast: Vec<(u8, Vec<u8>)>,
    said: Vec<Value>,
}

impl Outside for Wires {
    fn send(&mut self, seat: u8, reliable: bool, bytes: &[u8]) {
        if !reliable {
            self.fast.push((seat, bytes.to_vec()));
        }
    }

    fn say(&mut self, message: &Value) {
        self.said.push(message.clone());
    }
}

struct Lab {
    room: Room,
    wires: Wires,
    people: Vec<Person>,
    now: u32,
    /// Um servidor ocupado deixa de dar passos e depois corre para alcançar.
    is_busy: bool,
    owed: u32,
}

impl Lab {
    /// `people` pessoas e o resto de bots do servidor, em um minijogo só.
    fn new(id: Id, people: usize, players: usize, net: Net, fps: f64) -> Self {
        let mut room = Room::new(serde_json::from_value(json!({ "seed": "lab" })).unwrap());
        let mut wires = Wires::default();
        let mut say = |room: &mut Room, seat: u8, message: Value| {
            room.message(seat, true, message.to_string().as_bytes(), &mut wires);
        };
        for seat in 0..people as u8 {
            room.enter(seat, &format!("u{seat}"), &mut Wires::default());
            say(&mut room, seat, json!({ "type": "hello", "version": PROTOCOL, "name": "x" }));
        }
        let plan = json!({ "pool": [id], "rounds": { "eletroima": 1, "linha": 1, "triagem": 1 } });
        say(&mut room, 0, json!({ "type": "plan", "plan": plan }));
        say(&mut room, 0, json!({ "type": "count", "count": players }));
        say(&mut room, 0, json!({ "type": "start" }));
        for seat in 0..people as u8 {
            say(&mut room, seat, json!({ "type": "ready", "round": 1 }));
        }
        let people = (0..people)
            .map(|you| {
                let mut client = Client::new(1, id, players, Some(you), ticks(4.2), FIRST_LEAD);
                client.stats = Some(super::client::Stats::default());
                let mut bot = Bot::new(id, &format!("cabeça{you}"));
                Person {
                    client,
                    drawn: World::new(id, players, "", 0),
                    up: Pipe::new(net, &format!("up{you}")),
                    down: Pipe::new(Net { rate: f64::INFINITY, ..net }, &format!("down{you}")),
                    clock: 1000.0 * you as f64 + 0.37,
                    frame: f64::from(HZ) / fps,
                    next_frame: 0.0,
                    brain: Box::new(
                        move |world, you| {
                            if world.hold > 0 { crate::input::IDLE } else { bot.input(&world.game, you) }
                        },
                    ),
                    events: Vec::new(),
                    is_frozen: false,
                    was_frozen: false,
                }
            })
            .collect();
        Self { room, wires, people, now: 0, is_busy: false, owed: 0 }
    }

    /// Um passo do servidor, com as imagens que cada pessoa vê nesse meio tempo.
    fn tick(&mut self, mut on_frame: impl FnMut(usize, &Person)) {
        self.now += 1;
        let now = f64::from(self.now);
        if self.now.is_multiple_of(HZ / 4) {
            for (you, p) in self.people.iter().enumerate() {
                self.room.latency(you as u8, (2e6 * p.up.net.delay) as u32);
            }
        }
        for (you, p) in self.people.iter_mut().enumerate() {
            while p.next_frame < now {
                let at = p.next_frame;
                p.next_frame += p.frame;
                if p.is_frozen {
                    p.was_frozen = true;
                    continue;
                }
                let has_woken = std::mem::take(&mut p.was_frozen);
                while let Some((when, bytes)) = p.down.pull(at) {
                    // A página não sabe quanto um pacote esperou por ela.
                    p.client.receive(&bytes, if has_woken { at } else { when } + p.clock);
                }
                let mut packet = Writer::default();
                while p.client.is_due(at + p.clock) {
                    let input = (p.brain)(&p.drawn, you);
                    p.client.step(input, at + p.clock);
                }
                // Vários passos de uma vez cabem em um pacote.
                p.client.tell(&mut packet);
                if !packet.0.is_empty() {
                    p.up.push(at, &packet.0);
                }
                p.client.draw(at + p.clock, &mut p.drawn);
                p.events.append(&mut p.client.events);
                on_frame(you, p);
            }
            while let Some((_, bytes)) = p.up.pull(now) {
                self.room.message(you as u8, false, &bytes, &mut self.wires);
            }
        }
        self.owed += 1;
        let steps = if self.is_busy { 0 } else { self.owed.min(2) };
        self.owed -= steps;
        for _ in 0..steps {
            self.room.tick(&mut self.wires);
        }
        for (seat, bytes) in self.wires.fast.drain(..) {
            self.people[seat as usize].down.push(now, &bytes);
        }
    }

    fn run(&mut self, ticks: u32) {
        for _ in 0..ticks {
            self.tick(|_, _| {});
        }
    }

    fn truth(&self) -> &World {
        self.room.world().unwrap()
    }
}

fn high(list: &[f32], k: f64) -> f32 {
    let mut list = list.to_vec();
    list.sort_unstable_by(f32::total_cmp);
    list[((list.len() - 1) as f64 * k) as usize]
}

struct Report {
    behind: f32,
    ahead: f32,
    /// Correções que se notariam, por segundo, e a maior parte delas.
    visible: f64,
    p99: f32,
    bytes_per_second: f64,
    largest: u32,
    starved: f64,
    blind: f64,
}

/// Uma rodada de verdade, jogada por pessoas atrás desta rede.
fn measure(id: Id, net: Net, fps: f64) -> Report {
    let mut lab = Lab::new(id, 3, 6, net, fps);
    lab.run(ticks(8.0));
    for p in &mut lab.people {
        p.client.stats = Some(super::client::Stats::default());
    }
    let seconds = 25.0;
    lab.run(ticks(seconds));
    let stats: Vec<_> = lab.people.iter().map(|p| p.client.stats.as_ref().unwrap()).collect();
    let all = |of: fn(&super::client::Stats) -> &Vec<f32>| -> Vec<f32> {
        stats.iter().flat_map(|s| of(s).iter().copied()).collect()
    };
    let corrections = all(|s| &s.corrections);
    let sum = |of: fn(&super::client::Stats) -> u32| stats.iter().map(|s| f64::from(of(s))).sum::<f64>();
    let people = stats.len() as f64;
    Report {
        behind: high(&all(|s| &s.behind), 0.5),
        ahead: high(&all(|s| &s.ahead), 0.5),
        visible: corrections.iter().filter(|c| **c > 0.03).count() as f64 / seconds / people,
        p99: high(&corrections, 0.99),
        bytes_per_second: sum(|s| s.bytes) / seconds / people,
        largest: stats.iter().map(|s| s.largest).max().unwrap(),
        starved: sum(|s| s.starved) / sum(|s| s.snapshots),
        blind: sum(|s| s.blind) / all(|s| &s.behind).len() as f64,
    }
}

#[test]
fn a_propria_pessoa_quase_nunca_e_corrigida_e_os_outros_ficam_perto() {
    for id in [Id::Ima, Id::Linha] {
        // Passos: atraso máximo dos outros, dianteira máxima de si mesmo.
        for (name, net, fps, behind, ahead) in
            [("limpa", CLEAN, 144.0, 0.5, 4.0), ("casa", HOME, 60.0, 0.5, 12.0), ("ruim", ROUGH, 144.0, 1.0, 24.0)]
        {
            let r = measure(id, net, fps);
            println!(
                "{id:?} {name}: outros {:.1} passos atrás, eu {:.1} à frente, correções visíveis {:.2}/s, p99 {:.3} m, \
                 {:.1} KiB/s, maior {} B, sem entrada {:.1}%, imagens às cegas {:.1}%",
                r.behind,
                r.ahead,
                r.visible,
                r.p99,
                r.bytes_per_second / 1024.0,
                r.largest,
                100.0 * r.starved,
                100.0 * r.blind,
            );
            assert!(r.behind < behind && r.ahead < ahead, "{name}");
            assert!(r.p99 < 0.12 && r.visible < 1.5, "{name}");
            assert!(r.bytes_per_second < 16.0 * 1024.0 && r.largest <= 400, "{name}");
            assert!(r.starved < 0.08 && r.blind < 0.1, "{name}");
        }
    }
}

#[test]
fn os_outros_andam_lisos_na_imagem() {
    for net in [CLEAN, HOME] {
        let mut lab = Lab::new(Id::Linha, 2, 2, net, 144.0);
        lab.run(ticks(4.2 + crate::linha::constants::READY_SECONDS + 1.0));
        let Game::Linha(game) = &lab.truth().game else { unreachable!() };
        let shooter = game.shooter();
        let runner = 1 - shooter;
        lab.people[runner].brain = Box::new(|_, _| Input::moving(0.0, -1.0));
        lab.people[shooter].brain = Box::new(|_, _| crate::input::IDLE);
        lab.run(ticks(1.0));
        let mut path = Vec::new();
        for _ in 0..ticks(1.0) {
            lab.tick(|you, p| {
                if you == shooter {
                    path.push(p.drawn.game.at(runner).z);
                }
            });
        }
        let steps: Vec<f64> = path.windows(2).map(|w| w[0] - w[1]).collect();
        let mean = steps.iter().sum::<f64>() / steps.len() as f64;
        assert!(mean > 0.01, "{mean}");
        let rough = steps.iter().filter(|s| (**s - mean).abs() > 0.25 * mean).count();
        assert!(rough * 20 < steps.len(), "{rough} de {} (média {mean:.4})", steps.len());
    }
}

#[test]
fn todo_acontecimento_e_ouvido_uma_vez_por_todos() {
    let mut lab = Lab::new(Id::Ima, 3, 4, ROUGH, 60.0);
    lab.run(ticks(40.0));
    let count = |p: &Person, kind: Kind| p.events.iter().filter(|e| e.kind == kind).count();
    for kind in [Kind::Pass, Kind::Caught, Kind::Chosen] {
        let heard: Vec<usize> = lab.people.iter().map(|p| count(p, kind)).collect();
        assert!(heard[0] > 0 && heard.iter().all(|n| *n == heard[0]), "{kind:?} {heard:?}");
    }
    // Cada bote é visto por quem o deu na hora, e não de novo quando o servidor confirma.
    let lunges =
        |p: &Person, by: usize| p.events.iter().filter(|e| e.kind == Kind::Lunge && e.player() == by).count() as i32;
    for by in 0..3 {
        let own = lunges(&lab.people[by], by);
        let other = lunges(&lab.people[(by + 1) % 3], by);
        assert!(own > 0 && (own - other).abs() <= 1 + own / 10, "{by}: {own} {other}");
    }
}

#[test]
fn um_aperto_curto_sobrevive_a_perda() {
    let mut lab = Lab::new(Id::Ima, 1, 6, ROUGH, 60.0);
    lab.run(ticks(4.2));
    // Aperta por um passo só, a cada segundo.
    let mut n = 0;
    lab.people[0].brain = Box::new(move |_, _| {
        n += 1;
        Input { action: n % HZ == 0, ..crate::input::IDLE }
    });
    let mut seen = 0;
    let mut was = false;
    for _ in 0..ticks(12.0) {
        lab.run(1);
        let Game::Ima(game) = &lab.truth().game else { unreachable!() };
        let is = game.players[0].was_action;
        seen += i32::from(is && !was);
        was = is;
    }
    assert!((11..=12).contains(&seen), "{seen}");
}

#[test]
fn quem_ja_mediu_a_rede_comeca_na_distancia_certa() {
    for lead in [3, 20] {
        // O primeiro retrato fica no caminho, para ser lido aqui.
        let mut lab = Lab::new(Id::Ima, 1, 2, Net { delay: 60.0, ..CLEAN }, 60.0);
        lab.run(1);
        let (_, first) = lab.people[0].down.packets.remove(0);
        let mut client = Client::new(1, Id::Ima, 2, Some(0), 0, f64::from(lead));
        assert!(client.receive(&first, 100.0));
        let mut steps = 0;
        while client.is_due(100.0) {
            client.step(crate::input::IDLE, 100.0);
            steps += 1;
        }
        assert_eq!(steps, lead);
    }
}

#[test]
fn o_servidor_so_volta_no_tempo_ate_onde_a_rede_explica() {
    let mut inbox = Inbox::new(0);
    assert_eq!(inbox.rewind(26), 26, "sem medida vale a regra");
    inbox.measure(20_000);
    assert_eq!(inbox.rewind(26), 13);
    assert_eq!(inbox.rewind(0), 0);
    inbox.measure(300_000);
    assert_eq!(inbox.rewind(26), 26);
}

#[test]
fn o_tiro_acerta_o_que_o_atirador_via() {
    use crate::linha::{Phase, aim_at};
    let (mut shots, mut hits) = (0, 0);
    for seed in 0..6 {
        let mut lab = Lab::new(Id::Linha, 2, 2, Net { delay: 0.045, ..HOME }, 144.0);
        lab.run(ticks(4.2) + seed * 37);
        let shooter = {
            let Game::Linha(game) = &lab.truth().game else { unreachable!() };
            game.shooter()
        };
        let runner = 1 - shooter;
        // Corre em zigue-zague; o atirador mira exatamente no que vê, sem prever nada.
        let mut n = 0;
        lab.people[runner].brain = Box::new(move |_, _| {
            n += 1;
            Input::moving(if n / 130 % 2 == 0 { 1.0 } else { -1.0 }, 0.0)
        });
        let mut on_target = 0;
        lab.people[shooter].brain = Box::new(move |world, _| {
            let Game::Linha(game) = &world.game else { unreachable!() };
            if game.phase != Phase::Run {
                return crate::input::IDLE;
            }
            let body = world.game.bodies()[runner];
            let (yaw, pitch) = aim_at(body.at.x, body.height * 0.6, body.at.z);
            let is_clear = crate::linha::exposed(body.at, body.height * 0.6);
            on_target = if is_clear { on_target + 1 } else { 0 };
            Input { action: on_target > 20 && game.reload == 0, ..crate::input::IDLE }.aimed(yaw, pitch)
        });
        for _ in 0..ticks(crate::linha::constants::READY_SECONDS + 9.0) {
            lab.run(1);
            if lab.people[shooter].events.iter().any(|e| e.kind == Kind::Shot) {
                break;
            }
        }
        lab.run(ticks(0.5));
        let has = |kind| lab.people[shooter].events.iter().any(|e| e.kind == kind);
        shots += u32::from(has(Kind::Shot));
        hits += u32::from(has(Kind::Wound) || has(Kind::Hit));
    }
    assert!(shots >= 5, "{shots}");
    assert_eq!(hits, shots);
}

#[test]
fn a_aba_que_parou_volta_direto_para_o_presente() {
    let mut lab = Lab::new(Id::Ima, 1, 4, HOME, 60.0);
    lab.run(ticks(8.0));
    lab.people[0].is_frozen = true;
    lab.run(ticks(3.0));
    lab.people[0].is_frozen = false;
    lab.run(ticks(0.4));
    let truth = lab.truth().tick;
    let you = &lab.people[0];
    assert!(you.client.world().tick.abs_diff(truth) < 16, "{} {truth}", you.client.world().tick);
    assert!(crate::space::distance(you.drawn.game.at(0), lab.truth().game.at(0)) < 2.0);
}

#[test]
fn uma_pagina_que_travou_nao_acha_que_a_rede_ficou_lenta() {
    // Quando a página para, por quanto tempo, e quantas vezes, com um respiro no meio.
    let stops = [("ao montar a cena", 0.0, 0.25, 6), ("no meio", 8.0, 0.35, 1), ("por muito tempo", 8.0, 1.5, 1)];
    for (net_name, net, most_ahead) in
        [("limpa", CLEAN, 5.0), ("casa", HOME, 13.0), ("ruim", ROUGH, 26.0), ("estreita", NARROW, 30.0)]
    {
        for (name, start, length, times) in stops {
            let mut lab = Lab::new(Id::Linha, 2, 4, net, 144.0);
            lab.run(ticks(start));
            for _ in 0..times {
                lab.people[0].is_frozen = true;
                lab.run(ticks(length));
                lab.people[0].is_frozen = false;
                lab.run(ticks(0.03));
            }
            lab.run(ticks(0.5));
            lab.people[0].client.stats = Some(super::client::Stats::default());
            lab.run(ticks(2.0));
            let stats = lab.people[0].client.stats.as_ref().unwrap();
            let (behind, ahead) = (high(&stats.behind, 0.5), high(&stats.ahead, 0.5));
            println!(
                "{net_name}, {name}: {ahead} à frente, outros {behind} atrás, {} de {} sem entrada",
                stats.starved, stats.snapshots
            );
            assert!((1.0..most_ahead).contains(&ahead) && behind < 1.5, "{net_name}, {name}");
            assert!(stats.starved * 10 < stats.snapshots, "{net_name}, {name}");
        }
    }
}

#[test]
fn um_solucao_da_rede_e_logo_esquecido() {
    for (name, net, most) in [("limpa", CLEAN, 12.0), ("ruim", ROUGH, 32.0)] {
        let mut lab = Lab::new(Id::Linha, 2, 4, net, 144.0);
        lab.run(ticks(8.0));
        // Nada sai nem chega por um tempo, e depois vem tudo junto.
        let free = f64::from(lab.now + ticks(0.4));
        (lab.people[0].up.free_at, lab.people[0].down.free_at) = (free, free);
        lab.run(ticks(0.4 + 1.5));
        lab.people[0].client.stats = Some(super::client::Stats::default());
        lab.run(ticks(0.3));
        let stats = lab.people[0].client.stats.as_ref().unwrap();
        let (behind, ahead) = (high(&stats.behind, 0.5), high(&stats.ahead, 0.5));
        println!("soluço, {name}: {ahead} à frente, outros {behind} atrás");
        assert!(ahead < most && behind < 10.0, "{name}");
    }
}

#[test]
fn perda_e_tremor_nao_parecem_uma_rede_entupida() {
    // Tremor de até 60 ms, e um servidor que se atrasa 0,4 s e depois alcança.
    for net in [ROUGH, Net { jitter: 0.06, ..ROUGH }] {
        let mut lab = Lab::new(Id::Linha, 2, 4, net, 240.0);
        lab.run(ticks(6.0));
        lab.is_busy = true;
        lab.run(ticks(0.4));
        lab.is_busy = false;
        lab.run(ticks(1.0));
        let before = lab.people[0].up.sent;
        lab.run(ticks(20.0));
        let per_second = f64::from(lab.people[0].up.sent - before) / 20.0;
        println!("{per_second} pacotes por segundo");
        assert!(per_second > 115.0);
    }
}

#[test]
fn um_soluco_nao_faz_a_pagina_mandar_menos() {
    let mut lab = Lab::new(Id::Linha, 2, 4, ROUGH, 144.0);
    lab.run(ticks(6.0));
    // As entradas de 0,4 s esperam e chegam juntas, como enquanto a cena é montada.
    lab.people[0].up.free_at = f64::from(lab.now + ticks(0.4));
    lab.run(ticks(1.0));
    let before = lab.people[0].up.sent;
    lab.run(ticks(4.0));
    let per_second = f64::from(lab.people[0].up.sent - before) / 4.0;
    println!("depois de um soluço: {per_second} por segundo");
    assert!(per_second > 115.0);
}

#[test]
fn uma_rede_entupida_recebe_menos_pacotes_em_vez_de_uma_fila() {
    // Cabe menos do que um pacote por passo: sem ceder, a fila só cresceria.
    let mut lab = Lab::new(Id::Linha, 2, 4, Net { rate: 45.0, ..HOME }, 144.0);
    lab.run(ticks(12.0));
    for p in &mut lab.people {
        p.client.stats = Some(super::client::Stats::default());
    }
    lab.run(ticks(20.0));
    for p in &lab.people {
        let stats = p.client.stats.as_ref().unwrap();
        let ahead = high(&stats.ahead, 0.5);
        let starved = f64::from(stats.starved) / f64::from(stats.snapshots);
        println!("entupida: {ahead} à frente, {:.0}% sem entrada", 100.0 * starved);
        assert!(ahead < 50.0 && starved < 0.2);
    }
}

#[test]
fn lixo_no_canal_rapido_nao_quebra_nada() {
    let mut lab = Lab::new(Id::Linha, 1, 3, CLEAN, 60.0);
    lab.run(ticks(3.0));
    let mut rng = Rng::new("lixo");
    let mut packet = Writer::default();
    for _ in 0..4000 {
        let bytes: Vec<u8> =
            (0..rng.below(80)).map(|i| if i == 0 { 1 + rng.below(2) as u8 } else { rng.below(256) as u8 }).collect();
        lab.room.message(0, false, &bytes, &mut lab.wires);
        lab.people[0].client.receive(&bytes, 400.0);
    }
    // Um retrato de verdade com alguns bytes trocados também não.
    for _ in 0..2000 {
        lab.tick(|_, _| {});
        let person = &mut lab.people[0];
        if let Some((_, bytes)) = person.down.packets.last() {
            let mut bytes = bytes.clone();
            let at = rng.below(bytes.len());
            bytes[at] = rng.below(256) as u8;
            person.client.receive(&bytes, f64::from(lab.now) + person.clock);
        }
        person.client.step(crate::input::IDLE, f64::from(lab.now) + person.clock);
        person.client.tell(&mut packet);
    }
}
