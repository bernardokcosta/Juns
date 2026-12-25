import {
  createMatch,
  isMatchOver,
  MINIGAMES,
  settleRound,
  SIM_DT,
  spotOf,
  type AnyEvent,
  type AnyState,
  type MatchGame,
  type MatchState,
  type MinigameId,
  type PlayerInput,
} from '@juns/engine';
import type { Contestant } from './roster';

export interface Pose {
  x: number;
  z: number;
}

/** Onde estava cada pessoa em um passo da simulação. */
export function posesOf(state: AnyState): Pose[] {
  return state.players.map((p) => ({ x: p.x, z: p.z }));
}

/** O que o desenho, o som e o placar precisam saber, seja a partida local ou pela rede. */
export interface PlaySession {
  readonly roster: readonly Contestant[];
  readonly match: MatchState;
  readonly minigame: MinigameId;
  readonly state: AnyState;
  /** Segundos de cartaz que faltam antes de a rodada começar a andar. */
  readonly hold: number;
  /** Posições do passo anterior, para o desenho ficar liso em qualquer taxa de quadros. */
  readonly previous: readonly Pose[];
  /** Fração do próximo passo já decorrida, de 0 a 1. */
  readonly alpha: number;
  /** Deslocamento somado ao desenho enquanto uma correção da rede desliza. */
  readonly correction?: readonly Pose[];
  /** Rodada encerrada e XP já somado em `match`. */
  readonly settled: boolean;
  /** `read` é chamado uma vez por passo, para nenhum toque de botão se perder. */
  advance(dt: number, read: () => PlayerInput): AnyEvent[];
}

/** Tempo do sorteio na tela, antes de o cartaz mostrar a regra. */
export const REEL_SECONDS = 2.2;

/** O cartaz aparece uma vez por minijogo. Com um só por sair, não há o que sortear. */
export function posterSeconds(match: MatchState): number {
  const { game, round } = spotOf(match, match.finished);
  if (round > 0) return 0;
  return (match.games.length - game > 1 ? REEL_SECONDS : 0) + 4.2;
}

export interface SessionHooks {
  /** Mostra o cartaz antes de cada minijogo. */
  poster?: boolean;
  /** Entrada de uma pessoa que joga de outro computador. */
  remote?: (id: string) => PlayerInput;
  onStep?: (inputs: Readonly<Record<string, PlayerInput>>, events: readonly AnyEvent[]) => void;
}

/** Na sala, um engasgo até este tanto é recuperado: o relógio dos outros não parou. */
export const LONGEST_FRAME = 0.25;

/** A partida de verdade: roda a engine em passo fixo e decide o resultado. */
export class Session implements PlaySession {
  readonly match: MatchState;
  minigame!: MinigameId;
  state!: AnyState;
  previous!: Pose[];
  hold = 0;
  alpha = 0;
  settled = false;
  private bots = new Map<string, unknown>();
  private accumulator = 0;

  constructor(
    readonly roster: readonly Contestant[],
    games: readonly MatchGame[],
    private readonly seed: number,
    private readonly hooks: SessionHooks = {},
  ) {
    this.match = createMatch(
      roster.map((c) => c.id),
      games,
    );
    this.startRound();
  }

  get matchOver(): boolean {
    return isMatchOver(this.match);
  }

  get roundSeed(): string {
    return `${this.seed}:${this.match.finished}`;
  }

  startRound(): void {
    this.minigame = spotOf(this.match, this.match.finished).id;
    this.state = MINIGAMES[this.minigame].create(
      this.roster.map((c) => c.id),
      this.roundSeed,
    );
    this.hold = this.hooks.poster ? posterSeconds(this.match) : 0;
    this.bots.clear();
    this.accumulator = 0;
    this.alpha = 0;
    this.settled = false;
    this.previous = posesOf(this.state);
  }

  private inputFor(c: Contestant, read: () => PlayerInput): PlayerInput {
    const minigame = MINIGAMES[this.minigame];
    if (!c.bot) {
      if (!c.you) return this.hooks.remote!(c.id);
      const input = read();
      return minigame.claim ? minigame.claim(this.state, this.roster.indexOf(c), input) : input;
    }
    let memory = this.bots.get(c.id);
    if (!memory) {
      memory = minigame.createBot(`${this.roundSeed}:${c.id}`);
      this.bots.set(c.id, memory);
    }
    return minigame.botInput(this.state, c.id, memory);
  }

  advance(dt: number, read: () => PlayerInput): AnyEvent[] {
    const all: AnyEvent[] = [];
    if (this.hold > 0) {
      this.hold = Math.max(0, this.hold - dt);
      return all;
    }
    const minigame = MINIGAMES[this.minigame];
    // Depois de uma pausa longa (aba escondida) não tenta recuperar o atraso.
    this.accumulator += Math.min(dt, this.hooks.remote ? LONGEST_FRAME : 0.1);
    while (this.accumulator >= SIM_DT && !this.state.done) {
      this.accumulator -= SIM_DT;
      this.previous = posesOf(this.state);
      const inputs: Record<string, PlayerInput> = {};
      for (const c of this.roster) inputs[c.id] = this.inputFor(c, read);
      const events = minigame.step(this.state, inputs);
      this.hooks.onStep?.(inputs, events);
      all.push(...events);
    }
    this.alpha = this.state.done ? 1 : Math.min(1, this.accumulator / SIM_DT);
    if (this.state.done && !this.settled) {
      this.settled = true;
      settleRound(this.match, minigame.placements(this.state));
    }
    return all;
  }
}
