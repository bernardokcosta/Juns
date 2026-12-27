import { describe, expect, it } from 'vitest';
import { packInput, unpackInput } from '../wire';
import { eletroima } from './index';

const ids = ['a', 'b', 'c', 'd', 'e', 'f'];

describe('pacote do eletroímã', () => {
  it('ida e volta preserva a partida e cabe em um pacote de rede', () => {
    const state = eletroima.create(ids, 9);
    const bots = ids.map((id) => ({ id, memory: eletroima.createBot(id) }));
    let largest = 0;
    let worst = 0;
    while (!state.done) {
      eletroima.step(state, Object.fromEntries(bots.map((b) => [b.id, eletroima.botInput(state, b.id, b.memory)])));
      if (state.tick % 7) continue;
      const text = JSON.stringify(eletroima.pack(state));
      largest = Math.max(largest, text.length);
      const copy = eletroima.unpack(JSON.parse(text), ids);
      copy.players.forEach((p, i) => {
        worst = Math.max(worst, Math.hypot(p.x - state.players[i]!.x, p.z - state.players[i]!.z));
      });
      // Empacotar a cópia dá o mesmo pacote: nenhum campo se perdeu.
      if (JSON.stringify(eletroima.pack(copy)) !== text) throw new Error(`mudou no passo ${state.tick}`);
    }
    expect(worst).toBeLessThan(0.001);
    expect(largest).toBeLessThan(900);
  });

  it('recusa pacotes quebrados', () => {
    const good = JSON.parse(JSON.stringify(eletroima.pack(eletroima.create(ids, 1)))) as unknown[];
    expect(() => eletroima.unpack(good, ids)).not.toThrow();
    expect(() => eletroima.unpack(good, ['a', 'b'])).toThrow();
    expect(() => eletroima.unpack(null, ids)).toThrow();
    const swap = (at: number, value: unknown) => good.map((v, i) => (i === at ? value : v));
    expect(() => eletroima.unpack(swap(3, 99), ids)).toThrow();
    expect(() => eletroima.unpack(swap(4, null), ids)).toThrow();
    // Perseguição sem ninguém com o peso quebraria a engine.
    expect(() => eletroima.unpack(swap(3, 2), ids)).toThrow();
  });
});

describe('entrada', () => {
  it('ida e volta', () => {
    const input = { moveX: -0.71, moveZ: 0.5, aim: -3.1416, tilt: -0.1234, action: true, push: false };
    expect(unpackInput(JSON.parse(JSON.stringify(packInput(input))))).toEqual(input);
    expect(unpackInput(packInput({ ...input, aim: null, action: false }))).toMatchObject({ aim: null, action: false });
    for (const push of [true, false]) for (const action of [true, false]) expect(unpackInput(packInput({ ...input, push, action }))).toMatchObject({ push, action });
  });
  it('recusa valores fora do limite', () => {
    expect(() => unpackInput([500, 0, null, 0, 0])).toThrow();
    expect(() => unpackInput([0, 0, null, 4, 0])).toThrow();
    expect(() => unpackInput([0, Number.NaN, null, 0, 0])).toThrow();
    expect(() => unpackInput([0, 0, null, 0, 99999])).toThrow();
    expect(() => unpackInput([0, 0, null])).toThrow();
    expect(() => unpackInput('x')).toThrow();
  });
});
