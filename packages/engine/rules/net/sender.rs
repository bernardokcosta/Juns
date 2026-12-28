//! A memória do servidor sobre a rodada: os últimos retratos, para mandar só a diferença, e onde todos estavam, para
//! julgar um tiro pelo que o atirador via.

use std::collections::VecDeque;

use super::{
    bytes::{Writer, write_delta},
    inbox::Inbox,
    packets::{Header, MAX_PACKET, News, write_header, write_news},
};
use crate::{
    HZ,
    event::{Event, Kind},
    input::{Input, LAG_GRID},
    space::{distance, point},
    world::{Body, MAX_PLAYERS, World},
};

/// Retratos guardados: um segundo. Quem não confirma nenhum deles recebe um inteiro.
const FRAMES: usize = HZ as usize;
/// Por quanto tempo um acontecimento ainda é notícia.
const NEWS_TICKS: u32 = 5 * HZ;
/// Mais que isto em um passo não é andar: a pessoa mudou de lugar, e entre os dois pontos não há nada.
const TELEPORT: f64 = 1.0;

#[derive(Default)]
struct Frame {
    tick: u32,
    numbers: Vec<i32>,
    bodies: [Body; MAX_PLAYERS],
}

pub struct Sender {
    frames: Vec<Frame>,
    news: VecDeque<News>,
    told: u32,
}

/// Entre dois retratos: `k` de 0 a 1.
pub fn between(a: &Body, b: &Body, k: f64) -> Body {
    if distance(a.at, b.at) > TELEPORT {
        return *b;
    }
    let mix = |a: f64, b: f64| a + (b - a) * k;
    Body { at: point(mix(a.at.x, b.at.x), mix(a.at.z, b.at.z)), height: mix(a.height, b.height) }
}

impl Default for Sender {
    fn default() -> Self {
        Self { frames: (0..FRAMES).map(|_| Frame::default()).collect(), news: VecDeque::new(), told: 0 }
    }
}

impl Sender {
    /// Número do último acontecimento.
    pub fn told(&self) -> u32 {
        self.told
    }

    pub fn record(&mut self, world: &mut World, events: &[Event]) {
        let tick = world.tick;
        let frame = &mut self.frames[tick as usize % FRAMES];
        frame.tick = tick;
        world.pack(&mut frame.numbers);
        frame.bodies = world.game.bodies();
        while self.news.front().is_some_and(|n| n.tick + NEWS_TICKS < tick) {
            self.news.pop_front();
        }
        // As fases cada um percebe sozinho, pelo estado.
        for event in events.iter().filter(|e| e.kind != Kind::Phase) {
            self.told += 1;
            self.news.push_back(News { id: self.told, tick, event: *event });
        }
    }

    fn frame(&self, tick: u32) -> Option<&Frame> {
        let frame = &self.frames[tick as usize % FRAMES];
        (tick > 0 && frame.tick == tick).then_some(frame)
    }

    /// Onde todos estavam quando a pessoa fez a entrada do passo `tick`, até `memory` passos no passado.
    pub fn seen(&self, tick: u32, input: &Input, memory: u32) -> Option<[Body; MAX_PLAYERS]> {
        if memory == 0 || input.lag == 0 {
            return None;
        }
        // Uma entrada que chegou tarde foi feita ainda mais cedo.
        let ago = f64::from(input.lag) / LAG_GRID + f64::from(input.late);
        let ago = ago.min(f64::from(memory)).max(1.0);
        let view = f64::from(tick) - ago;
        let from = view.floor();
        let a = self.frame(from as u32)?;
        let k = view - from;
        if k == 0.0 {
            return Some(a.bodies);
        }
        let b = self.frame(from as u32 + 1)?;
        Some(std::array::from_fn(|i| between(&a.bodies[i], &b.bodies[i], k)))
    }

    /// O retrato do passo `tick` para uma pessoa.
    pub fn write(&self, out: &mut Writer, round: u32, tick: u32, inbox: &Inbox) {
        out.0.clear();
        let Some(now) = self.frame(tick) else { return };
        let base = self.frame(inbox.have);
        let header = Header { round, tick, base: base.map_or(0, |b| b.tick), margin: inbox.margin(tick) };
        write_header(out, &header);
        write_delta(out, base.map_or(&[], |b| &b.numbers), &now.numbers);
        let mut fresh = self.news.iter().filter(|n| n.id > inbox.heard).peekable();
        let Some(first) = fresh.peek() else { return };
        out.number(first.id);
        for news in fresh {
            let end = out.0.len();
            write_news(out, tick, news);
            if out.0.len() > MAX_PACKET {
                out.0.truncate(end);
                break;
            }
        }
    }
}
