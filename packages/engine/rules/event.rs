//! O que acontece em um passo. Todos os minijogos usam a mesma forma: um tipo e até quatro números.

/// Lugar de um tiro, em milímetros.
pub const SHOT_GRID: f64 = 1000.0;

macro_rules! kinds {
    ($($kind:ident $name:literal [$($field:literal),*]),* $(,)?) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
        #[repr(u8)]
        pub enum Kind { $($kind),* }

        pub const KINDS: &[Kind] = &[$(Kind::$kind),*];

        impl Kind {
            /// O nome que a página usa, e o dos números que vêm com ele.
            pub fn describe(self) -> (&'static str, &'static [&'static str]) {
                match self { $(Self::$kind => ($name, &[$($field),*])),* }
            }
        }
    };
}

kinds! {
    Phase "phase" ["phase"],
    Win "win" ["player"],
    // Eletroímã
    Chosen "chosen" ["player"],
    Lunge "lunge" ["player"],
    Pass "pass" ["player", "target"],
    Shove "shove" ["player", "target"],
    Caught "caught" ["player"],
    // Linha de Tiro
    Dive "dive" ["player"],
    // O tiro parou em (x, y, z).
    Shot "shot" ["player", "x", "y", "z"],
    // O primeiro tiro fere, o segundo mata.
    Wound "wound" ["player"],
    Hit "hit" ["player"],
    // O gesto de empurrar, tenha pegado alguém ou não.
    Push "push" ["player"],
    // O tempo acabou e a coleira explodiu.
    Boom "boom" ["player"],
    Arrive "arrive" ["player"],
    Cleared "cleared" ["player"],
    // Triagem: o alçapão abriu com uma peça em cima, ou à toa; um quadro passou inteiro.
    Burn "burn" ["player", "item", "ok"],
    Pull "pull" ["player"],
    Miss "miss" ["player", "item"],
    Doom "doom" ["player"],
}

impl Kind {
    pub fn from_code(code: u8) -> Option<Self> {
        KINDS.get(usize::from(code)).copied()
    }

    pub fn count(self) -> usize {
        self.describe().1.len()
    }

    /// O gesto da própria pessoa, que ela vê na hora, sem esperar o servidor.
    pub fn is_own_now(self) -> bool {
        matches!(self, Self::Lunge | Self::Dive | Self::Shot | Self::Push | Self::Burn | Self::Pull)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Event {
    pub kind: Kind,
    pub numbers: [i32; 4],
}

impl Event {
    pub fn new(kind: Kind, numbers: &[i32]) -> Self {
        let mut all = [0; 4];
        all[..numbers.len()].copy_from_slice(numbers);
        Self { kind, numbers: all }
    }

    pub fn of(kind: Kind, player: usize) -> Self {
        Self::new(kind, &[player as i32])
    }

    pub fn player(&self) -> usize {
        self.numbers[0] as usize
    }
}
