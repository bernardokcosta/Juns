//! Os dois pacotes do canal rápido. Qualquer um pode se perder: o seguinte já traz tudo de novo.

use super::bytes::{Reader, Writer};
use crate::{
    event::{Event, Kind},
    input::{IDLE, Input},
};

/// O que cabe em um pacote sem que ninguém no caminho precise parti-lo.
pub const MAX_PACKET: usize = 1100;
/// Entradas por pacote: meio segundo.
pub const MAX_INPUTS: usize = 64;
/// O primeiro byte de cada pacote.
const INPUTS: u8 = 1;
const SNAPSHOT: u8 = 2;

/// O que uma pessoa fez nos últimos passos, até onde o servidor ainda não confirmou.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct InputPacket {
    pub round: u32,
    /// Último retrato que ela tem inteiro, ou 0. O servidor manda só a diferença para ele.
    pub have: u32,
    /// Último acontecimento que ela já ouviu.
    pub heard: u32,
    /// Passo da entrada mais nova. As outras vêm antes dela, em sequência.
    pub newest: u32,
    pub inputs: Vec<Input>,
}

const MOVED: u8 = 1;
const AIMED: u8 = 2;
const TILTED: u8 = 4;
const LAGGED: u8 = 8;
const ACTION: u8 = 16;
const PUSH: u8 = 32;
const HAS_AIM: u8 = 64;
/// A entrada se repete tantas vezes mais.
const REPEATS: u8 = 128;

pub fn write_inputs(out: &mut Writer, packet: &InputPacket) {
    out.byte(INPUTS);
    out.number(packet.round);
    out.number(packet.have);
    out.number(packet.heard);
    out.number(packet.newest);
    out.byte(packet.inputs.len() as u8);
    let mut was = IDLE;
    let mut rest = packet.inputs.as_slice();
    while let Some(now) = rest.first().copied() {
        let same = rest.iter().take_while(|input| **input == now).count();
        rest = &rest[same..];
        let aim = now.aim.unwrap_or(0);
        let flags = [
            (MOVED, (now.x, now.z) != (was.x, was.z)),
            (AIMED, aim != was.aim.unwrap_or(0)),
            (TILTED, now.tilt != was.tilt),
            (LAGGED, now.lag != was.lag),
            (ACTION, now.action),
            (PUSH, now.push),
            (HAS_AIM, now.aim.is_some()),
            (REPEATS, same > 1),
        ];
        let flags = flags.iter().filter(|(_, on)| *on).fold(0, |all, (bit, _)| all | bit);
        out.byte(flags);
        if flags & MOVED != 0 {
            out.byte(now.x as u8);
            out.byte(now.z as u8);
        }
        if flags & AIMED != 0 {
            out.signed(aim.wrapping_sub(was.aim.unwrap_or(0)));
        }
        if flags & TILTED != 0 {
            out.signed(now.tilt.wrapping_sub(was.tilt));
        }
        if flags & LAGGED != 0 {
            out.number(u32::from(now.lag));
        }
        if flags & REPEATS != 0 {
            out.byte(same as u8 - 1);
        }
        was = now;
    }
}

pub fn read_inputs(bytes: &[u8]) -> Option<InputPacket> {
    let mut from = Reader(bytes);
    if from.byte()? != INPUTS {
        return None;
    }
    let mut packet = InputPacket {
        round: from.number()?,
        have: from.number()?,
        heard: from.number()?,
        newest: from.number()?,
        inputs: Vec::new(),
    };
    let count = usize::from(from.byte()?);
    if count > MAX_INPUTS || count as u32 > packet.newest {
        return None;
    }
    let mut was = IDLE;
    while packet.inputs.len() < count {
        let flags = from.byte()?;
        let mut now = Input { action: flags & ACTION != 0, push: flags & PUSH != 0, ..was };
        if flags & MOVED != 0 {
            now.x = (from.byte()? as i8).clamp(-100, 100);
            now.z = (from.byte()? as i8).clamp(-100, 100);
        }
        let mut aim = was.aim.unwrap_or(0);
        if flags & AIMED != 0 {
            aim = aim.wrapping_add(from.signed()?);
        }
        now.aim = (flags & HAS_AIM != 0).then_some(aim);
        if flags & TILTED != 0 {
            now.tilt = now.tilt.wrapping_add(from.signed()?);
        }
        if flags & LAGGED != 0 {
            now.lag = u16::try_from(from.number()?).ok()?;
        }
        let repeats = if flags & REPEATS != 0 { from.byte()? } else { 0 };
        packet.inputs.extend(std::iter::repeat_n(now, usize::from(repeats) + 1));
        was = now;
    }
    (packet.inputs.len() == count && from.0.is_empty()).then_some(packet)
}

/// Um acontecimento, com o número de ordem dele na rodada e o passo em que foi.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct News {
    pub id: u32,
    pub tick: u32,
    pub event: Event,
}

pub fn write_news(out: &mut Writer, now: u32, news: &News) {
    out.byte(news.event.kind as u8);
    out.number(now.saturating_sub(news.tick));
    for n in &news.event.numbers[..news.event.kind.count()] {
        out.signed(*n);
    }
}

fn read_news(from: &mut Reader, now: u32, id: u32) -> Option<News> {
    let kind = Kind::from_code(from.byte()?)?;
    let tick = now.saturating_sub(from.number()?);
    let mut numbers = [0; 4];
    for n in &mut numbers[..kind.count()] {
        *n = from.signed()?;
    }
    Some(News { id, tick, event: Event { kind, numbers } })
}

/// Como está a partida em um passo.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Header {
    pub round: u32,
    pub tick: u32,
    /// Contra qual retrato anterior a diferença foi tirada, ou 0 se veio inteiro.
    pub base: u32,
    /// Quantos passos à frente deste estava a entrada mais nova da pessoa. Negativo quando ela se atrasou.
    pub margin: i32,
}

pub fn write_header(out: &mut Writer, header: &Header) {
    out.byte(SNAPSHOT);
    out.number(header.round);
    out.number(header.tick);
    out.number(if header.base == 0 { 0 } else { header.tick - header.base });
    out.signed(header.margin);
}

pub fn read_header(from: &mut Reader) -> Option<Header> {
    if from.byte()? != SNAPSHOT {
        return None;
    }
    let (round, tick, back) = (from.number()?, from.number()?, from.number()?);
    let base = if back == 0 { 0 } else { tick.checked_sub(back)? };
    Some(Header { round, tick, base, margin: from.signed()? })
}

/// Os acontecimentos vão no fim do retrato, em sequência a partir do primeiro que a pessoa não ouviu.
pub fn read_all_news(from: &mut Reader, now: u32, out: &mut Vec<News>) -> Option<()> {
    if from.0.is_empty() {
        return Some(());
    }
    let mut id = from.number()?;
    while !from.0.is_empty() {
        out.push(read_news(from, now, id)?);
        id += 1;
    }
    Some(())
}
