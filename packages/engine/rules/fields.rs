//! Cada estado diz uma vez só quais são os seus campos, e daí saem o arredondamento, os números que viajam pela rede e
//! os que a página lê.

use crate::math::seconds;

/// Lugar, em 8192 avos de metro: um décimo de milímetro.
pub const PLACE: f64 = 8192.0;
/// Velocidade, em 1024 avos de metro por segundo.
pub const SPEED: f64 = 1024.0;
/// Ângulo do corpo e proporções de 0 a 1.
pub const FINE: f64 = 4096.0;

/// Quem percorre os campos de um estado, sempre na mesma ordem.
pub trait Fields {
    /// Número com casas, guardado em múltiplos de `1 / grid`.
    fn real(&mut self, name: &'static str, value: &mut f64, grid: f64);
    fn int(&mut self, name: &'static str, value: &mut i32, low: i32, high: i32);
    fn flag(&mut self, name: &'static str, value: &mut bool);
    /// Passos que já se passaram desde algo: cresce um por passo.
    fn since(&mut self, name: &'static str, ticks: &mut u32);
    /// Passos que faltam para algo: cai um por passo até zero.
    fn left(&mut self, name: &'static str, ticks: &mut u32);
    /// Quantos passos algo dura, no máximo `longest` segundos.
    fn span(&mut self, name: &'static str, ticks: &mut u32, longest: u32);
    /// Número que sai dos outros campos: a página o lê, e a rede não o leva.
    fn derived(&mut self, _name: &'static str, _value: f64) {}
    /// Este percurso escreve no estado em vez de só ler?
    fn writes(&self) -> bool {
        false
    }
}

/// Prende os números com casas à grade em que viajam. Assim quem recebe tem exatamente o estado de quem mandou, e
/// prever com as mesmas entradas dá o mesmo resultado, sem nada para corrigir.
pub struct Snap;

impl Fields for Snap {
    fn real(&mut self, _: &'static str, value: &mut f64, grid: f64) {
        *value = (*value * grid).round() / grid;
    }
    fn int(&mut self, _: &'static str, _: &mut i32, _: i32, _: i32) {}
    fn flag(&mut self, _: &'static str, _: &mut bool) {}
    fn since(&mut self, _: &'static str, _: &mut u32) {}
    fn left(&mut self, _: &'static str, _: &mut u32) {}
    fn span(&mut self, _: &'static str, _: &mut u32, _: u32) {}
}

/// Vira o estado em números inteiros. Os relógios viram o passo em que começaram ou em que acabam: enquanto correm, o
/// número não muda, e a diferença entre dois retratos não gasta nada com eles.
pub struct Pack<'a> {
    pub tick: u32,
    pub out: &'a mut Vec<i32>,
}

impl Fields for Pack<'_> {
    fn real(&mut self, _: &'static str, value: &mut f64, grid: f64) {
        self.out.push((*value * grid).round() as i32);
    }
    fn int(&mut self, _: &'static str, value: &mut i32, _: i32, _: i32) {
        self.out.push(*value);
    }
    fn flag(&mut self, _: &'static str, value: &mut bool) {
        self.out.push(i32::from(*value));
    }
    fn since(&mut self, _: &'static str, ticks: &mut u32) {
        self.out.push(self.tick.wrapping_sub(*ticks) as i32);
    }
    fn left(&mut self, _: &'static str, ticks: &mut u32) {
        self.out.push(if *ticks == 0 { 0 } else { self.tick.wrapping_add(*ticks) as i32 });
    }
    fn span(&mut self, _: &'static str, ticks: &mut u32, _: u32) {
        self.out.push(*ticks as i32);
    }
}

/// O caminho de volta. `bad` diz que algo veio fora do limite.
pub struct Unpack<'a> {
    pub tick: u32,
    pub from: std::slice::Iter<'a, i32>,
    pub bad: bool,
}

/// Nenhum relógio do jogo chega a dez minutos.
const LONGEST: u32 = 600 * crate::HZ;

impl<'a> Unpack<'a> {
    pub fn new(tick: u32, from: &'a [i32]) -> Self {
        Self { tick, from: from.iter(), bad: false }
    }

    fn next(&mut self) -> i32 {
        self.from.next().copied().unwrap_or_else(|| {
            self.bad = true;
            0
        })
    }

    fn clock(&mut self, ticks: u32) -> u32 {
        self.bad |= ticks > LONGEST;
        ticks.min(LONGEST)
    }

    pub fn is_whole(&self) -> bool {
        !self.bad && self.from.as_slice().is_empty()
    }
}

impl Fields for Unpack<'_> {
    fn real(&mut self, _: &'static str, value: &mut f64, grid: f64) {
        *value = f64::from(self.next()) / grid;
    }
    fn int(&mut self, _: &'static str, value: &mut i32, low: i32, high: i32) {
        let n = self.next();
        self.bad |= n < low || n > high;
        *value = n.clamp(low, high);
    }
    fn flag(&mut self, _: &'static str, value: &mut bool) {
        *value = self.next() != 0;
    }
    fn since(&mut self, _: &'static str, ticks: &mut u32) {
        let n = self.next() as u32;
        *ticks = self.clock(self.tick.wrapping_sub(n));
    }
    fn left(&mut self, _: &'static str, ticks: &mut u32) {
        let n = self.next() as u32;
        *ticks = if n == 0 { 0 } else { self.clock(n.wrapping_sub(self.tick)) };
    }
    fn span(&mut self, _: &'static str, ticks: &mut u32, longest: u32) {
        let n = self.next() as u32;
        self.bad |= n > longest * crate::HZ;
        *ticks = n.min(longest * crate::HZ);
    }
    fn writes(&self) -> bool {
        true
    }
}

/// O que a página lê: um número por campo, os relógios em segundos.
pub struct Show<'a> {
    pub out: &'a mut Vec<f64>,
}

impl Fields for Show<'_> {
    fn derived(&mut self, _: &'static str, value: f64) {
        self.out.push(value);
    }
    fn real(&mut self, _: &'static str, value: &mut f64, _: f64) {
        self.out.push(*value);
    }
    fn int(&mut self, _: &'static str, value: &mut i32, _: i32, _: i32) {
        self.out.push(f64::from(*value));
    }
    fn flag(&mut self, _: &'static str, value: &mut bool) {
        self.out.push(f64::from(u8::from(*value)));
    }
    fn since(&mut self, _: &'static str, ticks: &mut u32) {
        self.out.push(seconds(*ticks));
    }
    fn left(&mut self, _: &'static str, ticks: &mut u32) {
        self.out.push(seconds(*ticks));
    }
    fn span(&mut self, _: &'static str, ticks: &mut u32, _: u32) {
        self.out.push(seconds(*ticks));
    }
}

/// Os nomes dos campos, na ordem de `Show`. Os que são verdadeiro ou falso levam `?` no fim.
#[derive(Default)]
pub struct Names(pub Vec<String>);

impl Fields for Names {
    fn derived(&mut self, name: &'static str, _: f64) {
        self.0.push(name.into());
    }
    fn real(&mut self, name: &'static str, _: &mut f64, _: f64) {
        self.0.push(name.into());
    }
    fn int(&mut self, name: &'static str, _: &mut i32, _: i32, _: i32) {
        self.0.push(name.into());
    }
    fn flag(&mut self, name: &'static str, _: &mut bool) {
        self.0.push(format!("{name}?"));
    }
    fn since(&mut self, name: &'static str, _: &mut u32) {
        self.0.push(name.into());
    }
    fn left(&mut self, name: &'static str, _: &mut u32) {
        self.0.push(name.into());
    }
    fn span(&mut self, name: &'static str, _: &mut u32, _: u32) {
        self.0.push(name.into());
    }
}
