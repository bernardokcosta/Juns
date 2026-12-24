import { MAX_PLAYERS } from '../types';
import { readInt, readList, readNumber, round3 } from '../wire';
import { MAX_STUCK, SCRAP_KINDS } from './constants';
import type { EletroimaState, ImaMagnet, ImaPlayer, ImaPost, ImaScrap, MagnetPhase } from './sim';

const PHASES: readonly MagnetPhase[] = ['intro', 'scavenge', 'aim', 'pull', 'dump'];
const MODES: readonly ImaScrap['mode'][] = ['fall', 'floor', 'fly', 'lift'];
const MAX_SCRAPS = 80;
const BIG = Number.MAX_SAFE_INTEGER;

export function packEletroima(state: EletroimaState): unknown {
  const m = state.magnet;
  return [
    state.tick,
    state.done ? 1 : 0,
    state.rng,
    state.nextScrapId,
    round3(state.nextDropIn),
    state.winner,
    round3(state.overFor),
    [
      PHASES.indexOf(m.phase),
      round3(m.t),
      round3(m.duration),
      m.cycle,
      round3(m.x),
      round3(m.y),
      round3(m.z),
      m.target,
      m.locked ? 1 : 0,
      m.caught,
      m.lifted,
      m.released ? 1 : 0,
    ],
    state.posts.map((p) => [round3(p.x), round3(p.z), p.up ? 1 : 0]),
    state.players.map((p) => [
      round3(p.x),
      round3(p.z),
      round3(p.walkX),
      round3(p.walkZ),
      round3(p.knockX),
      round3(p.knockZ),
      round3(p.face),
      (p.alive ? 1 : 0) | (p.prevAction ? 2 : 0),
      p.stuck.join(''),
      p.carry,
      p.post,
      round3(p.grip),
      round3(p.regrabIn),
      round3(p.stun),
      round3(p.shoveIn),
      round3(p.pull),
      p.place,
    ]),
    state.scraps.map((s) => [
      s.id,
      s.kind,
      MODES.indexOf(s.mode),
      round3(s.x),
      round3(s.y),
      round3(s.z),
      round3(s.vx),
      round3(s.vy),
      round3(s.vz),
      s.owner,
    ]),
  ];
}

function readStuck(value: unknown): number[] {
  if (typeof value !== 'string' || value.length > MAX_STUCK) throw new Error('pacote inválido: metal');
  return [...value].map((digit) => readInt(Number(digit), 0, SCRAP_KINDS - 1));
}

function readMagnet(data: unknown, players: number): ImaMagnet {
  const m = readList(data, 12);
  return {
    phase: PHASES[readInt(m[0], 0, PHASES.length - 1)]!,
    t: readNumber(m[1]),
    duration: readNumber(m[2]),
    cycle: readInt(m[3], 0, 10_000),
    x: readNumber(m[4]),
    y: readNumber(m[5]),
    z: readNumber(m[6]),
    target: readInt(m[7], -1, players - 1),
    locked: m[8] === 1,
    caught: readList(m[9], 0, players).map((i) => readInt(i, 0, players - 1)),
    lifted: readInt(m[10], 0, BIG),
    released: m[11] === 1,
  };
}

function readPost(data: unknown): ImaPost {
  const p = readList(data, 3);
  return { x: readNumber(p[0]), z: readNumber(p[1]), up: p[2] === 1 };
}

function readPlayer(data: unknown, id: string, posts: number): ImaPlayer {
  const p = readList(data, 17);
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
    stuck: readStuck(p[8]),
    carry: readInt(p[9], -1, SCRAP_KINDS - 1),
    post: readInt(p[10], -1, posts - 1),
    grip: readNumber(p[11]),
    regrabIn: readNumber(p[12]),
    stun: readNumber(p[13]),
    shoveIn: readNumber(p[14]),
    pull: readNumber(p[15]),
    prevAction: (flags & 2) !== 0,
    place: readInt(p[16], 0, MAX_PLAYERS),
  };
}

function readScrap(data: unknown, players: number): ImaScrap {
  const s = readList(data, 10);
  return {
    id: readInt(s[0], 1, BIG),
    kind: readInt(s[1], 0, SCRAP_KINDS - 1),
    mode: MODES[readInt(s[2], 0, MODES.length - 1)]!,
    x: readNumber(s[3]),
    y: readNumber(s[4]),
    z: readNumber(s[5]),
    vx: readNumber(s[6]),
    vy: readNumber(s[7]),
    vz: readNumber(s[8]),
    owner: readInt(s[9], -1, players - 1),
  };
}

export function unpackEletroima(data: unknown, playerIds: readonly string[]): EletroimaState {
  const d = readList(data, 11);
  const count = playerIds.length;
  const posts = readList(d[8], 0, MAX_PLAYERS).map(readPost);
  return {
    tick: readInt(d[0], 0, BIG),
    done: d[1] === 1,
    rng: readInt(d[2], -BIG, BIG),
    nextScrapId: readInt(d[3], 1, BIG),
    nextDropIn: readNumber(d[4]),
    winner: readInt(d[5], -1, count - 1),
    overFor: readNumber(d[6]),
    magnet: readMagnet(d[7], count),
    posts,
    players: readList(d[9], count).map((p, i) => readPlayer(p, playerIds[i]!, posts.length)),
    scraps: readList(d[10], 0, MAX_SCRAPS).map((s) => readScrap(s, count)),
  };
}
