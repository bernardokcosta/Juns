import { PROTOCOL, type MatchPlan } from '@juns/engine';
import { packLook, type Look } from '../game/look';
import { botNames, contestant } from '../game/roster';
import { NetSession } from '../game/session';
import { NetError, type Door, type Link } from './link';
import { readMatch, readRoom, readRound, type RoomInfo } from './protocol';

/** Segundos entre duas tentativas de voltar, e quanto a sala tem para responder. */
const RETRY_EVERY = 2;
const WELCOME_LIMIT = 10;
/** Uma rodada em andamento manda notícia o tempo todo: sem nenhuma por tanto tempo, a conexão morreu calada. */
const SILENCE_LIMIT = 6;

export type RoomEnd = 'full' | 'version' | 'host-left' | 'lost';
export type RoomStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

export interface RoomListener {
  /** Algo da sala mudou: quem está, quem manda, a fase ou a conexão. */
  changed(): void;
  round(session: NetSession): void;
}

export interface Visitor {
  name: string;
  /** Reconhece esta aba quando ela volta, onde não há contas. */
  token: string;
  look: Look | null;
  /** O que esta pessoa costuma escolher: vale se a sala for dela. */
  plan: MatchPlan;
  count: number;
}

/** Esta página dentro de uma sala. Quem decide tudo é o módulo do outro lado da conexão. */
export class RoomClient {
  status: RoomStatus = 'connecting';
  end: RoomEnd | null = null;
  info: RoomInfo | null = null;
  youId = '';
  session: NetSession | null = null;
  private link: Link | null = null;
  private trying = false;
  private ready = 0;
  /** Quando a conexão caiu, quando tentar de novo e até quando esperar a resposta da sala. */
  private lostAt = 0;
  private retryAt = 0;
  private answerBy = Infinity;
  private linkedAt = 0;
  private now = 0;
  private opened: { resolve: () => void; reject: (error: unknown) => void } | null = null;

  constructor(
    private readonly door: Door,
    private readonly me: Visitor,
    private readonly listener: RoomListener,
  ) {}

  get code(): string {
    return this.door.code;
  }

  /** Esta pessoa manda na sala. */
  get leads(): boolean {
    return this.info !== null && this.info.hostId === this.youId;
  }

  /** Termina quando a sala recebeu a pessoa. */
  async open(): Promise<void> {
    const link = await this.door.open();
    if (this.status === 'closed') {
      link.close();
      return;
    }
    await new Promise<void>((resolve, reject) => {
      this.opened = { resolve, reject };
      this.attach(link);
    });
  }

  private attach(link: Link): void {
    this.link = link;
    this.ready = 0;
    this.answerBy = this.now === 0 ? Infinity : this.now + WELCOME_LIMIT;
    link.onMessage = (raw) => {
      if (this.link === link) this.receive(raw as Record<string, unknown> | null);
    };
    link.onFast = (bytes) => {
      if (this.link === link) this.session?.receive(bytes);
    };
    link.onClose = () => {
      if (this.link === link) this.lose();
    };
    const { name, token, look, plan, count } = this.me;
    link.send({ type: 'hello', version: PROTOCOL, name, token, look: look && packLook(look), plan, count });
  }

  private receive(message: Record<string, unknown> | null): void {
    switch (message?.type) {
      case 'welcome':
        this.youId = String(message.you);
        this.status = 'open';
        this.linkedAt = this.now;
        this.answerBy = Infinity;
        this.opened?.resolve();
        this.opened = null;
        this.listener.changed();
        break;
      case 'reject':
        this.finish(message.reason === 'version' ? 'version' : 'full');
        break;
      case 'bye':
        this.finish('host-left');
        break;
      case 'room':
        this.info = readRoom(message.room) ?? this.info;
        if (this.info?.phase === 'lobby') this.session = null;
        this.listener.changed();
        break;
      case 'round':
        this.openRound(message);
        break;
      case 'result': {
        const { session } = this;
        const match = session && message.round === session.round ? readMatch(message.match, session.roster.length) : null;
        if (match) session!.finish(match);
        break;
      }
      default:
        break;
    }
  }

  private openRound(message: unknown): void {
    const info = readRound(message);
    if (!info) return;
    const { round, minigame, hold, seats, match } = info;
    // De volta no meio da rodada: a cena desta página já está montada, e continua.
    if (this.session?.round === round) return;
    // Os mesmos bots a partida inteira, e outros na seguinte.
    const names = botNames(seats.map((s) => s.name), round - match.finished);
    const roster = seats.map((s) => contestant(s.id, s.bot ? names.shift()! : s.name, s.seat, s.bot, s.id === this.youId, s.look));
    this.session = new NetSession(round, minigame, roster, match, hold, this.door, (bytes) => this.link?.sendFast(bytes));
    this.listener.round(this.session);
  }

  private finish(end: RoomEnd): void {
    if (this.status === 'closed') return;
    const { link, opened } = this;
    this.end = end;
    this.status = 'closed';
    this.link = this.opened = null;
    link?.close();
    this.door.close();
    this.listener.changed();
    opened?.resolve();
  }

  private lose(): void {
    const { link, opened } = this;
    this.link = null;
    link?.close();
    if (this.status === 'closed') return;
    if (opened) {
      // Nunca chegou a entrar: a sala não respondeu.
      this.opened = null;
      this.status = 'closed';
      this.door.close();
      opened.reject(new NetError('offline'));
      return;
    }
    if (this.status !== 'reconnecting') {
      this.status = 'reconnecting';
      this.lostAt = this.now;
      this.listener.changed();
    }
    this.retryAt = 0;
  }

  /** Anda com a sala e com a rodada. Chamado várias vezes por passo, com a hora desta página em segundos. */
  update(now: number): void {
    if (this.status === 'closed') return;
    if (this.now === 0 && this.opened) this.answerBy = now + WELCOME_LIMIT;
    this.now = now;
    this.door.update(now);
    if (this.link && now > this.answerBy) this.lose();
    const { session } = this;
    if (this.link && this.status === 'open' && session && !session.settled && now - Math.max(session.heardAt, this.linkedAt) > SILENCE_LIMIT) this.lose();
    if (this.status !== 'reconnecting' || this.link || this.trying || now < this.retryAt) return;
    if (now - this.lostAt > this.door.patience) {
      this.finish('lost');
      return;
    }
    this.retryAt = now + RETRY_EVERY;
    this.trying = true;
    this.door
      .open()
      .then((link) => {
        if (this.status === 'reconnecting') this.attach(link);
        else link.close();
      })
      .catch((error: unknown) => {
        if (error instanceof NetError && error.reason === 'no-room') this.finish('lost');
      })
      .finally(() => (this.trying = false));
  }

  /** A cena da rodada já aparece nesta tela: o cartaz pode sair. */
  tellReady(): void {
    const round = this.session?.round ?? 0;
    if (this.ready === round) return;
    this.ready = round;
    this.link?.send({ type: 'ready', round });
  }

  setLook(look: Look): void {
    this.me.look = look;
    this.link?.send({ type: 'look', look: packLook(look) });
  }
  setCount(count: number): void {
    this.link?.send({ type: 'count', count });
  }
  setPlan(plan: MatchPlan): void {
    this.link?.send({ type: 'plan', plan });
  }
  start(): void {
    this.link?.send({ type: 'start' });
  }
  nextRound(): void {
    this.link?.send({ type: 'next' });
  }
  toLobby(): void {
    this.link?.send({ type: 'lobby' });
  }

  close(): void {
    if (this.status === 'closed') return;
    this.status = 'closed';
    this.opened?.resolve();
    this.opened = null;
    const { link } = this;
    this.link = null;
    link?.send({ type: 'bye' });
    // A despedida ainda precisa sair.
    setTimeout(() => {
      link?.close();
      this.door.close();
    }, 300);
  }
}
