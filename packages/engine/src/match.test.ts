import { expect, it } from 'vitest';
import { createMatch, isMatchOver, settleRound, standings } from './match';

it('soma pontos por colocação e desempata por vitórias', () => {
  const m = createMatch(['a', 'b', 'c'], 2);
  settleRound(m, ['a', 'b', 'c']);
  expect(standings(m).map((p) => p.points)).toEqual([3, 1, 0]);
  settleRound(m, ['c', 'b', 'a']);
  expect(isMatchOver(m)).toBe(true);
  // a e c empatam em pontos e vitórias: vale a última rodada.
  expect(standings(m).map((p) => p.id)).toEqual(['c', 'a', 'b']);
  settleRound(m, ['b', 'a', 'c']);
  expect(m.finished).toBe(2);
});
