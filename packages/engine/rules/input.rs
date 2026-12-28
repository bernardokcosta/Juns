//! O que uma pessoa (gente ou bot) faz em um passo, já nas medidas em que viaja pela rede: quem aperta e o servidor
//! calculam com os mesmos números.

/// Mira em 65536 avos de radiano: a 100 m isso é um milímetro e meio.
pub const AIM_GRID: f64 = 65_536.0;
/// Direção em centésimos.
pub const MOVE_GRID: f64 = 100.0;
/// Quanto do passado a pessoa via, em oitavos de passo.
pub const LAG_GRID: f64 = 8.0;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Input {
    /// Direção de movimento no plano do chão, módulo até 1.
    pub x: i8,
    pub z: i8,
    /// Direção da mira, ou nada para usar a direção do corpo.
    pub aim: Option<i32>,
    /// Inclinação da mira, negativa para baixo. Só vale para quem mira em primeira pessoa.
    pub tilt: i32,
    /// O botão principal. Vale a borda de subida, como no outro.
    pub action: bool,
    /// Empurrar quem está perto. Só a Linha de Tiro usa.
    pub push: bool,
    /// Há quanto tempo era o que a pessoa via dos outros, em oitavos de passo.
    pub lag: u16,
    /// Passos de atraso com que este aperto chegou ao servidor. Nunca viaja.
    pub late: u8,
}

pub const IDLE: Input = Input { x: 0, z: 0, aim: None, tilt: 0, action: false, push: false, lag: 0, late: 0 };

fn grid(value: f64, grid: f64, most: f64) -> f64 {
    if value.is_finite() { (value * grid).round().clamp(-most, most) } else { 0.0 }
}

impl Input {
    pub fn moving(x: f64, z: f64) -> Self {
        Self { x: grid(x, MOVE_GRID, 100.0) as i8, z: grid(z, MOVE_GRID, 100.0) as i8, ..IDLE }
    }

    /// `aim` que não é número quer dizer sem mira.
    pub fn aimed(self, aim: f64, tilt: f64) -> Self {
        let most = 4.0 * AIM_GRID;
        let aim = aim.is_finite().then(|| grid(aim, AIM_GRID, most) as i32);
        Self { aim, tilt: grid(tilt, AIM_GRID, most) as i32, ..self }
    }

    /// A direção, com módulo até 1, e o módulo que ela tinha.
    pub fn direction(&self) -> (f64, f64, f64) {
        let x = f64::from(self.x) / MOVE_GRID;
        let z = f64::from(self.z) / MOVE_GRID;
        let length = crate::math::hypot(x, z);
        if length > 1.0 { (x / length, z / length, length) } else { (x, z, length) }
    }

    pub fn aim_angle(&self) -> Option<f64> {
        self.aim.map(|a| f64::from(a) / AIM_GRID)
    }

    pub fn tilt_angle(&self) -> f64 {
        f64::from(self.tilt) / AIM_GRID
    }
}
