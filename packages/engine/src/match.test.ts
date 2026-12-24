import { expect, it } from 'vitest';
import { closedGame, createMatch, drawOrder, gameStandings, isMatchOver, settleRound, spotOf, standings, xpForPlace } from './match';

it('só paga XP quando o minijogo termina, pela soma das rodadas', () => {
  const m = createMatch(['a', 'b', 'c'], [{ id: 'eletroima', rounds: 3 }, { id: 'linha', rounds: 1 }]);
  settleRound(m, ['a', 'b', 'c']);
  settleRound(m, ['c', 'b', 'a']);
  expect(m.players.map((p) => p.points)).toEqual([3, 2, 3]);
  expect(m.players.every((p) => p.xp === 0)).toBe(true);
  expect(closedGame(m)).toBe(false);
  // a e c empatam em pontos: vale a última rodada.
  expect(gameStandings(m).map((p) => p.id)).toEqual(['c', 'a', 'b']);
  settleRound(m, ['a', 'b', 'c']);
  expect(closedGame(m)).toBe(true);
  expect(m.players.map((p) => p.xp)).toEqual([100, 40, 10]);
  expect(spotOf(m, m.finished)).toEqual({ game: 1, round: 0, id: 'linha', rounds: 1 });

  // Os pontos recomeçam a cada minijogo; o XP continua.
  settleRound(m, ['c', 'b', 'a']);
  expect(m.players.map((p) => p.points)).toEqual([0, 1, 3]);
  expect(isMatchOver(m)).toBe(true);
  // a e c empatam em XP e vitórias: vale o último minijogo.
  expect(standings(m).map((p) => [p.id, p.xp])).toEqual([['c', 110], ['a', 110], ['b', 80]]);
  settleRound(m, ['b', 'a', 'c']);
  expect(m.finished).toBe(4);
});

it('dá menos XP a cada colocação, com qualquer número de pessoas', () => {
  for (let n = 2; n <= 6; n++) {
    const xp = Array.from({ length: n }, (_, i) => xpForPlace(i + 1, n));
    expect(xp[0]).toBe(100);
    expect(xp.at(-1)).toBe(10);
    xp.slice(1).forEach((v, i) => expect(v).toBeLessThan(xp[i]!));
  }
});

it('sorteia a ordem sem repetir nem esquecer nenhum', () => {
  const pool = ['a', 'b', 'c', 'd'];
  const first = new Set<string>();
  for (let seed = 0; seed < 200; seed++) {
    const order = drawOrder(pool, seed);
    expect([...order].sort()).toEqual(pool);
    first.add(order[0]!);
  }
  expect(first.size).toBe(4);
  expect(drawOrder(pool, 'x')).toEqual(drawOrder(pool, 'x'));
});
