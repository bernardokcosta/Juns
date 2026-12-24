import { xpForPlace } from '@juns/engine/match';
import type { GameHostContext, GameRoomPhase, GameRoomSummary, VeyvoxGameServerPlugin } from './hostTypes';

export type * from './hostTypes';

/**
 * O lado do servidor do Veyvox: quem está em cada sala e de quem é o computador que roda a partida.
 * A partida em si vai de navegador para navegador, pelo canal da chamada, e nunca passa por aqui.
 *
 * Quem está com o jogo aberto lê o estado da sala a cada poucos segundos (`getState`), e isso conta como
 * presença: fechar o jogo não avisa ninguém. Se o anfitrião some, a sala passa para quem está há mais tempo.
 */

const MAX_PLAYERS = 6;
/** Sem ler a sala por este tempo, a pessoa saiu. */
const SILENCE_LIMIT = 20_000;
/** Basta este silêncio quando ela também saiu da voz, ou quando alguém na sala já não a vê. */
const SILENCE_CONFIRMED = 7_000;
/** O jogo ainda está abrindo no computador de quem criou a sala. */
const OPENING_LIMIT = 60_000;
/** Nenhum minijogo termina antes disto; o que vier mais depressa não paga XP. */
const SHORTEST_GAME = 8_000;
const PHASES: readonly unknown[] = ['lobby', 'playing', 'finished'] satisfies GameRoomPhase[];

interface Room {
  id: string;
  channelId: string;
  hostId: string;
  hostName: string | null;
  phase: GameRoomPhase;
  /** Última leitura de cada pessoa, em ordem de chegada. */
  seen: Map<string, number>;
  /** Todos que já passaram pela sala: só eles podem receber XP. */
  known: Set<string>;
  paid: Set<string>;
  paidAt: number;
}

export interface RoomState {
  hostId: string;
}

/** A mensagem é um código de erro do Veyvox, que chega assim a quem chamou. */
const refuse = (code: 'game_room_not_found' | 'invalid_body') => new Error(code);

interface Result {
  userId: string;
  place: number;
}

function readResults(raw: unknown, count: number, known: ReadonlySet<string>): Result[] | null {
  if (!Array.isArray(raw) || raw.length < 2 || raw.length > count) return null;
  const users = new Set<string>();
  const places = new Set<number>();
  const results: Result[] = [];
  for (const item of raw as unknown[]) {
    if (typeof item !== 'object' || item === null) return null;
    const { userId, place } = item as Record<string, unknown>;
    if (typeof userId !== 'string' || !known.has(userId) || users.has(userId)) return null;
    if (!Number.isInteger(place) || (place as number) < 1 || (place as number) > count || places.has(place as number)) return null;
    users.add(userId);
    places.add(place as number);
    results.push({ userId, place: place as number });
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

  function nameOf(channelId: string, userId: string): string | null {
    const spaceId = host.getChannelSpaceId(channelId);
    const profile = spaceId ? host.getProfiles(spaceId, [userId])[userId] : undefined;
    return profile ? (profile.nickname ?? profile.displayName ?? profile.username) : null;
  }

  const changed = (room: Room) => host.notifyChannel(room.channelId, room.id, true);

  function touch(room: Room, userId: string): void {
    const fresh = !room.seen.has(userId);
    room.seen.set(userId, now());
    room.known.add(userId);
    if (fresh) changed(room);
  }

  function remove(room: Room, userId: string): void {
    if (!room.seen.delete(userId)) return;
    const next = room.seen.keys().next();
    if (next.done) rooms.delete(room.id);
    else if (room.hostId === userId) {
      room.hostId = next.value;
      room.hostName = nameOf(room.channelId, next.value);
      // A partida estava no computador de quem saiu.
      room.phase = 'lobby';
    }
    changed(room);
  }

  function pay(room: Room, body: Record<string, unknown>): void {
    const { key, count } = body;
    if (typeof key !== 'string' || !/^[\w-]{1,40}$/.test(key)) throw refuse('invalid_body');
    if (!Number.isInteger(count) || (count as number) < 2 || (count as number) > MAX_PLAYERS) throw refuse('invalid_body');
    const results = readResults(body.results, count as number, room.known);
    if (!results) throw refuse('invalid_body');
    if (room.paid.has(key)) return;
    const spaceId = host.getChannelSpaceId(room.channelId);
    if (!spaceId || now() - room.paidAt < SHORTEST_GAME) {
      host.log.warn('JUNS: minijogo sem XP', { roomId: room.id, key });
      return;
    }
    host.progression.settleRound({
      roundId: `${room.id}:${key}`,
      spaceId,
      channelId: room.channelId,
      scoringVersion: 1,
      finishedAt: now(),
      // O XP sai da colocação, com a conta da engine: o navegador não escolhe quanto ganha.
      participants: results.map(({ userId, place }) => ({
        userId,
        place,
        score: null,
        xp: xpForPlace(place, count as number),
        outcome: 'completed',
      })),
    });
    room.paid.add(key);
    room.paidAt = now();
  }

  return {
    createRoom(channelId, userId) {
      const room: Room = {
        id: crypto.randomUUID(),
        channelId,
        hostId: userId,
        hostName: nameOf(channelId, userId),
        phase: 'lobby',
        seen: new Map([[userId, now() + OPENING_LIMIT - SILENCE_LIMIT]]),
        known: new Set([userId]),
        paid: new Set(),
        paidAt: now(),
      };
      rooms.set(room.id, room);
      return { roomId: room.id, result: { hostId: room.hostId } satisfies RoomState };
    },

    /** `missing` é quem o navegador deixou de ver na sala: o anfitrião que fechou o jogo. */
    getState(roomId, channelId, userId, query) {
      const room = find(roomId, channelId);
      touch(room, userId);
      const { missing } = query;
      if (missing === room.hostId && missing !== userId && now() - room.seen.get(missing)! > SILENCE_CONFIRMED) {
        remove(room, missing);
      }
      return { hostId: room.hostId } satisfies RoomState;
    },

    handleCommand(roomId, channelId, userId, raw) {
      const room = find(roomId, channelId);
      if (typeof raw !== 'object' || raw === null) throw refuse('invalid_body');
      const body = raw as Record<string, unknown>;
      if (body.type === 'leave') {
        remove(room, userId);
        return { hostId: room.hostId } satisfies RoomState;
      }
      touch(room, userId);
      // Quem acabou de perder a sala ainda pode mandar algo: vale o que o servidor diz.
      if (room.hostId === userId) {
        if (body.type === 'phase') {
          if (!PHASES.includes(body.phase)) throw refuse('invalid_body');
          if (room.phase !== body.phase) {
            room.phase = body.phase as GameRoomPhase;
            changed(room);
          }
        } else if (body.type === 'result') pay(room, body);
        else throw refuse('invalid_body');
      }
      return { hostId: room.hostId } satisfies RoomState;
    },

    listRooms(channelId) {
      return [...rooms.values()]
        .filter((room) => room.channelId === channelId)
        .map((room) => ({
          roomId: room.id,
          gameId: host.gameId,
          version: host.version,
          phase: room.phase,
          playerCount: Math.min(MAX_PLAYERS, room.seen.size),
          maxPlayers: MAX_PLAYERS,
          hostId: room.hostId,
          hostName: room.hostName,
        } satisfies GameRoomSummary));
    },

    hasActiveRooms: () => rooms.size > 0,

    tick() {
      for (const room of [...rooms.values()]) {
        for (const [userId, seen] of [...room.seen]) {
          const silence = now() - seen;
          if (silence > SILENCE_LIMIT || (silence > SILENCE_CONFIRMED && !host.isUserInVoice(room.channelId, userId))) {
            remove(room, userId);
          }
        }
      }
    },

    dispose() {
      rooms.clear();
    },
  };
}
