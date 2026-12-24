import { cleanName } from '../net/protocol';
import { NetError, type Link, type Network, type Person } from '../net/link';
import type { Bridge, CallPeer, CallState } from './bridge';

/** Limites do canal da chamada, em bytes. */
const MAX_FAST = 1200;
const MAX_RELIABLE = 14 * 1024;
const ID_LENGTH = 8;
const OPEN_EVERY = 1000;
const JOIN_LIMIT = 12_000;

/** Cada conexão tem um código: o que sobrou de uma anterior não se mistura com a nova. */
type Frame = ['open' | 'ok' | 'end', string] | ['msg', string, unknown];

function readFrame(data: unknown): Frame | null {
  if (typeof data !== 'string') return null;
  try {
    const frame = JSON.parse(data) as Frame;
    return Array.isArray(frame) && ['open', 'ok', 'end', 'msg'].includes(frame[0]) && typeof frame[1] === 'string' && frame[1].length === ID_LENGTH ? frame : null;
  } catch {
    return null;
  }
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(ID_LENGTH / 2)), (b) => b.toString(16).padStart(2, '0')).join('');

class CallLink implements Link {
  onMessage: (message: unknown) => void = () => {};
  onFast: (text: unknown) => void = () => {};
  onClose: () => void = () => {};
  closed = false;

  constructor(
    private readonly net: CallNetwork,
    readonly id: string,
    readonly who: Person,
  ) {}

  send(message: unknown): void {
    if (!this.closed) this.net.post(this.who.id, ['msg', this.id, message]);
  }
  sendFast(text: string): boolean {
    return !this.closed && this.net.postFast(this.who.id, this.id + text);
  }
  close(): void {
    if (this.closed) return;
    this.net.post(this.who.id, ['end', this.id]);
    this.net.forget(this);
  }
  /** Acabou do outro lado, ou a chamada caiu. */
  lose(): void {
    if (this.closed) return;
    this.net.forget(this);
    this.onClose();
  }
}

/**
 * Salas pelo canal da chamada do Veyvox. O Veyvox diz quem está na mesma sala e garante quem
 * mandou cada mensagem; quem é o anfitrião vem do servidor. O código da sala não é usado.
 */
export class CallNetwork implements Network {
  readonly me: Person;
  /** Quem roda a partida, segundo o servidor. */
  hostId = '';
  private state: CallState = 'closed';
  private congested = false;
  private peers = new Map<string, CallPeer>();
  /** No máximo uma conexão com cada pessoa. */
  private readonly links = new Map<string, CallLink>();
  private accept: ((link: Link) => void) | null = null;
  private joining: { id: string; to: string; done: (link: CallLink) => void } | null = null;
  private requests = 0;

  constructor(private readonly bridge: Bridge) {
    const { id, displayName } = bridge.init.user;
    this.me = { id, name: cleanName(displayName, '?') };
    bridge.on('realtime_state', ({ state, congested }) => {
      this.state = state;
      this.congested = congested;
      // O que era garantido pode ter se perdido no meio: as conexões recomeçam do zero.
      if (state !== 'open') for (const link of [...this.links.values()]) link.lose();
    });
    bridge.on('realtime_peers', ({ peers }) => {
      this.peers = new Map(peers.map((p) => [p.userId, p]));
      for (const link of [...this.links.values()]) if (!this.reaches(link.who.id)) link.lose();
    });
    bridge.on('realtime_message', ({ from, channel, data }) => {
      if (channel === 'fast') this.receiveFast(from, data);
      else this.receive(from, data);
    });
  }

  reaches(userId: string): boolean {
    return this.state === 'open' && this.peers.get(userId)?.connected === true;
  }

  /** O canal funciona, e quem roda a partida não está mais nele. */
  get hostMissing(): boolean {
    return this.state === 'open' && this.hostId !== this.me.id && !this.reaches(this.hostId);
  }

  /** Pede o canal. Repetir é seguro: o Veyvox só conta de novo quem está na sala. */
  private open(): Promise<string | undefined> {
    const requestId = `canal-${++this.requests}`;
    return new Promise((resolve) => {
      const end = (code?: string) => {
        stop();
        clearTimeout(timer);
        resolve(code);
      };
      const stop = this.bridge.on('realtime_opened', (m) => {
        if (m.requestId === requestId) end(m.ok ? undefined : (m.code ?? 'closed'));
      });
      const timer = setTimeout(() => end('closed'), 5000);
      this.bridge.post('realtime_open', { requestId });
    });
  }

  private async ready(until: number): Promise<void> {
    for (;;) {
      const code = await this.open();
      if (!code) return;
      if (code === 'not_permitted' || Date.now() > until) throw new NetError('offline');
      await new Promise((resolve) => setTimeout(resolve, OPEN_EVERY));
    }
  }

  async host(_code: string, onLink: (link: Link) => void): Promise<{ close(): void }> {
    this.accept = onLink;
    const close = () => {
      if (this.accept === onLink) this.accept = null;
    };
    try {
      await this.ready(Date.now() + JOIN_LIMIT);
    } catch (error) {
      close();
      throw error;
    }
    return { close };
  }

  async join(): Promise<Link> {
    const until = Date.now() + JOIN_LIMIT;
    await this.ready(until);
    const to = this.hostId;
    const id = newId();
    return new Promise((resolve, reject) => {
      const knock = () => {
        if (this.hostId !== to || Date.now() > until || this.joining?.id !== id) {
          clearInterval(timer);
          if (this.joining?.id === id) this.joining = null;
          reject(new NetError('offline'));
        } else this.post(to, ['open', id]);
      };
      const timer = setInterval(knock, OPEN_EVERY);
      this.joining = {
        id,
        to,
        done: (link) => {
          clearInterval(timer);
          this.joining = null;
          resolve(link);
        },
      };
      knock();
    });
  }

  private link(id: string, userId: string): CallLink {
    const link = new CallLink(this, id, { id: userId, name: cleanName(this.peers.get(userId)?.displayName, '?') });
    this.links.get(userId)?.lose();
    this.links.set(userId, link);
    return link;
  }

  forget(link: CallLink): void {
    link.closed = true;
    if (this.links.get(link.who.id) === link) this.links.delete(link.who.id);
  }

  private receive(from: string, data: unknown): void {
    const frame = readFrame(data);
    if (!frame) return;
    const [kind, id] = frame;
    const known = this.links.get(from);
    const current = known?.id === id ? known : null;
    if (kind === 'open') {
      if (!this.accept) return;
      // Antes de entregar a conexão: a resposta sai primeiro que qualquer mensagem.
      this.post(from, ['ok', id]);
      if (!current) this.accept(this.link(id, from));
    } else if (kind === 'ok') {
      if (this.joining?.id === id && this.joining.to === from) this.joining.done(this.link(id, from));
    } else if (kind === 'end') current?.lose();
    else if (current) current.onMessage(frame[2]);
    // Quem reabriu o jogo perdeu a conexão antiga: sem isto o outro lado esperaria o silêncio.
    else this.post(from, ['end', id]);
  }

  private receiveFast(from: string, data: unknown): void {
    if (typeof data !== 'string') return;
    const link = this.links.get(from);
    if (link && data.startsWith(link.id)) link.onFast(data.slice(ID_LENGTH));
  }

  post(to: string, frame: Frame): void {
    if (!this.reaches(to)) return;
    const data = JSON.stringify(frame);
    // Em bytes, um texto pode ocupar até o triplo das letras.
    if (data.length * 3 > MAX_RELIABLE && new TextEncoder().encode(data).length > MAX_RELIABLE) {
      console.error('mensagem maior que o canal da chamada', frame[0], data.length);
      return;
    }
    this.bridge.post('realtime_send', { to: [to], channel: 'reliable', data });
  }

  /** O canal rápido só leva números e sinais, então letras e bytes são a mesma conta. */
  postFast(to: string, data: string): boolean {
    if (!this.reaches(to) || this.congested || data.length > MAX_FAST) return false;
    this.bridge.post('realtime_send', { to: [to], channel: 'fast', data });
    return true;
  }
}
