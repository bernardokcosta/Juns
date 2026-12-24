import { MAX_PLAYERS } from '../types';
import { readInt, readList, readNumber, round3 } from '../wire';
import { IMA_PHASES, type EletroimaEvent, type EletroimaState, type ImaPlayer } from './sim';

const BIG = Number.MAX_SAFE_INTEGER;

export function packEletroima(state: EletroimaState): unknown {
  return [
    state.tick,
    state.done ? 1 : 0,
    state.rng,
    IMA_PHASES.indexOf(state.phase),
    round3(state.t),
    round3(state.duration),
    state.cycle,
    state.holder,
    state.picked,
    state.winner,
    state.players.map((p) => [
      round3(p.x),
      round3(p.z),
      round3(p.walkX),
      round3(p.walkZ),
      round3(p.knockX),
      round3(p.knockZ),
      round3(p.face),
      (p.alive ? 1 : 0) | (p.prevAction ? 2 : 0),
      round3(p.stun),
      round3(p.lunge),
      round3(p.coolIn),
      round3(p.tired),
      round3(p.safeIn),
      p.place,
    ]),
  ];
}

function readPlayer(data: unknown, id: string): ImaPlayer {
  const p = readList(data, 14);
  const flags = readInt(p[7], 0, 3);
  return {
    id,
    x: readNumber(p[0]),
    z: readNumber(p[1]),
    walkX: readNumber(p[2]),
    walkZ: readNumber(p[3]),
    knockX: readNumber(p[4]),
    knockZ: readNumber(p[5]),
    face: readNumber(p[6]),
    alive: (flags & 1) !== 0,
    prevAction: (flags & 2) !== 0,
    stun: readNumber(p[8]),
    lunge: readNumber(p[9]),
    coolIn: readNumber(p[10]),
    tired: readNumber(p[11]),
    safeIn: readNumber(p[12]),
    place: readInt(p[13], 0, MAX_PLAYERS),
  };
}

export function unpackEletroima(data: unknown, playerIds: readonly string[]): EletroimaState {
  const d = readList(data, 11);
  const last = playerIds.length - 1;
  const phase = IMA_PHASES[readInt(d[3], 0, IMA_PHASES.length - 1)]!;
  // A engine usa estes índices direto: cada fase exige o seu.
  const holder = readInt(d[7], phase === 'chase' || phase === 'strike' ? 0 : -1, last);
  const picked = readInt(d[8], phase === 'pick' ? 0 : -1, last);
  return {
    tick: readInt(d[0], 0, BIG),
    done: d[1] === 1,
    rng: readInt(d[2], -BIG, BIG),
    phase,
    t: readNumber(d[4]),
    duration: readNumber(d[5]),
    cycle: readInt(d[6], 0, 10_000),
    holder,
    picked,
    winner: readInt(d[9], -1, last),
    players: readList(d[10], playerIds.length).map((p, i) => readPlayer(p, playerIds[i]!)),
  };
}

const SOLO_EVENTS = ['chosen', 'lunge', 'caught', 'win'] as const;

export function readImaEvent(data: unknown, players: number): EletroimaEvent | null {
  const e = data as Record<string, unknown>;
  const who = (v: unknown) => readInt(v, 0, players - 1);
  if (e.type === 'pass' || e.type === 'shove') return { type: e.type, player: who(e.player), target: who(e.target) };
  const solo = SOLO_EVENTS.find((type) => type === e.type);
  return solo ? { type: solo, player: who(e.player) } : null;
}
