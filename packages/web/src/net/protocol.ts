import {
  isMinigameId,
  MAX_GAME_ROUNDS,
  MINIGAME_IDS,
  MINIGAMES,
  readInt,
  readList,
  unpackInput,
  type AnyEvent,
  type MatchGame,
  type MatchState,
  type MinigameId,
  type PackedInput,
  type PlayerInput,
} from '@juns/engine';
import { readPlan, type MatchPlan } from '../game/plan';
import { presetLook, readLook, type Look } from '../game/look';
import { NAME_LENGTH } from '../game/roster';
import { decode, encode, join, type Bytes } from './bytes';

/** Muda quando versões diferentes do jogo deixam de se entender. */
export const PROTOCOL = 10;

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
  plan: MatchPlan;
  hostId: string;
  members: MemberInfo[];
}

export interface SeatInfo {
  id: string;
  name: string;
  seat: number;
  bot: boolean;
  /** Aparência, como em `packLook`. */
  look: number[];
}

export type RejectReason = 'full' | 'version';

/** Anfitrião para convidado, com entrega garantida e em ordem. */
export type ToGuest =
  | { type: 'welcome'; you: string }
  | { type: 'reject'; reason: RejectReason }
  | { type: 'room'; room: RoomInfo }
  | {
      type: 'round';
      round: number;
      minigame: MinigameId;
      seed: string;
      seats: SeatInfo[];
      match: MatchState;
      tick: number;
      hold: number;
    }
  /** `first` é o número do primeiro deles na rodada. */
  | { type: 'events'; round: number; first: number; events: AnyEvent[] }
  | { type: 'result'; round: number; match: MatchState }
  | { type: 'ping' }
  | { type: 'bye' };

/** Convidado para anfitrião, com entrega garantida e em ordem. */
export type ToHost =
  /** Sem aparência própria, vale a do lugar na mesa. */
  | { type: 'hello'; version: number; token: string; name: string; look: number[] | null }
  | { type: 'look'; look: number[] }
  | { type: 'ping' }
  | { type: 'bye' };

/** Canal rápido: pode perder pacotes, o próximo já traz tudo de novo. */
export interface SnapshotPacket {
  round: number;
  /** Última entrada deste convidado que já entrou na conta. */
  ack: number;
  inputs: PackedInput[];
  state: unknown;
  /** O que aconteceu há pouco, repetido em cada retrato: o canal garantido trava quando um pacote se perde. */
  first: number;
  events: unknown[];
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
  if (m.type === 'look') return readLook(m.look) && { type: 'look', look: m.look as number[] };
  if (m.type !== 'hello' || typeof m.version !== 'number') return null;
  if (typeof m.token !== 'string' || m.token.length < 8 || m.token.length > 64) return null;
  return { type: 'hello', version: m.version, token: m.token, name: cleanName(m.name, '?'), look: readLook(m.look) && (m.look as number[]) };
}

/** Quase sempre a pessoa segura a mesma direção: repetições vão como um número só. */
export function writeInputs(round: number, first: number, inputs: readonly PackedInput[]): Bytes {
  const list: (PackedInput | number)[] = [];
  let before = '';
  for (const input of inputs) {
    const text = input.join();
    const end = list.length - 1;
    if (text !== before) list.push(input);
    else if (typeof list[end] === 'number') list[end]++;
    else list.push(1);
    before = text;
  }
  return encode(round, first, list);
}

function readRuns(raw: unknown): PlayerInput[] {
  const inputs: PlayerInput[] = [];
  for (const item of readList(raw, 0, MAX_INPUTS_PER_PACKET)) {
    const last = inputs.at(-1);
    if (typeof item !== 'number') inputs.push(unpackInput(item));
    else if (last) for (let i = readInt(item, 1, MAX_INPUTS_PER_PACKET); i > 0; i--) inputs.push(last);
    if (inputs.length > MAX_INPUTS_PER_PACKET) throw new Error('entradas demais');
  }
  return inputs;
}

export function readInputs(raw: unknown): InputPacket | null {
  try {
    const [round, first, list] = readList(decode(raw), 3);
    return {
      round: readInt(round, 0, 1e9),
      first: readInt(first, 1, 1e9),
      inputs: readRuns(list),
    };
  } catch {
    return null;
  }
}

/** Um retrato maior que isto não cabe em um pacote do canal rápido. */
const MAX_SNAPSHOT = 1150;

const memberNumber = (id: string): number => Number(id.slice(1));

/**
 * O mesmo retrato serve a todos os convidados: `acks` diz a cada um até onde as entradas dele já contaram.
 * `news` são os acontecimentos já em bytes. Os que não couberem vão só pelo canal garantido.
 */
export function writeSnapshot(
  round: number,
  acks: readonly { id: string; ack: number }[],
  inputs: readonly PackedInput[],
  state: unknown,
  first: number,
  news: readonly Uint8Array[],
): Bytes {
  const parts: Uint8Array[] = [encode(round, acks.flatMap(({ id, ack }) => [memberNumber(id), ack]), inputs, state, first)];
  let size = parts[0]!.length;
  for (const bytes of news) {
    size += bytes.length;
    if (size > MAX_SNAPSHOT) break;
    parts.push(bytes);
  }
  return join(parts);
}

export function readSnapshot(raw: unknown, youId: string): SnapshotPacket | null {
  try {
    const [round, acks, inputs, state, first, ...events] = readList(decode(raw), 5, 65);
    const list = readList(acks, 0, 24);
    const at = list.findIndex((id, i) => i % 2 === 0 && id === memberNumber(youId));
    // Sem o seu lugar na lista, o retrato não é para você.
    if (at < 0) return null;
    return {
      round: readInt(round, 0, 1e9),
      ack: readInt(list[at + 1], 0, 1e9),
      inputs: readList(inputs, 0, 12) as PackedInput[],
      state,
      first: readInt(first, 1, 1e9),
      events,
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

/** O desenho usa os índices direto, então um evento fora do esperado é descartado. */
export function readEvent(raw: unknown, minigame: MinigameId, players: number): AnyEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  try {
    return MINIGAMES[minigame].readEvent(raw, players);
  } catch {
    return null;
  }
}

export function readMatch(raw: unknown, ids: readonly string[]): MatchState | null {
  try {
    const m = raw as MatchState;
    const players = readList(m.players, ids.length).map((v, i) => {
      const p = v as MatchState['players'][number];
      if (p.id !== ids[i]) throw new Error('ordem');
      return {
        id: p.id,
        xp: readInt(p.xp, 0, 10_000),
        wins: readInt(p.wins, 0, 100),
        points: readInt(p.points, 0, 1000),
        lastPlace: readInt(p.lastPlace, 0, ids.length),
        gained: readInt(p.gained, 0, 100),
      };
    });
    const games = readList(m.games, 1, MINIGAME_IDS.length).map((v) => {
      const { id, rounds } = v as MatchGame;
      if (!isMinigameId(id)) throw new Error('minijogo');
      return { id, rounds: readInt(rounds, 1, MAX_GAME_ROUNDS) };
    });
    const total = games.reduce((sum, g) => sum + g.rounds, 0);
    return { games, finished: readInt(m.finished, 0, total), players };
  } catch {
    return null;
  }
}

function readText(raw: unknown, max: number): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > max) throw new Error('texto');
  return raw;
}

export function readSeats(raw: unknown): (Omit<SeatInfo, 'look'> & { look: Look })[] | null {
  try {
    return readList(raw, 2, 6).map((v) => {
      const s = v as SeatInfo;
      const seat = readInt(s.seat, 0, 5);
      return { id: readText(s.id, 40), name: cleanName(s.name, '?'), seat, bot: s.bot === true, look: readLook(s.look) ?? presetLook(seat) };
    });
  } catch {
    return null;
  }
}

const PHASES: readonly RoomPhase[] = ['lobby', 'play', 'round', 'final'];

export function readRoom(raw: unknown): RoomInfo | null {
  try {
    const r = raw as RoomInfo;
    const plan = readPlan(r.plan);
    if (!PHASES.includes(r.phase) || !plan) return null;
    return {
      code: cleanCode(readText(r.code, 12)),
      phase: r.phase,
      count: readInt(r.count, 2, 6),
      plan,
      hostId: readText(r.hostId, 40),
      members: readList(r.members, 1, 6).map((v) => {
        const m = v as MemberInfo;
        return { id: readText(m.id, 40), name: cleanName(m.name, '?'), seat: readInt(m.seat, 0, 5), online: m.online === true };
      }),
    };
  } catch {
    return null;
  }
}
