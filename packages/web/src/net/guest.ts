import { isMinigameId } from '@juns/engine';
import { packLook, type Look } from '../game/look';
import { contestant } from '../game/roster';
import { GuestSession } from './guestSession';
import { PING_EVERY, SILENCE_LIMIT, type RoomListener } from './host';
import type { Link, Network } from './link';
import {
  PROTOCOL,
  readEvent,
  readMatch,
  readRoom,
  readSeats,
  readSnapshot,
  type RejectReason,
  type RoomInfo,
  type RoomPhase,
  type ToGuest,
  type ToHost,
} from './protocol';

export type GuestStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';
/** Por que a sala acabou para este convidado. */
export type GuestEnd = RejectReason | 'host-left' | 'lost';

const RETRY_EVERY = 2;
const RETRY_FOR = 25;
const WELCOME_LIMIT = 10;

export class GuestRoom {
  readonly role = 'guest' as const;
  status: GuestStatus = 'connecting';
  end: GuestEnd | null = null;
  room: RoomInfo | null = null;
  session: GuestSession | null = null;
  youId = '';
  private link: Link | null = null;
  private attempt = 0;
  private silence = 0;
  private pingIn = PING_EVERY;
  private retryIn = 0;
  private lostFor = 0;
  private trying = false;

  constructor(
    private readonly network: Network,
    readonly code: string,
    private readonly name: string,
    private look: Look | null,
    /** Reconhece a mesma aba quando ela volta depois de cair. */
    private readonly token: string,
    private readonly listener: RoomListener,
  ) {}

  get phase(): RoomPhase {
    return this.room?.phase ?? 'lobby';
  }

  get info(): RoomInfo | null {
    return this.room;
  }

  /** Falha se a sala não existir. Depois de entrar, quedas são tratadas aqui dentro. */
  async open(): Promise<void> {
    this.attach(await this.network.join(this.code));
  }

  setLook(look: Look): void {
    this.look = look;
    if (this.status === 'open') this.link?.send({ type: 'look', look: packLook(look) } satisfies ToHost);
  }

  private attach(link: Link): void {
    if (this.status === 'closed') {
      link.close();
      return;
    }
    this.link = link;
    this.silence = 0;
    link.onMessage = (raw) => {
      if (this.link === link) this.receive(raw);
    };
    link.onFast = (raw) => {
      if (this.link !== link) return;
      const packet = readSnapshot(raw, this.youId);
      if (!packet || packet.round !== this.session?.round) return;
      this.silence = 0;
      try {
        this.hear(this.session, packet.first, packet.events, false);
        this.session.receiveSnapshot(packet);
      } catch {
        // Retrato quebrado: o próximo já vem.
      }
    };
    link.onClose = () => {
      if (this.link === link) this.lose();
    };
    link.send({ type: 'hello', version: PROTOCOL, token: this.token, name: this.name, look: this.look && packLook(this.look) } satisfies ToHost);
  }

  private receive(raw: unknown): void {
    if (typeof raw !== 'object' || raw === null) return;
    const message = raw as ToGuest;
    this.silence = 0;
    switch (message.type) {
      case 'welcome':
        this.youId = String(message.you);
        this.status = 'open';
        this.lostFor = 0;
        this.listener.changed();
        break;
      case 'reject':
        this.finish(message.reason === 'version' ? 'version' : 'full');
        break;
      case 'bye':
        this.finish('host-left');
        break;
      case 'room': {
        const room = readRoom(message.room);
        if (!room) return;
        this.room = room;
        if (room.phase === 'lobby') this.session = null;
        this.listener.changed();
        break;
      }
      case 'round': {
        const seats = readSeats(message.seats);
        const match = seats && readMatch(message.match, seats.map((s) => s.id));
        if (!seats || !match || typeof message.seed !== 'string' || !isMinigameId(message.minigame)) return;
        const hold = typeof message.hold === 'number' ? Math.max(0, Math.min(10, message.hold)) : 0;
        const roster = seats.map((s) => contestant(s.id, s.name, s.seat, s.bot, s.id === this.youId, s.look));
        this.session = new GuestSession(message.round, message.minigame, roster, match, message.seed, message.tick > 30, hold, {
          send: (bytes) => this.link?.sendFast(bytes) ?? false,
          direct: () => this.link?.direct ?? false,
        });
        this.listener.round(this.session);
        break;
      }
      case 'events': {
        const { session } = this;
        if (!session || message.round !== session.round || !Array.isArray(message.events)) return;
        if (Number.isSafeInteger(message.first)) this.hear(session, message.first, message.events, true);
        break;
      }
      case 'result': {
        const { session } = this;
        if (!session || message.round !== session.round) return;
        const match = readMatch(message.match, session.roster.map((c) => c.id));
        if (match) session.finish(match);
        break;
      }
      default:
        break;
    }
  }

  private hear(session: GuestSession, first: number, events: readonly unknown[], sure: boolean): void {
    session.receiveEvents(first, events.map((e) => readEvent(e, session.minigame, session.roster.length)), sure);
  }

  private finish(reason: GuestEnd): void {
    const { link } = this;
    this.end = reason;
    this.status = 'closed';
    this.link = null;
    link?.close();
    this.listener.changed();
  }

  private lose(): void {
    const { link } = this;
    this.link = null;
    link?.close();
    if (this.status === 'closed') return;
    // Nunca chegou a entrar: a sala não respondeu.
    if (this.status === 'connecting') {
      this.finish('lost');
      return;
    }
    this.status = 'reconnecting';
    this.retryIn = 0;
    this.listener.changed();
  }

  update(dt: number): void {
    if (this.status === 'closed') return;
    if (this.link) {
      this.silence += dt;
      if (this.silence > (this.status === 'open' ? SILENCE_LIMIT : WELCOME_LIMIT)) {
        this.lose();
        return;
      }
      this.pingIn -= dt;
      if (this.pingIn <= 0) {
        this.pingIn = PING_EVERY;
        this.link.send({ type: 'ping' } satisfies ToHost);
      }
    }
    if (this.status !== 'reconnecting') return;
    this.lostFor += dt;
    if (this.lostFor > RETRY_FOR) {
      this.finish('lost');
      return;
    }
    this.retryIn -= dt;
    if (this.link || this.trying || this.retryIn > 0) return;
    this.retryIn = RETRY_EVERY;
    this.trying = true;
    const attempt = ++this.attempt;
    this.network.join(this.code).then(
      (link) => {
        this.trying = false;
        if (attempt === this.attempt) this.attach(link);
        else link.close();
      },
      () => {
        this.trying = false;
      },
    );
  }

  close(): void {
    if (this.status === 'closed') return;
    this.status = 'closed';
    const { link } = this;
    this.link = null;
    link?.send({ type: 'bye' } satisfies ToHost);
    setTimeout(() => link?.close(), 300);
  }
}
