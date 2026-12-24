import { expect, it } from 'vitest';
import { createMatch, drawRounds, isMatchOver, settleRound, standings, xpForPlace } from './match';
import type { MinigameId } from './types';

it('soma XP por colocação e desempata por vitórias', () => {
  const m = createMatch(['a', 'b', 'c'], ['eletroima', 'linha']);
  settleRound(m, ['a', 'b', 'c']);
  expect(standings(m).map((p) => p.xp)).toEqual([100, 40, 10]);
  settleRound(m, ['c', 'b', 'a']);
  expect(isMatchOver(m)).toBe(true);
  // a e c empatam em XP e vitórias: vale a última rodada.
  expect(standings(m).map((p) => p.id)).toEqual(['c', 'a', 'b']);
  settleRound(m, ['b', 'a', 'c']);
  expect(m.finished).toBe(2);
});

it('dá menos XP a cada colocação, com qualquer número de pessoas', () => {
  for (let n = 2; n <= 6; n++) {
    const xp = Array.from({ length: n }, (_, i) => xpForPlace(i + 1, n));
    expect(xp[0]).toBe(100);
    expect(xp.at(-1)).toBe(10);
    xp.slice(1).forEach((v, i) => expect(v).toBeLessThan(xp[i]!));
  }
});

it('sorteia sem repetir antes de todos saírem', () => {
  // Nomes de mentira, para testar com mais minijogos do que existem hoje.
  const pool = ['a', 'b', 'c', 'd'] as unknown as MinigameId[];
  for (let seed = 0; seed < 200; seed++) {
    const rounds = drawRounds(pool, 10, seed);
    expect(rounds).toHaveLength(10);
    expect(new Set(rounds.slice(0, 4)).size).toBe(4);
    expect(new Set(rounds.slice(4, 8)).size).toBe(4);
    rounds.slice(1).forEach((id, i) => expect(id).not.toBe(rounds[i]));
  }
  expect(drawRounds(['linha'], 3, 1)).toEqual(['linha', 'linha', 'linha']);
  expect(drawRounds(pool, 5, 'x')).toEqual(drawRounds(pool, 5, 'x'));
});
