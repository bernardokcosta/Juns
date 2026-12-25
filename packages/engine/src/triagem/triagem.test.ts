import { describe, expect, it } from 'vitest';
import { IDLE_INPUT, SIM_HZ, type PlayerInput } from '../types';
import * as C from './constants';
import { triagem } from './index';
import { itemAt, itemZ, type TriagemEvent, type TriagemState } from './sim';

const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
const PRESS: PlayerInput = { ...IDLE_INPUT, action: true };

/** Anda até a próxima peça desta pessoa estar no meio do alçapão. */
function until(s: TriagemState, index: number, inputs: () => Record<string, PlayerInput> = () => ({})): TriagemEvent[] {
  const events: TriagemEvent[] = [];
  while (itemZ(s, s.players[index]!.next) < 0) {
    events.push(...triagem.step(s, inputs()));
    if (s.tick > 9000) throw new Error('a peça não chegou');
  }
  return events;
}

/** Quem está em `aces` acerta tudo; os outros ficam parados. */
function perfect(s: TriagemState, aces: readonly string[]): Record<string, PlayerInput> {
  const inputs: Record<string, PlayerInput> = {};
  for (const p of s.players) {
    if (aces.includes(p.id) && !p.prevAction && itemZ(s, p.next) >= 0 && itemAt(s.rng, p.next).burn) inputs[p.id] = PRESS;
  }
  return inputs;
}

function play(seed: number, n: number): { s: TriagemState; log: string } {
  const s = triagem.create(ids.slice(0, n), seed);
  const bots = ids.slice(0, n).map((id) => ({ id, memory: triagem.createBot(`${seed}:${id}`) }));
  const log: TriagemEvent[] = [];
  while (!s.done) {
    log.push(...triagem.step(s, Object.fromEntries(bots.map((b) => [b.id, triagem.botInput(s, b.id, b.memory)]))));
    if (s.tick > SIM_HZ * 200) throw new Error('não acabou');
  }
  return { s, log: JSON.stringify(log) };
}

describe('triagem', () => {
  it('é determinística, acaba sempre e sobra um vivo', () => {
    for (let n = 2; n <= 6; n++) {
      const a = play(n, n);
      expect(play(n, n).log).toBe(a.log);
      expect(a.s.players.filter((p) => p.alive)).toHaveLength(1);
      expect(triagem.placements(a.s)[0]).toBe(a.s.players[a.s.winner]!.id);
      expect(new Set(triagem.placements(a.s)).size).toBe(n);
    }
  });

  it('ensina primeiro: um quadro, uma ferramenta, e pegadinhas só depois', () => {
    for (let seed = 1; seed < 60; seed++) {
      expect([itemAt(seed, 0).burn, itemAt(seed, 1).burn]).toEqual([true, false]);
      for (let k = 0; k < C.TRICKS_AFTER; k++) expect(itemAt(seed, k).look).toBeLessThan(C.FIRST_TRICK);
      const many = Array.from({ length: 60 }, (_, k) => itemAt(seed, k));
      expect(many.filter((i) => i.burn)).toHaveLength(30);
    }
  });

  it('queimar quadro e deixar ferramenta passar são acertos', () => {
    const s = triagem.create(['a', 'b'], 4);
    until(s, 0);
    expect(triagem.step(s, { a: PRESS }).map((e) => e.type)).toEqual(['burn']);
    expect(s.players[0]).toMatchObject({ hits: 1, errors: 0, next: 1, burnt: 1 });
    while (s.players[0]!.next < 2) triagem.step(s, {});
    expect(s.players[0]).toMatchObject({ hits: 2, errors: 0, burnt: 2 });
    // Quem ficou parado deixou o quadro passar.
    expect(s.players[1]).toMatchObject({ hits: 1, errors: 1, burnt: 0 });
  });

  it('apertar sem nada no alçapão não é erro; queimar ferramenta é, e puxa para o fogo', () => {
    const s = triagem.create(['a', 'b'], 4);
    while (s.phase !== 'run') triagem.step(s, {});
    expect(triagem.step(s, { a: PRESS }).map((e) => e.type)).toEqual(['pull']);
    expect(s.players[0]!.errors).toBe(0);
    while (s.players[0]!.next < 1) triagem.step(s, perfect(s, ['a']));
    until(s, 0);
    const before = s.players[0]!.x;
    expect(triagem.step(s, { a: PRESS })[0]).toMatchObject({ type: 'burn', player: 0, item: 1, ok: false });
    expect(s.players[0]!.errors).toBe(1);
    expect(s.players[0]!.x).toBeGreaterThan(before);
  });

  it('um quadro na beirada do alçapão vale: cedo espera ele chegar, tarde ainda queima', () => {
    const run = () => {
      const s = triagem.create(['a', 'b'], 4);
      while (s.phase !== 'run') triagem.step(s, {});
      return s;
    };
    const early = run();
    while (itemZ(early, 0) < C.GATE.from - 0.12) triagem.step(early, {});
    const seen = triagem.step(early, { a: PRESS }).map((e) => e.type);
    expect(seen).toEqual([]);
    for (let i = 0; i < 8; i++) seen.push(...triagem.step(early, {}).map((e) => e.type));
    expect(seen).toEqual(['burn']);
    expect(early.players[0]).toMatchObject({ hits: 1, errors: 0, next: 1, wait: 0 });

    const tardy = run();
    while (itemZ(tardy, 0) <= C.GATE.to) triagem.step(tardy, {});
    expect(triagem.step(tardy, { a: PRESS }).map((e) => e.type)).toEqual(['burn']);
    expect(tardy.players[0]).toMatchObject({ hits: 1, errors: 0 });
  });

  it('a folga não vale para ferramenta: cedo demais é só um aperto à toa', () => {
    const s = triagem.create(['a', 'b'], 4);
    while (s.players[0]!.next < 1) triagem.step(s, perfect(s, ['a']));
    while (itemZ(s, 1) < C.GATE.from - 0.12) triagem.step(s, {});
    expect(triagem.step(s, { a: PRESS }).map((e) => e.type)).toEqual(['pull']);
    for (let i = 0; i < 12; i++) triagem.step(s, {});
    expect(s.players[0]).toMatchObject({ errors: 0, next: 1 });
  });

  it('no terceiro erro vai para a fornalha, e quem sobra vence', () => {
    const s = triagem.create(ids.slice(0, 3), 7);
    const events: TriagemEvent[] = [];
    while (s.phase !== 'over') events.push(...triagem.step(s, perfect(s, ['b'])));
    // a e c erraram juntos: os dois morrem no mesmo passo.
    expect(events.filter((e) => e.type === 'doom').map((e) => 'player' in e && e.player).sort()).toEqual([0, 2]);
    expect(s.winner).toBe(1);
    expect(s.players[0]!.errors).toBe(C.MAX_ERRORS);
  });

  it('se todos cairiam juntos, um é poupado', () => {
    const s = triagem.create(ids.slice(0, 4), 2);
    while (!s.done) triagem.step(s, {});
    expect(s.players.filter((p) => p.alive)).toHaveLength(1);
  });

  it('quem nunca erra não prende a rodada para sempre', () => {
    const s = triagem.create(['a', 'b'], 3);
    while (!s.done) triagem.step(s, perfect(s, ['a', 'b']));
    expect(s.tick).toBeLessThanOrEqual((C.READY_SECONDS + C.RUN_SECONDS + C.OUTRO_SECONDS + 1) * SIM_HZ);
  });
});

describe('rede', () => {
  it('ida e volta preserva a partida e cabe em um pacote', () => {
    const s = triagem.create(ids, 9);
    const bots = ids.map((id) => ({ id, memory: triagem.createBot(id) }));
    let largest = 0;
    while (!s.done) {
      triagem.step(s, Object.fromEntries(bots.map((b) => [b.id, triagem.botInput(s, b.id, b.memory)])));
      const text = JSON.stringify(triagem.pack(s));
      largest = Math.max(largest, text.length);
      const back = triagem.unpack(JSON.parse(text), ids);
      if (JSON.stringify(triagem.pack(back)) !== text) throw new Error(`mudou no passo ${s.tick}`);
      if (back.players.some((p, i) => p.x !== s.players[i]!.x)) throw new Error('lugar errado');
    }
    expect(largest).toBeLessThan(420);
  });

  it('prever não mata, não pontua e nunca deixa um estado inválido', () => {
    const s = triagem.create(ids, 3);
    const bots = ids.map((id) => ({ id, memory: triagem.createBot(id) }));
    for (let i = 0; i < SIM_HZ * 60; i++) {
      const inputs = Object.fromEntries(bots.map((b) => [b.id, triagem.botInput(s, b.id, b.memory)]));
      for (const e of triagem.predict(s, inputs)) expect(['phase', 'burn', 'pull', 'miss']).toContain(e.type);
    }
    expect(s.players.every((p) => p.alive && p.errors === 0 && p.hits === 0)).toBe(true);
    expect(() => triagem.unpack(triagem.pack(s), ids)).not.toThrow();
  });

  it('recusa pacotes e eventos quebrados', () => {
    const good = JSON.parse(JSON.stringify(triagem.pack(triagem.create(ids, 1)))) as unknown[];
    const swap = (at: number, value: unknown) => good.map((v, i) => (i === at ? value : v));
    expect(() => triagem.unpack(good, ids)).not.toThrow();
    expect(() => triagem.unpack(good, ['a', 'b'])).toThrow();
    expect(() => triagem.unpack(swap(6, 1e9), ids)).toThrow();
    expect(() => triagem.unpack(swap(3, 7), ids)).toThrow();
    expect(() => triagem.readEvent({ type: 'burn', player: 9, item: 0, ok: true }, 6)).toThrow();
    expect(() => triagem.readEvent({ type: 'miss', player: 1, item: 'x' }, 6)).toThrow();
    expect(triagem.readEvent({ type: 'nada', player: 1 }, 6)).toBeNull();
  });
});
