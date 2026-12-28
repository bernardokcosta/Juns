use super::*;
use crate::{
    HZ,
    input::{IDLE, Input},
    world::{Bot, Game, Id, Seen, World},
};

const PRESS: Input = Input { action: true, ..IDLE };

fn step(world: &mut World, inputs: &[Input]) -> Vec<Event> {
    let mut events = Vec::new();
    world.step(&mut Step { inputs, seen: &Seen::default(), predicts: None, events: &mut events });
    events
}

fn kinds(events: &[Event]) -> Vec<Kind> {
    events.iter().map(|e| e.kind).collect()
}

fn triagem(world: &mut World) -> &mut Triagem {
    let Game::Triagem(game) = &mut world.game else { panic!("outro minijogo") };
    game
}

fn new(players: usize, seed: &str) -> World {
    World::new(Id::Triagem, players, seed, 0)
}

/// Quem está em `aces` acerta tudo; os outros ficam parados.
fn perfect(world: &mut World, aces: &[usize]) -> Vec<Input> {
    let game = triagem(world);
    let press = |(i, p): (usize, &Player)| {
        let is_there = item_z(game.travel, p.next) >= 0.0 && item_at(game.seed, p.next as usize).burn;
        if aces.contains(&i) && !p.was_action && is_there { PRESS } else { IDLE }
    };
    game.players.iter().enumerate().map(press).collect()
}

fn first_z(world: &mut World, k: i32) -> f64 {
    item_z(triagem(world).travel, k)
}

fn started() -> World {
    let mut world = new(2, "4");
    while triagem(&mut world).phase != Phase::Run {
        step(&mut world, &[]);
    }
    world
}

#[test]
fn e_deterministica_acaba_sempre_e_sobra_um_vivo() {
    let play = |n: usize| {
        let mut world = new(n, &n.to_string());
        let mut bots: Vec<Bot> = (0..n).map(|i| Bot::new(Id::Triagem, &format!("{n}:{i}"))).collect();
        let mut log = Vec::new();
        while !world.game.is_done() {
            let inputs: Vec<Input> = bots.iter_mut().enumerate().map(|(i, b)| b.input(&world.game, i)).collect();
            log.extend(step(&mut world, &inputs));
            assert!(world.tick < HZ * 200, "não acabou");
        }
        (world, log)
    };
    for n in 2..=6 {
        let (mut world, log) = play(n);
        assert_eq!(play(n).1, log);
        let game = triagem(&mut world);
        assert_eq!(game.players.iter().filter(|p| p.alive).count(), 1);
        assert_eq!(Some(game.ranking()[0]), game.winner);
    }
}

#[test]
fn ensina_primeiro_um_quadro_uma_ferramenta_e_pegadinhas_so_depois() {
    for seed in 1..60 {
        assert!(item_at(seed, 0).burn && !item_at(seed, 1).burn);
        assert!((0..TRICKS_AFTER).all(|k| item_at(seed, k).look < FIRST_TRICK));
        assert_eq!((0..60).filter(|k| item_at(seed, *k).burn).count(), 30);
    }
}

#[test]
fn as_pecas_sao_as_mesmas_da_engine_em_typescript() {
    for (k, (burn, look)) in crate::golden::ITEMS.iter().enumerate() {
        assert_eq!(item_at(7, k), Item { burn: *burn, look: *look as usize });
    }
}

#[test]
fn queimar_quadro_e_deixar_ferramenta_passar_sao_acertos() {
    let mut world = new(2, "4");
    while first_z(&mut world, 0) < 0.0 {
        step(&mut world, &[]);
    }
    assert_eq!(kinds(&step(&mut world, &[PRESS])), [Kind::Burn]);
    let p = &triagem(&mut world).players[0];
    assert_eq!((p.hits, p.errors, p.next, p.burnt), (1, 0, 1, 1));
    while triagem(&mut world).players[0].next < 2 {
        step(&mut world, &[]);
    }
    let game = triagem(&mut world);
    assert_eq!((game.players[0].hits, game.players[0].errors, game.players[0].burnt), (2, 0, 2));
    // Quem ficou parado deixou o quadro passar.
    assert_eq!((game.players[1].hits, game.players[1].errors, game.players[1].burnt), (1, 1, 0));
}

#[test]
fn apertar_sem_nada_nao_e_erro_queimar_ferramenta_e_e_puxa_para_o_fogo() {
    let mut world = started();
    assert_eq!(kinds(&step(&mut world, &[PRESS])), [Kind::Pull]);
    assert_eq!(triagem(&mut world).players[0].errors, 0);
    while triagem(&mut world).players[0].next < 1 {
        let inputs = perfect(&mut world, &[0]);
        step(&mut world, &inputs);
    }
    while first_z(&mut world, 1) < 0.0 {
        step(&mut world, &[]);
    }
    let before = triagem(&mut world).players[0].at.x;
    assert_eq!(step(&mut world, &[PRESS])[0], Event::new(Kind::Burn, &[0, 1, 0]));
    let p = &triagem(&mut world).players[0];
    assert_eq!(p.errors, 1);
    assert!(p.at.x > before);
}

#[test]
fn um_quadro_na_beirada_vale_cedo_espera_ele_chegar_tarde_ainda_queima() {
    let mut early = started();
    while first_z(&mut early, 0) < GATE_FROM - 0.12 {
        step(&mut early, &[]);
    }
    let mut seen = step(&mut early, &[PRESS]);
    assert_eq!(seen, []);
    for _ in 0..16 {
        seen.extend(step(&mut early, &[]));
    }
    assert_eq!(kinds(&seen), [Kind::Burn]);
    let p = &triagem(&mut early).players[0];
    assert_eq!((p.hits, p.errors, p.next, p.wait), (1, 0, 1, 0));

    let mut tardy = started();
    while first_z(&mut tardy, 0) <= GATE_TO {
        step(&mut tardy, &[]);
    }
    assert_eq!(kinds(&step(&mut tardy, &[PRESS])), [Kind::Burn]);
    let p = &triagem(&mut tardy).players[0];
    assert_eq!((p.hits, p.errors), (1, 0));
}

#[test]
fn a_folga_nao_vale_para_ferramenta_cedo_demais_e_so_um_aperto_a_toa() {
    let mut world = started();
    while triagem(&mut world).players[0].next < 1 {
        let inputs = perfect(&mut world, &[0]);
        step(&mut world, &inputs);
    }
    while first_z(&mut world, 1) < GATE_FROM - 0.12 {
        step(&mut world, &[]);
    }
    assert_eq!(kinds(&step(&mut world, &[PRESS])), [Kind::Pull]);
    for _ in 0..24 {
        step(&mut world, &[]);
    }
    let p = &triagem(&mut world).players[0];
    assert_eq!((p.errors, p.next), (0, 1));
}

#[test]
fn um_aperto_que_a_rede_atrasou_vale_onde_a_peca_estava() {
    let mut world = started();
    while triagem(&mut world).players[0].next < 1 {
        let inputs = perfect(&mut world, &[0]);
        step(&mut world, &inputs);
    }
    // A ferramenta acaba de entrar no alçapão, mas quando a pessoa apertou ainda não estava lá.
    while first_z(&mut world, 1) < GATE_FROM {
        step(&mut world, &[]);
    }
    assert_eq!(kinds(&step(&mut world, &[Input { late: 8, ..PRESS }])), [Kind::Pull]);
}

#[test]
fn no_terceiro_erro_vai_para_a_fornalha_e_quem_sobra_vence() {
    let mut world = new(3, "7");
    let mut events = Vec::new();
    while triagem(&mut world).phase != Phase::Over {
        let inputs = perfect(&mut world, &[1]);
        events.extend(step(&mut world, &inputs));
    }
    // Os dois erraram juntos: morrem no mesmo passo.
    let mut doomed: Vec<usize> = events.iter().filter(|e| e.kind == Kind::Doom).map(Event::player).collect();
    doomed.sort_unstable();
    assert_eq!(doomed, [0, 2]);
    let game = triagem(&mut world);
    assert_eq!(game.winner, Some(1));
    assert_eq!(game.players[0].errors, MAX_ERRORS);
}

#[test]
fn se_todos_cairiam_juntos_um_e_poupado() {
    let mut world = new(4, "2");
    while !world.game.is_done() {
        step(&mut world, &[]);
    }
    assert_eq!(triagem(&mut world).players.iter().filter(|p| p.alive).count(), 1);
}

#[test]
fn quem_nunca_erra_nao_prende_a_rodada_para_sempre() {
    let mut world = new(2, "3");
    while !world.game.is_done() {
        let inputs = perfect(&mut world, &[0, 1]);
        step(&mut world, &inputs);
    }
    assert!(world.tick <= ticks(READY_SECONDS + RUN_SECONDS + OUTRO_SECONDS + 1.0));
}
