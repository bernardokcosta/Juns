import { describe, expect, it } from 'vitest';
import { SIM_HZ, type PlayerInput } from '../types';
import * as C from './constants';
import { eletroima } from './index';
import { aliveCount, createEletroima, stepEletroima, type EletroimaEvent, type EletroimaState } from './sim';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const input = (over: Partial<PlayerInput>): PlayerInput => ({ moveX: 0, moveZ: 0, aim: null, tilt: 0, action: false, push: false, ...over });

function playBots(n: number, seed: number, onStep?: (s: EletroimaState, e: EletroimaEvent[]) => void) {
  const state = createEletroima(ids(n), seed);
  const bots = state.players.map((p) => ({ id: p.id, memory: eletroima.createBot(`${seed}:${p.id}`) }));
  while (!state.done && state.tick < SIM_HZ * 400) {
    const inputs = Object.fromEntries(bots.map((b) => [b.id, eletroima.botInput(state, b.id, b.memory)]));
    const events = stepEletroima(state, inputs);
    onStep?.(state, events);
  }
  return state;
}

/** Perseguição em andamento no corredor da frente, com p0 preso ao peso. */
function chase(positions: [number, number][]): EletroimaState {
  const s = createEletroima(ids(positions.length), 1);
  s.phase = 'chase';
  s.duration = 999;
  s.holder = 0;
  positions.forEach(([x, z], i) => Object.assign(s.players[i]!, { x, z, face: Math.PI / 2 }));
  return s;
}
const run = (s: EletroimaState, steps: number, inputs: Record<string, PlayerInput> = {}) => {
  const events: EletroimaEvent[] = [];
  for (let i = 0; i < steps; i++) events.push(...stepEletroima(s, inputs));
  return events;
};

describe('eletroímã', () => {
  it('é determinístico: mesma seed, mesma partida', () => {
    expect(playBots(4, 7)).toEqual(playBots(4, 7));
  });

  it('o estado sobrevive a ida e volta em JSON no meio da rodada', () => {
    const a = createEletroima(ids(3), 5);
    run(a, 600);
    const b = JSON.parse(JSON.stringify(a)) as EletroimaState;
    run(a, 600);
    run(b, 600);
    expect(b).toEqual(a);
  });

  it.each([2, 3, 4, 5, 6])('com %i bots sempre termina com um único vencedor', (n) => {
    for (let seed = 0; seed < 12; seed++) {
      // Comparação simples a cada passo: um expect() por passo deixava o teste lento.
      const broken: string[] = [];
      let caught = 0;
      const s = playBots(n, seed, (st, events) => {
        caught += events.filter((e) => e.type === 'caught').length;
        for (const p of st.players) {
          if (!p.alive) continue;
          if (!(Math.abs(p.x) <= C.ARENA.halfX && Math.abs(p.z) <= C.ARENA.halfZ)) broken.push(`${st.tick}: ${p.id} fora`);
          if (C.BLOCKS.some((b) => Math.abs(p.x - b.x) < b.halfX && Math.abs(p.z - b.z) < b.halfZ)) {
            broken.push(`${st.tick}: ${p.id} dentro de um bloco`);
          }
        }
        if (st.phase === 'chase' && !st.players[st.holder]?.alive) broken.push(`${st.tick}: peso sem dono vivo`);
      });
      expect(broken).toEqual([]);
      expect(s.done).toBe(true);
      expect(caught).toBe(n - 1);
      expect(aliveCount(s)).toBe(1);
      expect(s.players.map((p) => p.place).sort()).toEqual(ids(n).map((_, i) => i + 1));
      expect(eletroima.placements(s)[0]).toBe(s.players[s.winner]!.id);
    }
  });

  it('morre quem está com o peso quando o ímã liga, e só essa pessoa', () => {
    const s = chase([[-2, 4.5], [2, 4.5], [0, -4.5]]);
    s.duration = 0.5;
    const events = run(s, 40);
    expect(events.filter((e) => e.type === 'caught')).toEqual([{ type: 'caught', player: 0 }]);
    expect(s.players.map((p) => p.alive)).toEqual([false, true, true]);
    expect(s.players[0]!.place).toBe(3);
  });

  it('encostar passa o peso, trava quem recebeu e protege quem passou', () => {
    const s = chase([[-1, 4.5], [0.4, 4.5]]);
    const events = run(s, 20, { p0: input({ moveX: 1 }) });
    expect(events.filter((e) => e.type === 'pass')).toEqual([{ type: 'pass', player: 0, target: 1 }]);
    expect(s.holder).toBe(1);
    expect(s.players[1]!.stun).toBeGreaterThan(0);
    expect(s.players[0]!.safeIn).toBeGreaterThan(0);
    // Parados e encostados: só volta depois da proteção.
    Object.assign(s.players[0]!, { x: 0, knockX: 0, walkX: 0 });
    Object.assign(s.players[1]!, { x: 0.86, knockX: 0, walkX: 0 });
    const wait = Math.floor(s.players[0]!.safeIn * SIM_HZ) - 2;
    expect(run(s, wait).some((e) => e.type === 'pass')).toBe(false);
    expect(run(s, 8).some((e) => e.type === 'pass')).toBe(true);
  });

  it('o bote alcança quem só correr não alcançaria', () => {
    const lunge = () => {
      const s = chase([[-3, 4.8], [-0.7, 4.8]]);
      s.players[1]!.walkX = C.RUN_SPEED;
      s.players[0]!.walkX = C.HOLDER_SPEED;
      return s;
    };
    const away = { p1: input({ moveX: 1 }) };
    const running = lunge();
    expect(run(running, 15, { ...away, p0: input({ moveX: 1 }) }).some((e) => e.type === 'pass')).toBe(false);
    const jumping = lunge();
    expect(run(jumping, 15, { ...away, p0: input({ moveX: 1, action: true }) }).some((e) => e.type === 'pass')).toBe(true);
  });

  it('sem o peso, o bote empurra; dá para jogar alguém em cima de quem está com ele', () => {
    const s = chase([[2.6, 4.8], [0, 4.8], [-1.6, 4.8]]);
    const events = run(s, 45, { p2: input({ action: true, aim: Math.PI / 2 }) });
    expect(events.some((e) => e.type === 'shove' && e.player === 2 && e.target === 1)).toBe(true);
    expect(events.some((e) => e.type === 'pass' && e.target === 1)).toBe(true);
  });

  it('segurar o botão não repete o bote', () => {
    const s = chase([[-6, 4.8], [6, -4.8]]);
    const events = run(s, SIM_HZ * 4, { p0: input({ action: true }) });
    expect(events.filter((e) => e.type === 'lunge')).toHaveLength(1);
  });
});
