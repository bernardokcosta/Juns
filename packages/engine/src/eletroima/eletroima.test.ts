import { describe, expect, it } from 'vitest';
import { SIM_DT, SIM_HZ, type PlayerInput } from '../types';
import * as C from './constants';
import { eletroima } from './index';
import {
  aliveCount,
  createEletroima,
  metalOf,
  stepEletroima,
  type EletroimaEvent,
  type EletroimaState,
} from './sim';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const input = (over: Partial<PlayerInput>): PlayerInput => ({
  moveX: 0,
  moveZ: 0,
  aim: null,
  action: false,
  hold: false,
  ...over,
});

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

/** Estado limpo na fase de coleta, com dois jogadores frente a frente. */
function duel(): EletroimaState {
  const s = createEletroima(ids(2), 1);
  s.scraps = [];
  s.nextDropIn = 999;
  s.magnet.phase = 'scavenge';
  s.magnet.duration = 999;
  Object.assign(s.players[0]!, { x: -4, z: 5, face: Math.PI / 2 });
  Object.assign(s.players[1]!, { x: 0, z: 5, face: -Math.PI / 2 });
  return s;
}

describe('eletroímã', () => {
  it('é determinístico: mesma seed, mesma partida', () => {
    expect(playBots(4, 7)).toEqual(playBots(4, 7));
  });

  it('o estado sobrevive a ida e volta em JSON no meio da rodada', () => {
    const a = createEletroima(ids(3), 5);
    for (let i = 0; i < 600; i++) stepEletroima(a, {});
    const b = JSON.parse(JSON.stringify(a)) as EletroimaState;
    for (let i = 0; i < 600; i++) {
      stepEletroima(a, {});
      stepEletroima(b, {});
    }
    expect(b).toEqual(a);
  });

  it.each([2, 3, 4, 5, 6])('com %i bots sempre termina com um único vencedor', (n) => {
    for (let seed = 0; seed < 12; seed++) {
      // Comparação simples a cada passo: um expect() por passo deixava o teste lento.
      const broken: string[] = [];
      const s = playBots(n, seed, (st) => {
        const held = new Set<number>();
        for (const p of st.players) {
          if (p.stuck.length > C.MAX_STUCK) broken.push(`${st.tick}: metal demais em ${p.id}`);
          if (!p.alive) continue;
          if (!(Math.hypot(p.x, p.z) < C.ARENA_RADIUS + 0.1)) broken.push(`${st.tick}: ${p.id} fora da arena`);
          if (p.post < 0) continue;
          if (held.has(p.post)) broken.push(`${st.tick}: poste ${p.post} com dois`);
          held.add(p.post);
        }
      });
      expect(broken).toEqual([]);
      expect(s.done).toBe(true);
      expect(aliveCount(s)).toBe(1);
      expect(s.players.map((p) => p.place).sort()).toEqual(ids(n).map((_, i) => i + 1));
      expect(eletroima.placements(s)[0]).toBe(s.players[s.winner]!.id);
    }
  });

  it('começa com um poste a menos que jogadores e recolhe um a cada morte', () => {
    expect(createEletroima(ids(5), 3).posts).toHaveLength(4);
    playBots(5, 3, (s) => {
      if (s.magnet.phase !== 'aim') return;
      expect(s.posts.filter((p) => p.up).length).toBeLessThanOrEqual(aliveCount(s) - 1);
    });
  });

  it('sucata arremessada gruda no rival', () => {
    const s = duel();
    s.players[0]!.carry = 2;
    stepEletroima(s, { p0: input({ action: true, aim: Math.PI / 2 }) });
    for (let i = 0; i < 60; i++) stepEletroima(s, {});
    expect(s.players[0]!.carry).toBe(-1);
    expect(s.players[1]!.stuck).toEqual([2]);
  });

  it('empurrão passa uma peça e derruba quem está no poste', () => {
    const s = duel();
    s.posts[0] = { x: 0, z: 5, up: true };
    const [a, b] = [s.players[0]!, s.players[1]!];
    Object.assign(a, { x: -1.3, stuck: [1, 4] });
    Object.assign(b, { x: -0.3, post: 0 });
    const events = stepEletroima(s, { p0: input({ action: true }), p1: input({ hold: true }) });
    expect(events.some((e) => e.type === 'shove' && e.passed)).toBe(true);
    expect(a.stuck).toEqual([1]);
    expect(b.stuck).toEqual([4]);
    expect(b.post).toBe(-1);
  });

  it('a mira troca para quem ficar com mais metal, até travar', () => {
    const s = duel();
    s.magnet.phase = 'aim';
    s.magnet.duration = C.AIM_SECONDS;
    s.players[0]!.stuck = [0];
    stepEletroima(s, {});
    expect(s.magnet.target).toBe(0);
    s.players[1]!.stuck = [0, 0];
    stepEletroima(s, {});
    expect(s.magnet.target).toBe(1);
    while (!s.magnet.locked) stepEletroima(s, {});
    s.players[0]!.stuck = [0, 0, 0, 0];
    stepEletroima(s, {});
    expect(s.magnet.target).toBe(1);
  });

  it('quem está leve escapa correndo; carregado, só com poste', () => {
    const survive = (metal: number, hold: boolean) => {
      const s = createEletroima(ids(3), 1);
      s.scraps = [];
      s.posts[0] = { x: 2.5, z: 0, up: true };
      s.magnet.phase = 'pull';
      s.magnet.duration = C.PULL_SECONDS;
      const p = s.players[0]!;
      Object.assign(p, { x: 2, z: 0, stuck: Array(metal).fill(0) });
      Object.assign(s.players[1]!, { x: 0, z: 8 });
      Object.assign(s.players[2]!, { x: 0, z: -8 });
      for (let t = 0; t < C.PULL_SECONDS - 0.05; t += SIM_DT) {
        stepEletroima(s, { p0: input(hold ? { hold: true } : { moveX: 1 }) });
      }
      return p.alive;
    };
    expect(survive(0, false)).toBe(true);
    expect(survive(5, false)).toBe(false);
    expect(survive(2, true)).toBe(true);
    expect(survive(6, true)).toBe(false);
  });

  it('quem aguenta o puxão fica limpo', () => {
    playBots(4, 11, (s, events) => {
      for (const e of events) {
        if (e.type === 'strip') expect(metalOf(s.players[e.player]!)).toBe(0);
      }
    });
  });
});
