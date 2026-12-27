import { describe, expect, it } from 'vitest';
import { IDLE_INPUT, SIM_HZ, type PlayerInput } from '../types';
import * as C from './constants';
import { linha } from './index';
import { aimAtPoint, exposed, shooterOf, trace, type LinhaEvent, type LinhaState } from './sim';

const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
const press = (over: Partial<PlayerInput>): PlayerInput => ({ ...IDLE_INPUT, ...over });

function run(s: LinhaState, seconds: number, inputs: Record<string, PlayerInput> = {}): LinhaEvent[] {
  const events: LinhaEvent[] = [];
  for (let i = 0; i < seconds * SIM_HZ; i++) events.push(...linha.step(s, inputs));
  return events;
}

/** Partida pronta para atirar, com a presa em um lugar conhecido. */
function range(n = 3): { s: LinhaState; shooter: string; prey: number } {
  const s = linha.create(ids.slice(0, n), 5);
  run(s, C.READY_SECONDS + C.FIRST_LOAD + 0.1);
  expect(s.phase).toBe('run');
  const at = shooterOf(s);
  return { s, shooter: s.players[at]!.id, prey: at === 0 ? 1 : 0 };
}

function shootAt(s: LinhaState, shooter: string, x: number, y: number, z: number): LinhaEvent[] {
  const { yaw, pitch } = aimAtPoint(x, y, z);
  s.yaw = yaw;
  s.pitch = pitch;
  return linha.step(s, { [shooter]: press({ aim: yaw, tilt: pitch, action: true }) });
}

function play(seed: number, n: number): { s: LinhaState; log: string } {
  const s = linha.create(ids.slice(0, n), seed);
  const bots = ids.slice(0, n).map((id) => ({ id, memory: linha.createBot(`${seed}:${id}`) }));
  const log: LinhaEvent[] = [];
  while (!s.done) {
    log.push(...linha.step(s, Object.fromEntries(bots.map((b) => [b.id, linha.botInput(s, b.id, b.memory)]))));
    if (s.tick > SIM_HZ * 700) throw new Error('não acabou');
  }
  return { s, log: JSON.stringify(log) };
}

describe('linha de tiro', () => {
  // Partidas inteiras, de até quatro minutos de jogo: demoram mais que o limite comum.
  it.each([2, 3, 4, 5, 6])('com %i é determinística, acaba sempre e todos atiram uma vez', (n) => {
    const a = play(n, n);
    expect(play(n, n).log).toBe(a.log);
    expect(a.log.split('"phase":"run"').length - 1).toBe(n);
    expect(new Set(linha.placements(a.s)).size).toBe(n);
    expect(linha.placements(a.s)[0]).toBe(a.s.players[a.s.winner]!.id);
  }, 20000);

  it('os bots se espalham pelas coberturas em vez de correr todos para a mesma', () => {
    let alive = 0;
    let piled = 0;
    for (let seed = 0; seed < 5; seed++) {
      const s = linha.create(ids, `monte${seed}`);
      const bots = ids.map((id) => ({ id, memory: linha.createBot(`${seed}:${id}`) }));
      while (!s.done) {
        linha.step(s, Object.fromEntries(bots.map((b) => [b.id, linha.botInput(s, b.id, b.memory)])));
        if (s.phase !== 'run' || s.t < 3) continue;
        const runners = s.players.filter((p, i) => p.alive && i !== shooterOf(s));
        for (const p of runners) {
          alive++;
          if (runners.filter((q) => q !== p && Math.hypot(q.x - p.x, q.z - p.z) < 1.5).length > 1) piled++;
        }
      }
    }
    // Três ou mais juntos. Antes de cada um ter a própria faixa eram 13%.
    expect(piled / alive).toBeLessThan(0.06);
  }, 30000);

  it('todo mundo larga fora da mira', () => {
    for (let n = 2; n <= 6; n++) {
      const s = linha.create(ids.slice(0, n), 1);
      s.players.forEach((p, i) => {
        if (i !== shooterOf(s)) expect(exposed(p.x, p.z, C.TALL)).toBe(false);
      });
    }
  });

  it('o tiro mata quem está à mostra e vale pontos', () => {
    const { s, shooter, prey } = range();
    Object.assign(s.players[prey]!, { x: -1, z: 21 });
    const events = shootAt(s, shooter, -1, 0.9, 21);
    expect(events.map((e) => e.type)).toEqual(['shot', 'hit']);
    expect(s.players[prey]!.alive).toBe(false);
    expect(s.players[shooterOf(s)]!.points).toBe(C.KILL_POINTS);
  });

  it('muro baixo protege quem se abaixa, mas não quem corre', () => {
    const { s, shooter, prey } = range();
    const wall = C.COVERS.find((b) => b.kind === 'wall')!;
    const p = s.players[prey]!;
    Object.assign(p, { x: wall.x, z: wall.z + wall.halfZ + C.RADIUS + 0.1, low: 1 });
    expect(shootAt(s, shooter, p.x, 0.7, p.z).map((e) => e.type)).toEqual(['shot']);
    expect(p.alive).toBe(true);
    s.reload = 0;
    linha.step(s, {});
    p.low = 0;
    expect(exposed(p.x, p.z, C.TALL)).toBe(true);
    expect(trace(s, aimAtPoint(p.x, 1.55, p.z).yaw, aimAtPoint(p.x, 1.55, p.z).pitch).player).toBe(prey);
  });

  it('é um tiro por recarga', () => {
    const { s, shooter } = range();
    const first = shootAt(s, shooter, 8.2, 0.1, 30);
    linha.step(s, {});
    const second = shootAt(s, shooter, 8.2, 0.1, 30);
    expect([first.length, second.length]).toEqual([1, 0]);
    run(s, C.reloadFor(2));
    expect(shootAt(s, shooter, 8.2, 0.1, 30)).toHaveLength(1);
  });

  it('chegar à torre mata o atirador; não chegar a tempo mata o corredor', () => {
    const { s, prey } = range();
    Object.assign(s.players[prey]!, { x: 0, z: C.GOAL_Z + 0.1 });
    const events = run(s, 0.3, { [s.players[prey]!.id]: press({ moveZ: -1 }) });
    expect(events.map((e) => e.type)).toContain('arrive');
    expect(s.players[shooterOf(s)]!.alive).toBe(false);
    expect(s.players[prey]!.points).toBe(C.ARRIVE_POINTS);

    const late = range().s;
    expect(run(late, C.RUN_SECONDS).filter((e) => e.type === 'boom')).toHaveLength(2);
    expect(late.players[shooterOf(late)]!.points).toBe(C.CLEAR_POINTS);
  });
});

describe('rede', () => {
  it('ida e volta preserva a partida e cabe em um pacote', () => {
    const s = linha.create(ids, 9);
    const bots = ids.map((id) => ({ id, memory: linha.createBot(id) }));
    let largest = 0;
    while (!s.done) {
      linha.step(s, Object.fromEntries(bots.map((b) => [b.id, linha.botInput(s, b.id, b.memory)])));
      if (s.tick % 7) continue;
      const text = JSON.stringify(linha.pack(s));
      largest = Math.max(largest, text.length);
      if (JSON.stringify(linha.pack(linha.unpack(JSON.parse(text), ids))) !== text) throw new Error(`mudou no passo ${s.tick}`);
    }
    expect(largest).toBeLessThan(900);
  });

  it('prever não mata, não pontua e nunca deixa um estado inválido', () => {
    const s = linha.create(ids, 3);
    const guess = linha.unpack(JSON.parse(JSON.stringify(linha.pack(s))), ids);
    const bots = ids.map((id) => ({ id, memory: linha.createBot(id) }));
    for (let i = 0; i < SIM_HZ * 90; i++) {
      const inputs = Object.fromEntries(bots.map((b) => [b.id, linha.botInput(guess, b.id, b.memory)]));
      for (const e of linha.predict(guess, inputs)) expect(['phase', 'dive', 'shot']).toContain(e.type);
    }
    expect(guess.players.every((p) => p.alive && p.points === 0)).toBe(true);
    expect(() => linha.unpack(linha.pack(guess), ids)).not.toThrow();
  });

  it('recusa pacotes e eventos quebrados', () => {
    const good = JSON.parse(JSON.stringify(linha.pack(linha.create(ids, 1)))) as unknown[];
    const swap = (at: number, value: unknown) => good.map((v, i) => (i === at ? value : v));
    expect(() => linha.unpack(good, ids)).not.toThrow();
    expect(() => linha.unpack(good, ['a', 'b'])).toThrow();
    expect(() => linha.unpack(swap(6, [0, 0, 1, 2, 3, 4]), ids)).toThrow();
    expect(() => linha.unpack(swap(7, 6), ids)).toThrow();
    expect(() => linha.unpack(swap(8, null), ids)).toThrow();
    expect(() => linha.readEvent({ type: 'hit', player: 9 }, 6)).toThrow();
    expect(() => linha.readEvent({ type: 'shot', player: 1, x: 'x', y: 0, z: 0 }, 6)).toThrow();
    expect(linha.readEvent({ type: 'nada', player: 1 }, 6)).toBeNull();
  });
});
