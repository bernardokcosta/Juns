//! Números em poucos bytes: sete bits por byte, os pequenos em um só.

#[derive(Default)]
pub struct Writer(pub Vec<u8>);

impl Writer {
    pub fn byte(&mut self, value: u8) {
        self.0.push(value);
    }

    pub fn number(&mut self, mut value: u32) {
        while value >= 0x80 {
            self.0.push(value as u8 | 0x80);
            value >>= 7;
        }
        self.0.push(value as u8);
    }

    /// Com sinal: os pequenos dos dois lados ficam pequenos.
    pub fn signed(&mut self, value: i32) {
        self.number(((value << 1) ^ (value >> 31)) as u32);
    }
}

pub struct Reader<'a>(pub &'a [u8]);

impl Reader<'_> {
    pub fn byte(&mut self) -> Option<u8> {
        let (first, rest) = self.0.split_first()?;
        self.0 = rest;
        Some(*first)
    }

    pub fn number(&mut self) -> Option<u32> {
        let mut value = 0u32;
        for shift in (0..35).step_by(7) {
            let byte = self.byte()?;
            value |= u32::from(byte & 0x7f).checked_shl(shift)?;
            if byte < 0x80 {
                return Some(value);
            }
        }
        None
    }

    pub fn signed(&mut self) -> Option<i32> {
        let n = self.number()?;
        Some((n >> 1) as i32 ^ -((n & 1) as i32))
    }
}

/// Grava só o que mudou de `base` para `now`: um bit por número, e a diferença dos que mudaram.
pub fn write_delta(out: &mut Writer, base: &[i32], now: &[i32]) {
    let changed = |i: usize| now[i] != base.get(i).copied().unwrap_or(0);
    for from in (0..now.len()).step_by(8) {
        let mut mask = 0;
        for bit in 0..8.min(now.len() - from) {
            mask |= u8::from(changed(from + bit)) << bit;
        }
        out.byte(mask);
    }
    for (i, value) in now.iter().enumerate().filter(|(i, _)| changed(*i)) {
        out.signed(value.wrapping_sub(base.get(i).copied().unwrap_or(0)));
    }
}

/// Refaz `count` números a partir dos de `base`.
pub fn read_delta(from: &mut Reader, base: &[i32], count: usize, out: &mut Vec<i32>) -> Option<()> {
    let length = count.div_ceil(8);
    let masks = from.0.get(..length)?;
    from.0 = &from.0[length..];
    out.clear();
    for i in 0..count {
        let was = base.get(i).copied().unwrap_or(0);
        let changed = masks[i / 8] >> (i % 8) & 1 == 1;
        out.push(if changed { was.wrapping_add(from.signed()?) } else { was });
    }
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numeros_vao_e_voltam() {
        let list = [0, 1, -1, 63, -64, 64, 300, -70_000, i32::MAX, i32::MIN];
        let mut out = Writer::default();
        for n in list {
            out.signed(n);
        }
        let mut from = Reader(&out.0);
        for n in list {
            assert_eq!(from.signed(), Some(n));
        }
        assert_eq!(from.byte(), None);
        assert_eq!(Reader(&[0xff; 9]).number(), None);
    }

    #[test]
    fn a_diferenca_guarda_so_o_que_mudou() {
        let base: Vec<i32> = (0..20).collect();
        let mut now = base.clone();
        now[3] = -5;
        now[19] = i32::MIN;
        let mut out = Writer::default();
        write_delta(&mut out, &base, &now);
        assert_eq!(out.0.len(), 3 + 1 + 5);
        let mut back = Vec::new();
        assert!(read_delta(&mut Reader(&out.0), &base, 20, &mut back).is_some());
        assert_eq!(back, now);
        assert!(read_delta(&mut Reader(&out.0[..6]), &base, 20, &mut back).is_none());
    }
}
