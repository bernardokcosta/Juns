import { expect, it } from 'vitest';
import { edgePush } from './input';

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
