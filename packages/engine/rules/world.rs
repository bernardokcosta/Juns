//! Uma rodada: o minijogo, os bots e o cartaz que segura o começo.

use crate::{
    event::{Event, Kind},
    fields::{Fields, Names, Pack, Show, Snap, Unpack},
    ima::{self, Ima},
    input::{IDLE, Input},
    linha::{self, Linha},
    math::{PI, TAU, seconds},
    space::{Point, distance, point},
    triagem::{self, Triagem},
};

pub const MAX_PLAYERS: usize = 6;

/// Todos os minijogos, na ordem em que aparecem para escolher.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Id {
    #[serde(rename = "eletroima")]
    Ima,
    Linha,
    Triagem,
}

pub const IDS: [Id; 3] = [Id::Ima, Id::Linha, Id::Triagem];

impl Id {
    /// Quantas rodadas equilibram a duração com a dos outros minijogos.
    pub fn rounds(self) -> u32 {
        match self {
            Self::Ima | Self::Triagem => 3,
            Self::Linha => 1,
        }
    }

    pub fn phases(self) -> &'static [&'static str] {
        match self {
            Self::Ima => ima::PHASES,
            Self::Linha => linha::PHASES,
            Self::Triagem => triagem::PHASES,
        }
    }
}

/// Um corpo como alguém o via.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Body {
    pub at: Point,
    pub height: f64,
}

/// O que cada pessoa via dos outros quando apertou. O servidor lembra onde todos estavam.
#[derive(Clone, Default)]
pub struct Seen([Option<[Body; MAX_PLAYERS]>; MAX_PLAYERS]);

impl Seen {
    pub fn set(&mut self, viewer: usize, bodies: Option<[Body; MAX_PLAYERS]>) {
        self.0[viewer] = bodies;
    }

    pub fn of(&self, viewer: usize, target: usize) -> Option<Body> {
        self.0[viewer].map(|bodies| bodies[target])
    }
}

/// O que um passo precisa saber e o que ele conta.
pub struct Step<'a> {
    pub inputs: &'a [Input],
    pub seen: &'a Seen,
    /// Quem prevê anda e reage igual, mas só a própria pessoa, e não decide morte, pontos nem vitória.
    pub predicts: Option<usize>,
    pub events: &'a mut Vec<Event>,
}

impl Step<'_> {
    pub fn decides(&self) -> bool {
        self.predicts.is_none()
    }

    pub fn input(&self, player: usize) -> Input {
        self.inputs.get(player).copied().unwrap_or(IDLE)
    }

    pub fn tell(&mut self, kind: Kind, player: usize) {
        self.events.push(Event::of(kind, player));
    }
}

#[derive(Clone)]
pub enum Game {
    Ima(Ima),
    Linha(Linha),
    Triagem(Triagem),
}

macro_rules! each {
    ($self:expr, $game:ident => $body:expr) => {
        match $self {
            Game::Ima($game) => $body,
            Game::Linha($game) => $body,
            Game::Triagem($game) => $body,
        }
    };
}

impl Game {
    pub fn new(id: Id, players: usize, seed: &str) -> Self {
        match id {
            Id::Ima => Self::Ima(Ima::new(players, seed)),
            Id::Linha => Self::Linha(Linha::new(players, seed)),
            Id::Triagem => Self::Triagem(Triagem::new(players, seed)),
        }
    }

    pub fn id(&self) -> Id {
        match self {
            Self::Ima(_) => Id::Ima,
            Self::Linha(_) => Id::Linha,
            Self::Triagem(_) => Id::Triagem,
        }
    }

    pub fn is_done(&self) -> bool {
        each!(self, game => game.done)
    }

    pub fn phase(&self) -> usize {
        each!(self, game => game.phase as usize)
    }

    pub fn players(&self) -> usize {
        each!(self, game => game.players.len())
    }

    pub fn is_alive(&self, player: usize) -> bool {
        each!(self, game => game.players.get(player).is_some_and(|p| p.alive))
    }

    pub fn at(&self, player: usize) -> Point {
        each!(self, game => game.players.get(player).map(|p| p.at).unwrap_or_default())
    }

    pub fn face(&self, player: usize) -> f64 {
        each!(self, game => game.players.get(player).map_or(0.0, |p| p.face))
    }

    /// Do primeiro ao último lugar.
    pub fn ranking(&self) -> Vec<usize> {
        each!(self, game => game.ranking())
    }

    fn step(&mut self, step: &mut Step) {
        each!(self, game => game.step(step));
    }

    fn globals(&mut self, fields: &mut dyn Fields) {
        each!(self, game => game.globals(fields));
    }

    fn player(&mut self, player: usize, fields: &mut dyn Fields) {
        each!(self, game => game.players[player].fields(fields));
    }

    /// Os nomes dos números da partida e os de cada pessoa, na ordem em que a página os recebe.
    pub fn names(mut self) -> (Vec<String>, Vec<String>) {
        let (mut globals, mut player) = (Names::default(), Names::default());
        self.globals(&mut globals);
        self.player(0, &mut player);
        (globals.0, player.0)
    }

    pub fn fields(&mut self, fields: &mut dyn Fields) {
        self.globals(fields);
        for player in 0..self.players() {
            self.player(player, fields);
        }
    }

    pub fn bodies(&self) -> [Body; MAX_PLAYERS] {
        std::array::from_fn(|i| Body {
            at: self.at(i),
            height: match self {
                Self::Linha(game) => game.players.get(i).map_or(0.0, linha::Player::height),
                _ => 0.0,
            },
        })
    }

    /// Põe uma pessoa entre como estava em `a` e em `b`: lugar, direção e velocidade, e não o que ela é.
    pub fn blend(&mut self, player: usize, a: &Self, b: &Self, mix: Mix) {
        match (self, a, b) {
            (Self::Ima(game), Self::Ima(a), Self::Ima(b)) => {
                let (p, a, b) = (&mut game.players[player], &a.players[player], &b.players[player]);
                p.at = mix.place(a.at, b.at);
                p.face = mix.angle(a.face, b.face);
                (p.walk, p.knock) = (b.walk, b.knock);
            }
            (Self::Linha(game), Self::Linha(a), Self::Linha(b)) => {
                let (p, a, b) = (&mut game.players[player], &a.players[player], &b.players[player]);
                p.at = mix.place(a.at, b.at);
                p.face = mix.angle(a.face, b.face);
                p.low = mix.number(a.low, b.low).clamp(0.0, 1.0);
                (p.walk, p.knock) = (b.walk, b.knock);
            }
            // Na Triagem ninguém sai do lugar.
            _ => {}
        }
    }

    pub fn place_at(&mut self, player: usize, at: Point) {
        each!(self, game => game.players[player].at = at);
    }

    pub fn turn_to(&mut self, player: usize, face: f64) {
        each!(self, game => game.players[player].face = face);
    }

    /// Segue em frente por alguns segundos com a velocidade que tinha.
    pub fn coast(&mut self, player: usize, seconds: f64) {
        let ahead = |at: Point, walk: Point, knock: Point| {
            point(at.x + (walk.x + knock.x) * seconds, at.z + (walk.z + knock.z) * seconds)
        };
        match self {
            Self::Ima(game) => {
                let p = &mut game.players[player];
                p.at = ahead(p.at, p.walk, p.knock);
            }
            Self::Linha(game) => {
                let p = &mut game.players[player];
                p.at = ahead(p.at, p.walk, p.knock);
            }
            Self::Triagem(_) => {}
        }
    }

    /// Põe a mira de quem está na torre como `you` a vê, se não for a própria.
    pub fn see(&mut self, a: &Self, b: &Self, mix: Mix, you: Option<usize>) {
        if let (Self::Linha(game), Self::Linha(a), Self::Linha(b)) = (self, a, b)
            && Some(game.shooter()) != you
        {
            game.yaw = mix.number(a.yaw, b.yaw);
            game.pitch = mix.number(a.pitch, b.pitch);
        }
    }

    /// Quanto as esteiras já andaram, na Triagem.
    pub fn travel(&self) -> f64 {
        if let Self::Triagem(game) = self { game.travel } else { 0.0 }
    }

    /// Metros por segundo das esteiras agora.
    pub fn belt_speed(&self) -> f64 {
        match self {
            Self::Triagem(game) if game.phase == triagem::Phase::Run => triagem::belt_speed(seconds(game.t)),
            _ => 0.0,
        }
    }

    pub fn roll_to(&mut self, travel: f64) {
        if let Self::Triagem(game) = self {
            game.travel = travel;
        }
    }

    /// O que muda quando todos trocam de lugar e de papel ao mesmo tempo.
    pub fn scene(&self) -> i32 {
        match self {
            Self::Linha(game) => game.turn,
            _ => 0,
        }
    }

    /// Até quantos passos do passado contam para esta pessoa.
    pub fn memory(&self, player: usize) -> u32 {
        match self {
            // Um tiro: o que o atirador via é o que vale.
            Self::Linha(game) if game.shooter() == player => crate::REWIND_SHOT,
            Self::Triagem(_) => 0,
            _ => crate::REWIND_TOUCH,
        }
    }
}

#[derive(Clone)]
pub enum Bot {
    Ima(ima::bot::Bot),
    Linha(linha::bot::Bot),
    Triagem(triagem::bot::Bot),
}

impl Bot {
    pub fn new(id: Id, seed: &str) -> Self {
        match id {
            Id::Ima => Self::Ima(ima::bot::Bot::new(seed)),
            Id::Linha => Self::Linha(linha::bot::Bot::new(seed)),
            Id::Triagem => Self::Triagem(triagem::bot::Bot::new(seed)),
        }
    }

    pub fn input(&mut self, game: &Game, player: usize) -> Input {
        match (self, game) {
            (Self::Ima(bot), Game::Ima(game)) => bot.input(game, player),
            (Self::Linha(bot), Game::Linha(game)) => bot.input(game, player),
            (Self::Triagem(bot), Game::Triagem(game)) => bot.input(game, player),
            _ => IDLE,
        }
    }
}

/// O minijogo com o relógio da rodada.
#[derive(Clone)]
pub struct World {
    /// Passos desde que a rodada abriu, com o cartaz.
    pub tick: u32,
    /// Passos de cartaz que faltam antes de o minijogo começar a andar.
    pub hold: u32,
    pub game: Game,
}

impl World {
    pub fn new(id: Id, players: usize, seed: &str, hold: u32) -> Self {
        let mut game = Game::new(id, players, seed);
        game.fields(&mut Snap);
        Self { tick: 0, hold, game }
    }

    /// Anda um passo. Ao fim, tudo está na grade em que viaja.
    pub fn step(&mut self, step: &mut Step) {
        self.tick += 1;
        if self.hold > 0 {
            self.hold -= 1;
            return;
        }
        if self.game.is_done() {
            return;
        }
        self.game.step(step);
        self.game.fields(&mut Snap);
    }

    pub fn pack(&mut self, out: &mut Vec<i32>) {
        out.clear();
        let mut pack = Pack { tick: self.tick, out };
        pack.left("hold", &mut self.hold);
        self.game.fields(&mut pack);
    }

    /// Refaz o estado do passo `tick`. Devolve falso, e deixa o estado como estiver, se os números não servirem.
    pub fn unpack(&mut self, tick: u32, from: &[i32]) -> bool {
        let mut unpack = Unpack::new(tick, from);
        self.tick = tick;
        unpack.left("hold", &mut self.hold);
        self.game.fields(&mut unpack);
        unpack.is_whole()
    }

    pub fn show(&mut self, out: &mut Vec<f64>) {
        self.game.fields(&mut Show { out });
    }
}

/// Entre dois instantes, para o desenho: `k` de 0 a 1, ou mais que 1 para seguir em frente.
#[derive(Clone, Copy)]
pub struct Mix(pub f64);

/// Mais que isto entre dois retratos não é andar: a pessoa mudou de lugar.
const TELEPORT: f64 = 3.0;

impl Mix {
    pub fn number(self, a: f64, b: f64) -> f64 {
        a + (b - a) * self.0
    }

    pub fn angle(self, a: f64, b: f64) -> f64 {
        let turn = b - a;
        let turn = if turn.abs() > PI { turn - TAU * (turn / TAU).round() } else { turn };
        a + turn * self.0
    }

    pub fn place(self, a: Point, b: Point) -> Point {
        if distance(a, b) > TELEPORT { b } else { point(self.number(a.x, b.x), self.number(a.z, b.z)) }
    }
}
