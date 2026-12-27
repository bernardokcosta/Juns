import { join, type Bytes } from '../net/bytes';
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
/** O código de uma conexão nos pacotes rápidos: quatro bytes. */
const idBytes = (id: string) => Uint8Array.from({ length: ID_LENGTH / 2 }, (_, i) => parseInt(id.slice(2 * i, 2 * i + 2), 16));

class CallLink implements Link {
  onMessage: (message: unknown) => void = () => {};
  onFast: (data: unknown) => void = () => {};
  onClose: () => void = () => {};
  closed = false;
  readonly bytes: Uint8Array;

  constructor(
    private readonly net: CallNetwork,
    readonly id: string,
    readonly who: Person,
  ) {
    this.bytes = idBytes(id);
  }

  get direct(): boolean {
    return this.net.isDirect(this.who.id);
  }

  send(message: unknown): void {
    if (!this.closed) this.net.post(this.who.id, ['msg', this.id, message]);
  }
  sendFast(bytes: Bytes): boolean {
    return this.net.cast([this], bytes).length > 0;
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

  isDirect(userId: string): boolean {
    return this.peers.get(userId)?.direct === true;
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
    if (!(data instanceof ArrayBuffer)) return;
    const link = this.links.get(from);
    const bytes = new Uint8Array(data);
    const start = 1 + (bytes[0] ?? 0) * 4;
    if (!link || bytes.length < start) return;
    // Quem reabriu o jogo não ouve o que era para a conexão antiga.
    for (let at = 1; at < start; at += 4) if (link.bytes.every((b, i) => b === bytes[at + i])) return link.onFast(bytes.subarray(start));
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

  /**
   * Um pacote só para todos: o servidor da chamada o copia. Um por pessoa enchia o canal, que com perda de pacotes
   * jogava fora um em cada quatro retratos. No começo vão o número de conexões e o código de cada uma.
   */
  cast(links: readonly CallLink[], bytes: Bytes): readonly CallLink[] {
    // O aviso de fila cheia é do servidor: quem está ligado direto não espera por ele.
    const open = links.filter((l) => !l.closed && this.reaches(l.who.id) && (l.direct || !this.congested));
    const data = join([Uint8Array.of(open.length), ...open.map((l) => l.bytes), bytes]);
    if (open.length === 0 || data.length > MAX_FAST) return [];
    this.bridge.post('realtime_send', { to: open.map((l) => l.who.id), channel: 'fast', data: data.buffer }, [data.buffer]);
    return open;
  }
}
