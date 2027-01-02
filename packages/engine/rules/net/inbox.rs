//! O que o servidor sabe de uma pessoa: as entradas dela, cada uma com o passo para o qual foi feita.

use super::packets::InputPacket;
use crate::{
    HZ,
    input::{IDLE, Input},
    math::ticks,
};

/// Entradas guardadas: um segundo.
const SIZE: usize = 128;
/// Até onde à frente do servidor uma entrada pode estar.
const AHEAD: u32 = 100;
/// Sem notícia por este tanto de passos, a pessoa para de andar: 0,2 s.
const PATIENCE: u32 = 26;
/// O que a pessoa vê pode estar mais atrasado do que a ida e volta este tanto: o tremor da rede, a espera pelo quadro e
/// a folga com que as entradas saem. Mais que isso a rede não explica.
const SLACK: u32 = ticks(0.08);

pub struct Inbox {
    ring: [(u32, Input); SIZE],
    pub newest: u32,
    /// Último retrato e último acontecimento que ela diz ter.
    pub have: u32,
    pub heard: u32,
    last: Input,
    missing: u32,
    /// Último passo que já usou uma entrada daqui.
    done: u32,
    /// Um aperto de botão que chegou depois da hora: vale no próximo passo, em vez de sumir.
    late: Option<Input>,
    /// Ida e volta de um pacote, em passos, se o servidor já mediu.
    round_trip: Option<f64>,
}

impl Inbox {
    /// `heard`: o que aconteceu até aqui não é novidade para quem entra agora.
    pub fn new(heard: u32) -> Self {
        Self {
            ring: [(0, IDLE); SIZE],
            newest: 0,
            have: 0,
            heard,
            last: IDLE,
            missing: 0,
            done: 0,
            late: None,
            round_trip: None,
        }
    }

    /// O servidor mediu a ida e volta de um pacote.
    pub fn measure(&mut self, microseconds: u32) {
        self.round_trip = Some(f64::from(microseconds) * f64::from(HZ) / 1e6);
    }

    /// Até quantos passos do passado valem para esta pessoa, dos `memory` que a regra dá. O atraso vem da página, e quem
    /// o aumentasse atiraria em quem já se escondeu: a medida é do servidor.
    pub fn rewind(&self, memory: u32) -> u32 {
        self.round_trip.map_or(memory, |trip| memory.min(trip.ceil() as u32 + SLACK))
    }

    pub fn receive(&mut self, packet: &InputPacket) {
        self.have = self.have.max(packet.have);
        self.heard = self.heard.max(packet.heard);
        let first = packet.newest + 1 - packet.inputs.len() as u32;
        let mut before: Option<Input> = None;
        for (tick, input) in (first..).zip(packet.inputs.iter().copied()) {
            let was = before.replace(input);
            let slot = &mut self.ring[tick as usize % SIZE];
            if slot.0 >= tick || tick > self.done + AHEAD {
                continue;
            }
            *slot = (tick, input);
            self.newest = self.newest.max(tick);
            let presses = was.is_some_and(|was| (input.action && !was.action) || (input.push && !was.push));
            if tick <= self.done && presses {
                let late = (self.done + 1 - tick).min(255) as u8;
                self.late = Some(Input { late, ..input });
            }
        }
    }

    /// A entrada do passo `tick`. Se não chegou, a pessoa segue fazendo o que fazia.
    pub fn take(&mut self, tick: u32) -> Input {
        self.done = tick;
        let (at, input) = self.ring[tick as usize % SIZE];
        if at == tick {
            self.last = input;
            self.missing = 0;
        } else {
            self.missing += 1;
            if self.missing > PATIENCE {
                self.last = Input { aim: self.last.aim, tilt: self.last.tilt, ..IDLE };
            }
        }
        match self.late.take() {
            Some(late) => {
                let now = Input { late: late.late, ..self.last };
                let is_new = |pressed: bool, held: bool| pressed && !held;
                if is_new(late.action, now.action) || is_new(late.push, now.push) {
                    Input { x: now.x, z: now.z, ..late }
                } else {
                    now
                }
            }
            None => self.last,
        }
    }

    /// Quantos passos à frente do servidor está a entrada mais nova.
    pub fn margin(&self, tick: u32) -> i32 {
        self.newest as i32 - tick as i32
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const GO: Input = Input { x: 100, ..IDLE };
    const HIT: Input = Input { action: true, ..GO };

    fn packet(newest: u32, inputs: &[Input]) -> InputPacket {
        InputPacket { newest, inputs: inputs.to_vec(), ..InputPacket::default() }
    }

    #[test]
    fn cada_entrada_vale_no_passo_para_o_qual_foi_feita() {
        let mut inbox = Inbox::new(0);
        inbox.receive(&packet(3, &[GO, HIT, GO]));
        inbox.receive(&packet(4, &[HIT, GO, IDLE]));
        assert_eq!([1, 2, 3, 4].map(|t| inbox.take(t)), [GO, HIT, GO, IDLE]);
        assert_eq!(inbox.margin(4), 0);
    }

    #[test]
    fn sem_pacotes_repete_o_movimento_por_pouco_tempo_e_depois_para() {
        let mut inbox = Inbox::new(0);
        inbox.receive(&packet(1, &[GO]));
        assert!((1..=1 + PATIENCE).all(|t| inbox.take(t) == GO));
        assert_eq!(inbox.take(2 + PATIENCE), IDLE);
    }

    #[test]
    fn um_aperto_que_chegou_tarde_vale_no_passo_seguinte_e_uma_vez_so() {
        let mut inbox = Inbox::new(0);
        inbox.receive(&packet(1, &[GO]));
        for t in 1..=5 {
            inbox.take(t);
        }
        // O botão foi apertado e solto enquanto nada chegava.
        let all = packet(5, &[GO, GO, HIT, HIT, GO]);
        inbox.receive(&all);
        inbox.receive(&all);
        assert_eq!(inbox.take(6), Input { late: 3, ..HIT });
        assert_eq!(inbox.take(7), GO);
    }

    #[test]
    fn um_botao_ainda_apertado_nao_vira_dois_apertos() {
        let mut inbox = Inbox::new(0);
        inbox.receive(&packet(1, &[GO]));
        for t in 1..=4 {
            inbox.take(t);
        }
        inbox.receive(&packet(6, &[GO, HIT, HIT, HIT, HIT, GO]));
        assert_eq!([5, 6].map(|t| inbox.take(t).action), [true, false]);
    }
}
