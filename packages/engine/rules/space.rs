//! Geometria comum aos minijogos vistos de cima: obstáculos retangulares, colisão e caminhos.

use crate::math::{atan2, cos, hypot, sin};

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Point {
    pub x: f64,
    pub z: f64,
}

pub const fn point(x: f64, z: f64) -> Point {
    Point { x, z }
}

#[derive(Clone, Copy, Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    pub x: f64,
    pub z: f64,
    pub half_x: f64,
    pub half_z: f64,
}

pub fn wrap_angle(a: f64) -> f64 {
    atan2(sin(a), cos(a))
}

/// Ângulo 0 aponta para +Z, como o corpo das pessoas.
pub fn heading_to(dx: f64, dz: f64) -> f64 {
    atan2(dx, dz)
}

pub fn distance(a: Point, b: Point) -> f64 {
    hypot(a.x - b.x, a.z - b.z)
}

/// O caminho reto de `a` até `b` passa por dentro do bloco (com folga)?
pub fn crosses(a: Point, b: Point, block: &Block, margin: f64) -> bool {
    // Quase todo bloco do mapa está longe da linha: descarta antes da conta.
    let w = block.half_x + margin;
    let d = block.half_z + margin;
    if a.x.min(b.x) >= block.x + w || a.x.max(b.x) <= block.x - w {
        return false;
    }
    if a.z.min(b.z) >= block.z + d || a.z.max(b.z) <= block.z - d {
        return false;
    }
    let mut from = 0.0f64;
    let mut to = 1.0f64;
    for (start, delta, half) in [(a.x - block.x, b.x - a.x, w), (a.z - block.z, b.z - a.z, d)] {
        if delta.abs() < 1e-6 {
            if start.abs() >= half {
                return false;
            }
            continue;
        }
        let t1 = (-half - start) / delta;
        let t2 = (half - start) / delta;
        from = from.max(t1.min(t2));
        to = to.min(t1.max(t2));
    }
    from < to
}

/// Tira um círculo de dentro de um bloco pelo lado mais perto.
pub fn push_out(p: &mut Point, b: &Block, r: f64) {
    let dx = p.x - b.x;
    let dz = p.z - b.z;
    let nx = dx.clamp(-b.half_x, b.half_x);
    let nz = dz.clamp(-b.half_z, b.half_z);
    let ox = dx - nx;
    let oz = dz - nz;
    let squared = ox * ox + oz * oz;
    if squared >= r * r {
        return;
    }
    let d = squared.sqrt();
    if d > 1e-6 {
        p.x = b.x + nx + (ox / d) * r;
        p.z = b.z + nz + (oz / d) * r;
        return;
    }
    let side = |v: f64| if v < 0.0 { -1.0 } else { 1.0 };
    if b.half_x - dx.abs() < b.half_z - dz.abs() {
        p.x = b.x + side(dx) * (b.half_x + r);
    } else {
        p.z = b.z + side(dz) * (b.half_z + r);
    }
}

/// Folga entre a quina por onde se passa e o bloco dela.
const CLEARANCE: f64 = 0.12;
/// A esta distância, a quina já ficou para trás. Menor que a folga: senão quem chega devagar pararia antes de ter o
/// caminho seguinte livre, e ficaria indo e voltando.
const REACHED: f64 = 0.11;

/// Lugares do mapa entre os quais se pergunta o caminho muitas vezes: a conta de cada um fica pronta.
pub struct Goal {
    pub at: Point,
    /// Quinas que veem este lugar, e a distância de cada uma até ele.
    ends: Vec<(u32, f64)>,
}

/// Menor caminho entre cada par de quinas (Floyd-Warshall), calculado uma vez por mapa.
pub struct Paths {
    blocks: Vec<Block>,
    margin: f64,
    corners: Vec<Point>,
    between: Vec<f64>,
}

pub struct Way {
    /// Primeiro ponto do caminho mais curto até o destino, e o comprimento dele.
    pub next: Point,
    pub length: f64,
}

impl Paths {
    /// `far` é o comprimento do maior caminho que alguém vai pedir: o que passa disso nem é calculado.
    pub fn new(blocks: impl IntoIterator<Item = Block>, radius: f64, inside: impl Fn(Point) -> bool, far: f64) -> Self {
        let blocks: Vec<Block> = blocks.into_iter().collect();
        let margin = radius - 0.03;
        let mut corners = Vec::new();
        for b in &blocks {
            for (sx, sz) in [(-1.0, -1.0), (-1.0, 1.0), (1.0, -1.0), (1.0, 1.0)] {
                let corner =
                    point(b.x + sx * (b.half_x + margin + CLEARANCE), b.z + sz * (b.half_z + margin + CLEARANCE));
                if inside(corner) {
                    corners.push(corner);
                }
            }
        }
        let n = corners.len();
        let mut paths = Self { blocks, margin, corners, between: vec![f64::INFINITY; n * n] };
        for i in 0..n {
            for j in i..n {
                let (a, b) = (paths.corners[i], paths.corners[j]);
                let d = distance(a, b);
                if d <= far && paths.sees(a, b) {
                    paths.between[i * n + j] = d;
                    paths.between[j * n + i] = d;
                }
            }
        }
        let mut through = vec![0.0; n];
        for k in 0..n {
            through.copy_from_slice(&paths.between[k * n..(k + 1) * n]);
            for row in paths.between.chunks_exact_mut(n) {
                let first = row[k];
                if first == f64::INFINITY {
                    continue;
                }
                for (cell, rest) in row.iter_mut().zip(&through) {
                    let length = first + rest;
                    if length < *cell && length <= far {
                        *cell = length;
                    }
                }
            }
        }
        paths
    }

    pub fn sees(&self, a: Point, b: Point) -> bool {
        !self.blocks.iter().any(|block| crosses(a, b, block, self.margin))
    }

    pub fn goal(&self, at: Point) -> Goal {
        let ends = self
            .corners
            .iter()
            .enumerate()
            .filter(|(_, c)| self.sees(**c, at))
            .map(|(i, c)| (i as u32, distance(*c, at)))
            .collect();
        Goal { at, ends }
    }

    pub fn route(&self, me: Point, goal: Point) -> Way {
        self.route_with(me, goal, None)
    }

    pub fn route_to(&self, me: Point, goal: &Goal) -> Way {
        self.route_with(me, goal.at, Some(goal))
    }

    fn route_with(&self, me: Point, goal: Point, known: Option<&Goal>) -> Way {
        let straight = distance(me, goal);
        if self.sees(me, goal) {
            return Way { next: goal, length: straight };
        }
        let n = self.corners.len();
        // Um desvio quase nunca passa disto: olhar primeiro só as quinas do caminho poupa o mapa inteiro.
        for most in [straight + 8.0, f64::INFINITY] {
            let mut best = Way { next: goal, length: most };
            let near = |c: &Point| {
                let first = distance(me, *c);
                (first < most && first + distance(*c, goal) < most).then_some(first)
            };
            let last: Vec<(usize, f64)> = match known {
                Some(goal) => goal
                    .ends
                    .iter()
                    .filter(|(i, end)| distance(me, self.corners[*i as usize]) + end < most)
                    .map(|(i, end)| (*i as usize, *end))
                    .collect(),
                None => self
                    .corners
                    .iter()
                    .enumerate()
                    .filter(|(_, c)| near(c).is_some() && self.sees(**c, goal))
                    .map(|(i, c)| (i, distance(*c, goal)))
                    .collect(),
            };
            for (i, corner) in self.corners.iter().enumerate() {
                let Some(first) = near(corner) else { continue };
                if first < REACHED || first + distance(*corner, goal) >= best.length {
                    continue;
                }
                let row = &self.between[i * n..(i + 1) * n];
                let mut length = f64::INFINITY;
                for (to, end) in &last {
                    length = length.min(first + row[*to] + end);
                }
                // Olhar se há algo na frente custa mais que a soma: só para quem já ganharia.
                if length < best.length && self.sees(me, *corner) {
                    best = Way { next: *corner, length };
                }
            }
            if best.length < most {
                return best;
            }
        }
        Way { next: goal, length: straight + 3.0 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{golden, ima, linha::constants as yard};

    /// Os caminhos são os mesmos que a engine antiga achava.
    #[test]
    fn acha_os_mesmos_caminhos_que_a_engine_em_typescript() {
        let in_field =
            |p: Point| p.x.abs() < yard::FIELD_HALF_X - yard::RADIUS && p.z < yard::FIELD_START_Z - yard::RADIUS;
        let big = Paths::new(yard::COVERS.iter().map(|c| c.block), yard::RADIUS, in_field, 24.0);
        let small = Paths::new(ima::constants::BLOCKS, ima::constants::PLAYER_RADIUS, |_| true, f64::INFINITY);
        for (paths, routes) in [(&big, golden::YARD_ROUTES), (&small, golden::SHED_ROUTES)] {
            for (ax, az, bx, bz, x, z, length) in routes.iter().copied() {
                let (me, goal) = (point(ax, az), point(bx, bz));
                for way in [paths.route(me, goal), paths.route_to(me, &paths.goal(goal))] {
                    assert!((way.length - length).abs() < 1e-9, "{} e não {length}", way.length);
                    assert!(distance(way.next, point(x, z)) < 1e-9);
                }
            }
        }
    }
}
