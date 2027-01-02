import { RulesSession, type AnyEvent, type AnyState, type Frame, type MatchPlan, type MatchView, type MinigameId, type PlayerInput } from '@juns/engine';
import { pageNow, type RoomClock } from '../net/link';
import type { Contestant } from './roster';

/** Lido uma vez por passo, para nenhum toque de botão se perder. */
export type ReadInput = () => Readonly<PlayerInput>;

/** O que o desenho, o som e o placar precisam saber, seja a partida só desta página ou de uma sala. */
export interface PlaySession {
  readonly roster: readonly Contestant[];
  readonly match: MatchView;
  readonly minigame: MinigameId;
  /** A partida como deve aparecer na tela agora. O mesmo objeto é reescrito a cada quadro. */
  readonly state: AnyState;
  /** Segundos de cartaz que faltam antes de a rodada começar a andar. */
  readonly hold: number;
  /** Rodada encerrada e XP já somado em `match`. */
  readonly settled: boolean;
  /** Segundos sem notícia do servidor. */
  readonly quiet: number;
  /** Anda `dt` segundos, até as `now` desta página, e devolve o que aconteceu desde a última chamada. */
  advance(dt: number, read: ReadInput, now: number): readonly AnyEvent[];
  /** Onde bate um tiro nesta direção, com todos onde estão na tela. */
  trace(yaw: number, pitch: number, out: { x: number; y: number; z: number }): void;
  /** Altura do corpo de alguém na tela. */
  height(player: number): number;
}

const seatOf = (roster: readonly Contestant[]): number | null => {
  const you = roster.findIndex((c) => c.you);
  return you < 0 ? null : you;
};

/** O que é igual nas duas: o que está na tela. */
abstract class Shown {
  protected shown: Frame;

  constructor(
    protected readonly rules: RulesSession,
    readonly roster: readonly Contestant[],
  ) {
    this.shown = rules.draw(0);
  }

  get minigame(): MinigameId {
    return this.rules.minigame;
  }
  get state(): AnyState {
    return this.shown.state;
  }
  get hold(): number {
    return this.shown.hold;
  }
  get quiet(): number {
    return this.shown.quiet;
  }

  trace(yaw: number, pitch: number, out: { x: number; y: number; z: number }): void {
    this.rules.trace(yaw, pitch, out);
  }
  height(player: number): number {
    return this.rules.height(player);
  }
}

/** Uma partida contra bots, calculada nesta página. O relógio dela para quando o jogo pausa. */
export class LocalSession extends Shown implements PlaySession {
  match: MatchView;
  private clock = 0;

  constructor(roster: readonly Contestant[], plan: MatchPlan, { poster = false, seed = crypto.randomUUID() as string } = {}) {
    super(RulesSession.local({ plan, players: roster.length, you: seatOf(roster), seed, poster }), roster);
    this.match = this.rules.match;
  }

  get settled(): boolean {
    return this.shown.settled;
  }

  startRound(): void {
    this.rules.nextRound();
    this.match = this.rules.match;
    this.shown = this.rules.draw(this.clock);
  }

  /** Encurta ou segura o cartaz. */
  setHold(seconds: number): void {
    this.rules.setHold(seconds);
    this.shown.hold = seconds;
  }

  advance(dt: number, read: ReadInput): readonly AnyEvent[] {
    this.clock += dt;
    while (this.rules.due(this.clock)) this.rules.step(read(), this.clock);
    const { settled } = this.shown;
    this.shown = this.rules.draw(this.clock);
    if (this.shown.settled !== settled) this.match = this.rules.match;
    return this.shown.events;
  }
}

/**
 * Uma rodada calculada pela sala. Aqui só se prevê a própria pessoa e se desenha o que chega. Os passos seguem o relógio
 * da sala, que anda mesmo com a aba escondida.
 */
export class NetSession extends Shown implements PlaySession {
  settled = false;
  /** Quando chegou o último pacote, na hora desta página. */
  heardAt = pageNow();

  constructor(
    readonly round: number,
    minigame: MinigameId,
    roster: readonly Contestant[],
    public match: MatchView,
    hold: number,
    private readonly clock: RoomClock,
    private readonly send: (bytes: Uint8Array) => void,
  ) {
    super(RulesSession.net({ round, minigame, players: roster.length, you: seatOf(roster), hold, lead: clock.lead() }), roster);
  }

  receive(bytes: Uint8Array): void {
    this.heardAt = pageNow();
    this.rules.receive(bytes, this.clock.now());
  }

  /**
   * Dá os passos que já estão na hora e os conta à sala. Não espera o quadro: entre dois deles cabem vários.
   * Vários de uma vez cabem em um pacote. Um para cada, depois de uma travada, entupiria a rede.
   */
  pump(read: ReadInput, until = this.clock.now()): void {
    let steps = 0;
    for (; this.rules.due(until); steps++) this.rules.step(read(), this.clock.now());
    if (steps === 0) return;
    const packet = this.rules.packet();
    if (packet.length > 0) this.send(packet);
  }

  advance(_dt: number, read: ReadInput, now: number): readonly AnyEvent[] {
    const roomNow = this.clock.now() + (now - pageNow());
    this.pump(read, roomNow);
    this.shown = this.rules.draw(roomNow);
    return this.shown.events;
  }

  /** A sala deu o resultado da rodada. */
  finish(match: MatchView): void {
    this.match = match;
    this.settled = true;
  }

  /** O que se mediu da rede, para a bancada. */
  stats(): ReturnType<RulesSession['stats']> {
    return this.rules.stats();
  }
}
