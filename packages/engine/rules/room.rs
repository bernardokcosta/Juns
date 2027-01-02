//! A sala: quem está nela, quem manda, a partida em andamento e o resultado. Só o módulo decide; ninguém precisa
//! acreditar no computador de uma pessoa.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::{
    math::{seconds, ticks},
    net::{bytes::Writer, inbox::Inbox, packets::read_inputs, sender::Sender},
    party::{MIN_PLAYERS, Party, Plan},
    world::{Bot, MAX_PLAYERS, Seen, Step, World},
};

/// Muda quando versões diferentes do jogo deixam de se entender.
pub const PROTOCOL: i64 = 11;
/// Quem manda na sala e some por este tempo passa a vez.
const LEADER_AWAY: u32 = ticks(3.0);
/// Na sala de espera, quem some por este tempo perde o lugar. No meio da partida ele fica guardado.
const SEAT_KEPT: u32 = ticks(6.0);
/// Quanto o cartaz ainda fica depois de a cena de todos estar pronta, e quanto se espera por um computador lento.
const CURTAIN: u32 = ticks(0.5);
const SLOWEST: u32 = ticks(12.0);
/// Retratos depois do fim, para o último não se perder.
const LAST_FRAMES: u32 = ticks(0.5);
const NAME_LENGTH: usize = 14;
/// Números de uma aparência. O que cada um quer dizer só a página sabe.
const LOOK_PARTS: usize = 32;

/// Por onde a sala fala.
pub trait Outside {
    fn send(&mut self, seat: u8, reliable: bool, bytes: &[u8]);
    /// Algo para a parte do jogo no servidor do Veyvox.
    fn say(&mut self, message: &Value);
}

#[derive(Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Setup {
    /// Quem criou a sala: manda nela assim que chegar.
    host: Option<String>,
    seed: String,
    /// As pessoas têm conta, e o servidor sabe o nome de cada uma: o que a página diz de si não vale.
    accounts: bool,
}

impl Default for Setup {
    fn default() -> Self {
        Self { host: None, seed: "0".into(), accounts: false }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    Lobby,
    Play,
    Round,
    Final,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum FromPage {
    Hello {
        version: i64,
        #[serde(default)]
        name: String,
        #[serde(default)]
        look: Option<Vec<u8>>,
        #[serde(default)]
        plan: Option<Plan>,
        #[serde(default)]
        count: Option<usize>,
    },
    Look {
        look: Vec<u8>,
    },
    Count {
        count: usize,
    },
    Plan {
        plan: Plan,
    },
    Start,
    Next,
    Lobby,
    /// A cena desta rodada já está montada na tela.
    Ready {
        round: u32,
    },
    Bye,
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum FromPlugin {
    /// O nome de cada conta.
    Names { names: HashMap<String, String> },
}

struct Member {
    /// Curto e sem ligação com a conta: é o que os outros veem.
    id: String,
    /// Conta da pessoa, ou o que reconhece a mesma aba quando ela volta.
    account: String,
    name: String,
    /// Lugar na mesa: a cor e o número das costas.
    place: u8,
    look: Option<Vec<u8>>,
    /// Por onde falar com ela, se estiver aqui.
    seat: Option<u8>,
    away: u32,
    inbox: Inbox,
    ready: u32,
}

/// Um lugar na partida.
struct Player {
    id: String,
    /// Nome de quem joga. Bot não tem: cada página o chama no próprio idioma.
    name: String,
    place: u8,
    look: Option<Vec<u8>>,
    /// Nasceu bot, em vez de só guardar o lugar de alguém.
    is_bot: bool,
    bot: Option<Bot>,
}

struct Match {
    party: Party,
    players: Vec<Player>,
    world: World,
    sender: Sender,
    /// Passos esperando a cena de alguém, e passos desde o fim.
    waited: u32,
    ended: u32,
}

pub struct Room {
    setup: Setup,
    names: HashMap<String, String>,
    /// Quem está ligado em cada lugar da rede, tenha se apresentado ou não.
    seats: HashMap<u8, String>,
    members: Vec<Member>,
    next_id: u32,
    leader: String,
    phase: Phase,
    plan: Plan,
    count: usize,
    /// Rodadas e partidas já abertas nesta sala.
    round: u32,
    matches: u32,
    current: Option<Match>,
    packet: Writer,
}

/// Tira controles e marcas invisíveis, que quebrariam o placar.
fn clean_name(raw: &str) -> String {
    let is_hidden = |c: char| {
        c.is_control()
            || matches!(u32::from(c),
                0xad | 0x600..=0x605 | 0x61c | 0x6dd | 0x70f | 0x180e | 0x200b..=0x200f | 0x2028..=0x202e
                | 0x2060..=0x206f | 0xe000..=0xf8ff | 0xfeff | 0xfff9..=0xfffb | 0x1d173..=0x1d17a | 0xe0000..)
    };
    let visible: String = raw.chars().filter(|c| *c == ' ' || !is_hidden(*c)).collect();
    let name = visible.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = name.chars().take(NAME_LENGTH).collect();
    if short.is_empty() { "?".into() } else { short.trim_end().into() }
}

fn clean_look(look: Option<Vec<u8>>) -> Option<Vec<u8>> {
    look.filter(|look| look.len() <= LOOK_PARTS)
}

fn tell(out: &mut dyn Outside, seat: u8, message: &Value) {
    out.send(seat, true, message.to_string().as_bytes());
}

impl Room {
    pub fn new(setup: Setup) -> Self {
        Self {
            setup,
            names: HashMap::new(),
            seats: HashMap::new(),
            members: Vec::new(),
            next_id: 0,
            leader: String::new(),
            phase: Phase::Lobby,
            plan: Plan::default(),
            count: 4,
            round: 0,
            matches: 0,
            current: None,
            packet: Writer::default(),
        }
    }

    /// A rodada em andamento, para os testes.
    #[cfg(test)]
    pub fn world(&self) -> Option<&World> {
        self.current.as_ref().map(|game| &game.world)
    }

    fn at(&mut self, seat: u8) -> Option<&mut Member> {
        self.members.iter_mut().find(|m| m.seat == Some(seat))
    }

    // Entrada e saída

    pub fn enter(&mut self, seat: u8, account: &str, out: &mut dyn Outside) {
        self.seats.insert(seat, account.into());
        self.tell_people(out);
    }

    pub fn leave(&mut self, seat: u8, out: &mut dyn Outside) {
        self.seats.remove(&seat);
        if let Some(member) = self.at(seat) {
            member.seat = None;
            member.away = 0;
            self.announce(out);
        }
        self.tell_people(out);
    }

    pub fn hear(&mut self, message: &[u8], out: &mut dyn Outside) {
        let Ok(FromPlugin::Names { names }) = serde_json::from_slice(message) else { return };
        self.names.extend(names.into_iter().map(|(id, name)| (id, clean_name(&name))));
        for member in &mut self.members {
            if let Some(name) = self.names.get(&member.account) {
                member.name.clone_from(name);
            }
        }
        self.announce(out);
    }

    pub fn message(&mut self, seat: u8, reliable: bool, bytes: &[u8], out: &mut dyn Outside) {
        if !reliable {
            let round = self.round;
            if let Some(packet) = read_inputs(bytes).filter(|p| p.round == round)
                && let Some(member) = self.at(seat)
            {
                member.inbox.receive(&packet);
            }
            return;
        }
        // O que não se entende não derruba a sala.
        let Ok(message) = serde_json::from_slice(bytes) else { return };
        if let FromPage::Hello { version, name, look, plan, count } = message {
            if version == PROTOCOL {
                self.welcome(seat, &name, clean_look(look), (plan, count), out);
            } else {
                tell(out, seat, &json!({ "type": "reject", "reason": "version" }));
            }
            return;
        }
        let leader = self.leader.clone();
        let Some(member) = self.at(seat) else { return };
        match message {
            FromPage::Look { look } => member.look = clean_look(Some(look)),
            FromPage::Ready { round } => member.ready = round,
            FromPage::Bye => {
                member.seat = None;
                let id = member.id.clone();
                self.pass_leader(&id);
                self.forget_absent(|m| m.id == id);
                self.announce(out);
            }
            command => {
                if member.id == leader {
                    self.obey(command, out);
                }
            }
        }
    }

    /// Quanto um pacote leva até esta pessoa e de volta.
    pub fn latency(&mut self, seat: u8, microseconds: u32) {
        if let Some(member) = self.at(seat) {
            member.inbox.measure(microseconds);
        }
    }

    fn welcome(
        &mut self,
        seat: u8,
        name: &str,
        look: Option<Vec<u8>>,
        (plan, count): (Option<Plan>, Option<usize>),
        out: &mut dyn Outside,
    ) {
        let Some(account) = self.seats.get(&seat).cloned() else { return };
        let name = self.names.get(&account).cloned().unwrap_or_else(|| clean_name(name));
        let heard = self.current.as_ref().map_or(0, |m| m.sender.told());
        let index = match self.members.iter().position(|m| m.account == account) {
            // Voltou depois de cair, ou abriu de novo.
            Some(index) => index,
            None if self.members.len() >= MAX_PLAYERS => {
                tell(out, seat, &json!({ "type": "reject", "reason": "full" }));
                return;
            }
            None => {
                let is_free = |place: &u8| !self.members.iter().any(|m| m.place == *place);
                let place = (0..MAX_PLAYERS as u8).find(is_free).unwrap_or(0);
                self.members.push(Member {
                    id: format!("p{}", self.next_id),
                    account: account.clone(),
                    name: String::new(),
                    place,
                    look: None,
                    seat: None,
                    away: 0,
                    inbox: Inbox::new(0),
                    ready: 0,
                });
                self.next_id += 1;
                self.members.len() - 1
            }
        };
        let member = &mut self.members[index];
        (member.name, member.look, member.seat, member.away) = (name, look, Some(seat), 0);
        member.inbox = Inbox::new(heard);
        member.ready = 0;
        let id = member.id.clone();
        // A sala nasce com as escolhas de quem a criou, e é dele.
        let is_owner = self.setup.host.as_ref() == Some(&account);
        if self.leader.is_empty() || (is_owner && self.matches == 0) {
            self.leader.clone_from(&id);
            if self.matches == 0 {
                self.plan = plan.and_then(|p| p.cleaned()).unwrap_or_else(|| self.plan.clone());
                self.count = count.unwrap_or(self.count).clamp(MIN_PLAYERS, MAX_PLAYERS);
            }
        }
        tell(out, seat, &json!({ "type": "welcome", "you": id }));
        self.announce(out);
        self.tell_people(out);
        if let Some(message) = self.round_message() {
            tell(out, seat, &message);
            if self.phase != Phase::Play {
                tell(out, seat, &self.result_message());
            }
        }
    }

    /// Passa a vez de mandar, se era de `id`, a quem está aqui há mais tempo.
    fn pass_leader(&mut self, id: &str) {
        if self.leader == id
            && let Some(next) = self.members.iter().find(|m| m.seat.is_some() && m.id != id)
        {
            self.leader.clone_from(&next.id);
        }
    }

    /// Tira da sala quem saiu, menos quem tem lugar guardado na partida.
    fn forget_absent(&mut self, is_gone: impl Fn(&Member) -> bool) {
        let playing = if self.phase == Phase::Lobby { None } else { self.current.as_ref() };
        let has_place = |m: &Member| playing.is_some_and(|game| game.players.iter().any(|p| p.id == m.id));
        self.members.retain(|m| m.seat.is_some() || !is_gone(m) || has_place(m));
        if self.members.is_empty() {
            self.leader.clear();
        }
    }

    fn count(&self) -> usize {
        self.count.max(self.members.len()).max(MIN_PLAYERS)
    }

    // Partida

    fn obey(&mut self, command: FromPage, out: &mut dyn Outside) {
        match (command, self.phase) {
            (FromPage::Count { count }, _) => self.count = count.clamp(MIN_PLAYERS, MAX_PLAYERS),
            (FromPage::Plan { plan }, _) => {
                if let Some(plan) = plan.cleaned() {
                    self.plan = plan;
                }
            }
            (FromPage::Start, Phase::Lobby | Phase::Final) => return self.start(out),
            (FromPage::Next, Phase::Round) => return self.open_round(out),
            (FromPage::Lobby, _) => self.back_to_lobby(),
            _ => return,
        }
        self.announce(out);
        self.tell_people(out);
    }

    fn back_to_lobby(&mut self) {
        self.phase = Phase::Lobby;
        self.current = None;
        self.forget_absent(|_| true);
    }

    fn start(&mut self, out: &mut dyn Outside) {
        self.back_to_lobby();
        self.matches += 1;
        let mut players: Vec<Player> = self
            .members
            .iter()
            .map(|m| Player {
                id: m.id.clone(),
                name: m.name.clone(),
                place: m.place,
                look: m.look.clone(),
                is_bot: false,
                bot: None,
            })
            .collect();
        let taken: Vec<u8> = players.iter().map(|p| p.place).collect();
        for place in (0..MAX_PLAYERS as u8).filter(|place| !taken.contains(place)).take(self.count() - players.len()) {
            let id = format!("bot-{place}");
            players.push(Player { id, name: String::new(), place, look: None, is_bot: true, bot: None });
        }
        players.sort_by_key(|p| p.place);
        let party = Party::new(&self.plan, players.len(), &format!("{}:{}", self.setup.seed, self.matches));
        let world = World::new(party.next_game(), players.len(), "", 0);
        self.current = Some(Match { party, players, world, sender: Sender::default(), waited: 0, ended: 0 });
        self.open_round(out);
    }

    fn open_round(&mut self, out: &mut dyn Outside) {
        let Some(game) = &mut self.current else { return };
        self.round += 1;
        self.phase = Phase::Play;
        let id = game.party.next_game();
        crate::prepare(id);
        game.world = World::new(id, game.players.len(), &game.party.round_seed(), game.party.poster());
        game.sender = Sender::default();
        (game.waited, game.ended) = (0, 0);
        for player in &mut game.players {
            player.bot = None;
        }
        for member in &mut self.members {
            member.inbox = Inbox::new(0);
        }
        self.announce(out);
        if let Some(message) = self.round_message() {
            self.broadcast(&message, out);
        }
        self.tell_people(out);
    }

    /// Um passo no tempo.
    pub fn tick(&mut self, out: &mut dyn Outside) {
        self.watch(out);
        let round = self.round;
        let Some(game) = &mut self.current else { return };
        if game.world.game.is_done() {
            game.ended += 1;
        } else {
            game.step(&mut self.members, round);
        }
        if game.ended <= LAST_FRAMES && game.world.tick > 0 {
            for member in &self.members {
                if let Some(seat) = member.seat {
                    game.sender.write(&mut self.packet, round, game.world.tick, &member.inbox);
                    out.send(seat, false, &self.packet.0);
                }
            }
        }
        if self.phase == Phase::Play && game.world.game.is_done() {
            game.party.settle(&game.world.game.ranking());
            self.phase = if game.party.is_over() { Phase::Final } else { Phase::Round };
            self.finish(out);
        }
    }

    /// Conta quem está fora há tempo demais.
    fn watch(&mut self, out: &mut dyn Outside) {
        if self.members.iter().all(|m| m.seat.is_some()) {
            return;
        }
        let (leader, people) = (self.leader.clone(), self.members.len());
        let mut lost_leader = false;
        for member in self.members.iter_mut().filter(|m| m.seat.is_none()) {
            member.away = member.away.saturating_add(1);
            lost_leader |= member.id == leader && member.away >= LEADER_AWAY;
        }
        if lost_leader {
            self.pass_leader(&leader);
        }
        self.forget_absent(|m| m.away >= SEAT_KEPT);
        if self.leader != leader || self.members.len() != people {
            self.announce(out);
            self.tell_people(out);
        }
    }

    fn finish(&mut self, out: &mut dyn Outside) {
        let message = self.result_message();
        self.broadcast(&message, out);
        self.announce(out);
        self.tell_people(out);
        let Some(game) = &self.current else { return };
        if !self.setup.accounts || !game.party.closed_game() {
            return;
        }
        // Só recebe XP quem tem conta e jogou até o fim.
        let is_here = |player: &Player| {
            self.members.iter().find(|m| m.id == player.id && m.seat.is_some()).map(|m| m.account.as_str())
        };
        let places: Vec<Value> = game
            .party
            .game_standings()
            .into_iter()
            .enumerate()
            .filter_map(|(index, player)| {
                let user = is_here(&game.players[player])?;
                Some(json!({ "userId": user, "place": index + 1, "xp": game.party.players[player].gained }))
            })
            .collect();
        out.say(&json!({
            "type": "result",
            "key": format!("{}-{}", self.matches, self.round),
            "count": game.players.len(),
            "places": places,
        }));
    }

    // O que cada um fica sabendo

    fn broadcast(&self, message: &Value, out: &mut dyn Outside) {
        let text = message.to_string();
        for seat in self.members.iter().filter_map(|m| m.seat) {
            out.send(seat, true, text.as_bytes());
        }
    }

    fn announce(&self, out: &mut dyn Outside) {
        let mut members: Vec<&Member> = self.members.iter().collect();
        members.sort_by_key(|m| m.place);
        let members: Vec<Value> = members
            .into_iter()
            .map(|m| json!({ "id": m.id, "name": m.name, "seat": m.place, "online": m.seat.is_some() }))
            .collect();
        let room = json!({
            "phase": self.phase,
            "count": self.count(),
            "plan": self.plan,
            "hostId": self.leader,
            "members": members,
        });
        self.broadcast(&json!({ "type": "room", "room": room }), out);
    }

    /// O servidor do Veyvox mostra a sala na chamada e a fecha quando ninguém mais está nela.
    fn tell_people(&self, out: &mut dyn Outside) {
        if !self.setup.accounts {
            return;
        }
        let mut people: Vec<&String> = self.seats.values().collect();
        people.sort_unstable();
        let host = self.members.iter().find(|m| m.id == self.leader).map(|m| &m.account);
        out.say(&json!({ "type": "people", "people": people, "host": host, "phase": self.phase }));
    }

    fn round_message(&self) -> Option<Value> {
        let game = self.current.as_ref()?;
        let seats: Vec<Value> = game
            .players
            .iter()
            .map(|p| json!({ "id": p.id, "name": p.name, "seat": p.place, "bot": p.is_bot, "look": p.look }))
            .collect();
        Some(json!({
            "type": "round",
            "round": self.round,
            "minigame": game.world.game.id(),
            "hold": seconds(game.world.hold),
            "seats": seats,
            "match": game.party.view(),
        }))
    }

    fn result_message(&self) -> Value {
        let view = self.current.as_ref().map(|game| game.party.view());
        json!({ "type": "result", "round": self.round, "match": view })
    }
}

impl Match {
    fn step(&mut self, members: &mut [Member], round: u32) {
        // O cartaz espera a cena de todos: num computador lento a rodada começaria sem nada na tela.
        let is_waiting = self.world.hold > 0
            && self.world.hold <= CURTAIN
            && self.waited < SLOWEST
            && members.iter().any(|m| m.seat.is_some() && m.ready != round);
        if is_waiting {
            self.waited += 1;
            self.world.hold += 1;
        }
        let tick = self.world.tick + 1;
        let id = self.world.game.id();
        let mut seen = Seen::default();
        let inputs: Vec<_> = self
            .players
            .iter_mut()
            .enumerate()
            .map(|(i, player)| {
                if let Some(member) = members.iter_mut().find(|m| m.id == player.id && m.seat.is_some()) {
                    player.bot = None;
                    let input = member.inbox.take(tick);
                    let memory = member.inbox.rewind(self.world.game.memory(i));
                    seen.set(i, self.sender.seen(tick, &input, memory));
                    return input;
                }
                // Sem ninguém no lugar, um bot assume.
                let bot =
                    player.bot.get_or_insert_with(|| Bot::new(id, &format!("{}:{tick}:{i}", self.party.round_seed())));
                if self.world.hold > 0 { crate::input::IDLE } else { bot.input(&self.world.game, i) }
            })
            .collect();
        // Quem só assiste também manda entradas: usá-las mantém certa a conta de atraso dele.
        for member in members.iter_mut().filter(|m| m.seat.is_some()) {
            if !self.players.iter().any(|p| p.id == member.id) {
                member.inbox.take(tick);
            }
        }
        let mut events = Vec::new();
        self.world.step(&mut Step { inputs: &inputs, seen: &seen, predicts: None, events: &mut events });
        self.sender.record(&mut self.world, &events);
    }
}

#[cfg(test)]
mod tests;
