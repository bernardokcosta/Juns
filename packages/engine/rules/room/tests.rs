use serde_json::{Value, json};

use super::*;
use crate::{
    input::{IDLE, Input},
    net::packets::{InputPacket, write_inputs},
};

/// Tudo que a sala disse, por ordem.
#[derive(Default)]
struct Ear {
    told: Vec<(u8, Value)>,
    said: Vec<Value>,
    frames: Vec<(u8, usize)>,
}

impl Outside for Ear {
    fn send(&mut self, seat: u8, reliable: bool, bytes: &[u8]) {
        if reliable {
            self.told.push((seat, serde_json::from_slice(bytes).unwrap()));
        } else {
            self.frames.push((seat, bytes.len()));
        }
    }

    fn say(&mut self, message: &Value) {
        self.said.push(message.clone());
    }
}

struct Table {
    room: Room,
    ear: Ear,
}

impl Table {
    fn new(setup: Value) -> Self {
        Self { room: Room::new(serde_json::from_value(setup).unwrap()), ear: Ear::default() }
    }

    fn say(&mut self, seat: u8, message: Value) {
        self.room.message(seat, true, message.to_string().as_bytes(), &mut self.ear);
    }

    fn join(&mut self, seat: u8, account: &str) {
        self.room.enter(seat, account, &mut self.ear);
        self.say(seat, json!({ "type": "hello", "version": PROTOCOL, "name": account }));
    }

    fn leave(&mut self, seat: u8) {
        self.room.leave(seat, &mut self.ear);
    }

    fn ticks(&mut self, count: u32) {
        for _ in 0..count {
            self.room.tick(&mut self.ear);
        }
    }

    fn ready(&mut self) {
        let round = self.room.round;
        for seat in 0..MAX_PLAYERS as u8 {
            self.say(seat, json!({ "type": "ready", "round": round }));
        }
    }

    /// Joga até a rodada acabar.
    fn finish(&mut self) {
        self.ready();
        for _ in 0..crate::HZ * 900 {
            if self.room.phase != Phase::Play {
                return;
            }
            self.room.tick(&mut self.ear);
        }
        panic!("a rodada não acabou");
    }

    /// A última mensagem deste tipo para este lugar.
    fn last(&self, seat: u8, kind: &str) -> &Value {
        let is_it = |(to, m): &&(u8, Value)| *to == seat && m["type"] == kind;
        &self.ear.told.iter().rev().find(is_it).unwrap_or_else(|| panic!("nenhum {kind} para {seat}")).1
    }

    fn members(&self, seat: u8) -> Vec<(String, u64, bool)> {
        let list = self.last(seat, "room")["room"]["members"].as_array().unwrap();
        list.iter()
            .map(|m| (m["name"].as_str().unwrap().into(), m["seat"].as_u64().unwrap(), m["online"].as_bool().unwrap()))
            .collect()
    }

    fn leader(&self, seat: u8) -> String {
        let room = &self.last(seat, "room")["room"];
        let host = &room["hostId"];
        let leader = room["members"].as_array().unwrap().iter().find(|m| m["id"] == *host).unwrap();
        leader["name"].as_str().unwrap().into()
    }

    fn results(&self) -> Vec<&Value> {
        self.ear.said.iter().filter(|m| m["type"] == "result").collect()
    }
}

/// Uma rodada curta: só a Triagem, uma vez.
fn short() -> Value {
    json!({ "pool": ["triagem"], "rounds": { "eletroima": 1, "linha": 1, "triagem": 1 } })
}

fn table() -> Table {
    Table::new(json!({ "seed": "s", "accounts": true }))
}

#[test]
fn quem_chega_ganha_um_lugar_e_o_primeiro_manda() {
    let mut t = table();
    t.join(3, "ana");
    t.join(9, "bia");
    assert_eq!(t.members(9), [("ana".into(), 0, true), ("bia".into(), 1, true)]);
    assert_eq!(t.leader(9), "ana");
    t.say(9, json!({ "type": "count", "count": 6 }));
    assert_eq!(t.last(3, "room")["room"]["count"], 4);
    t.say(3, json!({ "type": "count", "count": 6 }));
    assert_eq!(t.last(9, "room")["room"]["count"], 6);
}

#[test]
fn quem_criou_a_sala_manda_mesmo_chegando_depois() {
    let mut t = Table::new(json!({ "host": "bia" }));
    t.join(0, "ana");
    t.join(1, "bia");
    assert_eq!(t.leader(0), "bia");
}

#[test]
fn a_setima_pessoa_e_a_versao_velha_recebem_um_nao() {
    let mut t = table();
    for seat in 0..7 {
        t.join(seat, &format!("p{seat}"));
    }
    assert_eq!(t.last(6, "reject")["reason"], "full");
    assert_eq!(t.members(0).len(), 6);
    t.room.enter(7, "velha", &mut t.ear);
    t.say(7, json!({ "type": "hello", "version": PROTOCOL - 1 }));
    assert_eq!(t.last(7, "reject")["reason"], "version");
}

#[test]
fn com_conta_o_nome_vem_do_servidor() {
    let mut t = table();
    t.join(0, "u1");
    let names = json!({ "type": "names", "names": { "u1": "Ana\u{202e} Clara de Souza" } });
    t.room.hear(names.to_string().as_bytes(), &mut t.ear);
    assert_eq!(t.members(0)[0].0, "Ana Clara de S");
    t.say(0, json!({ "type": "hello", "version": PROTOCOL, "name": "Outra" }));
    assert_eq!(t.members(0)[0].0, "Ana Clara de S");
}

#[test]
fn os_lugares_vazios_viram_bots_e_a_rodada_paga_quem_tem_conta() {
    let mut t = table();
    t.join(0, "ana");
    t.join(1, "bia");
    t.say(0, json!({ "type": "plan", "plan": short() }));
    t.say(0, json!({ "type": "start" }));
    let round = t.last(1, "round").clone();
    let bots: Vec<bool> = round["seats"].as_array().unwrap().iter().map(|s| s["bot"].as_bool().unwrap()).collect();
    assert_eq!(bots, [false, false, true, true]);
    assert!(round["hold"].as_f64().unwrap() > 4.0);

    t.finish();
    assert_eq!(t.room.phase, Phase::Final);
    let results = t.results();
    assert_eq!(results.len(), 1);
    assert_eq!((&results[0]["key"], &results[0]["count"]), (&json!("1-1"), &json!(4)));
    let places = results[0]["places"].as_array().unwrap();
    let users: Vec<&str> = places.iter().map(|p| p["userId"].as_str().unwrap()).collect();
    assert!(users.len() == 2 && users.contains(&"ana") && users.contains(&"bia"));
    assert!(places.iter().all(|p| p["xp"].as_u64().unwrap() >= 10));
    assert_eq!(t.last(0, "result")["match"]["over"], true);
    // Depois da última rodada os retratos param.
    t.ticks(crate::HZ);
    t.ear.frames.clear();
    t.ticks(10);
    assert!(t.ear.frames.is_empty());
}

#[test]
fn a_rodada_espera_a_cena_de_todos_mas_nao_para_sempre() {
    let mut t = table();
    t.join(0, "ana");
    t.join(1, "bia");
    t.say(0, json!({ "type": "start" }));
    let hold = t.room.current.as_ref().unwrap().world.hold;
    t.say(0, json!({ "type": "ready", "round": 1 }));
    t.ticks(hold + 100);
    assert_eq!(t.room.current.as_ref().unwrap().world.hold, CURTAIN);
    t.say(1, json!({ "type": "ready", "round": 1 }));
    t.ticks(CURTAIN);
    assert_eq!(t.room.current.as_ref().unwrap().world.hold, 0);

    let mut t = table();
    t.join(0, "ana");
    t.say(0, json!({ "type": "start" }));
    t.ticks(hold + SLOWEST);
    assert_eq!(t.room.current.as_ref().unwrap().world.hold, 0);
}

#[test]
fn quem_cai_no_meio_deixa_um_bot_e_volta_para_o_proprio_lugar() {
    let mut t = table();
    t.join(0, "ana");
    t.join(1, "bia");
    t.say(0, json!({ "type": "start" }));
    t.ready();
    t.ticks(1200);
    let is_bot = |t: &Table| t.room.current.as_ref().unwrap().players[1].bot.is_some();
    assert!(!is_bot(&t));
    t.leave(1);
    t.ticks(SEAT_KEPT * 2);
    assert!(is_bot(&t));
    assert_eq!(t.members(0)[1], ("bia".into(), 1, false));

    // Volta por outro lugar da rede, com a mesma conta.
    let you = t.last(1, "welcome")["you"].clone();
    t.join(5, "bia");
    assert_eq!(t.last(5, "welcome")["you"], you);
    assert_eq!(t.last(5, "round")["round"], 1);
    t.ticks(1);
    assert!(!is_bot(&t));
}

#[test]
fn quem_chega_no_meio_so_assiste_ate_a_proxima_partida() {
    let mut t = table();
    t.join(0, "ana");
    t.say(0, json!({ "type": "plan", "plan": short() }));
    t.say(0, json!({ "type": "start" }));
    t.ticks(10);
    t.join(1, "bia");
    let seats = t.last(1, "round")["seats"].as_array().unwrap();
    let you = t.last(1, "welcome")["you"].clone();
    assert!(seats.iter().all(|s| s["id"] != you));
    t.ear.frames.clear();
    t.ticks(1);
    assert!(t.ear.frames.iter().any(|(seat, _)| *seat == 1));
    t.finish();
    t.say(0, json!({ "type": "start" }));
    assert!(t.last(1, "round")["seats"].as_array().unwrap().iter().any(|s| s["id"] == you));
}

#[test]
fn sem_quem_manda_a_vez_passa_e_na_espera_o_lugar_some() {
    let mut t = table();
    t.join(0, "ana");
    t.join(1, "bia");
    t.leave(0);
    t.ticks(LEADER_AWAY - 1);
    assert_eq!(t.leader(1), "ana");
    t.ticks(1);
    assert_eq!(t.leader(1), "bia");
    t.ticks(SEAT_KEPT);
    assert_eq!(t.members(1), [("bia".into(), 1, true)]);

    // Quem sai pela porta não espera.
    t.join(0, "ana");
    t.say(1, json!({ "type": "bye" }));
    assert_eq!((t.members(0), t.leader(0)), (vec![("ana".into(), 0, true)], "ana".into()));
}

#[test]
fn o_servidor_do_veyvox_sabe_quem_esta_na_sala() {
    let mut t = table();
    t.join(0, "ana");
    t.join(1, "bia");
    let last = t.ear.said.last().unwrap();
    assert_eq!(*last, json!({ "type": "people", "people": ["ana", "bia"], "host": "ana", "phase": "lobby" }));
    t.leave(0);
    t.leave(1);
    assert_eq!(t.ear.said.last().unwrap()["people"], json!([]));
}

#[test]
fn quem_nao_manda_nao_comeca_e_lixo_nao_derruba() {
    let mut t = table();
    t.join(0, "ana");
    t.join(1, "bia");
    for message in ["start", "next", "lobby"] {
        t.say(1, json!({ "type": message }));
    }
    t.say(0, json!({ "type": "plan", "plan": { "pool": ["xadrez"], "rounds": {} } }));
    t.say(0, json!({ "type": "ready", "round": -1 }));
    t.say(0, json!([1, 2, { "a": null }]));
    t.room.message(0, true, b"\xff{", &mut t.ear);
    t.room.message(40, true, b"{}", &mut t.ear);
    for n in 0..200u8 {
        t.room.message(0, false, &[1, n, n, 1, 5, 5, n, n, n], &mut t.ear);
    }
    t.say(0, json!({ "type": "look", "look": vec![1; 200] }));
    assert_eq!(t.room.phase, Phase::Lobby);
}

#[test]
fn as_entradas_de_cada_um_mexem_a_propria_pessoa() {
    let mut t = table();
    t.join(0, "ana");
    let plan = json!({ "pool": ["eletroima"], "rounds": { "eletroima": 1, "linha": 1, "triagem": 1 } });
    t.say(0, json!({ "type": "plan", "plan": plan }));
    t.say(0, json!({ "type": "start" }));
    t.ready();
    // Passa do cartaz e da contagem.
    t.ticks(ticks(12.0));
    let game = t.room.current.as_ref().unwrap();
    let (tick, from) = (game.world.tick, game.world.game.at(0));
    let mut packet = Writer::default();
    let inputs = vec![Input { x: 100, ..IDLE }; 60];
    write_inputs(&mut packet, &InputPacket { round: 1, newest: tick + 60, inputs, ..InputPacket::default() });
    t.room.message(0, false, &packet.0, &mut t.ear);
    t.ticks(60);
    let to = t.room.current.as_ref().unwrap().world.game.at(0);
    assert!(crate::space::distance(from, to) > 0.5, "{from:?} {to:?}");
}

#[test]
fn um_retrato_cabe_em_um_pacote_com_seis_pessoas() {
    let mut t = table();
    for seat in 0..6 {
        t.join(seat, &format!("p{seat}"));
    }
    t.say(0, json!({ "type": "start" }));
    t.ready();
    // Ninguém confirma nada: todo retrato vai inteiro.
    for _ in 0..3 {
        t.ear.frames.clear();
        t.finish();
        let largest = t.ear.frames.iter().map(|(_, size)| *size).max().unwrap();
        assert!(largest <= crate::net::packets::MAX_PACKET, "{largest}");
        t.say(0, json!({ "type": "next" }));
        if t.room.phase == Phase::Final {
            break;
        }
    }
}
