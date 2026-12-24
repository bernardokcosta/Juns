import {
  createMatch,
  eletroima,
  isMatchOver,
  settleRound,
  SIM_DT,
  type EletroimaEvent,
  type EletroimaState,
  type ImaBotMemory,
  type MatchState,
  type PlayerInput,
} from '@juns/engine';
import type { Contestant } from './roster';

export interface Pose {
  x: number;
  y: number;
  z: number;
}

/** Onde estava cada coisa em um passo da simulação. */
export interface Poses {
  players: Pose[];
  magnet: Pose;
  scraps: Map<number, Pose>;
}

export function posesOf(state: EletroimaState): Poses {
  const { players, magnet, scraps } = state;
  return {
    players: players.map((p) => ({ x: p.x, y: 0, z: p.z })),
    magnet: { x: magnet.x, y: magnet.y, z: magnet.z },
    scraps: new Map(scraps.map((s) => [s.id, { x: s.x, y: s.y, z: s.z }])),
  };
}

/** O que o desenho, o som e o placar precisam saber, seja a partida local ou pela rede. */
export interface PlaySession {
  readonly roster: readonly Contestant[];
  readonly match: MatchState;
  readonly state: EletroimaState;
  /** Posições do passo anterior, para o desenho ficar liso em qualquer taxa de quadros. */
  readonly previous: Poses;
  /** Fração do próximo passo já decorrida, de 0 a 1. */
  readonly alpha: number;
  /** Deslocamento somado ao desenho enquanto uma correção da rede desliza. */
  readonly correction?: Poses;
  /** Rodada encerrada e pontos já somados em `match`. */
  readonly settled: boolean;
  /** `read` é chamado uma vez por passo, para nenhum toque de botão se perder. */
  advance(dt: number, read: () => PlayerInput): EletroimaEvent[];
}

export interface SessionHooks {
  /** Entrada de uma pessoa que joga de outro computador. */
  remote?: (id: string) => PlayerInput;
  onStep?: (inputs: Readonly<Record<string, PlayerInput>>, events: readonly EletroimaEvent[]) => void;
}

/** A partida de verdade: roda a engine em passo fixo e decide o resultado. */
export class Session implements PlaySession {
  readonly match: MatchState;
  state!: EletroimaState;
  previous!: Poses;
  alpha = 0;
  settled = false;
  private bots = new Map<string, ImaBotMemory>();
  private accumulator = 0;

  constructor(
    readonly roster: readonly Contestant[],
    rounds: number,
    private readonly seed: number,
    private readonly hooks: SessionHooks = {},
  ) {
    this.match = createMatch(
      roster.map((c) => c.id),
      rounds,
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
    this.state = eletroima.create(
      this.roster.map((c) => c.id),
      this.roundSeed,
    );
    this.bots.clear();
    this.accumulator = 0;
    this.alpha = 0;
    this.settled = false;
    this.previous = posesOf(this.state);
  }

  private inputFor(c: Contestant, read: () => PlayerInput): PlayerInput {
    if (!c.bot) return c.you ? read() : this.hooks.remote!(c.id);
    let memory = this.bots.get(c.id);
    if (!memory) {
      memory = eletroima.createBot(`${this.roundSeed}:${c.id}`);
      this.bots.set(c.id, memory);
    }
    return eletroima.botInput(this.state, c.id, memory);
  }

  advance(dt: number, read: () => PlayerInput): EletroimaEvent[] {
    const all: EletroimaEvent[] = [];
    // Depois de uma pausa longa (aba escondida) não tenta recuperar o atraso.
    this.accumulator += Math.min(dt, 0.1);
    while (this.accumulator >= SIM_DT && !this.state.done) {
      this.accumulator -= SIM_DT;
      this.previous = posesOf(this.state);
      const inputs: Record<string, PlayerInput> = {};
      for (const c of this.roster) inputs[c.id] = this.inputFor(c, read);
      const events = eletroima.step(this.state, inputs);
      this.hooks.onStep?.(inputs, events);
      all.push(...events);
    }
    this.alpha = this.state.done ? 1 : Math.min(1, this.accumulator / SIM_DT);
    if (this.state.done && !this.settled) {
      this.settled = true;
      settleRound(this.match, eletroima.placements(this.state));
    }
    return all;
  }
}
