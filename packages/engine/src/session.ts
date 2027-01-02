import { about, MINIGAME_IDS, SIM_HZ } from './about';
import { Rules } from './module';
import type { AnyEvent, AnyState, EletroimaState, LinhaState, MatchPlan, MatchView, MinigameId, PlayerInput, TriagemState } from './types';

/** O que a tela mostra em um quadro. O mesmo objeto é reescrito a cada quadro: quem quiser guardar algo copia. */
export interface Frame {
  state: AnyState;
  /** Segundos de cartaz que faltam antes de a rodada começar a andar. */
  hold: number;
  /** A rodada acabou. Só em uma partida local: na sala, quem diz é o servidor. */
  settled: boolean;
  /** Segundos sem notícia do servidor. */
  quiet: number;
  events: readonly AnyEvent[];
}

/** O que se mediu da rede, para a bancada. Distâncias em metros, tempos em passos. */
export interface NetStats {
  corrections: number[];
  behind: number[];
  ahead: number[];
  snapshots: number;
  bytes: number;
  largest: number;
  blind: number;
  starved: number;
}

export interface LocalSetup {
  plan: MatchPlan;
  players: number;
  /** O lugar da pessoa, ou null se só houver bots. */
  you: number | null;
  seed: string;
  /** Mostra o cartaz antes de cada minijogo. */
  poster: boolean;
}

export interface NetSetup {
  round: number;
  minigame: MinigameId;
  players: number;
  you: number | null;
  /** Segundos de cartaz. */
  hold: number;
  /** Segundos à frente da sala em que a pessoa começa, ou null sem uma medida da rede. */
  lead: number | null;
}

/** Números antes do estado: cartaz, fim, silêncio e dois próprios do minijogo. */
const HEAD = 5;
const EVENT = 5;
/** O lugar de um tiro vem em milímetros. */
const MILLIMETERS = new Set(['x', 'y', 'z']);
const NONE: readonly AnyEvent[] = [];

type Bag = Record<string, number | boolean | string>;

interface Field {
  name: string;
  flag: boolean;
}

const fieldsOf = (names: string[]): Field[] => names.map((n) => (n.endsWith('?') ? { name: n.slice(0, -1), flag: true } : { name: n, flag: false }));

/** Uma partida que o módulo calcula ou prevê. O tempo entra em segundos, de um relógio que só anda para a frente. */
export class RulesSession {
  private readonly rules = new Rules();
  private fields!: { state: Field[]; player: Field[] };
  private readonly shown: Frame & { events: readonly AnyEvent[] };
  private current!: MinigameId;

  private constructor(
    open: (rules: Rules) => MinigameId,
    private readonly players: number,
  ) {
    this.shown = { state: undefined as unknown as AnyState, hold: 0, settled: false, quiet: 0, events: NONE };
    this.shape(open(this.rules));
  }

  static local(setup: LocalSetup): RulesSession {
    return new RulesSession((rules) => {
      const [, length] = rules.writeText(JSON.stringify(setup));
      if (!rules.go.page_local(length)) throw new Error('partida inválida');
      return rules.readJson<MatchView>(rules.go.page_party()).games[0]!.id;
    }, setup.players);
  }

  static net({ round, minigame, players, you, hold, lead }: NetSetup): RulesSession {
    return new RulesSession((rules) => {
      rules.go.page_net(round, MINIGAME_IDS.indexOf(minigame), players, you ?? -1, hold, lead ?? NaN);
      return minigame;
    }, players);
  }

  /** Um estado novo, com a forma do minijogo. */
  private shape(minigame: MinigameId): void {
    const names = this.rules.readJson<{ state: string[]; player: string[] }>(this.rules.go.page_names());
    this.current = minigame;
    this.fields = { state: fieldsOf(names.state), player: fieldsOf(names.player) };
    this.shown.state = { phase: about.games[minigame].phases[0], players: Array.from({ length: this.players }, () => ({})) } as unknown as AnyState;
    if (minigame === 'linha') (this.shown.state as LinhaState).order = Array.from({ length: this.players }, (_, i) => i);
  }

  get minigame(): MinigameId {
    return this.current;
  }

  /** Há mais um passo para dar às `now`? */
  due(now: number): boolean {
    return this.rules.go.page_due(now * SIM_HZ) !== 0;
  }

  step(input: Readonly<PlayerInput>, now: number): void {
    const buttons = (input.action ? 1 : 0) + (input.push ? 2 : 0);
    this.rules.go.page_step(now * SIM_HZ, input.moveX, input.moveZ, input.aim ?? NaN, input.tilt, buttons);
  }

  /** O que contar ao servidor sobre os últimos passos: vazio se não for hora. Só vale até a próxima chamada. */
  packet(): Uint8Array {
    const { go } = this.rules;
    const length = go.page_tell();
    return this.rules.view(go.page_text(), length);
  }

  receive(bytes: Uint8Array, now: number): boolean {
    this.rules.write(bytes);
    return this.rules.go.page_receive(bytes.length, now * SIM_HZ) !== 0;
  }

  /** A partida como deve aparecer às `now`, e o que aconteceu desde o último quadro. */
  draw(now: number): Frame {
    this.rules.go.page_draw(now * SIM_HZ);
    const { numbers, offset } = this.rules.shown();
    const { shown, fields } = this;
    shown.hold = numbers[offset]!;
    shown.settled = numbers[offset + 1] !== 0;
    shown.quiet = numbers[offset + 2]!;
    this.extras(numbers[offset + 3]!, numbers[offset + 4]!);

    let at = offset + HEAD;
    const phases = about.games[this.current].phases;
    const state = shown.state as unknown as Bag;
    for (const { name, flag } of fields.state) {
      const value = numbers[at++]!;
      if (name === 'phase') state.phase = phases[value]!;
      else if (name.startsWith('order')) (shown.state as LinhaState).order[Number(name[5])] = value;
      else state[name] = flag ? value !== 0 : value;
    }
    for (const player of shown.state.players as unknown as Bag[]) {
      for (const { name, flag } of fields.player) {
        const value = numbers[at++]!;
        player[name] = flag ? value !== 0 : value;
      }
    }
    const count = numbers[at++]!;
    shown.events = count === 0 ? NONE : Array.from({ length: count }, (_, i) => this.event(numbers, at + i * EVENT));
    return shown;
  }

  private extras(a: number, b: number): void {
    if (this.current === 'eletroima') (this.shown.state as EletroimaState).dread = a;
    else if (this.current === 'triagem') (this.shown.state as TriagemState).travelSeen = a;
    else {
      const state = this.shown.state as LinhaState;
      state.aimYaw = a;
      state.aimPitch = b;
    }
  }

  private event(numbers: Float64Array, at: number): AnyEvent {
    const [type, names] = about.events[numbers[at]!]!;
    const event: Bag = { type };
    names.forEach((name, i) => {
      const value = numbers[at + 1 + i]!;
      if (name === 'phase') event.phase = about.games[this.current].phases[value]!;
      else if (name === 'ok') event.ok = value !== 0;
      else event[name] = MILLIMETERS.has(name) ? value / 1000 : value;
    });
    return event as AnyEvent;
  }

  /** Onde bate um tiro nesta direção, com todos onde estão na tela. */
  trace(yaw: number, pitch: number, out: { x: number; y: number; z: number }): void {
    this.rules.go.page_trace(yaw, pitch);
    const { numbers, offset } = this.rules.shown();
    out.x = numbers[offset]!;
    out.y = numbers[offset + 1]!;
    out.z = numbers[offset + 2]!;
  }

  /** Altura do corpo de alguém na tela: em pé, abaixado ou no chão. */
  height(player: number): number {
    return this.rules.go.page_height(player);
  }

  // Só em uma partida local.

  get match(): MatchView {
    return this.rules.readJson<MatchView>(this.rules.go.page_party());
  }

  nextRound(): void {
    this.rules.go.page_next_round();
    const { games, next } = this.match;
    this.shape(games[next.game]!.id);
  }

  /** Encurta ou segura o cartaz. */
  setHold(seconds: number): void {
    this.rules.go.page_hold(seconds);
  }

  /** O que se mediu desde a última pergunta. A primeira só liga a medida, e devolve null. */
  stats(): NetStats | null {
    return this.rules.readJson<NetStats | null>(this.rules.go.page_stats());
  }
}
