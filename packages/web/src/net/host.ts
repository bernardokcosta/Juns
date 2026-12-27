import {
  closedGame,
  gameStandings,
  MAX_PLAYERS,
  MINIGAMES,
  packInput,
  round3,
  type AnyEvent,
  type PlayerInput,
} from '@juns/engine';
import { packLook, readLook, type Look } from '../game/look';
import { drawGames, type MatchPlan } from '../game/plan';
import { botNames, contestant, type Contestant } from '../game/roster';
import { Session, type PlaySession } from '../game/session';
import { encode } from './bytes';
import { InputQueue } from './inputQueue';
import { NetError, type Link, type Network } from './link';
import {
  newCode,
  PROTOCOL,
  readInputs,
  readToHost,
  writeSnapshot,
  type RoomInfo,
  type RoomPhase,
  type SeatInfo,
  type ToGuest,
} from './protocol';

/** Colocação de um minijogo que fechou, só de quem tem conta e jogou até o fim. */
export interface GameResult {
  /** Diferente a cada minijogo, para o XP não ser pago duas vezes. */
  key: string;
  /** Quantos jogaram, com os bots. */
  count: number;
  places: [account: string, place: number][];
}

export interface RoomListener {
  /** Mudou a sala, a fase ou a conexão. */
  changed(): void;
  /** Começou uma rodada: troque o que está na tela por esta sessão. */
  round(session: PlaySession): void;
  /** Fechou um minijogo. Só o anfitrião avisa. */
  closed?(result: GameResult): void;
}

/** Passos entre um retrato da partida e o próximo, se a rede de quem recebe aguentar: um por passo, 60 por segundo. */
const SNAPSHOT_EVERY = 1;
/** Pelo servidor da chamada, metade: com mais pacotes o canal dele enfileira, e tudo atrasa. */
const SNAPSHOT_EVERY_RELAYED = 2;
/** Passos em que um acontecimento segue de carona nos retratos: uns doze, que não se perdem todos. */
const REPEAT_NEWS = 24;
export const PING_EVERY = 2;
/** Sem nenhum sinal por este tempo, a conexão é dada como perdida. */
export const SILENCE_LIMIT = 8;
/** Quem conecta tem este tempo para se apresentar. */
const HELLO_LIMIT = 8;

interface Member {
  id: string;
  /** Conta da pessoa, nas redes que têm. */
  account?: string;
  name: string;
  seat: number;
  /** Nulo enquanto a pessoa não montou a própria aparência. */
  look: Look | null;
  token: string;
  link: Link | null;
  queue: InputQueue;
  silence: number;
  /** Passos desde o último retrato que saiu para esta pessoa. */
  waited: number;
}

const rounded = (event: AnyEvent): object =>
  Object.fromEntries(Object.entries(event).map(([key, v]: [string, unknown]) => [key, typeof v === 'number' ? round3(v) : v]));

/** O computador de quem criou a sala: roda a partida e manda o resultado para os outros. */
export class HostRoom {
  readonly role = 'host' as const;
  code = '';
  phase: RoomPhase = 'lobby';
  session: Session | null = null;
  readonly youId = 'p0';
  private members: Member[];
  private readonly strangers = new Map<Link, number>();
  private server: { close(): void } | null = null;
  private wanted: number;
  private nextId = 1;
  round = 0;
  private pingIn = PING_EVERY;
  private closed = false;
  private readonly key = newCode();
  /** Comandos do último passo, quando há um retrato por mandar. */
  private fresh: Readonly<Record<string, PlayerInput>> | null = null;
  /** Quantas coisas já aconteceram na rodada, e as últimas delas, em bytes. */
  private told = 0;
  private news: { bytes: Uint8Array; until: number }[] = [];

  constructor(
    private readonly network: Network,
    name: string,
    look: Look | null,
    count: number,
    private plan: MatchPlan,
    private readonly listener: RoomListener,
  ) {
    this.wanted = count;
    this.members = [
      { id: this.youId, account: network.me?.id, name, seat: 0, look, token: '', link: null, queue: new InputQueue(), silence: 0, waited: 0 },
    ];
  }

  async open(): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const code = newCode();
      try {
        const server = await this.network.host(code, (link) => this.accept(link));
        if (this.closed) {
          server.close();
          return;
        }
        this.server = server;
        this.code = code;
        this.listener.changed();
        return;
      } catch (error) {
        if (!(error instanceof NetError) || error.reason !== 'code-taken' || attempt >= 3) throw error;
      }
    }
  }

  get info(): RoomInfo {
    return {
      code: this.code,
      phase: this.phase,
      count: this.count,
      plan: this.plan,
      hostId: this.youId,
      members: this.members
        .map((m) => ({ id: m.id, name: m.name, seat: m.seat, online: m.id === this.youId || m.link !== null }))
        .sort((a, b) => a.seat - b.seat),
    };
  }

  /** Nunca menos lugares do que pessoas. */
  get count(): number {
    return Math.max(2, this.wanted, this.members.length);
  }

  setCount(count: number): void {
    this.wanted = Math.min(MAX_PLAYERS, count);
    this.announce();
  }

  setPlan(plan: MatchPlan): void {
    this.plan = plan;
    this.announce();
  }

  setLook(look: Look): void {
    this.members.find((m) => m.id === this.youId)!.look = look;
  }

  // Entrada e saída de pessoas

  private accept(link: Link): void {
    if (this.closed) {
      link.close();
      return;
    }
    this.strangers.set(link, 0);
    link.onMessage = (raw) => this.receive(link, raw);
    link.onFast = (raw) => {
      const member = this.members.find((m) => m.link === link);
      const packet = member && readInputs(raw);
      if (!packet) return;
      member.silence = 0;
      if (packet.round === this.round) member.queue.push(packet.first, packet.inputs);
    };
    link.onClose = () => this.drop(link);
  }

  private receive(link: Link, raw: unknown): void {
    const message = readToHost(raw);
    if (!message) return;
    const member = this.members.find((m) => m.link === link);
    if (member) {
      member.silence = 0;
      if (message.type === 'bye') {
        this.drop(link);
        link.close();
      }
      // Vale a partir da próxima partida.
      if (message.type === 'look') member.look = readLook(message.look);
      return;
    }
    if (message.type !== 'hello' || !this.strangers.has(link)) return;
    this.strangers.delete(link);
    if (message.version !== PROTOCOL) return this.refuse(link, 'version');

    // Onde a rede garante quem é, o que a pessoa diz de si não conta.
    const { who } = link;
    const token = who?.id ?? message.token;
    const name = who?.name ?? message.name;
    const known = this.members.find((m) => m.token === token && m.id !== this.youId);
    if (known) {
      // Voltou depois de cair, ou abriu de novo antes de a queda ser notada.
      const old = known.link;
      known.link = null;
      old?.close();
      known.name = name;
      known.look = readLook(message.look);
      this.admit(known, link);
      return;
    }
    if (this.members.length >= MAX_PLAYERS) return this.refuse(link, 'full');
    const used = new Set(this.members.map((m) => m.seat));
    const seat = Array.from({ length: MAX_PLAYERS }, (_, i) => i).find((i) => !used.has(i))!;
    const fresh: Member = {
      id: `p${this.nextId++}`,
      account: who?.id,
      name,
      seat,
      look: readLook(message.look),
      token,
      link: null,
      queue: new InputQueue(),
      silence: 0,
      waited: 0,
    };
    this.members.push(fresh);
    this.admit(fresh, link);
  }

  private refuse(link: Link, reason: 'full' | 'version'): void {
    link.send({ type: 'reject', reason } satisfies ToGuest);
    // Quem foi recusado fecha a conexão; se não fechar, o limite de silêncio fecha.
    this.strangers.set(link, 0);
  }

  private admit(member: Member, link: Link): void {
    member.link = link;
    member.silence = 0;
    member.queue = new InputQueue();
    this.takeOver(member.id, false);
    this.tell(member, { type: 'welcome', you: member.id });
    this.announce();
    if (this.session && this.phase !== 'lobby') {
      this.tell(member, this.roundMessage());
      if (this.phase !== 'play') this.tell(member, { type: 'result', round: this.round, match: this.session.match });
    }
  }

  private drop(link: Link): void {
    this.strangers.delete(link);
    const member = this.members.find((m) => m.link === link);
    if (!member) return;
    member.link = null;
    const playing = this.session?.roster.some((c) => c.id === member.id) && this.phase !== 'lobby';
    // No meio da partida o lugar fica guardado e um bot assume.
    if (playing) this.takeOver(member.id, true);
    else this.members = this.members.filter((m) => m !== member);
    this.announce();
  }

  private takeOver(id: string, bot: boolean): void {
    const seat = this.session?.roster.find((c) => c.id === id);
    if (seat) seat.bot = bot;
  }

  // Partida

  start(): void {
    this.members = this.members.filter((m) => m.id === this.youId || m.link);
    const bots = botNames(this.members.map((m) => m.name));
    const used = new Set(this.members.map((m) => m.seat));
    const free = Array.from({ length: MAX_PLAYERS }, (_, i) => i).filter((i) => !used.has(i));
    const roster: Contestant[] = this.members.map((m) => contestant(m.id, m.name, m.seat, false, m.id === this.youId, m.look ?? undefined));
    for (let i = 0; roster.length < this.count; i++) {
      roster.push(contestant(`bot-${free[i]!}`, bots[i]!, free[i]!, true, false));
    }
    roster.sort((a, b) => a.seat - b.seat);
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!;
    this.session = new Session(roster, drawGames(this.plan, seed), seed, {
      poster: true,
      remote: (id) => this.members.find((m) => m.id === id)!.queue.take(),
      onStep: (inputs, events) => this.afterStep(inputs, events),
    });
    this.beginRound();
  }

  nextRound(): void {
    if (!this.session || this.phase !== 'round') return;
    this.session.startRound();
    this.beginRound();
  }

  private beginRound(): void {
    this.round++;
    this.fresh = null;
    this.told = 0;
    this.news = [];
    this.phase = 'play';
    for (const m of this.members) m.queue = new InputQueue();
    this.announce();
    this.broadcast(this.roundMessage());
    this.listener.round(this.session!);
  }

  toLobby(): void {
    this.phase = 'lobby';
    this.session = null;
    this.members = this.members.filter((m) => m.id === this.youId || m.link);
    this.announce();
  }

  private roundMessage(): ToGuest {
    const session = this.session!;
    const seats: SeatInfo[] = session.roster.map((c) => ({ id: c.id, name: c.name, seat: c.seat, bot: c.bot, look: packLook(c.look) }));
    return {
      type: 'round',
      round: this.round,
      minigame: session.minigame,
      seed: session.roundSeed,
      seats,
      match: session.match,
      tick: session.state.tick,
      hold: session.hold,
    };
  }

  private afterStep(inputs: Readonly<Record<string, PlayerInput>>, events: readonly AnyEvent[]): void {
    const session = this.session!;
    // Quem só assiste também manda entradas: consumir mantém a conta de atraso dele certa.
    for (const m of this.members) if (m.link && !(m.id in inputs)) m.queue.take();
    // As fases o convidado calcula sozinho.
    const news = events.filter((e) => e.type !== 'phase');
    const { tick } = session.state;
    this.news = this.news.filter((n) => n.until > tick);
    if (news.length > 0) {
      this.broadcast({ type: 'events', round: this.round, first: this.told + 1, events: news });
      this.told += news.length;
      for (const e of news) this.news.push({ bytes: encode(rounded(e)), until: tick + REPEAT_NEWS });
    }
    for (const m of this.members) m.waited++;
    this.fresh = inputs;
  }

  /** Um quadro lento anda vários passos de uma vez: só o último vira retrato, porque os outros já nasceriam velhos. */
  private sendSnapshots(): void {
    const { fresh, session } = this;
    if (!fresh || !session) return;
    const every = (m: Member) => (m.link?.direct ? SNAPSHOT_EVERY : SNAPSHOT_EVERY_RELAYED);
    const due = this.members.filter((m) => m.link && (m.waited >= every(m) || session.state.done));
    if (due.length === 0) return;
    this.fresh = null;
    const state = MINIGAMES[session.minigame].pack(session.state);
    const packed = session.roster.map((c) => packInput(fresh[c.id]!));
    const acks = this.members.filter((m) => m.link).map((m) => ({ id: m.id, ack: m.queue.ack }));
    const packet = writeSnapshot(this.round, acks, packed, state, this.told - this.news.length + 1, this.news.map((n) => n.bytes));
    const links = due.map((m) => m.link!);
    // Quem tem a rede lenta recebe menos retratos, sempre o mais novo, sem atrasar os outros.
    const sent = this.network.cast?.(links, packet) ?? links.filter((link) => link.sendFast(packet));
    for (const m of due) if (sent.includes(m.link!)) m.waited = Math.min(every(m) - 1, m.waited - every(m));
  }

  /** Chamado a cada quadro, depois de a sessão avançar. */
  update(dt: number): void {
    if (this.closed) return;
    this.sendSnapshots();
    if (this.phase === 'play' && this.session?.settled) {
      this.phase = this.session.matchOver ? 'final' : 'round';
      this.broadcast({ type: 'result', round: this.round, match: this.session.match });
      this.announce();
      if (closedGame(this.session.match)) this.listener.closed?.(this.result(this.session));
    }
    this.pingIn -= dt;
    if (this.pingIn <= 0) {
      this.pingIn = PING_EVERY;
      this.broadcast({ type: 'ping' });
    }
    for (const m of [...this.members]) {
      if (!m.link) continue;
      m.silence += dt;
      if (m.silence > SILENCE_LIMIT) {
        const { link } = m;
        this.drop(link);
        link.close();
      }
    }
    for (const [link, waited] of [...this.strangers]) {
      if (waited + dt < HELLO_LIMIT) this.strangers.set(link, waited + dt);
      else {
        this.strangers.delete(link);
        link.close();
      }
    }
  }

  private result(session: Session): GameResult {
    const places = gameStandings(session.match).flatMap(({ id }, i): [string, number][] => {
      const account = this.members.find((m) => m.id === id)?.account;
      return account && !session.roster.find((c) => c.id === id)!.bot ? [[account, i + 1]] : [];
    });
    return { key: `${this.key}-${this.round}`, count: session.roster.length, places };
  }

  private tell(member: Member, message: ToGuest): void {
    member.link?.send(message);
  }

  private broadcast(message: ToGuest): void {
    for (const m of this.members) this.tell(m, message);
  }

  private announce(): void {
    this.broadcast({ type: 'room', room: this.info });
    this.listener.changed();
  }

  close(): void {
    if (this.closed) return;
    this.broadcast({ type: 'bye' });
    this.closed = true;
    const links = [...this.members.flatMap((m) => m.link ?? []), ...this.strangers.keys()];
    const server = this.server;
    // Dá tempo de o "bye" sair antes de derrubar a conexão.
    setTimeout(() => {
      for (const link of links) link.close();
      server?.close();
    }, 300);
  }
}
