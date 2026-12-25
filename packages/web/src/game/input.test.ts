import { expect, it } from 'vitest';
import { edgePush, dragGain, pushStick, STICK_REACH } from './input';

it('a mira só gira sozinha com o cursor perto da borda, e mais forte quanto mais perto', () => {
  expect(edgePush(0.5)).toBe(0);
  expect(edgePush(0)).toBe(-1);
  expect(edgePush(1)).toBe(1);
  // Fora da tela não passa do máximo.
  expect(edgePush(-3)).toBe(-1);
  expect(edgePush(4)).toBe(1);
  expect(edgePush(0.01)).toBeLessThan(edgePush(0.03));
  expect(edgePush(0.99)).toBeCloseTo(-edgePush(0.01));
});

it('o direcional ignora o tremor do dedo e corre a toda antes da borda', () => {
  const base = { x: 100, y: 100 };
  expect(pushStick(base, { x: 105, y: 100 })).toMatchObject({ x: 0, z: 0 });
  expect(pushStick(base, { x: 100, y: 60 })).toMatchObject({ x: 0, z: -1 });
  const half = pushStick(base, { x: 120, y: 100 });
  expect(half.x).toBeGreaterThan(0.3);
  expect(half.x).toBeLessThan(0.7);
});

it('o direcional vai atrás do dedo, e voltar um pouco já inverte a corrida', () => {
  const far = pushStick({ x: 100, y: 100 }, { x: 400, y: 100 });
  expect(far.base.x).toBeCloseTo(400 - STICK_REACH);
  expect(pushStick(far.base, { x: 400 - STICK_REACH * 2, y: 100 }).x).toBe(-1);
});

it('arrastar depressa gira mais a mira do que arrastar devagar', () => {
  expect(dragGain(0)).toBe(dragGain(0.2));
  expect(dragGain(1)).toBeGreaterThan(dragGain(0.3));
  expect(dragGain(50)).toBe(dragGain(5));
});
