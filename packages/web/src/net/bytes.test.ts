import { expect, it } from 'vitest';
import { decode, encode, join } from './bytes';

it('todo número volta exatamente igual', () => {
  const list = [0, 1, 127, 128, -1, -8, -9, 1023, -4096, 2 ** 31, -(2 ** 31), 2 ** 50, Number.MAX_SAFE_INTEGER, 0.001, -0.001, 12.345, -262.144, 99999.999, 0.12345, -3.14159, Math.PI, 1e-9, 1e300];
  let seed = 5;
  for (let i = 0; i < 5000; i++) {
    seed = (seed * 48271) % 2147483647;
    const n = seed - 2 ** 30;
    list.push(n, Math.round(n / 3000) / 1000, Math.round(n / 900) / 100_000, n / 7e5);
  }
  expect(decode(encode(list))).toEqual([list]);
});

it('listas, textos e objetos voltam iguais, e pacotes juntos dizem as duas coisas', () => {
  const event = { type: 'shot', player: 3, ok: true, no: false, x: -1.25, none: null };
  const long = Array.from({ length: 40 }, (_, i) => [i, [i / 1000]]);
  expect(decode(join([encode(event, 'ação'), encode(long, [])]))).toEqual([event, 'ação', long, []]);
});

it('lixo vira erro, e não memória nem laço sem fim', () => {
  for (const bad of ['[1]', null, Uint8Array.of(0x84, 255, 255, 255, 127), Uint8Array.of(0x86, 1), Uint8Array.of(0x83, 9, 65), Uint8Array.of(0xbf, 255, 255, 255, 255, 255, 255, 255, 255), new Uint8Array(600).fill(0x89)]) {
    expect(() => decode(bad)).toThrow();
  }
  let seed = 9;
  for (let i = 0; i < 3000; i++) {
    const noise = Uint8Array.from({ length: i % 90 }, () => (seed = (seed * 48271) % 2147483647) % 256);
    try {
      decode(noise);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
    }
  }
});
