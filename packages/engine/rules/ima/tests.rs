use super::*;
use crate::{
    HZ,
    input::IDLE,
    world::{Body, Bot, Game, Id, MAX_PLAYERS, Seen, World},
};

fn run(world: &mut World, steps: u32, inputs: &[Input]) -> Vec<Event> {
    run_seeing(world, steps, inputs, &Seen::default())
}

fn run_seeing(world: &mut World, steps: u32, inputs: &[Input], seen: &Seen) -> Vec<Event> {
    let mut events = Vec::new();
    for _ in 0..steps {
        world.step(&mut Step { inputs, seen, predicts: None, events: &mut events });
    }
    events
}

fn ima(world: &mut World) -> &mut Ima {
    let Game::Ima(game) = &mut world.game else { panic!("outro minijogo") };
    game
}

/// Perseguição em andamento, com a primeira pessoa presa ao peso.
fn chase(places: &[(f64, f64)]) -> World {
    let mut world = World::new(Id::Ima, places.len(), "1", 0);
    let game = ima(&mut world);
    game.phase = Phase::Chase;
    game.duration = 999 * HZ;
    game.holder = Some(0);
    for (p, (x, z)) in game.players.iter_mut().zip(places) {
        p.at = Point { x: *x, z: *z };
        p.face = PI / 2.0;
    }
    world
}

fn count(events: &[Event], kind: Kind) -> usize {
    events.iter().filter(|e| e.kind == kind).count()
}

const RIGHT: Input = Input { x: 100, ..IDLE };

#[test]
fn com_bots_sempre_termina_com_um_unico_vencedor() {
    for n in 2..=6 {
        for seed in 0..12 {
            let mut world = World::new(Id::Ima, n, &seed.to_string(), 0);
            let mut bots: Vec<Bot> = (0..n).map(|i| Bot::new(Id::Ima, &format!("{seed}:{i}"))).collect();
            let mut caught = 0;
            while !world.game.is_done() {
                let inputs: Vec<Input> = bots.iter_mut().enumerate().map(|(i, b)| b.input(&world.game, i)).collect();
                caught += count(&run(&mut world, 1, &inputs), Kind::Caught);
                assert!(world.tick < HZ * 400, "não acabou");
                let game = ima(&mut world);
                for p in game.players.iter().filter(|p| p.alive) {
                    assert!(p.at.x.abs() <= ARENA.0 && p.at.z.abs() <= ARENA.1, "fora do galpão");
                    let inside =
                        |b: &crate::space::Block| (p.at.x - b.x).abs() < b.half_x && (p.at.z - b.z).abs() < b.half_z;
                    assert!(!BLOCKS.iter().any(inside), "dentro de um bloco");
                }
                if game.phase == Phase::Chase {
                    assert!(game.players[game.holder.unwrap()].alive, "peso sem dono vivo");
                }
            }
            let game = ima(&mut world);
            assert_eq!(caught, n - 1);
            assert_eq!(game.alive(), 1);
            let mut places: Vec<i32> = game.players.iter().map(|p| p.place).collect();
            places.sort_unstable();
            assert_eq!(places, (1..=n as i32).collect::<Vec<_>>());
            assert_eq!(game.ranking()[0], game.winner.unwrap());
        }
    }
}

#[test]
fn morre_quem_esta_com_o_peso_quando_o_ima_liga_e_so_essa_pessoa() {
    let mut world = chase(&[(-2.0, 4.5), (2.0, 4.5), (0.0, -4.5)]);
    ima(&mut world).duration = HZ / 2;
    let events = run(&mut world, HZ, &[]);
    let caught: Vec<usize> = events.iter().filter(|e| e.kind == Kind::Caught).map(Event::player).collect();
    assert_eq!(caught, [0]);
    let game = ima(&mut world);
    assert_eq!(game.players.iter().map(|p| p.alive).collect::<Vec<_>>(), [false, true, true]);
    assert_eq!(game.players[0].place, 3);
}

#[test]
fn encostar_passa_o_peso_trava_quem_recebeu_e_protege_quem_passou() {
    let mut world = chase(&[(-1.0, 4.5), (0.4, 4.5)]);
    let events = run(&mut world, 43, &[RIGHT]);
    assert_eq!(count(&events, Kind::Pass), 1);
    let game = ima(&mut world);
    assert_eq!(game.holder, Some(1));
    assert!(game.players[1].stun > 0 && game.players[0].safe > 0);
    // Parados e encostados: só volta depois da proteção.
    for (p, x) in game.players.iter_mut().zip([0.0, 0.86]) {
        p.at.x = x;
        p.knock = Point::default();
        p.walk = Point::default();
    }
    let wait = game.players[0].safe - 2;
    assert_eq!(count(&run(&mut world, wait, &[]), Kind::Pass), 0);
    assert_eq!(count(&run(&mut world, 8, &[]), Kind::Pass), 1);
}

#[test]
fn o_bote_alcanca_quem_so_correr_nao_alcancaria() {
    let passes = |first: Input| {
        let mut world = chase(&[(-3.0, 4.8), (-0.7, 4.8)]);
        ima(&mut world).players[1].walk.x = RUN_SPEED;
        ima(&mut world).players[0].walk.x = HOLDER_SPEED;
        count(&run(&mut world, HZ / 4, &[first, RIGHT]), Kind::Pass)
    };
    assert_eq!(passes(RIGHT), 0);
    assert_eq!(passes(Input { action: true, ..RIGHT }), 1);
}

#[test]
fn sem_o_peso_o_bote_empurra_e_da_para_jogar_alguem_em_cima_de_quem_esta_com_ele() {
    let mut world = chase(&[(2.6, 4.8), (0.0, 4.8), (-1.6, 4.8)]);
    let lunge = Input { action: true, ..IDLE.aimed(PI / 2.0, 0.0) };
    let events = run(&mut world, HZ * 3 / 4, &[IDLE, IDLE, lunge]);
    assert!(events.contains(&Event::new(Kind::Shove, &[2, 1])));
    assert!(events.contains(&Event::new(Kind::Pass, &[0, 1])));
}

#[test]
fn segurar_o_botao_nao_repete_o_bote() {
    let mut world = chase(&[(-6.0, 4.8), (6.0, -4.8)]);
    let events = run(&mut world, HZ * 4, &[Input { action: true, ..IDLE }]);
    assert_eq!(count(&events, Kind::Lunge), 1);
}

#[test]
fn encostar_vale_onde_a_pessoa_via_o_outro() {
    let mut bodies = [Body::default(); MAX_PLAYERS];
    bodies[1].at = Point { x: -0.2, z: 4.5 };
    let mut seen = Seen::default();
    seen.set(0, Some(bodies));
    // Na verdade ele já saiu dali, mas na tela de quem está com o peso os dois se encostaram.
    let mut world = chase(&[(-1.0, 4.5), (0.6, 4.5)]);
    assert_eq!(count(&run(&mut world, 1, &[]), Kind::Pass), 0);
    assert_eq!(count(&run_seeing(&mut world, 1, &[], &seen), Kind::Pass), 1);
}
