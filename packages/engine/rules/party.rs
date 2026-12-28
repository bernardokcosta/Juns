//! Partida: cada minijogo sai uma vez só, com as próprias rodadas, e paga XP quando termina.

use serde::{Deserialize, Serialize};

use crate::{
    math::ticks,
    rng::Rng,
    world::{IDS, Id},
};

pub const MAX_GAME_ROUNDS: u32 = 5;
pub const MIN_PLAYERS: usize = 2;

/// Tempo do sorteio na tela, antes de o cartaz mostrar a regra, e o tempo da regra.
pub const REEL_SECONDS: f64 = 2.2;
const RULE_SECONDS: f64 = 4.2;

/// O que quem monta a partida escolhe: quais minijogos entram e quantas rodadas cada um tem.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Plan {
    pub pool: Vec<Id>,
    pub rounds: Rounds,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rounds {
    pub eletroima: u32,
    pub linha: u32,
    pub triagem: u32,
}

impl Rounds {
    pub fn of(&self, id: Id) -> u32 {
        match id {
            Id::Ima => self.eletroima,
            Id::Linha => self.linha,
            Id::Triagem => self.triagem,
        }
    }
}

impl Default for Plan {
    fn default() -> Self {
        let rounds = Rounds { eletroima: Id::Ima.rounds(), linha: Id::Linha.rounds(), triagem: Id::Triagem.rounds() };
        Self { pool: IDS.to_vec(), rounds }
    }
}

impl Plan {
    /// Limpa um plano que veio de fora. Sem nenhum minijogo, não serve.
    pub fn cleaned(&self) -> Option<Self> {
        let pool: Vec<Id> = IDS.into_iter().filter(|id| self.pool.contains(id)).collect();
        let fit = |n: u32| n.clamp(1, MAX_GAME_ROUNDS);
        let Rounds { eletroima, linha, triagem } = self.rounds;
        let rounds = Rounds { eletroima: fit(eletroima), linha: fit(linha), triagem: fit(triagem) };
        (!pool.is_empty()).then_some(Self { pool, rounds })
    }

    /// Sorteia a ordem dos minijogos.
    fn draw(&self, seed: &str) -> Vec<Game> {
        let mut order = self.pool.clone();
        Rng::new(&format!("sorteio:{seed}")).shuffle(&mut order);
        order.into_iter().map(|id| Game { id, rounds: self.rounds.of(id) }).collect()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Game {
    pub id: Id,
    pub rounds: u32,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Standing {
    pub xp: u32,
    /// Minijogos vencidos.
    pub wins: u32,
    /// Pontos no minijogo atual, somados rodada a rodada.
    pub points: u32,
    /// Colocação na última rodada e os pontos que ela deu, ou 0 antes da primeira.
    pub last_place: u32,
    pub last_points: u32,
    /// XP recebido no último minijogo terminado.
    pub gained: u32,
}

/// Onde a partida está: o minijogo e a rodada dentro dele, contando do zero.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Spot {
    pub game: usize,
    pub round: u32,
}

/// Uma partida. Os jogadores são os números de 0 a `players.len() - 1`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Party {
    /// Os minijogos na ordem sorteada, sem repetir.
    pub games: Vec<Game>,
    /// Rodadas já terminadas, somando todos os minijogos.
    pub finished: u32,
    pub players: Vec<Standing>,
    seed: String,
}

/// Todo minijogo vale o mesmo: 100 para quem vence, 10 para o último e o resto dividido entre os dois.
pub fn xp_for(place: u32, count: usize) -> u32 {
    if place == 1 {
        return 100;
    }
    let count = count as f64;
    ((10.0 + 60.0 * (count - f64::from(place)) / (count - 1.0)) / 5.0).round() as u32 * 5
}

/// Cada rodada vale um ponto por pessoa que ficou atrás, e mais um para quem vence.
fn points_for(place: u32, count: usize) -> u32 {
    count as u32 - place + u32::from(place == 1)
}

impl Party {
    pub fn new(plan: &Plan, players: usize, seed: &str) -> Self {
        Self { games: plan.draw(seed), finished: 0, players: vec![Standing::default(); players], seed: seed.into() }
    }

    fn total(&self) -> u32 {
        self.games.iter().map(|g| g.rounds).sum()
    }

    pub fn is_over(&self) -> bool {
        self.finished >= self.total()
    }

    /// Onde cai a rodada de número `index` da partida. Depois da última, fica nela.
    fn spot_of(&self, index: u32) -> Spot {
        let mut round = index.min(self.total() - 1);
        for (game, Game { rounds, .. }) in self.games.iter().enumerate() {
            if round < *rounds {
                return Spot { game, round };
            }
            round -= rounds;
        }
        Spot { game: 0, round: 0 }
    }

    /// Onde está a rodada que vai ser jogada.
    pub fn next_spot(&self) -> Spot {
        self.spot_of(self.finished)
    }

    pub fn next_game(&self) -> Id {
        self.games[self.next_spot().game].id
    }

    /// A semente da próxima rodada.
    pub fn round_seed(&self) -> String {
        format!("{}:{}", self.seed, self.finished)
    }

    /// Passos de cartaz antes da próxima rodada: uma vez por minijogo. Com um só por sair, não há o que sortear.
    pub fn poster(&self) -> u32 {
        let Spot { game, round } = self.next_spot();
        if round > 0 {
            return 0;
        }
        let reel = if self.games.len() - game > 1 { REEL_SECONDS } else { 0.0 };
        ticks(reel + RULE_SECONDS)
    }

    /// A última rodada terminada fechou um minijogo?
    pub fn closed_game(&self) -> bool {
        self.finished > 0 && {
            let Spot { game, round } = self.spot_of(self.finished - 1);
            round + 1 == self.games[game].rounds
        }
    }

    fn sorted(&self, key: impl Fn(&Standing) -> [i64; 5]) -> Vec<usize> {
        let mut order: Vec<usize> = (0..self.players.len()).collect();
        order.sort_by_key(|i| key(&self.players[*i]));
        order
    }

    /// Classificação dentro do minijogo: no empate, vale a última rodada.
    pub fn game_standings(&self) -> Vec<usize> {
        self.sorted(|p| [-i64::from(p.points), i64::from(p.last_place), 0, 0, 0])
    }

    /// Classificação da partida. Desempate: mais minijogos vencidos, depois quem foi melhor no último.
    pub fn standings(&self) -> Vec<usize> {
        self.sorted(|p| {
            [-i64::from(p.xp), -i64::from(p.wins), -i64::from(p.gained), -i64::from(p.points), i64::from(p.last_place)]
        })
    }

    /// Fecha a rodada com a colocação de cada um, do primeiro ao último.
    pub fn settle(&mut self, ranking: &[usize]) {
        if self.is_over() {
            return;
        }
        let is_first = self.next_spot().round == 0;
        let count = ranking.len();
        for (index, player) in ranking.iter().enumerate() {
            let p = &mut self.players[*player];
            let place = index as u32 + 1;
            p.gained = 0;
            p.last_place = place;
            p.last_points = points_for(place, count);
            p.points = if is_first { 0 } else { p.points } + p.last_points;
        }
        self.finished += 1;
        if !self.closed_game() {
            return;
        }
        for (index, player) in self.game_standings().into_iter().enumerate() {
            let p = &mut self.players[player];
            p.gained = xp_for(index as u32 + 1, count);
            p.xp += p.gained;
            p.wins += u32::from(index == 0);
        }
    }

    /// Tudo que as telas mostram da partida, já com as contas feitas.
    pub fn view(&self) -> View<'_> {
        View {
            games: &self.games,
            finished: self.finished,
            players: &self.players,
            next: self.next_spot(),
            last: self.spot_of(self.finished.saturating_sub(1)),
            over: self.is_over(),
            closed: self.closed_game(),
            in_game: self.game_standings(),
            table: self.standings(),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View<'a> {
    games: &'a [Game],
    finished: u32,
    players: &'a [Standing],
    /// A rodada que vai ser jogada, e a última que terminou.
    next: Spot,
    last: Spot,
    over: bool,
    closed: bool,
    /// Os jogadores do primeiro ao último, no minijogo e na partida.
    in_game: Vec<usize>,
    table: Vec<usize>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn party(games: &[(Id, u32)], players: usize) -> Party {
        let games = games.iter().map(|(id, rounds)| Game { id: *id, rounds: *rounds }).collect();
        Party { games, finished: 0, players: vec![Standing::default(); players], seed: "x".into() }
    }

    fn list(party: &Party, of: impl Fn(&Standing) -> u32) -> Vec<u32> {
        party.players.iter().map(of).collect()
    }

    #[test]
    fn so_paga_xp_quando_o_minijogo_termina_pela_soma_das_rodadas() {
        let (a, b, c) = (0, 1, 2);
        let mut m = party(&[(Id::Ima, 3), (Id::Linha, 1)], 3);
        m.settle(&[a, b, c]);
        m.settle(&[c, b, a]);
        assert_eq!(list(&m, |p| p.points), [3, 2, 3]);
        assert_eq!(list(&m, |p| p.xp), [0, 0, 0]);
        assert!(!m.closed_game());
        // a e c empatam em pontos: vale a última rodada.
        assert_eq!(m.game_standings(), [c, a, b]);
        m.settle(&[a, b, c]);
        assert!(m.closed_game());
        assert_eq!(list(&m, |p| p.xp), [100, 40, 10]);
        assert_eq!((m.next_spot(), m.next_game()), (Spot { game: 1, round: 0 }, Id::Linha));

        // Os pontos recomeçam a cada minijogo; o XP continua.
        m.settle(&[c, b, a]);
        assert_eq!(list(&m, |p| p.points), [0, 1, 3]);
        assert!(m.is_over());
        // a e c empatam em XP e vitórias: vale o último minijogo.
        assert_eq!(m.standings(), [c, a, b]);
        assert_eq!(list(&m, |p| p.xp), [110, 80, 110]);
        m.settle(&[b, a, c]);
        assert_eq!(m.finished, 4);
    }

    #[test]
    fn da_menos_xp_a_cada_colocacao_com_qualquer_numero_de_pessoas() {
        for n in 2..=6 {
            let xp: Vec<u32> = (1..=n as u32).map(|place| xp_for(place, n)).collect();
            assert_eq!((xp[0], xp[n - 1]), (100, 10));
            assert!(xp.is_sorted_by(|a, b| a > b));
        }
    }

    #[test]
    fn sorteia_a_mesma_ordem_que_a_engine_em_typescript() {
        for (seed, want) in crate::golden::ORDERS {
            let mut order = ["a", "b", "c", "d"];
            Rng::new(&format!("sorteio:{seed}")).shuffle(&mut order);
            assert_eq!(order, *want);
        }
    }

    #[test]
    fn plano_de_fora_e_limpo() {
        let rounds = Rounds { eletroima: 0, linha: 99, triagem: 2 };
        let plan = Plan { pool: vec![Id::Triagem, Id::Linha, Id::Linha], rounds }.cleaned().unwrap();
        assert_eq!(plan.pool, [Id::Linha, Id::Triagem]);
        assert_eq!(plan.rounds, Rounds { eletroima: 1, linha: 5, triagem: 2 });
        assert_eq!(Plan { pool: vec![], rounds }.cleaned(), None);
    }
}
