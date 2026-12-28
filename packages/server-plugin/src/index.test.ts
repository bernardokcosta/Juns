import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGamePlugin, type GameHostContext, type GameRoundSettlementInput } from './index';

const CHANNEL = 'canal';
let time = 0;
const settle = vi.fn((input: GameRoundSettlementInput) => ({ roundId: input.roundId, status: 'credited' as const, participants: [] }));
const notify = vi.fn();
const tellSimulation = vi.fn();

const host: GameHostContext = {
  gameId: 'juns',
  version: '1.0.0',
  getChannelSpaceId: () => 'espaco',
  isUserInVoice: () => true,
  notifyChannel: notify,
  getProfiles: (_, ids) =>
    Object.fromEntries(ids.map((id) => [id, { userId: id, username: id, displayName: `Nome ${id}`, nickname: null, avatarUrl: null, avatarColor: '#888' }])),
  tellSimulation,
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
  const { roomId, simulation } = plugin.createRoom(CHANNEL, 'ana', {}, {});
  const say = (message: unknown) => plugin.handleSimulation!(roomId, CHANNEL, message);
  const present = (list: string[], phase = 'lobby', leader = list[0]) => say({ type: 'people', people: list, host: leader ?? null, phase });
  if (people.length > 0) present(people);
  const pass = (seconds: number) => {
    for (let i = 0; i < seconds; i++) {
      time += 1000;
      plugin.tick();
    }
  };
  const leave = (id: string) => plugin.handleCommand(roomId, CHANNEL, id, { type: 'leave' }, {});
  return { plugin, roomId, simulation, say, present, pass, leave, room: () => plugin.listRooms(CHANNEL)[0] };
}

beforeEach(() => {
  time = 1_000_000;
  vi.clearAllMocks();
});

describe('salas no Veyvox', () => {
  it('mostra a sala no canal, com quem criou no comando', () => {
    const { room, plugin, roomId } = open([]);
    expect(room()).toMatchObject({ phase: 'lobby', playerCount: 1, maxPlayers: 6, hostId: 'ana', hostName: 'Nome ana' });
    expect(plugin.listRooms('outro')).toEqual([]);
    expect(plugin.getState(roomId, CHANNEL, 'bia', {})).toEqual({ hostId: 'ana', phase: 'lobby' });
    expect(() => plugin.getState(roomId, 'outro', 'ana', {})).toThrow('game_room_not_found');
  });

  it('a semente vai para o módulo e nunca para o navegador', () => {
    const plugin = createGamePlugin(host, () => time);
    const { result, simulation } = plugin.createRoom(CHANNEL, 'ana', {}, {});
    expect(simulation).toMatchObject({ host: 'ana', accounts: true });
    const { seed } = simulation as { seed: string };
    expect(seed.length).toBeGreaterThan(20);
    expect(JSON.stringify(result)).not.toContain(seed);
    expect(plugin.createRoom(CHANNEL, 'ana', {}, {}).simulation).not.toEqual(simulation);
  });

  it('segue quem o módulo diz estar na sala, e conta os nomes de quem é novo', () => {
    const { present, room } = open(['ana', 'bia']);
    expect(tellSimulation).toHaveBeenLastCalledWith(expect.any(String), { type: 'names', names: { ana: 'Nome ana', bia: 'Nome bia' } });
    present(['ana', 'bia', 'caio'], 'play', 'bia');
    expect(tellSimulation).toHaveBeenLastCalledWith(expect.any(String), { type: 'names', names: { caio: 'Nome caio' } });
    expect(room()).toMatchObject({ phase: 'playing', playerCount: 3, hostId: 'bia', hostName: 'Nome bia' });
    notify.mockClear();
    present(['ana', 'bia', 'caio'], 'round', 'bia');
    expect(notify).not.toHaveBeenCalled();
    expect(tellSimulation).toHaveBeenCalledTimes(2);
  });

  it('espera o jogo abrir no computador de quem criou', () => {
    const { pass, plugin } = open([]);
    pass(50);
    expect(plugin.hasActiveRooms!()).toBe(true);
    pass(11);
    expect(plugin.hasActiveRooms!()).toBe(false);
  });

  it('a sala vazia acaba, e a de quem voltou não', () => {
    const { pass, present, plugin } = open(['ana']);
    pass(300);
    present([]);
    pass(15);
    present(['ana']);
    pass(300);
    expect(plugin.hasActiveRooms!()).toBe(true);
    present([]);
    pass(21);
    expect(plugin.hasActiveRooms!()).toBe(false);
  });

  it('o último a sair fecha a sala na hora', () => {
    const { leave, plugin, present, roomId } = open(['ana', 'bia']);
    leave('ana');
    expect(plugin.hasActiveRooms!()).toBe(true);
    present(['bia']);
    leave('bia');
    expect(plugin.hasActiveRooms!()).toBe(false);
    expect(() => plugin.handleCommand(roomId, CHANNEL, 'bia', { type: 'leave' }, {})).toThrow('game_room_not_found');
  });

  it('quando todos saem juntos, a sala fecha sem esperar o módulo perceber', () => {
    const { leave, plugin, present } = open(['ana', 'bia', 'caio']);
    leave('ana');
    leave('caio');
    expect(plugin.hasActiveRooms!()).toBe(true);
    // Quem saiu e voltou conta de novo.
    present(['bia']);
    present(['ana', 'bia']);
    leave('bia');
    expect(plugin.hasActiveRooms!()).toBe(true);
    leave('ana');
    expect(plugin.hasActiveRooms!()).toBe(false);
  });

  it('recusa o que o jogo não manda', () => {
    const { plugin, roomId, say } = open(['ana']);
    for (const body of [null, 'x', {}, { type: 'result' }]) expect(() => plugin.handleCommand(roomId, CHANNEL, 'ana', body, {})).toThrow('invalid_body');
    for (const message of [null, 3, {}, { type: 'people' }, { type: 'people', people: [1] }]) expect(() => say(message)).not.toThrow();
    expect(() => plugin.handleSimulation!('outra', CHANNEL, { type: 'people', people: [] })).not.toThrow();
  });
});

describe('XP do servidor', () => {
  const places = [
    { userId: 'bia', place: 1, xp: 100 },
    { userId: 'ana', place: 3, xp: 30 },
  ];
  const result = (key: string, list: unknown = places, count = 4) => ({ type: 'result', key, count, places: list });

  it('paga o que o módulo diz, uma vez só', () => {
    const { say, roomId } = open(['ana', 'bia']);
    time += 30_000;
    say(result('1-1'));
    time += 30_000;
    say(result('1-1'));
    expect(settle).toHaveBeenCalledTimes(1);
    expect(settle.mock.calls[0]![0]).toMatchObject({
      roundId: `${roomId}:1-1-1`,
      participants: [
        { userId: 'bia', place: 1, score: null, xp: 100, outcome: 'completed' },
        { userId: 'ana', place: 3, score: null, xp: 30, outcome: 'completed' },
      ],
    });
  });

  it('não paga a quem joga só com bots, a estranhos, nem depressa demais', () => {
    const { say } = open(['ana', 'bia']);
    time += 30_000;
    say(result('a', [places[0]]));
    say(result('b', [places[0], { userId: 'zeca', place: 2, xp: 40 }]));
    say(result('c', [places[0], { userId: 'ana', place: 1, xp: 40 }]));
    say(result('d', [places[0], { userId: 'ana', place: 5, xp: 40 }]));
    say(result('e', [places[0], { userId: 'ana', place: 2, xp: 4000 }]));
    say(result('f g'));
    say(result('h', places, 40));
    expect(settle).not.toHaveBeenCalled();
    say(result('i'));
    time += 2000;
    say(result('j'));
    expect(settle).toHaveBeenCalledTimes(1);
  });

  it('se o Veyvox não conseguir guardar, tenta de novo', () => {
    const { say, pass } = open(['ana', 'bia']);
    time += 30_000;
    settle.mockImplementationOnce(() => {
      throw new Error('banco ocupado');
    });
    say(result('1-1'));
    pass(3);
    expect(settle).toHaveBeenCalledTimes(2);
    expect(settle.mock.calls[1]).toEqual(settle.mock.calls[0]);
  });

  it('se o módulo parar, a sala recomeça e paga as partidas novas', () => {
    const { say, present, room } = open(['ana', 'bia']);
    present(['ana', 'bia'], 'play');
    time += 30_000;
    say(result('1-1'));
    say({ failed: 'demorou demais' });
    expect(room()).toMatchObject({ phase: 'lobby' });
    present(['ana', 'bia']);
    expect(tellSimulation).toHaveBeenLastCalledWith(expect.any(String), { type: 'names', names: { ana: 'Nome ana', bia: 'Nome bia' } });
    time += 30_000;
    say(result('1-1'));
    expect(settle).toHaveBeenCalledTimes(2);
    expect(settle.mock.calls[1]![0].roundId).not.toBe(settle.mock.calls[0]![0].roundId);
  });
});
