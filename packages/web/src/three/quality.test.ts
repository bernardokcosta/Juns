import { expect, it } from 'vitest';
import { LADDER, Pacer, rungOf } from './quality';

/** Roda uns 40 s com uma máquina que leva `cost(degrau)` segundos por quadro. */
function play(start: number, cost: (rung: number) => number): Pacer {
  const p = new Pacer(start);
  for (let t = 0; t < 40; ) {
    const dt = cost(p.rung);
    p.frame(dt);
    t += dt;
  }
  return p;
}

it('não mexe em quem roda liso', () => {
  expect(play(0, () => 1 / 60).rung).toBe(0);
});

it('desce só até ficar liso', () => {
  const p = play(0, (rung) => Math.max(1 / 60, 0.04 - rung * 0.009));
  expect(p.rung).toBe(3);
});

it('não piora a imagem à toa quando a tela é de 30 Hz', () => {
  expect(play(0, () => 1 / 30).rung).toBe(0);
  expect(play(rungOf('medium'), () => 1 / 30).rung).toBe(rungOf('medium'));
});

it('para no último degrau', () => {
  expect(play(0, (rung) => 0.12 * 0.8 ** rung).rung).toBe(LADDER.length - 1);
});
