import { readInt, readList, readNumber, round3 } from '../wire';
import { LINHA_PHASES, type LinhaEvent, type LinhaPlayer, type LinhaState } from './sim';

const BIG = Number.MAX_SAFE_INTEGER;
/** A mira precisa de mais casas: a 40 m um milésimo já são 4 cm. */
const round5 = (n: number) => Math.round(n * 100_000) / 100_000 + 0;

export function packLinha(state: LinhaState): unknown {
  return [
    state.tick,
    state.done ? 1 : 0,
    state.rng,
    LINHA_PHASES.indexOf(state.phase),
    round3(state.t),
    round3(state.duration),
    state.order,
    state.turn,
    round5(state.yaw),
    round5(state.pitch),
    round3(state.reload),
    state.arrived,
    state.winner,
    state.players.map((p) => [
      round3(p.x),
      round3(p.z),
      round3(p.walkX),
      round3(p.walkZ),
      round3(p.face),
      (p.alive ? 1 : 0) | (p.prevAction ? 2 : 0) | (p.hurt ? 4 : 0) | (p.prevPush ? 8 : 0),
      round3(p.low),
      round3(p.dive),
      round3(p.down),
      round3(p.coolIn),
      p.points,
      round3(p.reach),
      round3(p.progress),
      round3(p.knockX),
      round3(p.knockZ),
      round3(p.stun),
      round3(p.pushIn),
    ]),
  ];
}

function readPlayer(data: unknown, id: string): LinhaPlayer {
  const p = readList(data, 17);
  const flags = readInt(p[5], 0, 15);
  return {
    id,
    x: readNumber(p[0]),
    z: readNumber(p[1]),
    walkX: readNumber(p[2]),
    walkZ: readNumber(p[3]),
    face: readNumber(p[4]),
    alive: (flags & 1) !== 0,
    prevAction: (flags & 2) !== 0,
    hurt: (flags & 4) !== 0,
    prevPush: (flags & 8) !== 0,
    low: readNumber(p[6]),
    dive: readNumber(p[7]),
    down: readNumber(p[8]),
    coolIn: readNumber(p[9]),
    points: readInt(p[10], 0, 1000),
    reach: readNumber(p[11]),
    progress: readNumber(p[12]),
    knockX: readNumber(p[13]),
    knockZ: readNumber(p[14]),
    stun: readNumber(p[15]),
    pushIn: readNumber(p[16]),
  };
}

export function unpackLinha(data: unknown, playerIds: readonly string[]): LinhaState {
  const d = readList(data, 14);
  const last = playerIds.length - 1;
  const order = readList(d[6], playerIds.length).map((v) => readInt(v, 0, last));
  if (new Set(order).size !== order.length) throw new Error('pacote inválido: ordem');
  const phase = LINHA_PHASES[readInt(d[3], 0, LINHA_PHASES.length - 1)]!;
  return {
    tick: readInt(d[0], 0, BIG),
    done: d[1] === 1,
    rng: readInt(d[2], -BIG, BIG),
    phase,
    t: readNumber(d[4]),
    duration: readNumber(d[5]),
    order,
    turn: readInt(d[7], 0, last),
    yaw: readNumber(d[8]),
    pitch: readNumber(d[9]),
    reload: readNumber(d[10]),
    arrived: readInt(d[11], -1, last),
    winner: readInt(d[12], phase === 'over' ? 0 : -1, last),
    players: readList(d[13], playerIds.length).map((p, i) => readPlayer(p, playerIds[i]!)),
  };
}

const SOLO_EVENTS = ['dive', 'push', 'wound', 'hit', 'boom', 'arrive', 'cleared', 'win'] as const;

export function readLinhaEvent(data: unknown, players: number): LinhaEvent | null {
  const e = data as Record<string, unknown>;
  const player = readInt(e.player, 0, players - 1);
  if (e.type === 'shot') return { type: 'shot', player, x: readNumber(e.x), y: readNumber(e.y), z: readNumber(e.z) };
  if (e.type === 'shove') return { type: 'shove', player, target: readInt(e.target, 0, players - 1) };
  const solo = SOLO_EVENTS.find((type) => type === e.type);
  return solo ? { type: solo, player } : null;
}
