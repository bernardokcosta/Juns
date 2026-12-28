//! Trigonometria sempre da `libm` compilada junto: a da biblioteca padrão muda de um sistema para outro, e aqui o
//! servidor e o navegador precisam chegar ao mesmo número.

pub const PI: f64 = std::f64::consts::PI;
pub const TAU: f64 = std::f64::consts::TAU;

pub fn sin(a: f64) -> f64 {
    libm::sin(a)
}

pub fn cos(a: f64) -> f64 {
    libm::cos(a)
}

pub fn atan2(y: f64, x: f64) -> f64 {
    libm::atan2(y, x)
}

/// A raiz é exata pela norma: pode ser a da máquina.
pub fn hypot(x: f64, z: f64) -> f64 {
    (x * x + z * z).sqrt()
}

/// A chance por passo que, somada em um segundo, dá o mesmo que `p` dava com 60 passos por segundo.
pub fn per_tick(p: f64) -> f64 {
    1.0 - libm::pow(1.0 - p, 60.0 / f64::from(crate::HZ))
}

/// Segundos em passos.
pub const fn ticks(seconds: f64) -> u32 {
    (seconds * crate::HZ as f64 + 0.5) as u32
}

pub fn seconds(ticks: u32) -> f64 {
    f64::from(ticks) * crate::DT
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_chance_por_passo_soma_a_mesma_em_um_segundo() {
        let was = 1.0 - (1.0f64 - 0.12).powi(60);
        let is = 1.0 - (1.0 - per_tick(0.12)).powi(128);
        assert!((was - is).abs() < 1e-12);
    }
}
