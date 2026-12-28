//! Sorteio determinístico (mulberry32). O estado é um número guardado junto do que ele sorteia: a mesma semente dá a
//! mesma partida em qualquer computador.

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Rng(pub u32);

pub fn hash_seed(text: &str) -> u32 {
    let mut hash: u32 = 0x811c_9dc5;
    for unit in text.encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    if hash == 0 { 0x9e37_79b9 } else { hash }
}

impl Rng {
    pub fn new(seed: &str) -> Self {
        Self(hash_seed(seed))
    }

    /// Próximo número em [0, 1).
    pub fn roll(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b_79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4_294_967_296.0
    }

    pub fn range(&mut self, min: f64, max: f64) -> f64 {
        min + self.roll() * (max - min)
    }

    /// Um dos `count` primeiros números, contando do zero.
    pub fn below(&mut self, count: usize) -> usize {
        (self.roll() * count as f64) as usize
    }

    pub fn shuffle<T>(&mut self, list: &mut [T]) {
        for i in (1..list.len()).rev() {
            list.swap(i, self.below(i + 1));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Valores tirados da engine antiga, em TypeScript: as sementes continuam dando as mesmas partidas.
    #[test]
    fn sorteia_o_mesmo_que_a_engine_em_typescript() {
        let mut rng = Rng::new("peças:7:1");
        assert_eq!(rng.0, GOLDEN_HASH);
        for want in GOLDEN {
            assert_eq!(rng.roll(), want);
        }
    }

    #[test]
    fn embaralhar_nao_repete_nem_esquece() {
        let mut first = std::collections::HashSet::new();
        for seed in 0..200 {
            let mut list = [0, 1, 2, 3];
            Rng::new(&seed.to_string()).shuffle(&mut list);
            first.insert(list[0]);
            list.sort_unstable();
            assert_eq!(list, [0, 1, 2, 3]);
        }
        assert_eq!(first.len(), 4);
    }

    include!("../tests/golden_rng.rs");
}
