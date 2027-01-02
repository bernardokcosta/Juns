import { expect, it } from 'vitest';
import { IDLE_INPUT, LINHA, MINIGAME_IDS, RulesRoom, RulesSession, shooterOf, SIM_HZ, suggestedPlan, type AnyEvent, type LinhaState, type MatchPlan, type MinigameId } from './index';

const only = (id: MinigameId): MatchPlan => ({ pool: [id], rounds: { eletroima: 1, linha: 1, triagem: 1 } });
const solo = (plan: MatchPlan, seed = '3') => RulesSession.local({ plan, players: 4, you: 0, seed, poster: false });

it('uma partida local mostra um estado com nomes em cada minijogo', () => {
  for (const id of MINIGAME_IDS) {
    const session = solo(only(id));
    expect(session.minigame).toBe(id);
    const { state, hold } = session.draw(0);
    expect(hold).toBe(0);
    expect(state.players).toHaveLength(4);
    expect(state.players[0]!.alive).toBe(true);
    // Sem um destes a pessoa some da tela.
    for (const p of state.players) expect([p.x, p.z, p.face].every(Number.isFinite), id).toBe(true);
    expect(new Set(state.players.map((p) => `${p.x},${p.z}`)).size).toBe(4);
    expect(state.phase).toBe(id === 'eletroima' ? 'intro' : 'ready');
    // Em segundos, e não em passos.
    expect(state.duration).toBeGreaterThan(1);
    expect(state.duration).toBeLessThan(10);
    expect(Object.values(state).every((v) => v !== undefined)).toBe(true);
  }
});

it('a partida inteira anda, conta o que acontece e soma o XP', () => {
  const session = solo({ pool: [...MINIGAME_IDS], rounds: { eletroima: 1, linha: 1, triagem: 1 } });
  const seen = new Set<AnyEvent['type']>();
  let now = 0;
  for (let round = 0; round < 3; round++) {
    let frame = session.draw(now);
    while (!frame.settled) {
      now += 0.05;
      while (session.due(now)) session.step(IDLE_INPUT, now);
      frame = session.draw(now);
      for (const e of frame.events) {
        seen.add(e.type);
        if (e.type === 'shot') expect(e.z).toBeGreaterThan(LINHA.EYE.z);
        if (e.type === 'burn') expect(typeof e.ok).toBe('boolean');
      }
    }
    expect(session.match.finished).toBe(round + 1);
    session.nextRound();
  }
  expect(session.match.over).toBe(true);
  expect(session.match.players.reduce((sum, p) => sum + p.xp, 0)).toBe(3 * (100 + 50 + 30 + 10));
  for (const type of ['phase', 'win', 'pass', 'caught', 'shot', 'burn', 'doom'] as const) expect(seen).toContain(type);
});

it('a mesma semente dá a mesma partida', () => {
  const run = () => {
    const session = solo(only('linha'), 'igual');
    for (let now = 0; now < 20; now += 0.05) while (session.due(now)) session.step(IDLE_INPUT, now);
    return JSON.stringify(session.draw(20).state);
  };
  expect(run()).toBe(run());
});

it('o tiro bate no chão ou em alguém, na frente da torre', () => {
  const session = solo(only('linha'));
  const state = session.draw(0).state as LinhaState;
  expect(new Set(state.order).size).toBe(4);
  expect(state.order).toContain(shooterOf(state));
  const hit = { x: 0, y: 0, z: 0 };
  session.trace(0, -0.3, hit);
  expect(hit.y).toBeGreaterThanOrEqual(0);
  expect(hit.z).toBeGreaterThan(LINHA.EYE.z);
  expect(session.height((shooterOf(state) + 1) % 4)).toBeGreaterThan(0.5);
});

it('a sala desta página fala com quem entra e joga a rodada', () => {
  const told: { type: string; [key: string]: unknown }[] = [];
  let frames = 0;
  const encode = (message: object) => new TextEncoder().encode(JSON.stringify(message));
  const room = new RulesRoom({ seed: '1' }, (_, reliable, bytes) => {
    if (reliable) told.push(JSON.parse(new TextDecoder().decode(bytes)));
    else frames++;
  });
  room.enter(0, 'ana');
  room.message(0, true, encode({ type: 'hello', version: -1 }));
  expect(told.at(-1)).toMatchObject({ type: 'reject', reason: 'version' });
  room.run(0);
  room.run(1);
  expect(frames).toBe(0);
  expect(suggestedPlan().pool).toEqual([...MINIGAME_IDS]);
  expect(SIM_HZ).toBe(128);
});
