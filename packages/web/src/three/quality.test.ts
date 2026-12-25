import { expect, it } from 'vitest';
import { LADDER, Pacer, pixelRatio, rungOf } from './quality';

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

it('dá mais pixels à tela pequena, sem passar dos que ela tem', () => {
  expect(pixelRatio(1.25, 1920, 1080, 2)).toBe(1.25);
  expect(pixelRatio(1.25, 390, 844, 3)).toBeGreaterThan(1.9);
  expect(pixelRatio(1.25, 390, 844, 1)).toBe(1);
  // Continua custando no máximo o mesmo que a tela com que os tetos foram escolhidos.
  const ratio = pixelRatio(1.25, 390, 844, 3);
  expect(390 * 844 * ratio ** 2).toBeLessThanOrEqual(1280 * 720 * 1.25 ** 2 + 1);
});
