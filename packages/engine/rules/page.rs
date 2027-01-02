//! O que a página pede ao módulo: uma partida só dela, ou a parte dela em uma partida do servidor. Uma instância do
//! módulo guarda uma sessão.

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    HZ, ima,
    input::Input,
    linha,
    local::Local,
    math::{seconds, ticks},
    net::{
        bytes::Writer,
        client::{Client, FIRST_LEAD, Stats},
    },
    party::{MAX_GAME_ROUNDS, MIN_PLAYERS, Plan, REEL_SECONDS},
    room::PROTOCOL,
    space::{Point, point},
    triagem,
    world::{Body, Game, IDS, Id, MAX_PLAYERS, Seen, World},
};

/// Passos que uma partida local dá de uma vez, no máximo: depois de uma pausa longa ela não tenta recuperar.
const CATCH_UP: f64 = 0.1 * HZ as f64;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalSetup {
    plan: Plan,
    players: usize,
    you: Option<usize>,
    seed: String,
    /// Mostra o cartaz antes de cada minijogo.
    poster: bool,
}

pub enum Kind {
    Local {
        game: Box<Local>,
        /// Passos já dados, no relógio da partida.
        done: f64,
        poster: bool,
    },
    Net(Box<Client>),
}

pub struct Session {
    kind: Kind,
    /// A partida como está na tela.
    drawn: World,
    packet: Writer,
}

impl Session {
    pub fn local(setup: LocalSetup) -> Self {
        let players = setup.players.clamp(MIN_PLAYERS, MAX_PLAYERS);
        let plan = setup.plan.cleaned().unwrap_or_default();
        let mut game = Local::new(&plan, players, setup.you, &setup.seed);
        if !setup.poster {
            game.world.hold = 0;
        }
        let drawn = game.world.clone();
        let kind = Kind::Local { game: Box::new(game), done: 0.0, poster: setup.poster };
        Self { kind, drawn, packet: Writer::default() }
    }

    /// `lead`: segundos à frente do servidor em que a pessoa começa, se a rede já foi medida.
    pub fn net(round: u32, id: Id, players: usize, you: Option<usize>, hold: f64, lead: Option<f64>) -> Self {
        let players = players.clamp(MIN_PLAYERS, MAX_PLAYERS);
        let lead = lead.map_or(FIRST_LEAD, |seconds| seconds * f64::from(HZ));
        let client = Client::new(round, id, players, you, ticks(hold), lead);
        let drawn = client.world().clone();
        Self { kind: Kind::Net(Box::new(client)), drawn, packet: Writer::default() }
    }

    /// Há mais um passo para dar às `now`?
    pub fn is_due(&mut self, now: f64) -> bool {
        match &mut self.kind {
            Kind::Local { game, done, .. } => {
                *done = done.max(now - CATCH_UP);
                !game.is_settled && now >= *done + 1.0
            }
            Kind::Net(client) => client.is_due(now),
        }
    }

    /// Dá um passo.
    pub fn step(&mut self, input: Input, now: f64) {
        match &mut self.kind {
            Kind::Local { game, done, .. } => {
                *done += 1.0;
                game.step(input);
            }
            Kind::Net(client) => client.step(input, now),
        }
    }

    /// O pacote que conta ao servidor o que a pessoa fez, vazio em uma partida local ou se ainda não é hora.
    pub fn tell(&mut self) -> &[u8] {
        if let Kind::Net(client) = &mut self.kind {
            client.tell(&mut self.packet);
        }
        &self.packet.0
    }

    pub fn receive(&mut self, bytes: &[u8], now: f64) -> bool {
        match &mut self.kind {
            Kind::Net(client) => client.receive(bytes, now),
            Kind::Local { .. } => false,
        }
    }

    pub fn next_round(&mut self) {
        if let Kind::Local { game, poster, .. } = &mut self.kind {
            game.next_round();
            if !*poster {
                game.world.hold = 0;
            }
            self.drawn.clone_from(&game.world);
        }
    }

    /// Encurta ou segura o cartaz de uma partida local.
    pub fn hold(&mut self, for_seconds: f64) {
        if let Kind::Local { game, .. } = &mut self.kind {
            game.world.hold = ticks(for_seconds);
        }
    }

    pub fn names(&self) -> Value {
        let (state, player) = self.drawn.game.clone().names();
        json!({ "state": state, "player": player })
    }

    pub fn party(&self) -> Value {
        match &self.kind {
            Kind::Local { game, .. } => json!(game.party.view()),
            Kind::Net(_) => Value::Null,
        }
    }

    pub fn stats(&mut self) -> Value {
        match &mut self.kind {
            Kind::Net(client) => json!(client.stats.replace(Stats::default())),
            Kind::Local { .. } => Value::Null,
        }
    }

    /// Escreve em `out` a partida como deve aparecer às `now`: o cartaz, se acabou, há quanto tempo não chega nada, dois
    /// números próprios do minijogo, o estado e por fim quantos acontecimentos houve e cada um deles.
    pub fn draw(&mut self, now: f64, out: &mut Vec<f64>) {
        out.clear();
        let (is_settled, quiet, travel, events) = match &mut self.kind {
            Kind::Local { game, done, .. } => {
                game.draw((now - *done).clamp(0.0, 1.0), &mut self.drawn);
                (game.is_settled, 0.0, None, &mut game.events)
            }
            Kind::Net(client) => {
                client.draw(now, &mut self.drawn);
                (false, client.quiet(now) / f64::from(HZ), Some(client.travel_seen()), &mut client.events)
            }
        };
        let extra = match &self.drawn.game {
            Game::Ima(game) => [game.dread(), 0.0],
            Game::Linha(game) => game.rifle_aim().into(),
            Game::Triagem(game) => [travel.unwrap_or(game.travel), 0.0],
        };
        out.extend([seconds(self.drawn.hold), f64::from(u8::from(is_settled)), quiet]);
        out.extend(extra);
        self.drawn.show(out);
        out.push(events.len() as f64);
        for event in events.drain(..) {
            out.push(f64::from(event.kind as u8));
            out.extend(event.numbers.map(f64::from));
        }
    }

    /// Onde bate um tiro agora, com todos onde estão na tela.
    pub fn trace(&self, yaw: f64, pitch: f64) -> [f64; 3] {
        let Game::Linha(game) = &self.drawn.game else { return [0.0; 3] };
        let hit = linha::trace(yaw, pitch, game.targets(&Seen::default()));
        [hit.x, hit.y, hit.z]
    }
}

#[derive(Serialize)]
struct Place {
    x: f64,
    z: f64,
}

fn place(at: Point) -> Place {
    Place { x: at.x, z: at.z }
}

/// Tudo que a página precisa saber das regras, em vez de repetir: fases, acontecimentos e medidas.
pub fn about() -> Value {
    use {ima::constants as i, linha::constants as l, triagem::constants as t};
    let mut games = serde_json::Map::new();
    for id in IDS {
        let game = json!({ "rounds": id.rounds(), "phases": id.phases() });
        games.insert(json!(id).as_str().unwrap_or_default().into(), game);
    }
    let events: Vec<Value> = crate::event::KINDS.iter().map(|kind| json!(kind.describe())).collect();
    json!({
        "hz": HZ,
        "protocol": PROTOCOL,
        "minPlayers": MIN_PLAYERS,
        "maxPlayers": MAX_PLAYERS,
        "maxRounds": MAX_GAME_ROUNDS,
        "reelSeconds": REEL_SECONDS,
        "events": events,
        "games": games,
        "eletroima": {
            "ARENA": { "halfX": i::ARENA.0, "halfZ": i::ARENA.1 },
            "BLOCKS": i::BLOCKS,
            "CRUSHER": place(i::CRUSHER),
        },
        "linha": {
            "EYE": { "x": l::EYE.0, "y": l::EYE.1, "z": l::EYE.2 },
            "COVERS": l::COVERS.as_slice(),
            "GOAL_Z": l::GOAL_Z,
            "YAW_LIMIT": l::YAW_LIMIT,
            "PITCH_MIN": l::PITCH_MIN,
            "PITCH_MAX": l::PITCH_MAX,
            "DIVE_SECONDS": l::DIVE_SECONDS,
            "DOWN_SECONDS": l::DOWN_SECONDS,
        },
        "triagem": {
            "BELT": { "startZ": t::BELT_START_Z, "endZ": t::BELT_END_Z, "halfX": t::BELT_HALF_X, "height": t::BELT_HEIGHT },
            "GATE": { "from": t::GATE_FROM, "to": t::GATE_TO },
            "LANE_WIDTH": t::LANE_WIDTH,
            "MAX_ERRORS": t::MAX_ERRORS,
            "SPACING": t::SPACING,
            "LOOKS": t::LOOKS,
        },
    })
}

/// O trecho de `a` a `b` atravessa um bloco com folga `margin`?
pub fn crosses(a: [f64; 2], b: [f64; 2], block: [f64; 4], margin: f64) -> bool {
    let [x, z, half_x, half_z] = block;
    crate::space::crosses(point(a[0], a[1]), point(b[0], b[1]), &crate::space::Block { x, z, half_x, half_z }, margin)
}

/// Altura do corpo de quem está na tela.
pub fn height(session: &Session, player: usize) -> f64 {
    session.drawn.game.bodies().get(player).map_or(0.0, |Body { height, .. }| *height)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::input::IDLE;

    fn solo(poster: bool) -> Session {
        let plan = json!({ "pool": ["triagem"], "rounds": { "eletroima": 1, "linha": 1, "triagem": 2 } });
        let setup = json!({ "plan": plan, "players": 3, "you": 0, "seed": "1", "poster": poster });
        Session::local(serde_json::from_value(setup).unwrap())
    }

    #[test]
    fn os_nomes_batem_com_os_numeros() {
        for id in IDS {
            let mut session = Session::net(1, id, 4, Some(0), 0.0, None);
            let all = session.names();
            let names = |key: &str| all[key].as_array().unwrap().len();
            let mut out = Vec::new();
            session.draw(0.0, &mut out);
            assert_eq!(out.len(), 5 + names("state") + 4 * names("player") + 1);
        }
    }

    #[test]
    fn a_partida_local_anda_no_proprio_relogio_e_nao_corre_atras_de_uma_pausa() {
        let mut session = solo(false);
        let mut steps = 0;
        let mut run = |session: &mut Session, now: f64| {
            while session.is_due(now) {
                session.step(IDLE, now);
                assert!(session.tell().is_empty());
                steps += 1;
            }
            steps
        };
        assert_eq!(run(&mut session, 4.5), 4);
        assert_eq!(run(&mut session, 5.2), 5);
        assert_eq!(run(&mut session, 5000.0), 5 + CATCH_UP as i32);
    }

    #[test]
    fn a_rodada_seguinte_so_abre_depois_que_esta_acaba() {
        let mut session = solo(true);
        let mut out = Vec::new();
        session.draw(0.0, &mut out);
        assert!((out[0] - 4.2).abs() < 0.01 && out[1] == 0.0);
        session.hold(0.0);
        let mut now = 0.0;
        while out[1] == 0.0 {
            session.next_round();
            while session.is_due(now) {
                session.step(IDLE, now);
            }
            session.draw(now, &mut out);
            now += 2.0;
        }
        assert_eq!(session.party()["finished"], 1);
        assert_eq!(session.party()["closed"], false);
        session.next_round();
        session.draw(now, &mut out);
        assert_eq!(out[1], 0.0);
    }
}
