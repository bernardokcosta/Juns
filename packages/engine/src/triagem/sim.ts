import { hashSeed, rand, randInt } from '../rng';
import { IDLE_INPUT, SIM_DT, type InputMap, type MinigameState, type PlayerInput } from '../types';
import * as C from './constants';

/**
 * Quadros se queimam, ferramentas passam. Quem erra três vezes vai para a fornalha.
 * A sequência é a mesma para todos, e a esteira só acelera.
 */
export const TRIAGEM_PHASES = ['ready', 'run', 'over'] as const;
export type TriagemPhase = (typeof TRIAGEM_PHASES)[number];

export interface TriagemPlayer {
  id: string;
  x: number;
  z: number;
  face: number;
  alive: boolean;
  /** Primeira peça ainda sem destino. */
  next: number;
  /** Um bit por peça já decidida, a mais recente no bit 0: 1 se caiu no fogo. */
  burnt: number;
  hits: number;
  errors: number;
  /** Quanto demorou para queimar, somado. Desempata. */
  pace: number;
  coolIn: number;
  /** Apertou com o quadro quase no alçapão: quanto ainda espera por ele. */
  wait: number;
  /** Passo em que foi para a fornalha. */
  fell: number;
  prevAction: boolean;
}

export interface TriagemState extends MinigameState {
  /** Semente das peças. Não muda durante a rodada. */
  rng: number;
  players: TriagemPlayer[];
  phase: TriagemPhase;
  t: number;
  duration: number;
  /** Quanto as esteiras já andaram. */
  travel: number;
  winner: number;
}

export type TriagemEvent =
  | { type: 'phase'; phase: TriagemPhase }
  /** O alçapão abriu com uma peça em cima. */
  | { type: 'burn'; player: number; item: number; ok: boolean }
  /** Alçapão aberto à toa. */
  | { type: 'pull'; player: number }
  /** Um quadro passou inteiro. */
  | { type: 'miss'; player: number; item: number }
  | { type: 'doom'; player: number }
  | { type: 'win'; player: number };

export interface Item {
  burn: boolean;
  /** De 0 a LOOKS - 1. */
  look: number;
}

const BLOCK = 6;
/** Só evita refazer a conta: o resultado depende apenas da semente. */
const blocks = new Map<string, Item[]>();

function blockOf(seed: number, index: number): Item[] {
  const key = `${seed}:${index}`;
  const known = blocks.get(key);
  if (known) return known;
  const holder = { rng: hashSeed(`peças:${key}`) };
  const kinds = Array.from({ length: BLOCK }, (_, i) => i % 2 === 0);
  // As duas primeiras ensinam: um quadro e depois uma ferramenta.
  for (let i = BLOCK - 1; i > (index === 0 ? 2 : 0); i--) {
    const j = randInt(holder, index === 0 ? 2 : 0, i);
    [kinds[i], kinds[j]] = [kinds[j]!, kinds[i]!];
  }
  // Cada bloco roda pelas aparências a partir de um ponto sorteado: nada se repete em seguida.
  const from = [randInt(holder, 0, C.FIRST_TRICK - 1), randInt(holder, 0, C.FIRST_TRICK - 1)];
  const items = kinds.map((burn, i) => {
    const trick = index * BLOCK + i >= C.TRICKS_AFTER && rand(holder) < C.TRICK_CHANCE;
    const usual = from[burn ? 0 : 1]!++ % C.FIRST_TRICK;
    return { burn, look: trick ? randInt(holder, C.FIRST_TRICK, C.LOOKS - 1) : usual };
  });
  if (blocks.size > 400) blocks.clear();
  blocks.set(key, items);
  return items;
}

export function itemAt(seed: number, k: number): Item {
  return blockOf(seed, Math.floor(k / BLOCK))[k % BLOCK]!;
}

/** Onde está o meio da peça `k` agora. */
export function itemZ(state: TriagemState, k: number): number {
  return C.GATE.from - C.HEAD_START + state.travel - k * C.SPACING;
}

/** 0 a 1: a esteira está disparando? */
export function surgeAt(t: number): number {
  const since = t - C.SURGE.first;
  if (since < 0) return 0;
  const at = since % C.SURGE.every;
  if (at > C.SURGE.seconds) return 0;
  return Math.min(1, at / 0.35, (C.SURGE.seconds - at) / 0.35);
}

/** Peças por segundo. */
export function rateAt(t: number): number {
  return (C.RATE + C.RATE_GROWTH * t) * (1 + C.SURGE.boost * surgeAt(t));
}

export function laneX(index: number, count: number): number {
  return (index - (count - 1) / 2) * C.LANE_WIDTH;
}

/** Lugar de cada pessoa: ao lado da esteira, e mais perto do fogo a cada erro. */
export function standAt(index: number, count: number, errors: number): { x: number; z: number; face: number } {
  return { x: laneX(index, count) - C.LEASH[Math.min(errors, C.MAX_ERRORS)]!, z: C.STAND_Z, face: Math.PI * 0.62 };
}

export function createTriagem(playerIds: readonly string[], seed: string | number): TriagemState {
  return {
    tick: 0,
    done: false,
    rng: hashSeed(seed),
    phase: 'ready',
    t: 0,
    duration: C.READY_SECONDS,
    travel: 0,
    winner: -1,
    players: playerIds.map((id, i) => ({
      id,
      ...standAt(i, playerIds.length, 0),
      alive: true,
      next: 0,
      burnt: 0,
      hits: 0,
      errors: 0,
      pace: 0,
      coolIn: 0,
      wait: 0,
      fell: 0,
      prevAction: false,
    })),
  };
}

function setPhase(state: TriagemState, phase: TriagemPhase, duration: number, events: TriagemEvent[]): void {
  state.phase = phase;
  state.t = 0;
  state.duration = duration;
  events.push({ type: 'phase', phase });
}

/** Dá destino à próxima peça. Só o anfitrião conta acerto e erro. */
function decide(state: TriagemState, index: number, burned: boolean, events: TriagemEvent[], decides: boolean): void {
  const p = state.players[index]!;
  const item = p.next++;
  const ok = itemAt(state.rng, item).burn === burned;
  p.burnt = ((p.burnt << 1) | (burned ? 1 : 0)) & 0xff;
  if (!p.alive) return;
  if (burned) events.push({ type: 'burn', player: index, item, ok });
  else if (!ok) events.push({ type: 'miss', player: index, item });
  if (!decides) return;
  if (ok) p.hits++;
  else p.errors++;
}

/** Nesta esteira ninguém mira: `aim` preenchido diz que a pessoa apertou com um quadro no alçapão. */
export function claimTriagem(state: TriagemState, index: number, input: PlayerInput): PlayerInput {
  const { next } = state.players[index]!;
  const seen = input.action && itemZ(state, next) >= C.GATE.from && itemAt(state.rng, next).burn;
  return { ...input, aim: seen ? 0 : null };
}

function stepPlayer(state: TriagemState, index: number, input: PlayerInput, events: TriagemEvent[], decides: boolean): void {
  const p = state.players[index]!;
  const pressed = input.action && !p.prevAction;
  p.prevAction = input.action;
  p.coolIn = Math.max(0, p.coolIn - SIM_DT);
  const speed = rateAt(state.t) * C.SPACING;
  const patience = input.aim === null ? C.EARLY : C.SEEN;
  const waiting = p.wait > 0;
  p.wait = Math.max(0, p.wait - SIM_DT);
  if (state.phase === 'run' && p.alive && (waiting || (pressed && p.coolIn <= 0))) {
    const at = itemZ(state, p.next);
    if (at >= C.GATE.from) {
      p.wait = 0;
      p.coolIn = C.COOLDOWN;
      if (decides) p.pace += Math.min(1, (at - C.GATE.from) / (C.GATE.to - C.GATE.from));
      decide(state, index, true, events, decides);
    } else if (!waiting && at + speed * patience >= C.GATE.from && itemAt(state.rng, p.next).burn) p.wait = patience + SIM_DT;
    else if (p.wait <= 0) {
      p.coolIn = C.COOLDOWN;
      events.push({ type: 'pull', player: index });
    }
  }
  const late = () => (state.phase === 'run' && itemAt(state.rng, p.next).burn ? speed * C.LATE : 0);
  while (itemZ(state, p.next) > C.GATE.to + late()) decide(state, index, false, events, decides);
}

/** Do melhor ao pior: quem durou mais, errou menos, acertou mais e foi mais rápido. */
function ranking(state: TriagemState): number[] {
  const last = (p: TriagemPlayer) => (p.alive ? Infinity : p.fell);
  return state.players
    .map((_, i) => i)
    .sort((i, j) => {
      const a = state.players[i]!;
      const b = state.players[j]!;
      if (last(a) !== last(b)) return last(b) - last(a);
      return a.errors - b.errors || b.hits - a.hits || a.pace - b.pace || i - j;
    });
}

/** Leva para o fogo quem errou demais. Se seriam todos juntos, o melhor deles é poupado. */
function judge(state: TriagemState, events: TriagemEvent[]): void {
  const order = ranking(state).filter((i) => state.players[i]!.alive);
  const doomed = order.filter((i) => state.players[i]!.errors >= C.MAX_ERRORS);
  if (doomed.length === order.length) doomed.shift();
  for (const i of doomed) {
    const p = state.players[i]!;
    p.alive = false;
    p.fell = state.tick;
    events.push({ type: 'doom', player: i });
  }
  if (order.length - doomed.length > 1 && state.t < state.duration) return;
  state.winner = ranking(state)[0]!;
  setPhase(state, 'over', C.OUTRO_SECONDS, events);
  events.push({ type: 'win', player: state.winner });
}

function advance(state: TriagemState, inputs: InputMap, decides: boolean): TriagemEvent[] {
  const events: TriagemEvent[] = [];
  if (state.done) return events;
  state.tick++;
  state.t += SIM_DT;
  if (state.phase === 'ready' && state.t >= state.duration) setPhase(state, 'run', C.RUN_SECONDS, events);
  if (state.phase === 'over') {
    if (decides && state.t >= state.duration) state.done = true;
    return events;
  }
  if (state.phase === 'run') state.travel += rateAt(state.t) * C.SPACING * SIM_DT;
  state.players.forEach((p, i) => {
    stepPlayer(state, i, inputs[p.id] ?? IDLE_INPUT, events, decides);
    Object.assign(p, standAt(i, state.players.length, p.errors));
  });
  if (decides && state.phase === 'run') judge(state, events);
  return events;
}

export function stepTriagem(state: TriagemState, inputs: InputMap): TriagemEvent[] {
  return advance(state, inputs, true);
}

/** O convidado vê o próprio alçapão abrir na hora, mas acerto, erro e morte vêm do anfitrião. */
export function predictTriagem(state: TriagemState, inputs: InputMap): TriagemEvent[] {
  return advance(state, inputs, false);
}

export function triagemPlacements(state: TriagemState): string[] {
  return ranking(state).map((i) => state.players[i]!.id);
}
