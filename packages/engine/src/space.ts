/** Geometria comum aos minijogos vistos de cima: obstáculos retangulares, colisão e caminhos. */

export interface Point {
  x: number;
  z: number;
}

export interface Block {
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Ângulo 0 aponta para +Z, como o corpo das pessoas. */
export function headingTo(dx: number, dz: number): number {
  return Math.atan2(dx, dz);
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** O caminho reto de `a` até `b` passa por dentro do bloco (com folga)? */
export function crosses(a: Point, b: Point, block: Block, margin: number): boolean {
  let from = 0;
  let to = 1;
  for (const [start, delta, half] of [
    [a.x - block.x, b.x - a.x, block.halfX + margin],
    [a.z - block.z, b.z - a.z, block.halfZ + margin],
  ] as const) {
    if (Math.abs(delta) < 1e-6) {
      if (Math.abs(start) >= half) return false;
      continue;
    }
    const t1 = (-half - start) / delta;
    const t2 = (half - start) / delta;
    from = Math.max(from, Math.min(t1, t2));
    to = Math.min(to, Math.max(t1, t2));
  }
  return from < to;
}

/** Tira um círculo de dentro de um bloco pelo lado mais perto. */
export function pushOut(p: Point, b: Block, r: number): void {
  const dx = p.x - b.x;
  const dz = p.z - b.z;
  const nx = Math.max(-b.halfX, Math.min(b.halfX, dx));
  const nz = Math.max(-b.halfZ, Math.min(b.halfZ, dz));
  const ox = dx - nx;
  const oz = dz - nz;
  const d = Math.hypot(ox, oz);
  if (d >= r) return;
  if (d > 1e-6) {
    p.x = b.x + nx + (ox / d) * r;
    p.z = b.z + nz + (oz / d) * r;
    return;
  }
  const outX = b.halfX - Math.abs(dx);
  const outZ = b.halfZ - Math.abs(dz);
  if (outX < outZ) p.x = b.x + (dx < 0 ? -1 : 1) * (b.halfX + r);
  else p.z = b.z + (dz < 0 ? -1 : 1) * (b.halfZ + r);
}

/** Afasta pessoas que estão uma dentro da outra. */
export function separate(people: readonly (Point & { alive: boolean })[], radius: number): void {
  for (let i = 0; i < people.length; i++) {
    const a = people[i]!;
    if (!a.alive) continue;
    for (let j = i + 1; j < people.length; j++) {
      const b = people[j]!;
      if (!b.alive) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      const overlap = radius * 2 - d;
      if (overlap <= 0) continue;
      const nx = d > 1e-6 ? dx / d : 1;
      const nz = d > 1e-6 ? dz / d : 0;
      a.x -= (nx * overlap) / 2;
      a.z -= (nz * overlap) / 2;
      b.x += (nx * overlap) / 2;
      b.z += (nz * overlap) / 2;
    }
  }
}

export interface Paths {
  sees(a: Point, b: Point): boolean;
  /** Primeiro ponto do caminho mais curto até o destino, e o comprimento dele. */
  route(me: Point, goal: Point): { next: Point; length: number };
}

/** Menor caminho entre cada par de quinas (Floyd-Warshall), calculado uma vez por mapa. */
export function createPaths(blocks: readonly Block[], radius: number, inside: (p: Point) => boolean = () => true): Paths {
  const margin = radius - 0.03;
  const corners = blocks
    .flatMap((b) =>
      [-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => ({ x: b.x + sx * (b.halfX + margin + 0.12), z: b.z + sz * (b.halfZ + margin + 0.12) })),
      ),
    )
    .filter(inside);
  const sees = (a: Point, b: Point) => !blocks.some((block) => crosses(a, b, block, margin));
  const between = corners.map((a) => corners.map((b) => (sees(a, b) ? distance(a, b) : Infinity)));
  for (let k = 0; k < between.length; k++) {
    for (let i = 0; i < between.length; i++) {
      for (let j = 0; j < between.length; j++) {
        between[i]![j] = Math.min(between[i]![j]!, between[i]![k]! + between[k]![j]!);
      }
    }
  }
  const route = (me: Point, goal: Point) => {
    const straight = distance(me, goal);
    if (sees(me, goal)) return { next: goal, length: straight };
    let best = { next: goal, length: Infinity };
    const last = corners.map((c) => (sees(c, goal) ? distance(c, goal) : Infinity));
    corners.forEach((c, i) => {
      const first = distance(me, c);
      if (first < 0.15 || !sees(me, c)) return;
      last.forEach((end, j) => {
        const length = first + between[i]![j]! + end;
        if (length < best.length) best = { next: c, length };
      });
    });
    return best.length < Infinity ? best : { next: goal, length: straight + 3 };
  };
  return { sees, route };
}
