import { MAX_GAME_ROUNDS, MAX_PLAYERS, MIN_PLAYERS, MINIGAME_IDS, type MatchPlan, type MatchView, type MinigameId, type Standing } from '@juns/engine';
import { presetLook, readLook, type Look } from '../game/look';
import { readPlan } from '../game/plan';
import { NAME_LENGTH } from '../game/roster';

/**
 * As mensagens garantidas da sala. Quem as escreve é o módulo das regras (`packages/engine/rules/room.rs`); no Pages,
 * porém, ele roda no computador de outra pessoa, e o que chega de lá passa por aqui antes de valer.
 */

export type RoomPhase = 'lobby' | 'play' | 'round' | 'final';

export interface MemberInfo {
  id: string;
  name: string;
  seat: number;
  online: boolean;
}

export interface RoomInfo {
  phase: RoomPhase;
  /** Lugares na partida; os que sobram viram bots. */
  count: number;
  plan: MatchPlan;
  /** Quem manda na sala. */
  hostId: string;
  members: MemberInfo[];
}

export interface SeatInfo {
  id: string;
  /** Vazio para um bot: cada página o chama no próprio idioma. */
  name: string;
  seat: number;
  bot: boolean;
  look: Look;
}

export interface RoundInfo {
  round: number;
  minigame: MinigameId;
  /** Segundos de cartaz. */
  hold: number;
  seats: SeatInfo[];
  match: MatchView;
}

export function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  // Tira controles e marcas invisíveis, que quebrariam o placar.
  const name = raw.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...name].slice(0, NAME_LENGTH).join('').trim() || fallback;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;

export function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

export function cleanCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);
}

type Bag = Record<string, unknown>;

/** O que não encaixa lança um erro, e a mensagem inteira é descartada. */
function bag(raw: unknown): Bag {
  if (typeof raw !== 'object' || raw === null) throw new Error('objeto');
  return raw as Bag;
}

function int(raw: unknown, low: number, high: number): number {
  if (!Number.isInteger(raw) || (raw as number) < low || (raw as number) > high) throw new Error('número');
  return raw as number;
}

function list(raw: unknown, low: number, high: number): unknown[] {
  if (!Array.isArray(raw) || raw.length < low || raw.length > high) throw new Error('lista');
  return raw;
}

function text(raw: unknown, max: number): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > max) throw new Error('texto');
  return raw;
}

function oneOf<T>(raw: unknown, all: readonly T[]): T {
  if (!all.includes(raw as T)) throw new Error('opção');
  return raw as T;
}

const attempt = <T>(read: () => T): T | null => {
  try {
    return read();
  } catch {
    return null;
  }
};

const PHASES: readonly RoomPhase[] = ['lobby', 'play', 'round', 'final'];

export const readRoom = (raw: unknown): RoomInfo | null =>
  attempt(() => {
    const r = bag(raw);
    const plan = readPlan(r.plan);
    if (!plan) throw new Error('plano');
    return {
      phase: oneOf(r.phase, PHASES),
      count: int(r.count, MIN_PLAYERS, MAX_PLAYERS),
      plan,
      hostId: text(r.hostId, 40),
      members: list(r.members, 1, MAX_PLAYERS).map((v) => {
        const m = bag(v);
        return { id: text(m.id, 40), name: cleanName(m.name, '?'), seat: int(m.seat, 0, MAX_PLAYERS - 1), online: m.online === true };
      }),
    };
  });

const MOST_ROUNDS = MAX_GAME_ROUNDS * MINIGAME_IDS.length;

function standing(raw: unknown, players: number): Standing {
  const p = bag(raw);
  return {
    xp: int(p.xp, 0, 10_000),
    wins: int(p.wins, 0, 100),
    points: int(p.points, 0, 1000),
    lastPlace: int(p.lastPlace, 0, players),
    lastPoints: int(p.lastPoints, 0, players),
    gained: int(p.gained, 0, 100),
  };
}

export const readMatch = (raw: unknown, players: number): MatchView | null =>
  attempt(() => {
    const m = bag(raw);
    const games = list(m.games, 1, MINIGAME_IDS.length).map((v) => ({ id: oneOf(bag(v).id, MINIGAME_IDS), rounds: int(bag(v).rounds, 1, MAX_GAME_ROUNDS) }));
    const spot = (v: unknown) => ({ game: int(bag(v).game, 0, games.length - 1), round: int(bag(v).round, 0, MAX_GAME_ROUNDS - 1) });
    const order = (v: unknown) => {
      const all = list(v, players, players).map((i) => int(i, 0, players - 1));
      if (new Set(all).size !== players) throw new Error('ordem');
      return all;
    };
    return {
      games,
      finished: int(m.finished, 0, MOST_ROUNDS),
      players: list(m.players, players, players).map((p) => standing(p, players)),
      next: spot(m.next),
      last: spot(m.last),
      over: m.over === true,
      closed: m.closed === true,
      inGame: order(m.inGame),
      table: order(m.table),
    };
  });

export const readRound = (raw: unknown): RoundInfo | null =>
  attempt(() => {
    const r = bag(raw);
    const seats = list(r.seats, MIN_PLAYERS, MAX_PLAYERS).map((v) => {
      const s = bag(v);
      const seat = int(s.seat, 0, MAX_PLAYERS - 1);
      return { id: text(s.id, 40), name: cleanName(s.name, ''), seat, bot: s.bot === true, look: readLook(s.look) ?? presetLook(seat) };
    });
    const match = readMatch(r.match, seats.length);
    if (!match) throw new Error('partida');
    const hold = typeof r.hold === 'number' ? Math.max(0, Math.min(10, r.hold)) : 0;
    return { round: int(r.round, 1, 1e9), minigame: oneOf(r.minigame, MINIGAME_IDS), hold, seats, match };
  });
