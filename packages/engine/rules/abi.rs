//! As portas do módulo. As primeiras são as que o `veyvox-play` chama; as que começam com `page_` são da página, que
//! também usa as primeiras quando uma sala fica no navegador de alguém.
//!
//! O WebAssembly roda em uma linha só, e quem chama espera a resposta: por isso basta uma memória de entrada e uma de
//! saída, trocadas a cada chamada.
#![expect(unsafe_code, reason = "as chamadas do WebAssembly passam endereços")]

use std::cell::RefCell;

use serde_json::Value;

use crate::{
    input::Input,
    page::{self, Session},
    room::{Outside, Room},
    triagem,
    world::{IDS, Id},
};

thread_local! {
    static INBOX: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static ROOM: RefCell<Option<Room>> = const { RefCell::new(None) };
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
    static TEXT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static SHOWN: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
}

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "veyvox")]
unsafe extern "C" {
    fn send(seat: u32, reliable: u32, address: *const u8, length: usize);
    fn say(address: *const u8, length: usize);
    fn log(address: *const u8, length: usize);
}

/// Fora do WebAssembly não há ninguém do outro lado.
#[cfg(not(target_arch = "wasm32"))]
mod nobody {
    pub unsafe fn send(_: u32, _: u32, _: *const u8, _: usize) {}
    pub unsafe fn say(_: *const u8, _: usize) {}
    pub unsafe fn log(_: *const u8, _: usize) {}
}
#[cfg(not(target_arch = "wasm32"))]
use nobody::{log, say, send};

struct Veyvox;

impl Outside for Veyvox {
    fn send(&mut self, seat: u8, reliable: bool, bytes: &[u8]) {
        // SAFETY: o endereço e o tamanho são de `bytes`, que vive até o fim da chamada.
        unsafe { send(u32::from(seat), u32::from(reliable), bytes.as_ptr(), bytes.len()) }
    }

    fn say(&mut self, message: &Value) {
        let text = message.to_string();
        // SAFETY: o mesmo, para `text`.
        unsafe { say(text.as_ptr(), text.len()) }
    }
}

/// Conta por que o módulo parou antes de ele parar.
fn watch_panics() {
    std::panic::set_hook(Box::new(|info| {
        let text = info.to_string();
        // SAFETY: o endereço e o tamanho são de `text`; cortar no meio de uma letra só estraga a letra.
        unsafe { log(text.as_ptr(), text.len().min(1024)) }
    }));
}

/// O que acabou de ser escrito onde `allocate` mandou.
fn inbox<T>(length: usize, read: impl FnOnce(&[u8]) -> T) -> T {
    INBOX.with_borrow(|bytes| read(&bytes[..length.min(bytes.len())]))
}

fn room(act: impl FnOnce(&mut Room)) {
    ROOM.with_borrow_mut(|room| {
        if let Some(room) = room {
            act(room);
        }
    });
}

fn session<T: Default>(act: impl FnOnce(&mut Session) -> T) -> T {
    SESSION.with_borrow_mut(|session| session.as_mut().map(act).unwrap_or_default())
}

fn answer(bytes: &[u8]) -> usize {
    TEXT.with_borrow_mut(|text| {
        text.clear();
        text.extend_from_slice(bytes);
        text.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn allocate(length: usize) -> *mut u8 {
    INBOX.with_borrow_mut(|bytes| {
        bytes.clear();
        bytes.resize(length, 0);
        bytes.as_mut_ptr()
    })
}

// A sala

#[unsafe(no_mangle)]
pub extern "C" fn start(_: *const u8, length: usize) {
    watch_panics();
    let setup = inbox(length, |bytes| serde_json::from_slice(bytes).unwrap_or_default());
    // A conta mais demorada fica para agora, em que há tempo.
    IDS.into_iter().for_each(crate::prepare);
    ROOM.set(Some(Room::new(setup)));
}

#[unsafe(no_mangle)]
pub extern "C" fn enter(seat: u32, _: *const u8, length: usize) {
    let account = inbox(length, |bytes| String::from_utf8_lossy(bytes).into_owned());
    room(|room| room.enter(seat as u8, &account, &mut Veyvox));
}

#[unsafe(no_mangle)]
pub extern "C" fn leave(seat: u32) {
    room(|room| room.leave(seat as u8, &mut Veyvox));
}

#[unsafe(no_mangle)]
pub extern "C" fn message(seat: u32, reliable: u32, _: *const u8, length: usize) {
    inbox(length, |bytes| room(|room| room.message(seat as u8, reliable != 0, bytes, &mut Veyvox)));
}

/// Quanto um pacote leva até a pessoa e de volta. O servidor mede e avisa algumas vezes por segundo.
#[unsafe(no_mangle)]
pub extern "C" fn latency(seat: u32, microseconds: u32) {
    room(|room| room.latency(seat as u8, microseconds));
}

#[unsafe(no_mangle)]
pub extern "C" fn tick() {
    room(|room| room.tick(&mut Veyvox));
}

#[unsafe(no_mangle)]
pub extern "C" fn hear(_: *const u8, length: usize) {
    inbox(length, |bytes| room(|room| room.hear(bytes, &mut Veyvox)));
}

// A página

#[unsafe(no_mangle)]
pub extern "C" fn page_text() -> *const u8 {
    TEXT.with_borrow(|text| text.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn page_shown() -> *const f64 {
    SHOWN.with_borrow(|shown| shown.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn page_about() -> usize {
    answer(page::about().to_string().as_bytes())
}

/// Uma partida nesta página. Devolve 0 se o pedido não servir.
#[unsafe(no_mangle)]
pub extern "C" fn page_local(length: usize) -> u32 {
    watch_panics();
    let Ok(setup) = inbox(length, |bytes| serde_json::from_slice(bytes)) else { return 0 };
    SESSION.set(Some(Session::local(setup)));
    1
}

/// Uma rodada que o servidor calcula. `you` é -1 para quem só assiste, e `lead` não é um número sem medida da rede.
#[unsafe(no_mangle)]
pub extern "C" fn page_net(round: u32, game: u32, players: u32, you: i32, hold: f64, lead: f64) {
    watch_panics();
    let id: Id = IDS[game as usize % IDS.len()];
    let lead = Some(lead).filter(|seconds| seconds.is_finite());
    SESSION.set(Some(Session::net(round, id, players as usize, usize::try_from(you).ok(), hold, lead)));
}

/// Os nomes dos números de `page_draw`: os da partida e os de cada pessoa.
#[unsafe(no_mangle)]
pub extern "C" fn page_names() -> usize {
    answer(session(|s| s.names()).to_string().as_bytes())
}

#[unsafe(no_mangle)]
pub extern "C" fn page_due(now: f64) -> u32 {
    session(|s| u32::from(s.is_due(now)))
}

/// `buttons`: 1 é o botão principal, 2 é empurrar. Devolve o tamanho do pacote para o servidor.
#[unsafe(no_mangle)]
pub extern "C" fn page_step(now: f64, x: f64, z: f64, aim: f64, tilt: f64, buttons: u32) {
    let input = Input { action: buttons & 1 != 0, push: buttons & 2 != 0, ..Input::moving(x, z).aimed(aim, tilt) };
    session(|s| s.step(input, now));
}

#[unsafe(no_mangle)]
pub extern "C" fn page_tell() -> usize {
    session(|s| answer(s.tell()))
}

#[unsafe(no_mangle)]
pub extern "C" fn page_receive(length: usize, now: f64) -> u32 {
    inbox(length, |bytes| session(|s| u32::from(s.receive(bytes, now))))
}

#[unsafe(no_mangle)]
pub extern "C" fn page_draw(now: f64) -> usize {
    SHOWN.with_borrow_mut(|shown| {
        session(|s| s.draw(now, shown));
        shown.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn page_party() -> usize {
    answer(session(|s| s.party()).to_string().as_bytes())
}

#[unsafe(no_mangle)]
pub extern "C" fn page_next_round() {
    session(Session::next_round);
}

#[unsafe(no_mangle)]
pub extern "C" fn page_hold(seconds: f64) {
    session(|s| s.hold(seconds));
}

/// O que se mediu desde a última vez. Só passa a medir depois de perguntado.
#[unsafe(no_mangle)]
pub extern "C" fn page_stats() -> usize {
    answer(session(Session::stats).to_string().as_bytes())
}

/// Onde bate um tiro: três números em `page_shown`.
#[unsafe(no_mangle)]
pub extern "C" fn page_trace(yaw: f64, pitch: f64) {
    let hit = session(|s| s.trace(yaw, pitch));
    SHOWN.with_borrow_mut(|shown| {
        shown.clear();
        shown.extend(hit);
    });
}

#[unsafe(no_mangle)]
pub extern "C" fn page_height(player: u32) -> f64 {
    session(|s| page::height(s, player as usize))
}

/// O que é a peça `k`: a aparência, mais 256 se for para queimar.
#[unsafe(no_mangle)]
pub extern "C" fn page_item(seed: u32, k: u32) -> u32 {
    let item = triagem::item_at(seed, k as usize);
    item.look as u32 + if item.burn { 256 } else { 0 }
}

#[unsafe(no_mangle)]
pub extern "C" fn page_item_z(travel: f64, k: i32) -> f64 {
    triagem::item_z(travel, k)
}

#[unsafe(no_mangle)]
pub extern "C" fn page_surge(t: f64) -> f64 {
    triagem::surge_at(t)
}

/// Metros por segundo da esteira.
#[unsafe(no_mangle)]
pub extern "C" fn page_belt_speed(t: f64) -> f64 {
    triagem::belt_speed(t)
}

#[unsafe(no_mangle)]
pub extern "C" fn page_lane(index: i32, count: i32) -> f64 {
    triagem::lane_x(index, count)
}

/// O trecho de `(ax, az)` a `(bx, bz)` atravessa o bloco com folga `margin`?
#[unsafe(no_mangle)]
pub extern "C" fn page_crosses(
    ax: f64,
    az: f64,
    bx: f64,
    bz: f64,
    x: f64,
    z: f64,
    half_x: f64,
    half_z: f64,
    margin: f64,
) -> u32 {
    u32::from(page::crosses([ax, az], [bx, bz], [x, z, half_x, half_z], margin))
}
