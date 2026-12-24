import {
  readInt,
  readList,
  unpackInput,
  type EletroimaEvent,
  type MatchState,
  type PackedInput,
  type PlayerInput,
} from '@juns/engine';
import { NAME_LENGTH } from '../game/roster';

/** Muda quando versões diferentes do jogo deixam de se entender. */
export const PROTOCOL = 1;

export type RoomPhase = 'lobby' | 'play' | 'round' | 'final';

export interface MemberInfo {
  id: string;
  name: string;
  seat: number;
  online: boolean;
}

export interface RoomInfo {
  code: string;
  phase: RoomPhase;
  /** Lugares na partida; os que sobram viram bots. */
  count: number;
  hostId: string;
  members: MemberInfo[];
}

export interface SeatInfo {
  id: string;
  name: string;
  seat: number;
  bot: boolean;
}

export type RejectReason = 'full' | 'version';

/** Anfitrião para convidado, com entrega garantida e em ordem. */
export type ToGuest =
  | { type: 'welcome'; you: string }
  | { type: 'reject'; reason: RejectReason }
  | { type: 'room'; room: RoomInfo }
  | { type: 'round'; round: number; seed: string; seats: SeatInfo[]; match: MatchState; tick: number }
  | { type: 'events'; round: number; events: EletroimaEvent[] }
  | { type: 'result'; round: number; match: MatchState }
  | { type: 'ping' }
  | { type: 'bye' };

/** Convidado para anfitrião, com entrega garantida e em ordem. */
export type ToHost = { type: 'hello'; version: number; token: string; name: string } | { type: 'ping' } | { type: 'bye' };

/** Canal rápido: pode perder pacotes, o próximo já traz tudo de novo. */
export interface SnapshotPacket {
  round: number;
  /** Última entrada deste convidado que já entrou na conta. */
  ack: number;
  inputs: PackedInput[];
  state: unknown;
}

export interface InputPacket {
  round: number;
  /** Número da primeira entrada da lista; as outras vêm em sequência. */
  first: number;
  inputs: PlayerInput[];
}

export const MAX_INPUTS_PER_PACKET = 30;

export function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  // Tira controles e marcas invisíveis, que quebrariam o placar.
  const name = raw.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...name].slice(0, NAME_LENGTH).join('').trim() || fallback;
}

/** O anfitrião não confia em nada que chega: o que não encaixa vira null. */
export function readToHost(raw: unknown): ToHost | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const m = raw as Record<string, unknown>;
  if (m.type === 'ping' || m.type === 'bye') return { type: m.type };
  if (m.type !== 'hello' || typeof m.version !== 'number') return null;
  if (typeof m.token !== 'string' || m.token.length < 8 || m.token.length > 64) return null;
  return { type: 'hello', version: m.version, token: m.token, name: cleanName(m.name, 'Visita') };
}

export function writeInputs(round: number, first: number, inputs: readonly PackedInput[]): string {
  return JSON.stringify([round, first, inputs]);
}

export function readInputs(raw: unknown): InputPacket | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null;
  try {
    const [round, first, list] = readList(JSON.parse(raw), 3);
    return {
      round: readInt(round, 0, 1e9),
      first: readInt(first, 1, 1e9),
      inputs: readList(list, 0, MAX_INPUTS_PER_PACKET).map(unpackInput),
    };
  } catch {
    return null;
  }
}

export function writeSnapshot(round: number, ack: number, inputs: readonly PackedInput[], state: unknown): string {
  return JSON.stringify([round, ack, inputs, state]);
}

export function readSnapshot(raw: unknown): SnapshotPacket | null {
  if (typeof raw !== 'string') return null;
  try {
    const [round, ack, inputs, state] = readList(JSON.parse(raw), 4);
    return {
      round: readInt(round, 0, 1e9),
      ack: readInt(ack, 0, 1e9),
      inputs: readList(inputs, 0, 12) as PackedInput[],
      state,
    };
  } catch {
    return null;
  }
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

const SOLO_EVENTS = new Set(['pickup', 'throw', 'whiff', 'grab', 'slip', 'caught', 'win', 'strip']);

/** O desenho usa os índices direto, então um evento fora do esperado é descartado. */
export function readEvent(raw: unknown, players: number): EletroimaEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Record<string, unknown>;
  const who = (v: unknown) => readInt(v, 0, players - 1);
  const at = (v: unknown) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error('posição');
    return v;
  };
  try {
    if (e.type === 'stick') {
      return { type: 'stick', player: who(e.player), by: readInt(e.by, -1, players - 1), x: at(e.x), y: at(e.y), z: at(e.z) };
    }
    if (e.type === 'shove') return { type: 'shove', player: who(e.player), target: who(e.target), passed: e.passed === true };
    if (e.type === 'land') return { type: 'land', x: at(e.x), z: at(e.z) };
    if (e.type === 'release') return { type: 'release', players: readList(e.players, 0, players).map(who) };
    if (typeof e.type === 'string' && SOLO_EVENTS.has(e.type)) {
      return { ...(e as object), type: e.type, player: who(e.player) } as EletroimaEvent;
    }
  } catch {
    // Cai no null abaixo.
  }
  return null;
}

export function readMatch(raw: unknown, ids: readonly string[]): MatchState | null {
  try {
    const m = raw as MatchState;
    const players = readList(m.players, ids.length).map((v, i) => {
      const p = v as MatchState['players'][number];
      if (p.id !== ids[i]) throw new Error('ordem');
      return {
        id: p.id,
        points: readInt(p.points, 0, 1000),
        wins: readInt(p.wins, 0, 100),
        lastPlace: readInt(p.lastPlace, 0, ids.length),
      };
    });
    return { totalRounds: readInt(m.totalRounds, 1, 99), finished: readInt(m.finished, 0, 99), players };
  } catch {
    return null;
  }
}

function readText(raw: unknown, max: number): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > max) throw new Error('texto');
  return raw;
}

export function readSeats(raw: unknown): SeatInfo[] | null {
  try {
    return readList(raw, 2, 6).map((v) => {
      const s = v as SeatInfo;
      return { id: readText(s.id, 40), name: cleanName(s.name, 'Visita'), seat: readInt(s.seat, 0, 5), bot: s.bot === true };
    });
  } catch {
    return null;
  }
}

const PHASES: readonly RoomPhase[] = ['lobby', 'play', 'round', 'final'];

export function readRoom(raw: unknown): RoomInfo | null {
  try {
    const r = raw as RoomInfo;
    if (!PHASES.includes(r.phase)) return null;
    return {
      code: cleanCode(readText(r.code, 12)),
      phase: r.phase,
      count: readInt(r.count, 2, 6),
      hostId: readText(r.hostId, 40),
      members: readList(r.members, 1, 6).map((v) => {
        const m = v as MemberInfo;
        return { id: readText(m.id, 40), name: cleanName(m.name, 'Visita'), seat: readInt(m.seat, 0, 5), online: m.online === true };
      }),
    };
  } catch {
    return null;
  }
}
