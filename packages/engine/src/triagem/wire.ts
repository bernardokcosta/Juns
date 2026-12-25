import { readInt, readList, readNumber, round3 } from '../wire';
import * as C from './constants';
import { standAt, TRIAGEM_PHASES, type TriagemEvent, type TriagemPlayer, type TriagemState } from './sim';

const BIG = Number.MAX_SAFE_INTEGER;
const MANY = 10_000;

/** O lugar de cada um sai do número de erros, e as peças saem da semente: nada disso viaja. */
export function packTriagem(state: TriagemState): unknown {
  return [
    state.tick,
    state.done ? 1 : 0,
    state.rng,
    TRIAGEM_PHASES.indexOf(state.phase),
    round3(state.t),
    round3(state.duration),
    round3(state.travel),
    state.winner,
    state.players.map((p) => [
      (p.alive ? 1 : 0) | (p.prevAction ? 2 : 0),
      p.next,
      p.burnt,
      p.hits,
      p.errors,
      round3(p.pace),
      round3(p.coolIn),
      p.fell,
      round3(p.wait),
    ]),
  ];
}

function readPlayer(data: unknown, id: string, index: number, count: number): TriagemPlayer {
  const p = readList(data, 9);
  const flags = readInt(p[0], 0, 3);
  const errors = readInt(p[4], 0, C.MAX_ERRORS + 1);
  return {
    id,
    ...standAt(index, count, errors),
    alive: (flags & 1) !== 0,
    prevAction: (flags & 2) !== 0,
    next: readInt(p[1], 0, MANY),
    burnt: readInt(p[2], 0, 0xff),
    hits: readInt(p[3], 0, MANY),
    errors,
    pace: readNumber(p[5]),
    coolIn: readNumber(p[6]),
    fell: readInt(p[7], 0, BIG),
    wait: readNumber(p[8]),
  };
}

export function unpackTriagem(data: unknown, playerIds: readonly string[]): TriagemState {
  const d = readList(data, 9);
  const phase = TRIAGEM_PHASES[readInt(d[3], 0, TRIAGEM_PHASES.length - 1)]!;
  const travel = readNumber(d[6]);
  // Um valor absurdo faria o próximo passo decidir milhões de peças.
  if (travel < 0 || travel > MANY) throw new Error('pacote inválido: esteira');
  return {
    tick: readInt(d[0], 0, BIG),
    done: d[1] === 1,
    rng: readInt(d[2], -BIG, BIG),
    phase,
    t: readNumber(d[4]),
    duration: readNumber(d[5]),
    travel,
    winner: readInt(d[7], phase === 'over' ? 0 : -1, playerIds.length - 1),
    players: readList(d[8], playerIds.length).map((p, i) => readPlayer(p, playerIds[i]!, i, playerIds.length)),
  };
}

export function readTriagemEvent(data: unknown, players: number): TriagemEvent | null {
  const e = data as Record<string, unknown>;
  const player = readInt(e.player, 0, players - 1);
  switch (e.type) {
    case 'burn':
      return { type: 'burn', player, item: readInt(e.item, 0, MANY), ok: e.ok === true };
    case 'miss':
      return { type: 'miss', player, item: readInt(e.item, 0, MANY) };
    case 'pull':
    case 'doom':
    case 'win':
      return { type: e.type, player };
    default:
      return null;
  }
}
