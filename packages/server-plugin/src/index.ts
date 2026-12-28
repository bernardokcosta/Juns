import type { GameHostContext, GameRoomPhase, GameRoomSummary, GameRoundSettlementInput, VeyvoxGameServerPlugin } from './hostTypes';

export type * from './hostTypes';

/**
 * O lado do servidor do Veyvox: abre a sala, diz os nomes de quem entra e paga o XP. Quem está na sala, quem manda e
 * como a partida anda é o módulo das regras que decide (`packages/engine`), no mesmo servidor. Nada aqui vem do
 * navegador de alguém.
 */

const MAX_PLAYERS = 6;
/** O jogo ainda está abrindo no computador de quem criou a sala. */
const OPENING_LIMIT = 60_000;
/** Quem caiu ainda pode voltar: a sala vazia espera por este tempo. */
const EMPTY_LIMIT = 20_000;
/** Nenhum minijogo termina antes disto; o que vier mais depressa não paga XP. */
const SHORTEST_GAME = 8_000;
const MOST_XP = 100;
/** Se o Veyvox não conseguir guardar o XP, tenta de novo a cada `tick`, até este tanto de vezes. */
const MOST_TRIES = 30;
/** As fases do módulo, como o Veyvox as mostra. */
const PHASES: Readonly<Record<string, GameRoomPhase>> = { lobby: 'lobby', play: 'playing', round: 'playing', final: 'finished' };

interface Room {
  id: string;
  channelId: string;
  hostId: string;
  hostName: string | null;
  phase: GameRoomPhase;
  /** Quem está na sala agora. */
  people: string[];
  /** Quem disse que está saindo, enquanto o módulo ainda não percebeu. */
  leaving: Set<string>;
  /** Todos que já passaram por ela: só eles podem receber XP. */
  known: Set<string>;
  paid: Set<string>;
  paidAt: number;
  /** Rodadas que o Veyvox ainda não guardou, e quantas vezes já se tentou com a primeira. */
  owed: GameRoundSettlementInput[];
  tries: number;
  /** Quantas vezes o módulo recomeçou: as partidas dele voltam a contar do 1. */
  lives: number;
  /** Quando a sala vazia acaba. */
  endsAt: number;
}

export interface RoomState {
  hostId: string;
  phase: GameRoomPhase;
}

/** A mensagem é um código de erro do Veyvox, que chega assim a quem chamou. */
const refuse = (code: 'game_room_not_found' | 'invalid_body') => new Error(code);

const isObject = (raw: unknown): raw is Record<string, unknown> => typeof raw === 'object' && raw !== null;
const within = (n: unknown, low: number, high: number): n is number => Number.isInteger(n) && (n as number) >= low && (n as number) <= high;

interface Result {
  userId: string;
  place: number;
  xp: number;
}

/** O módulo é nosso, mas um engano nele não pode virar XP errado para sempre. */
function readResults(raw: unknown, count: number, known: ReadonlySet<string>): Result[] | null {
  if (!Array.isArray(raw) || raw.length > count) return null;
  const users = new Set<string>();
  const places = new Set<number>();
  const results: Result[] = [];
  for (const item of raw as unknown[]) {
    if (!isObject(item)) return null;
    const { userId, place, xp } = item;
    if (typeof userId !== 'string' || !known.has(userId) || users.has(userId)) return null;
    if (!within(place, 1, count) || places.has(place) || !within(xp, 0, MOST_XP)) return null;
    users.add(userId);
    places.add(place);
    results.push({ userId, place, xp });
  }
  return results;
}

export function createGamePlugin(host: GameHostContext, now: () => number = Date.now): VeyvoxGameServerPlugin {
  const rooms = new Map<string, Room>();

  function find(roomId: string, channelId: string): Room {
    const room = rooms.get(roomId);
    if (!room || room.channelId !== channelId) throw refuse('game_room_not_found');
    return room;
  }

  function namesOf(channelId: string, userIds: string[]): Record<string, string> {
    const spaceId = host.getChannelSpaceId(channelId);
    const profiles = spaceId && userIds.length > 0 ? host.getProfiles(spaceId, userIds) : {};
    return Object.fromEntries(Object.entries(profiles).map(([id, p]) => [id, p.nickname ?? p.displayName ?? p.username]));
  }

  const changed = (room: Room) => host.notifyChannel(room.channelId, room.id, true);
  const stateOf = ({ hostId, phase }: Room): RoomState => ({ hostId, phase });

  function meet(room: Room, message: Record<string, unknown>): void {
    const { people, host: hostId, phase } = message;
    if (!Array.isArray(people) || !people.every((id) => typeof id === 'string')) return;
    const before = JSON.stringify([room.people, room.hostId, room.phase]);
    const fresh = people.filter((id) => !room.known.has(id));
    if (room.people.length > 0 && people.length === 0) room.endsAt = now() + EMPTY_LIMIT;
    room.people = people;
    for (const id of room.leaving) if (!people.includes(id)) room.leaving.delete(id);
    for (const id of people) room.known.add(id);
    room.phase = PHASES[String(phase)] ?? room.phase;
    if (typeof hostId === 'string' && hostId !== room.hostId) {
      room.hostId = hostId;
      room.hostName = namesOf(room.channelId, [hostId])[hostId] ?? null;
    }
    if (fresh.length > 0) host.tellSimulation(room.id, { type: 'names', names: namesOf(room.channelId, fresh) });
    if (JSON.stringify([room.people, room.hostId, room.phase]) !== before) changed(room);
  }

  function pay(room: Room, message: Record<string, unknown>): void {
    const { key, count, places } = message;
    const results = within(count, 2, MAX_PLAYERS) ? readResults(places, count, room.known) : null;
    if (typeof key !== 'string' || !/^[\w-]{1,40}$/.test(key) || !results) {
      host.log.error('JUNS: resultado inválido', { roomId: room.id });
      return;
    }
    // Contra bots, sem mais ninguém, não há disputa.
    if (results.length < 2 || room.paid.has(key)) return;
    const spaceId = host.getChannelSpaceId(room.channelId);
    if (!spaceId || now() - room.paidAt < SHORTEST_GAME) {
      host.log.warn('JUNS: minijogo sem XP', { roomId: room.id, key });
      return;
    }
    room.owed.push({
      roundId: `${room.id}:${room.lives}-${key}`,
      spaceId,
      channelId: room.channelId,
      scoringVersion: 1,
      finishedAt: now(),
      participants: results.map(({ userId, place, xp }) => ({ userId, place, score: null, xp, outcome: 'completed' })),
    });
    room.paid.add(key);
    room.paidAt = now();
    settle(room);
  }

  function settle(room: Room): void {
    for (let round = room.owed[0]; round; round = room.owed[0]) {
      try {
        host.progression.settleRound(round);
      } catch (error) {
        if (++room.tries < MOST_TRIES) return;
        host.log.error('JUNS: XP perdido', { roundId: round.roundId, reason: String(error) });
      }
      room.owed.shift();
      room.tries = 0;
    }
  }

  return {
    createRoom(channelId, userId) {
      const room: Room = {
        id: crypto.randomUUID(),
        channelId,
        hostId: userId,
        hostName: namesOf(channelId, [userId])[userId] ?? null,
        phase: 'lobby',
        people: [],
        leaving: new Set(),
        known: new Set(),
        paid: new Set(),
        paidAt: now(),
        owed: [],
        tries: 0,
        lives: 1,
        endsAt: now() + OPENING_LIMIT,
      };
      rooms.set(room.id, room);
      // Quem soubesse a semente saberia o sorteio: ela só vai para o módulo.
      const simulation = { host: userId, seed: crypto.randomUUID(), accounts: true };
      return { roomId: room.id, result: stateOf(room), simulation };
    },

    getState(roomId, channelId) {
      return stateOf(find(roomId, channelId));
    },

    handleCommand(roomId, channelId, userId, raw) {
      const room = find(roomId, channelId);
      if (!isObject(raw) || raw.type !== 'leave') throw refuse('invalid_body');
      // O módulo percebe sozinho quem saiu. Só o último fecha a sala na hora, sem esperar que ele volte.
      room.leaving.add(userId);
      if (room.people.every((id) => room.leaving.has(id))) {
        rooms.delete(room.id);
        changed(room);
      }
      return stateOf(room);
    },

    handleSimulation(roomId, channelId, message) {
      const room = rooms.get(roomId);
      if (!room || room.channelId !== channelId || !isObject(message)) return;
      if ('failed' in message) {
        // O próximo a entrar abre o módulo de novo, com a sala vazia. 
        host.log.error('JUNS: as regras pararam', { roomId, reason: String(message.failed) });
        room.lives++;
        room.paid.clear();
        room.known.clear();
        meet(room, { people: [], phase: 'lobby' });
      } else if (message.type === 'people') meet(room, message);
      else if (message.type === 'result') pay(room, message);
    },

    listRooms(channelId) {
      return [...rooms.values()]
        .filter((room) => room.channelId === channelId)
        .map((room) => ({
          roomId: room.id,
          gameId: host.gameId,
          version: host.version,
          phase: room.phase,
          // Quem criou a sala já conta, com o jogo ainda abrindo.
          playerCount: Math.min(MAX_PLAYERS, Math.max(1, room.people.length)),
          maxPlayers: MAX_PLAYERS,
          hostId: room.hostId,
          hostName: room.hostName,
        } satisfies GameRoomSummary));
    },

    hasActiveRooms: () => rooms.size > 0,

    tick() {
      for (const room of [...rooms.values()]) {
        settle(room);
        if (room.people.length > 0 || now() < room.endsAt) continue;
        rooms.delete(room.id);
        changed(room);
      }
    },

    dispose() {
      rooms.clear();
    },
  };
}
