import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGamePlugin, type GameHostContext, type GameRoundSettlementInput } from './index';

const CHANNEL = 'canal';
let time = 0;
const voice = new Set<string>();
const settle = vi.fn((input: GameRoundSettlementInput) => ({ roundId: input.roundId, status: 'credited' as const, participants: [] }));
const notify = vi.fn();

const host: GameHostContext = {
  gameId: 'juns',
  version: '1.0.0',
  getChannelSpaceId: () => 'espaco',
  isUserInVoice: (_, userId) => voice.has(userId),
  notifyChannel: notify,
  getProfiles: (_, ids) =>
    Object.fromEntries(ids.map((id) => [id, { userId: id, username: id, displayName: `Nome ${id}`, nickname: null, avatarUrl: null, avatarColor: '#888' }])),
  progression: {
    settleRound: settle,
    readRanking: () => {
      throw new Error('não usado');
    },
  },
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
};

function open(people: string[]) {
  const plugin = createGamePlugin(host, () => time);
  for (const p of people) voice.add(p);
  const { roomId } = plugin.createRoom(CHANNEL, people[0]!, {}, {});
  const look = (id: string, missing?: string) => plugin.getState(roomId, CHANNEL, id, missing ? { missing } : {}) as { hostId: string };
  const tell = (id: string, body: unknown) => plugin.handleCommand(roomId, CHANNEL, id, body, {}) as { hostId: string };
  for (const p of people) look(p);
  /** Passa o tempo com estas pessoas de jogo aberto. */
  const pass = (seconds: number, present: string[]) => {
    for (let i = 0; i < seconds; i++) {
      time += 1000;
      if (i % 3 === 0) for (const p of present) look(p);
      plugin.tick();
    }
  };
  return { plugin, roomId, look, tell, pass, room: () => plugin.listRooms(CHANNEL)[0] };
}

beforeEach(() => {
  time = 1_000_000;
  voice.clear();
  settle.mockClear();
  notify.mockClear();
});

describe('salas no Veyvox', () => {
  it('mostra a sala no canal, com quem criou como anfitrião', () => {
    const { room, plugin } = open(['ana', 'bia']);
    expect(room()).toMatchObject({ phase: 'lobby', playerCount: 2, maxPlayers: 6, hostId: 'ana', hostName: 'Nome ana' });
    expect(plugin.listRooms('outro')).toEqual([]);
    expect(() => plugin.getState(room()!.roomId, 'outro', 'ana', {})).toThrow('game_room_not_found');
  });

  it('espera o jogo abrir no computador de quem criou', () => {
    const plugin = createGamePlugin(host, () => time);
    voice.add('ana');
    plugin.createRoom(CHANNEL, 'ana', {}, {});
    time += 50_000;
    plugin.tick();
    expect(plugin.hasActiveRooms!()).toBe(true);
    time += 11_000;
    plugin.tick();
    expect(plugin.hasActiveRooms!()).toBe(false);
  });

  it('passa a sala adiante quando o anfitrião sai', () => {
    const { tell, room } = open(['ana', 'bia', 'caio']);
    tell('ana', { type: 'phase', phase: 'playing' });
    expect(room()?.phase).toBe('playing');
    expect(tell('ana', { type: 'leave' }).hostId).toBe('bia');
    expect(room()).toMatchObject({ phase: 'lobby', hostId: 'bia', hostName: 'Nome bia', playerCount: 2 });
  });

  it('percebe depressa quem fechou o jogo, sem derrubar quem ainda responde', () => {
    const { look, pass } = open(['ana', 'bia']);
    pass(9, ['ana', 'bia']);
    expect(look('bia', 'ana').hostId).toBe('ana');
    pass(9, ['bia']);
    expect(look('bia').hostId).toBe('ana');
    expect(look('bia', 'ana').hostId).toBe('bia');
  });

  it('tira quem ficou mudo, mais cedo se também saiu da voz', () => {
    const { pass, room, plugin } = open(['ana', 'bia', 'caio']);
    voice.delete('caio');
    pass(9, ['ana']);
    expect(room()?.playerCount).toBe(2);
    pass(14, ['ana']);
    expect(room()?.playerCount).toBe(1);
    pass(22, []);
    expect(plugin.hasActiveRooms!()).toBe(false);
  });

  it('só o anfitrião manda na sala', () => {
    const { tell, room } = open(['ana', 'bia']);
    tell('bia', { type: 'phase', phase: 'playing' });
    expect(room()?.phase).toBe('lobby');
    expect(() => tell('ana', { type: 'phase', phase: 'x' })).toThrow('invalid_body');
    expect(() => tell('ana', null)).toThrow('invalid_body');
  });
});

describe('XP do servidor', () => {
  const results = [
    { userId: 'ana', place: 3 },
    { userId: 'bia', place: 1 },
  ];

  it('paga pela colocação, contando os bots, e uma vez só', () => {
    const { tell } = open(['ana', 'bia']);
    time += 30_000;
    const body = { type: 'result', key: 'abc-1', count: 4, results: [{ ...results[0], xp: 9999 }, results[1]] };
    tell('ana', body);
    tell('ana', body);
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle.mock.calls[0]![0].participants).toEqual([
      { userId: 'ana', place: 3, score: null, xp: 30, outcome: 'completed' },
      { userId: 'bia', place: 1, score: null, xp: 100, outcome: 'completed' },
    ]);
  });

  it('não paga a quem joga só com bots, a estranhos, nem depressa demais', () => {
    const { tell } = open(['ana', 'bia']);
    time += 30_000;
    const send = (list: unknown, key = 'k', count = 4) => () => tell('ana', { type: 'result', key, count, results: list });
    expect(send([results[1]])).toThrow('invalid_body');
    expect(send([results[0], { userId: 'zeca', place: 1 }])).toThrow('invalid_body');
    expect(send([results[0], { userId: 'bia', place: 3 }])).toThrow('invalid_body');
    expect(send([results[0], { userId: 'bia', place: 5 }])).toThrow('invalid_body');
    expect(send(results, 'a b')).toThrow('invalid_body');
    tell('bia', { type: 'result', key: 'k', count: 4, results });
    expect(settle).not.toHaveBeenCalled();
    send(results, 'k1')();
    time += 2000;
    send(results, 'k2')();
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('se o Veyvox recusar, dá para tentar de novo', () => {
    const { tell } = open(['ana', 'bia']);
    time += 30_000;
    settle.mockImplementationOnce(() => {
      throw new Error('banco ocupado');
    });
    const body = { type: 'result', key: 'k1', count: 2, results: [{ userId: 'ana', place: 1 }, { userId: 'bia', place: 2 }] };
    expect(() => tell('ana', body)).toThrow('banco ocupado');
    tell('ana', body);
    expect(settle).toHaveBeenCalledTimes(2);
  });
});
