//! Uma rede ruim: leva pacotes UDP entre os jogos e o servidor, com atraso e perda em rajadas, nos dois sentidos.
//!
//! `proxy <servidor> <atraso em ms> <perda em %> <pacotes perdidos por rajada> <porta>`

use std::{
    cmp::Reverse,
    collections::{BinaryHeap, HashMap},
    env,
    net::{SocketAddr, UdpSocket},
    sync::{Arc, Condvar, Mutex},
    thread,
    time::{Duration, Instant},
};

/// Um pacote à espera da hora de chegar: quando, em que ordem, por onde, para quem e o que diz.
struct Waiting(Instant, u64, Arc<UdpSocket>, SocketAddr, Vec<u8>);

impl PartialEq for Waiting {
    fn eq(&self, other: &Self) -> bool {
        self.1 == other.1
    }
}
impl Eq for Waiting {}
impl PartialOrd for Waiting {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Waiting {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        (self.0, self.1).cmp(&(other.0, other.1))
    }
}

type Queue = Arc<(Mutex<BinaryHeap<Reverse<Waiting>>>, Condvar)>;

#[derive(Clone)]
struct Net {
    delay: Duration,
    loss: f64,
    burst: f64,
    queue: Queue,
}

/// Um sentido de uma conexão. Perde em rajadas, como uma rede sem fio.
struct Way {
    net: Net,
    chance: u64,
    is_losing: bool,
    count: u64,
}

impl Way {
    fn new(net: &Net, seed: u64) -> Self {
        Self { net: net.clone(), chance: seed * 7919 + 88_172_645_463_325_252, is_losing: false, count: 0 }
    }

    fn roll(&mut self) -> f64 {
        self.chance ^= self.chance << 13;
        self.chance ^= self.chance >> 7;
        self.chance ^= self.chance << 17;
        (self.chance >> 11) as f64 / (1_u64 << 53) as f64
    }

    fn carry(&mut self, by: &Arc<UdpSocket>, to: SocketAddr, data: &[u8]) {
        let recover = 1.0 / self.net.burst;
        let begin = recover * self.net.loss / (1.0 - self.net.loss);
        let roll = self.roll();
        self.is_losing = if self.is_losing { roll >= recover } else { roll < begin };
        if self.is_losing {
            return;
        }
        self.count += 1;
        let (queue, wake) = &*self.net.queue;
        let waiting = Waiting(Instant::now() + self.net.delay, self.count, by.clone(), to, data.to_vec());
        queue.lock().unwrap().push(Reverse(waiting));
        wake.notify_one();
    }
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let server: SocketAddr = args[0].parse().unwrap();
    let net = Net {
        delay: Duration::from_millis(args[1].parse().unwrap()),
        loss: args[2].parse::<f64>().unwrap() / 100.0,
        burst: args[3].parse().unwrap(),
        queue: Queue::default(),
    };
    let front = Arc::new(UdpSocket::bind(("127.0.0.1", args[4].parse().unwrap())).unwrap());
    println!("{}", front.local_addr().unwrap().port());
    let inside = net.clone();
    thread::spawn(move || listen(&inside, &front, server));

    let (queue, wake) = &*net.queue;
    let mut waiting = queue.lock().unwrap();
    loop {
        let now = Instant::now();
        match waiting.peek().map(|Reverse(first)| first.0) {
            None => waiting = wake.wait(waiting).unwrap(),
            Some(at) if at <= now => {
                let Some(Reverse(Waiting(_, _, by, to, data))) = waiting.pop() else { continue };
                let _ = by.send_to(&data, to);
            }
            Some(at) => {
                drop(waiting);
                thread::sleep((at - now).min(Duration::from_micros(500)));
                waiting = queue.lock().unwrap();
            }
        }
    }
}

/// Cada jogo ganha um endereço próprio do outro lado, para o servidor saber quem é quem.
fn listen(net: &Net, front: &Arc<UdpSocket>, server: SocketAddr) {
    let mut games: HashMap<SocketAddr, (Arc<UdpSocket>, Way)> = HashMap::new();
    let mut data = [0; 2048];
    loop {
        let Ok((length, game)) = front.recv_from(&mut data) else { continue };
        let seed = games.len() as u64 + 1;
        let (back, up) = games.entry(game).or_insert_with(|| {
            let back = Arc::new(UdpSocket::bind(("127.0.0.1", 0)).unwrap());
            let (source, front, mut down) = (back.clone(), front.clone(), Way::new(net, seed + 100));
            thread::spawn(move || {
                let mut data = [0; 2048];
                loop {
                    if let Ok((length, _)) = source.recv_from(&mut data) {
                        down.carry(&front, game, &data[..length]);
                    }
                }
            });
            (back, Way::new(net, seed))
        });
        up.carry(back, server, &data[..length]);
    }
}
