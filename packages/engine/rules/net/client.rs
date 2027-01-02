//! A partida vista por uma pessoa: ela mesma já no passo seguinte ao do servidor, os outros um instante no passado.
//!
//! O tempo aqui é o do relógio da página, contado em passos.

use std::collections::VecDeque;

use super::{
    bytes::{Reader, read_delta},
    packets::{InputPacket, MAX_INPUTS, News, read_all_news, read_header, write_inputs},
};
use crate::{
    HZ,
    event::{Event, Kind},
    input::{IDLE, Input, LAG_GRID},
    space::Point,
    world::{Body, Id, MAX_PLAYERS, Mix, Seen, Step, World},
};

/// Retratos e entradas guardados.
const FRAMES: usize = 128;
const INPUTS: usize = 256;
/// Quanto a pessoa começa à frente do servidor, em passos, se ninguém mediu a rede antes.
pub const FIRST_LEAD: f64 = 10.0;
/// O mais longe do servidor que ela pode andar: meio segundo.
const MOST_LEAD: f64 = 64.0;
/// Se a melhor ida e volta das últimas leva este tanto de passos a mais do que a melhor de todas, as
/// entradas estão em uma fila: a rede não dá conta.
const CLOGGED: f64 = 12.0;
/// Abaixo disto a fila acabou.
const CLEAR: f64 = 5.0;
const LATELY: u32 = 16;
/// Medidas seguidas com fila, meio segundo, antes de mandar menos: um soluço passa sozinho.
const CROWDED: u32 = 4;
/// Medidas sem fila antes de tentar mandar mais de novo: um segundo, e o dobro a cada fila, até meio minuto.
const PATIENCE: u32 = 8;
const MOST_PATIENCE: u32 = 256;
/// Com a rede entupida, só um pacote a cada tantos passos, no máximo. Cada um repete os anteriores: nada se perde.
const SPARSEST: u32 = 8;
/// Entradas que um pacote repete. Mais que isto já não chegaria a tempo, e pacote grande em rede ruim vira fila.
const REPEATED: u32 = 40;
/// Uma página parada por mais que isto, em passos, travou: o que esperou por ela não diz nada sobre a rede.
const STUCK: f64 = 8.0;
/// Quanto dura, em passos, a leitura do que se juntou na fila enquanto ela estava travada.
const CATCHING_UP: f64 = 2.0;
/// Quantas entradas podem chegar depois da hora, de cada cem. Uma perdida quase nunca muda nada: o servidor repete a
/// anterior. Cobrir todas custaria atraso em todas.
const LATE_INPUTS: f64 = 0.98;
/// Quantos retratos precisam já ter chegado quando a imagem precisa deles. Nos outros, os corpos seguem em frente.
const READY_FRAMES: f64 = 0.9;
/// Até onde os corpos seguem em frente sem notícia: 50 ms.
const FORWARD: f64 = 6.4;
/// Até um passo e meio à frente é o normal: a velocidade diz onde o corpo está melhor do que esperar o próximo retrato.
const USUAL: f64 = 1.5;
/// Quanto os relógios correm ou esperam para se acertar, por passo.
const SLEW: f64 = 0.05;
/// Longe do lugar correm mais: esta parte do que falta, por passo.
const HURRY: f64 = 0.02;
/// Diferença, em passos, que se acerta de uma vez.
const JUMP: f64 = 16.0;
/// Quanto de uma correção ainda aparece depois de um passo: some em um sétimo de segundo.
const FADE: f64 = 0.9;
/// Uma correção maior que isto, em metros, não desliza: a pessoa foi mesmo para outro lugar.
const TOO_FAR: f64 = 3.0;
/// Passos em que o servidor ainda pode confirmar um gesto que a pessoa já viu.
const OWN_NEWS: u32 = HZ;

/// Os últimos valores de uma medida, e o valor que só uma parte deles passa.
struct Spread {
    list: Vec<f64>,
    at: usize,
    sorted: Vec<f64>,
    pub high: f64,
    since: usize,
}

impl Spread {
    /// Dois segundos: o que já passou precisa ser esquecido logo.
    const SIZE: usize = 256;
    const EVERY: usize = 8;
    /// Um soluço que os últimos 0,4 s já não mostram só pode pesar este tanto a mais do que ele.
    const RECENT: usize = 48;
    const SPIKE: f64 = 8.0;

    fn new() -> Self {
        Self {
            list: Vec::with_capacity(Self::SIZE),
            at: 0,
            sorted: Vec::with_capacity(Self::SIZE),
            high: 0.0,
            since: 0,
        }
    }

    fn add(&mut self, value: f64, k: f64) {
        if self.list.len() < Self::SIZE {
            self.list.push(value);
        } else {
            self.list[self.at] = value;
            self.at = (self.at + 1) % Self::SIZE;
        }
        self.since += 1;
        if self.since < Self::EVERY && self.list.len() > 2 * Self::EVERY {
            return;
        }
        self.since = 0;
        self.sorted.clear();
        self.sorted.extend_from_slice(&self.list);
        let at = ((self.sorted.len() - 1) as f64 * k) as usize;
        let usual = *self.sorted.select_nth_unstable_by(at, f64::total_cmp).1;
        let length = self.list.len();
        let recent = (1..=Self::RECENT.min(length)).map(|back| self.list[(self.at + length - back) % length]);
        self.high = usual.min(recent.fold(f64::MIN, f64::max) + Self::SPIKE);
    }

    fn is_empty(&self) -> bool {
        self.list.is_empty()
    }

    /// Ainda são poucos valores para confiar: o relógio vai direto ao lugar.
    fn is_young(&self) -> bool {
        self.list.len() < 64
    }
}

/// Leva um relógio até onde deveria estar, sem salto quando a diferença é pequena.
fn steer(from: f64, to: f64, elapsed: f64, at_once: bool) -> f64 {
    let gap = to - from;
    let most = SLEW.max(gap.abs() * HURRY) * elapsed;
    if at_once || gap.abs() > JUMP { to } else { from + gap.clamp(-most, most) }
}

#[derive(Clone, Default)]
struct Frame {
    tick: u32,
    numbers: Vec<i32>,
}

/// O que a bancada de testes quer saber.
#[derive(Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stats {
    /// Correções da própria pessoa, em metros, uma por retrato aproveitado.
    pub corrections: Vec<f32>,
    /// Atraso da imagem dos outros em relação ao retrato mais novo, e quanto a pessoa anda à frente dele, em passos.
    pub behind: Vec<f32>,
    pub ahead: Vec<f32>,
    pub snapshots: u32,
    pub bytes: u32,
    pub largest: u32,
    /// Imagens em que os outros seguiram em frente mais do que o normal, por falta de notícia.
    pub blind: u32,
    /// Retratos em que o servidor já não tinha entrada nossa.
    pub starved: u32,
}

pub struct Client {
    round: u32,
    you: Option<usize>,
    /// A partida no passo `world.tick`, com as entradas que o servidor ainda não confirmou.
    world: World,
    /// Onde a pessoa estava um passo antes, para o desenho ficar liso em qualquer taxa de quadros.
    before: Point,
    before_face: f64,
    before_travel: f64,
    frames: Vec<Frame>,
    /// Quantos números um retrato tem: depende só do minijogo e de quantos jogam.
    numbers: usize,
    newest: u32,
    /// Retrato a partir do qual `world` foi calculado.
    adopted: u32,
    inputs: Vec<(u32, Input, f64)>,
    /// `passo + phase` é a hora em que o passo é dado.
    phase: f64,
    /// Passos à frente do servidor em que ela começa, e recomeça se ele a alcançar.
    first_lead: f64,
    trips: Spread,
    /// A entrada mais nova que o servidor diz ter. As de antes foram no mesmo pacote.
    known: u32,
    /// Ida e volta mais curtas até hoje e entre as últimas, de quantos em quantos passos sai um pacote, e o último
    /// passo contado ao servidor.
    fastest: f64,
    lately: (f64, u32),
    spacing: u32,
    calm: u32,
    patience: u32,
    crowded: u32,
    told: u32,
    /// `hora - delay` é o passo que se vê dos outros.
    delay: f64,
    arrivals: Spread,
    drawn: f64,
    /// Última hora em que a página deu sinal de vida, e até quando ela só lê o que se juntou enquanto travou.
    beat: Option<f64>,
    busy_until: f64,
    /// Os outros como estavam na última imagem.
    bodies: [Body; MAX_PLAYERS],
    view_tick: f64,
    views: [World; 2],
    offset: Point,
    offset_face: f64,
    heard: u32,
    shown: VecDeque<(Kind, u32)>,
    waiting: Vec<News>,
    announced: usize,
    pub events: Vec<Event>,
    pub stats: Option<Stats>,
}

impl Client {
    /// `lead`: quantos passos à frente do servidor começar. As medidas da própria rodada o corrigem logo.
    pub fn new(round: u32, id: Id, players: usize, you: Option<usize>, hold: u32, lead: f64) -> Self {
        // A semente é segredo do servidor: tudo que sai dela chega no primeiro retrato.
        let mut world = World::new(id, players, "", hold);
        let mut all = Vec::new();
        world.pack(&mut all);
        Self {
            round,
            you,
            before: Point::default(),
            before_face: 0.0,
            before_travel: 0.0,
            frames: vec![Frame::default(); FRAMES],
            numbers: all.len(),
            newest: 0,
            adopted: 0,
            inputs: vec![(0, IDLE, 0.0); INPUTS],
            phase: 0.0,
            first_lead: lead.clamp(1.0, MOST_LEAD),
            trips: Spread::new(),
            known: 0,
            fastest: f64::INFINITY,
            lately: (f64::INFINITY, 0),
            spacing: 1,
            calm: 0,
            patience: PATIENCE,
            crowded: 0,
            told: 0,
            delay: 0.0,
            arrivals: Spread::new(),
            drawn: 0.0,
            beat: None,
            busy_until: 0.0,
            bodies: world.game.bodies(),
            view_tick: 0.0,
            views: [world.clone(), world.clone()],
            world,
            offset: Point::default(),
            offset_face: 0.0,
            heard: 0,
            shown: VecDeque::new(),
            waiting: Vec::new(),
            announced: 0,
            events: Vec::new(),
            stats: None,
        }
    }

    pub fn round(&self) -> u32 {
        self.round
    }

    pub fn world(&self) -> &World {
        &self.world
    }

    fn frame(&self, tick: u32) -> Option<&Frame> {
        let frame = &self.frames[tick as usize % FRAMES];
        (tick > 0 && frame.tick == tick).then_some(frame)
    }

    fn live(&mut self, now: f64) {
        if self.beat.is_none_or(|beat| now - beat > STUCK) {
            self.busy_until = now + CATCHING_UP;
        }
        self.beat = Some(self.beat.map_or(now, |beat| beat.max(now)));
    }

    /// Um retrato chegou às `now`. Devolve falso se não servir para nada.
    pub fn receive(&mut self, bytes: &[u8], now: f64) -> bool {
        self.live(now);
        self.read(bytes, now).is_some()
    }

    fn read(&mut self, bytes: &[u8], now: f64) -> Option<()> {
        let mut from = Reader(bytes);
        let header = read_header(&mut from)?;
        let tick = header.tick;
        if header.round != self.round || tick == 0 || tick + FRAMES as u32 <= self.newest {
            return None;
        }
        let slot = &mut self.frames[tick as usize % FRAMES];
        slot.tick = 0;
        let mut numbers = std::mem::take(&mut slot.numbers);
        let base = if header.base == 0 { &[] } else { self.frame(header.base)?.numbers.as_slice() };
        read_delta(&mut from, base, self.numbers, &mut numbers)?;
        // Provado antes de guardar: um retrato quebrado não pode virar base de outros.
        if !self.views[1].unpack(tick, &numbers) {
            return None;
        }
        self.frames[tick as usize % FRAMES] = Frame { tick, numbers };
        read_all_news(&mut from, tick, &mut self.waiting)?;

        if let Some(stats) = &mut self.stats {
            stats.snapshots += 1;
            stats.bytes += bytes.len() as u32;
            stats.largest = stats.largest.max(bytes.len() as u32);
            stats.starved += u32::from(header.margin < 0);
        }
        if tick <= self.newest {
            return Some(());
        }
        let known = tick.saturating_add_signed(header.margin);
        self.known = self.known.max(known);
        if let Some(trip) = self.trip(tick, known, now) {
            self.trips.add(trip, LATE_INPUTS);
            self.watch_queue(now - f64::from(tick) + trip);
        }
        let is_first = self.newest == 0;
        let is_busy = now < self.busy_until;
        if is_first {
            self.drawn = now;
        }
        if !is_busy {
            let from = if is_first { tick } else { (self.newest + 1).max(tick.saturating_sub(32)) };
            for t in from..=tick {
                self.arrivals.add(now - f64::from(t), READY_FRAMES);
            }
        } else if self.arrivals.is_empty() {
            self.delay = now - f64::from(tick);
        }
        // Um passo que o servidor já deu não pode mais ser o próximo daqui, e um longe demais nunca seria dado.
        let lead = now - self.phase - f64::from(tick);
        if is_first || lead < 0.0 {
            self.phase = now - f64::from(tick) - self.first_lead;
        } else if lead > MOST_LEAD && !is_busy {
            self.phase = now - f64::from(tick) - MOST_LEAD;
        }
        self.newest = tick;
        Some(())
    }

    /// Percebe uma fila pela ida e volta, medida só no relógio daqui: o do servidor se atrasa e corre quando ele está
    /// ocupado. Só a melhor de várias conta, porque perda e tremor atrasam algumas, e uma fila atrasa todas.
    fn watch_queue(&mut self, round_trip: f64) {
        self.fastest = self.fastest.min(round_trip);
        let (best, count) = self.lately;
        self.lately = (best.min(round_trip), count + 1);
        if count + 1 < LATELY {
            return;
        }
        let best = self.lately.0;
        self.lately = (f64::INFINITY, 0);
        let queue = best - self.fastest;
        self.crowded = if queue > CLOGGED { self.crowded + 1 } else { 0 };
        self.calm = if queue < CLEAR { self.calm + 1 } else { 0 };
        if self.crowded >= CROWDED {
            self.spacing = (2 * self.spacing).min(SPARSEST);
            self.patience = (2 * self.patience).min(MOST_PATIENCE);
            self.crowded = 0;
        }
        if self.calm >= self.patience {
            self.spacing = (self.spacing / 2).max(1);
            self.calm = 0;
        }
    }

    /// Quanto uma entrada leva para chegar, contado entre os dois relógios. O servidor já tinha `known` no passo
    /// `tick`, e a seguinte ainda não.
    fn trip(&self, tick: u32, known: u32, now: f64) -> Option<f64> {
        let sent = self.sent_at(known)?;
        // Se a página travou entre as duas, a culpa não é da rede.
        let next = self.sent_at(known + 1).unwrap_or(now);
        (next - sent <= STUCK).then(|| f64::from(tick) - sent)
    }

    fn sent_at(&self, tick: u32) -> Option<f64> {
        let (at, _, sent) = self.inputs[tick as usize % INPUTS];
        (tick > 0 && at == tick).then_some(sent)
    }

    /// Está na hora de mais um passo? Depois de uma pausa longa, a pessoa volta direto para o presente.
    pub fn is_due(&mut self, now: f64) -> bool {
        self.live(now);
        let next = now - self.phase;
        // Sem notícia do servidor não há presente para onde ir.
        if self.newest == 0 || next - f64::from(self.newest) > 2.0 * MAX_INPUTS as f64 {
            return false;
        }
        self.adopt();
        if next - f64::from(self.world.tick) > MAX_INPUTS as f64 {
            self.world.tick = next as u32 - 1;
            self.adopted = 0;
            self.adopt();
        }
        next >= f64::from(self.world.tick + 1)
    }

    /// Dá um passo com o que a pessoa está fazendo.
    pub fn step(&mut self, input: Input, now: f64) {
        let tick = self.world.tick + 1;
        let lag = ((f64::from(tick) - self.view_tick) * LAG_GRID).round().clamp(0.0, 1000.0) as u16;
        let input = Input { lag, late: 0, ..input };
        self.inputs[tick as usize % INPUTS] = (tick, input, now);
        if !self.trips.is_empty() {
            // O passo precisa sair a tempo de chegar antes de o servidor precisar dele.
            let most = now - f64::from(self.newest) - MOST_LEAD;
            self.phase = steer(self.phase, most.max(-self.trips.high), 1.0, self.trips.is_young());
        }
        self.advance(input, true);
    }

    /// Escreve o pacote que conta ao servidor os últimos passos. Vazio se não houver o que contar agora.
    pub fn tell(&mut self, out: &mut super::bytes::Writer) {
        out.0.clear();
        let tick = self.world.tick;
        if self.newest == 0 || tick.abs_diff(self.told) < self.spacing {
            return;
        }
        self.told = tick;
        let from = (self.newest.max(self.known) + 1).max((tick + 1).saturating_sub(REPEATED));
        let inputs = (from.min(tick)..=tick).map(|t| self.input_at(t)).collect();
        let packet = InputPacket { round: self.round, have: self.newest, heard: self.heard, newest: tick, inputs };
        write_inputs(out, &packet);
    }

    fn input_at(&self, tick: u32) -> Input {
        let (at, input, _) = self.inputs[tick as usize % INPUTS];
        if at == tick { input } else { IDLE }
    }

    /// Anda a previsão um passo. Só o passo novo mostra gestos: os refeitos já foram vistos.
    fn advance(&mut self, input: Input, is_new: bool) {
        self.before_travel = self.world.game.travel();
        let Some(you) = self.you else {
            // Quem só assiste anda junto com o servidor, sem mexer em ninguém.
            self.predict(usize::MAX, &[], &Seen::default());
            return;
        };
        self.before = self.world.game.at(you);
        self.before_face = self.world.game.face(you);
        let mut inputs = [IDLE; MAX_PLAYERS];
        inputs[you] = input;
        let mut seen = Seen::default();
        seen.set(you, Some(self.bodies));
        let events = self.predict(you, &inputs, &seen);
        if !is_new {
            return;
        }
        let tick = self.world.tick;
        for event in events.into_iter().filter(|e| e.kind.is_own_now() && e.player() == you) {
            self.shown.push_back((event.kind, tick));
            self.events.push(event);
        }
    }

    fn predict(&mut self, you: usize, inputs: &[Input], seen: &Seen) -> Vec<Event> {
        let mut events = Vec::new();
        self.world.step(&mut Step { inputs, seen, predicts: Some(you), events: &mut events });
        events
    }

    /// Volta ao retrato mais novo e refaz os passos que o servidor ainda não viu.
    fn adopt(&mut self) {
        if self.newest == self.adopted {
            return;
        }
        let is_first = self.adopted == 0;
        let target = self.world.tick;
        let numbers = std::mem::take(&mut self.frames[self.newest as usize % FRAMES].numbers);
        let was = self.you.map(|you| (self.world.game.at(you), self.world.game.face(you)));
        self.world.unpack(self.newest, &numbers);
        self.frames[self.newest as usize % FRAMES].numbers = numbers;
        self.adopted = self.newest;
        let is_ahead = target.wrapping_sub(self.newest) <= 2 * MAX_INPUTS as u32;
        if is_ahead {
            while self.world.tick < target {
                self.advance(self.input_at(self.world.tick + 1), false);
            }
        }
        if let (Some(you), Some((at, face))) = (self.you, was) {
            let now = self.world.game.at(you);
            let gap = Point { x: at.x - now.x, z: at.z - now.z };
            let size = crate::math::hypot(gap.x, gap.z);
            if is_first || !is_ahead || size > TOO_FAR {
                self.offset = Point::default();
                self.offset_face = 0.0;
                if self.world.tick == self.newest {
                    self.before = now;
                    self.before_face = self.world.game.face(you);
                }
            } else {
                self.offset.x += gap.x;
                self.offset.z += gap.z;
                self.offset_face += crate::space::wrap_angle(face - self.world.game.face(you));
                if let Some(stats) = &mut self.stats {
                    stats.corrections.push(size as f32);
                }
            }
        }
        self.hear();
    }

    /// Conta o que o servidor disse que aconteceu, uma vez só cada coisa.
    fn hear(&mut self) {
        let mut waiting = std::mem::take(&mut self.waiting);
        waiting.sort_unstable_by_key(|n| n.id);
        for News { id, tick, event } in waiting.drain(..) {
            if id <= self.heard {
                continue;
            }
            self.heard = id;
            if event.kind.is_own_now() && Some(event.player()) == self.you {
                let seen = self.shown.iter().position(|(kind, at)| *kind == event.kind && at.abs_diff(tick) < OWN_NEWS);
                if let Some(seen) = seen {
                    self.shown.remove(seen);
                    continue;
                }
            }
            self.events.push(event);
        }
        self.waiting = waiting;
        let now = self.world.tick;
        self.shown.retain(|(_, at)| at + OWN_NEWS > now);
    }

    /// A troca de fase que a tela vai mostrar.
    fn announce(&mut self) {
        let phase = self.world.game.phase();
        if phase != self.announced && self.adopted > 0 {
            self.announced = phase;
            self.events.push(Event::new(Kind::Phase, &[phase as i32]));
        }
    }

    /// Põe em `out` a partida como deve aparecer às `now`. Devolve quanto a esteira já tinha andado para os outros.
    pub fn draw(&mut self, now: f64, out: &mut World) {
        self.adopt();
        self.announce();
        out.clone_from(&self.world);
        if self.newest == 0 {
            return;
        }
        let elapsed = (now - self.drawn).clamp(0.0, 32.0);
        self.drawn = now;
        if !self.arrivals.is_empty() {
            self.delay = steer(self.delay, self.arrivals.high, elapsed, self.arrivals.is_young());
        }
        self.draw_others(now - self.delay, out);

        let fade = libm::pow(FADE, elapsed);
        self.offset = Point { x: self.offset.x * fade, z: self.offset.z * fade };
        self.offset_face *= fade;
        let k = (now - self.phase - f64::from(self.world.tick)).clamp(0.0, 1.0);
        out.game.roll_to(Mix(k).number(self.before_travel, self.world.game.travel()));
        let Some(you) = self.you else { return };
        let at = Mix(k).place(self.before, self.world.game.at(you));
        out.game.place_at(you, Point { x: at.x + self.offset.x, z: at.z + self.offset.z });
        let face = Mix(k).angle(self.before_face, self.world.game.face(you)) + self.offset_face;
        out.game.turn_to(you, face);
        if let Some(stats) = &mut self.stats {
            stats.behind.push((f64::from(self.newest) - self.view_tick) as f32);
            stats.ahead.push(self.world.tick as f32 - self.newest as f32);
        }
    }

    /// Os outros entre os dois retratos em volta do passo `view`, ou seguindo em frente se o próximo não chegou.
    fn draw_others(&mut self, view: f64, out: &mut World) {
        let newest = f64::from(self.newest);
        let view = view.clamp(1.0, newest + FORWARD);
        self.view_tick = view;
        if let Some(stats) = &mut self.stats {
            stats.blind += u32::from(view > newest + USUAL);
        }
        let from = (view as u32).min(self.newest);
        let is_here = |t: &u32| self.frame(*t).is_some();
        let before = (from.saturating_sub(FRAMES as u32)..=from).rev().find(is_here);
        let after = (from + 1..=self.newest).find(is_here);
        let Some(a) = before.or(after) else { return };
        let b = after.unwrap_or(a);
        for (slot, tick) in [(0, a), (1, b)] {
            if self.views[slot].tick != tick {
                let numbers = &self.frames[tick as usize % FRAMES].numbers;
                self.views[slot].unpack(tick, numbers);
            }
        }
        let [first, second] = &self.views;
        let k = if b > a { (view - f64::from(a)) / f64::from(b - a) } else { 0.0 };
        let ahead = if b > a { 0.0 } else { (view - f64::from(a)).max(0.0) * crate::DT };
        let same_scene = first.game.scene() == out.game.scene() && second.game.scene() == out.game.scene();
        if !same_scene {
            self.bodies = out.game.bodies();
            return;
        }
        for player in (0..out.game.players()).filter(|p| Some(*p) != self.you) {
            out.game.blend(player, &first.game, &second.game, Mix(k));
            if ahead > 0.0 {
                out.game.coast(player, ahead);
            }
        }
        out.game.see(&first.game, &second.game, Mix(k), self.you);
        self.bodies = out.game.bodies();
    }

    /// Quanto as esteiras dos outros já andaram na imagem, na Triagem.
    pub fn travel_seen(&self) -> f64 {
        let [a, b] = &self.views;
        let since = self.view_tick - f64::from(a.tick);
        if b.tick > a.tick {
            let k = since / f64::from(b.tick - a.tick);
            return Mix(k.clamp(0.0, 1.0)).number(a.game.travel(), b.game.travel());
        }
        a.game.travel() + a.game.belt_speed() * since.max(0.0) * crate::DT
    }

    /// Há quanto tempo não chega nada, em passos.
    pub fn quiet(&self, now: f64) -> f64 {
        if self.newest == 0 { 0.0 } else { now - self.delay - f64::from(self.newest) }
    }
}
