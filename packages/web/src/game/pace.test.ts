import { expect, it } from 'vitest';
import { FramePace } from './pace';

/** Desenhos por segundo em uma tela de `hz`, depois de medir a taxa dela. */
function rate(hz: number, behind = false, aiming = false, late = (_: number) => 0): number {
  const pace = new FramePace();
  let drawn = 0;
  for (let i = 1; i <= hz * 3; i++) {
    const draw = pace.due((i * 1000) / hz + late(i), behind, aiming);
    if (i > hz * 2 && draw) drawn++;
  }
  return drawn;
}

it('desenha todos os quadros nos monitores comuns e um a cada tantos nos muito rápidos', () => {
  for (const hz of [30, 60, 75, 120, 144, 165]) expect([hz, rate(hz)]).toEqual([hz, hz]);
  expect(rate(240)).toBe(120);
  expect(rate(300)).toBe(150);
  expect(rate(360)).toBe(180);
});

it('com a mira na mão não pula nenhum', () => {
  expect(rate(300, false, true)).toBe(300);
});

it('no fundo do menu gasta pouco', () => {
  expect(rate(60, true)).toBe(60);
  expect(rate(144, true)).toBe(72);
  expect(rate(300, true)).toBe(75);
});

it('placa no limite não passa por monitor lento', () => {
  const pace = new FramePace();
  let now = 0;
  for (let i = 0; i < 300; i++) pace.due((now += 1000 / 144), false, false);
  for (let i = 0; i < 600; i++) pace.due((now += 1000 / 40), false, false);
  expect(1 / pace.period).toBeCloseTo(144, 0);
  // Mudou mesmo de monitor: em algum tempo percebe.
  for (let i = 0; i < 60 * 22; i++) pace.due((now += 1000 / 60), false, false);
  expect(1 / pace.period).toBeCloseTo(60, 0);
});

it('não se perde com o tremor do relógio da tela', () => {
  expect(rate(300, false, false, (i) => Math.sin(i * 7) * 0.4)).toBeGreaterThan(145);
  expect(rate(60, false, false, (i) => Math.sin(i * 7) * 2)).toBe(60);
  expect(rate(165, false, false, (i) => Math.sin(i * 7) * 0.3)).toBeGreaterThan(160);
});

it('os trancos da montagem da cena não fazem a tela parecer mais rápida', () => {
  const pace = new FramePace();
  let now = 0;
  // Depois de cada espera longa vêm vários quadros colados.
  for (let i = 0; i < 300; i++) {
    pace.forget();
    pace.due((now += i % 6 ? 7 : 80), false, false);
  }
  for (let i = 0; i < 120; i++) pace.due((now += 1000 / 60), false, false);
  expect(1 / pace.period).toBeCloseTo(60, 0);
});
