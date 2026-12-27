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
  // Quase todo bloco do mapa está longe da linha: descarta antes da conta.
  const w = block.halfX + margin;
  const d = block.halfZ + margin;
  if (Math.min(a.x, b.x) >= block.x + w || Math.max(a.x, b.x) <= block.x - w) return false;
  if (Math.min(a.z, b.z) >= block.z + d || Math.max(a.z, b.z) <= block.z - d) return false;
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

/**
 * Menor caminho entre cada par de quinas (Floyd-Warshall), calculado uma vez por mapa. Num mapa grande, `far` é o
 * comprimento do maior caminho que alguém vai pedir: o que passa disso nem é calculado, e o jogo abre sem travar.
 */
export function createPaths(blocks: readonly Block[], radius: number, inside: (p: Point) => boolean = () => true, far = Infinity): Paths {
  const margin = radius - 0.03;
  const corners = blocks
    .flatMap((b) =>
      [-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => ({ x: b.x + sx * (b.halfX + margin + 0.12), z: b.z + sz * (b.halfZ + margin + 0.12) })),
      ),
    )
    .filter(inside);
  const clear = (a: Point, b: Point, among: readonly Block[]) => !among.some((block) => crosses(a, b, block, margin));
  const sees = (a: Point, b: Point) => clear(a, b, blocks);
  const n = corners.length;
  const between = corners.map(() => new Float64Array(n).fill(Infinity));
  corners.forEach((a, i) => {
    for (let j = i; j < n; j++) {
      const d = distance(a, corners[j]!);
      if (d <= far && sees(a, corners[j]!)) between[i]![j] = between[j]![i] = d;
    }
  });
  between.forEach((through, k) => {
    for (const row of between) {
      const first = row[k]!;
      if (first === Infinity) continue;
      for (let j = 0; j < n; j++) {
        const length = first + through[j]!;
        if (length < row[j]! && length <= far) row[j] = length;
      }
    }
  });
  const route = (me: Point, goal: Point) => {
    const straight = distance(me, goal);
    if (sees(me, goal)) return { next: goal, length: straight };
    // Um desvio quase nunca passa disto: olhar primeiro só as quinas do caminho poupa o mapa inteiro.
    for (const most of [straight + 8, Infinity]) {
      let best = { next: goal, length: most };
      const near: { i: number; first: number; end: number }[] = [];
      corners.forEach((c, i) => {
        const first = distance(me, c);
        if (first >= most) return;
        const end = distance(c, goal);
        if (first + end < most) near.push({ i, first, end });
      });
      // Nada fora desta caixa fica entre dois pontos do desvio.
      const around = blocks.filter((b) => {
        const wide = most / 2 + b.halfX + b.halfZ + margin;
        return Math.abs(b.x - (me.x + goal.x) / 2) < wide && Math.abs(b.z - (me.z + goal.z) / 2) < wide;
      });
      const last = near.filter((c) => clear(corners[c.i]!, goal, around));
      for (const { i, first, end } of near) {
        if (first < 0.15 || first + end >= best.length || !clear(me, corners[i]!, around)) continue;
        for (const to of last) {
          const length = first + between[i]![to.i]! + to.end;
          if (length < best.length) best = { next: corners[i]!, length };
        }
      }
      if (best.length < most) return best;
    }
    return { next: goal, length: straight + 3 };
  };
  return { sees, route };
}
