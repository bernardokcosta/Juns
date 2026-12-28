use super::*;
use crate::{
    HZ,
    input::IDLE,
    world::{Bot, Game, Id, MAX_PLAYERS, World},
};

fn step(world: &mut World, inputs: &[Input]) -> Vec<Kind> {
    step_seeing(world, inputs, &Seen::default())
}

fn step_seeing(world: &mut World, inputs: &[Input], seen: &Seen) -> Vec<Kind> {
    let mut events = Vec::new();
    world.step(&mut Step { inputs, seen, predicts: None, events: &mut events });
    events.iter().map(|e| e.kind).collect()
}

fn run(world: &mut World, seconds: f64, inputs: &[Input]) -> Vec<Kind> {
    (0..ticks(seconds)).flat_map(|_| step(world, inputs)).collect()
}

fn linha(world: &mut World) -> &mut Linha {
    let Game::Linha(game) = &mut world.game else { panic!("outro minijogo") };
    game
}

/// As entradas de todos parados, menos uma.
fn only(player: usize, input: Input) -> [Input; MAX_PLAYERS] {
    let mut inputs = [IDLE; MAX_PLAYERS];
    inputs[player] = input;
    inputs
}

/// Partida pronta para atirar: quem atira, uma presa e outra pessoa.
fn range() -> (World, usize, usize, usize) {
    let mut world = World::new(Id::Linha, 3, "5", 0);
    run(&mut world, READY_SECONDS + FIRST_LOAD + 0.1, &[]);
    let game = linha(&mut world);
    assert_eq!(game.phase, Phase::Run);
    let order = game.order.clone();
    (world, order[0], order[1], order[2])
}

/// Um lugar sem nada em volta e à vista da torre.
fn open() -> Point {
    for z in (50..120).map(|n| f64::from(n) / 2.0) {
        for x in (-16..12).map(|n| f64::from(n) / 2.0) {
            let near = |c: &Cover| {
                let b = &c.block;
                (b.z - z).abs() < b.half_z + 1.0 && b.x + b.half_x > x - 1.0 && b.x - b.half_x < x + 6.5
            };
            if !COVERS.iter().any(near) && exposed(point(x, z), LOW) {
                return point(x, z);
            }
        }
    }
    panic!("sem lugar aberto")
}

fn aim(at: Point, y: f64) -> Input {
    let (yaw, pitch) = aim_at(at.x, y, at.z);
    Input { action: true, ..IDLE.aimed(yaw, pitch) }
}

fn shoot_at(world: &mut World, shooter: usize, at: Point, y: f64) -> Vec<Kind> {
    let (yaw, pitch) = aim_at(at.x, y, at.z);
    let game = linha(world);
    game.reload = 0;
    game.yaw = yaw;
    game.pitch = pitch;
    game.players[shooter].was_action = false;
    step(world, &only(shooter, aim(at, y)))
}

fn wall() -> crate::space::Block {
    COVERS.iter().find(|c| matches!(c.kind, constants::Kind::Wall)).unwrap().block
}

/// Uma partida só de bots, até o fim, com tudo que aconteceu.
fn play(seed: usize, n: usize) -> (World, Vec<Kind>) {
    let mut world = World::new(Id::Linha, n, &seed.to_string(), 0);
    let mut bots: Vec<Bot> = (0..n).map(|i| Bot::new(Id::Linha, &format!("{seed}:{i}"))).collect();
    let mut log = Vec::new();
    while !world.game.is_done() {
        let inputs: Vec<Input> = bots.iter_mut().enumerate().map(|(i, b)| b.input(&world.game, i)).collect();
        log.extend(step(&mut world, &inputs));
        assert!(world.tick < HZ * 700, "não acabou");
    }
    (world, log)
}

#[test]
fn e_deterministica_acaba_sempre_e_todos_atiram_uma_vez() {
    for n in 2..=6 {
        let (mut world, log) = play(n, n);
        assert_eq!(play(n, n).1, log);
        let game = linha(&mut world);
        assert_eq!(game.turn as usize, n - 1);
        let mut order = game.ranking();
        assert_eq!(Some(order[0]), game.winner);
        order.sort_unstable();
        assert_eq!(order, (0..n).collect::<Vec<_>>());
    }
}

#[test]
fn os_bots_se_espalham_pelas_coberturas_em_vez_de_correr_todos_para_a_mesma() {
    let (mut alive, mut piled) = (0, 0);
    for seed in 0..3 {
        let mut world = World::new(Id::Linha, 6, &format!("monte{seed}"), 0);
        let mut bots: Vec<Bot> = (0..6).map(|i| Bot::new(Id::Linha, &format!("{seed}:{i}"))).collect();
        while !world.game.is_done() {
            let inputs: Vec<Input> = bots.iter_mut().enumerate().map(|(i, b)| b.input(&world.game, i)).collect();
            step(&mut world, &inputs);
            let game = linha(&mut world);
            if game.phase != Phase::Run || seconds(game.t) < 3.0 {
                continue;
            }
            let shooter = game.shooter();
            let runners: Vec<Point> =
                game.players.iter().enumerate().filter(|(i, p)| *i != shooter && p.alive).map(|(_, p)| p.at).collect();
            for p in &runners {
                alive += 1;
                let close = runners.iter().filter(|q| crate::space::distance(**q, *p) < 1.5).count() - 1;
                piled += usize::from(close > 1);
            }
        }
    }
    // Três ou mais juntos. Antes de cada um ter a própria faixa eram 13%.
    assert!((piled as f64) < alive as f64 * 0.06, "{piled} de {alive}");
}

#[test]
fn todo_mundo_larga_fora_da_mira() {
    for n in 2..=6 {
        let mut world = World::new(Id::Linha, n, "1", 0);
        let game = linha(&mut world);
        let shooter = game.shooter();
        for (i, p) in game.players.iter().enumerate() {
            assert!(i == shooter || !exposed(p.at, TALL));
        }
    }
}

#[test]
fn o_primeiro_tiro_so_deixa_lento_o_segundo_mata_e_vale_pontos() {
    let (mut world, shooter, prey, _) = range();
    let at = open();
    let place = |world: &mut World| {
        let p = &mut linha(world).players[prey];
        p.at = at;
        p.low = 0.0;
    };
    let pace = |world: &mut World| {
        run(world, 1.0, &only(prey, Input { x: 100, ..IDLE }));
        linha(world).players[prey].walk.x
    };
    place(&mut world);
    assert!((pace(&mut world) - RUN).abs() < 0.05);
    place(&mut world);
    assert_eq!(shoot_at(&mut world, shooter, at, 1.3), [Kind::Shot, Kind::Wound]);
    let game = linha(&mut world);
    assert!(game.players[prey].alive && game.players[prey].hurt);
    assert_eq!(game.players[shooter].points, 0);
    assert!((pace(&mut world) - RUN * HURT_RUN).abs() < 0.05);
    place(&mut world);
    assert_eq!(shoot_at(&mut world, shooter, at, 1.3), [Kind::Shot, Kind::Hit]);
    let game = linha(&mut world);
    assert!(!game.players[prey].alive);
    assert_eq!(game.players[shooter].points, KILL_POINTS);
}

#[test]
fn o_tiro_vale_onde_o_atirador_via_a_pessoa() {
    let (mut world, shooter, prey, other) = range();
    let saw = open();
    let game = linha(&mut world);
    // Ela já correu dois metros desde a imagem que o atirador tinha na tela.
    game.players[prey].at = point(saw.x + 2.0, saw.z);
    game.players[other].at = point(FIELD_HALF_X - 1.0, START_Z);
    let bodies = std::array::from_fn(|i| Body { at: if i == prey { saw } else { point(0.0, 72.0) }, height: TALL });
    let mut seen = Seen::default();
    seen.set(shooter, Some(bodies));
    let (yaw, pitch) = aim_at(saw.x, 1.0, saw.z);
    (game.yaw, game.pitch) = (yaw, pitch);
    let mut missed = world.clone();
    assert_eq!(step(&mut missed, &only(shooter, aim(saw, 1.0))), [Kind::Shot]);
    assert_eq!(step_seeing(&mut world, &only(shooter, aim(saw, 1.0)), &seen), [Kind::Shot, Kind::Wound]);
}

#[test]
fn encostar_nao_tira_ninguem_do_lugar_o_botao_de_empurrar_tira() {
    let (mut world, _, prey, other) = range();
    let at = open();
    let meet = |world: &mut World| {
        let game = linha(world);
        for (i, x) in [(prey, at.x), (other, at.x + 1.2)] {
            let p = &mut game.players[i];
            p.at = point(x, at.z);
            p.walk = Point::default();
            p.knock = Point::default();
            p.push_in = 0;
            p.face = PI / 2.0;
        }
    };
    let moved = |world: &mut World| linha(world).players[other].at.x - at.x - 1.2;
    let push = Input { push: true, ..IDLE };
    meet(&mut world);
    run(&mut world, 1.0, &only(prey, Input { x: 100, ..IDLE }));
    assert!(moved(&mut world).abs() < 0.6);
    meet(&mut world);
    assert_eq!(step(&mut world, &only(prey, push)), [Kind::Push, Kind::Shove]);
    // Segurar o botão, ou apertar de novo na hora, não empurra outra vez.
    assert_eq!(run(&mut world, 0.2, &only(prey, push)), []);
    step(&mut world, &[]);
    assert_eq!(step(&mut world, &only(prey, push)), []);
    run(&mut world, 1.0, &[]);
    assert!(moved(&mut world) > 1.7);
    assert!(linha(&mut world).players[other].alive);
}

#[test]
fn o_empurrao_nao_passa_por_parede() {
    let (mut world, _, prey, other) = range();
    let b = wall();
    let game = linha(&mut world);
    game.players[prey].at = point(b.x, b.z + b.half_z + RADIUS);
    game.players[other].at = point(b.x, b.z - b.half_z - RADIUS);
    assert_eq!(step(&mut world, &only(prey, Input { push: true, ..IDLE })), [Kind::Push]);
}

#[test]
fn muro_baixo_protege_quem_se_abaixa_mas_nao_quem_corre() {
    let (mut world, shooter, prey, _) = range();
    let b = wall();
    let at = point(b.x, b.z + b.half_z + RADIUS + 0.1);
    let p = &mut linha(&mut world).players[prey];
    p.at = at;
    p.low = 1.0;
    assert_eq!(shoot_at(&mut world, shooter, at, 0.7), [Kind::Shot]);
    let game = linha(&mut world);
    game.players[prey].low = 0.0;
    assert!(exposed(at, TALL));
    let (yaw, pitch) = aim_at(at.x, 1.55, at.z);
    assert_eq!(trace(yaw, pitch, game.targets(&Seen::default())).player, Some(prey));
}

#[test]
fn e_um_tiro_por_recarga() {
    let (mut world, shooter, ..) = range();
    let at = point(8.2, 30.0);
    assert_eq!(shoot_at(&mut world, shooter, at, 0.1), [Kind::Shot]);
    step(&mut world, &[]);
    assert_eq!(step(&mut world, &only(shooter, aim(at, 0.1))), []);
    run(&mut world, reload_for(2), &[]);
    assert_eq!(step(&mut world, &only(shooter, aim(at, 0.1))), [Kind::Shot]);
}

#[test]
fn chegar_a_torre_mata_o_atirador_e_nao_chegar_a_tempo_mata_o_corredor() {
    let (mut world, shooter, prey, _) = range();
    linha(&mut world).players[prey].at = point(0.0, GOAL_Z + 0.1);
    let events = run(&mut world, 0.3, &only(prey, Input { z: -100, ..IDLE }));
    assert!(events.contains(&Kind::Arrive));
    let game = linha(&mut world);
    assert!(!game.players[shooter].alive);
    assert_eq!(game.players[prey].points, ARRIVE_POINTS);

    let (mut late, shooter, ..) = range();
    let events = run(&mut late, RUN_SECONDS, &[]);
    assert_eq!(events.iter().filter(|k| **k == Kind::Boom).count(), 2);
    assert_eq!(linha(&mut late).players[shooter].points, CLEAR_POINTS);
}

#[test]
fn acerta_os_mesmos_lugares_que_a_engine_em_typescript() {
    use crate::golden;
    let mut world = World::new(Id::Linha, 4, "5", 0);
    let game = linha(&mut world);
    assert_eq!(game.shooter(), golden::SHOOTER);
    for (i, p) in game.players.iter_mut().enumerate() {
        let n = i as f64;
        p.at = point(n * 3.0 - 5.0, 20.0 + n * 4.0);
        p.low = n / 4.0;
    }
    let near = |a: f64, b: f64| (a - b).abs() < 1e-9;
    for (yaw, pitch, x, y, z, player) in golden::TRACES.iter().copied() {
        let hit = trace(yaw, pitch, game.targets(&Seen::default()));
        assert!(near(hit.x, x) && near(hit.y, y) && near(hit.z, z), "{hit:?}, e não {x} {y} {z}");
        assert_eq!(hit.player, usize::try_from(player).ok());
    }
    for (x, z, height, is) in golden::EXPOSED.iter().copied() {
        assert_eq!(exposed(point(x, z), height), is);
    }
}
