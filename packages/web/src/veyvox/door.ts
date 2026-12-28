import { NetError, type Door, type Link } from '../net/link';
import { ApiError, type Bridge, type CallState } from './bridge';

/** Quanto se espera pela resposta do Veyvox a um pedido de canal, e depois pela conexão. */
const OPEN_LIMIT = 8000;
/** Mais que isto em um pacote rápido pode não caber na rede de alguém. */
const MOST_FAST = 1100;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

type Realtime = { type?: string } & Record<string, unknown>;

/**
 * A sala no servidor do Veyvox, que calcula a partida com o mesmo módulo desta página. As mensagens vão por uma porta
 * só do jogo: a página do Veyvox e o desenho dela não ficam no meio.
 *
 * A porta existe antes da conexão e continua depois de uma queda, porque o Veyvox volta sozinho. Só se pede outra
 * quando ele diz que acabou.
 */
export class CallDoor implements Door {
  readonly code = '';
  /** Na chamada ninguém tem um botão de entrar: o jogo continua tentando. */
  readonly patience = Infinity;
  private port: MessagePort | null = null;
  private link: Link | null = null;
  private requests = 0;
  private opened: ((answer: Realtime) => void) | null = null;
  private state: CallState | null = null;
  private settled: (() => void) | null = null;

  constructor(private readonly bridge: Bridge) {
    // Se a porta não chegar a abrir, a recusa vem pela página.
    bridge.on('realtime_opened', (message, ports) => {
      const [port] = ports;
      if (port) this.use(port);
      this.receive({ type: 'host:realtime_opened', ...message });
    });
  }

  /** Este Veyvox calcula partidas no servidor? */
  static fits({ init }: Bridge): boolean {
    return Boolean(init.features?.realtimePort && init.features.realtimeSimulation);
  }

  private use(port: MessagePort): void {
    if (port === this.port) return;
    this.port?.close();
    this.port = port;
    this.state = null;
    port.onmessage = (e: MessageEvent<Realtime>) => {
      if (port === this.port) this.receive(e.data);
    };
  }

  private receive(message: Realtime): void {
    switch (message.type) {
      case 'host:realtime_opened':
        if (message.requestId === `sala-${this.requests}`) this.opened?.(message);
        break;
      case 'host:realtime_state':
        this.state = message.state as CallState;
        if (this.state === 'closed') this.forgetPort();
        if (this.state !== 'open') this.drop();
        if (this.state !== 'reconnecting') this.settled?.();
        break;
      case 'host:realtime_message': {
        const { link } = this;
        const { from, channel, data } = message;
        if (!link || from !== 'game' || !(data instanceof ArrayBuffer)) break;
        if (channel === 'fast') link.onFast(new Uint8Array(data));
        else link.onMessage(parse(data));
        break;
      }
      default:
        break;
    }
  }

  /** O que era garantido pode ter se perdido no meio: a conexão recomeça do zero. */
  private drop(): void {
    const { link } = this;
    this.link = null;
    link?.onClose();
  }

  private forgetPort(): void {
    this.port?.close();
    this.port = null;
  }

  /** Pede um canal. Diz se o Veyvox deu. */
  private async ask(): Promise<boolean> {
    const requestId = `sala-${++this.requests}`;
    const answer = await new Promise<Realtime>((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false }), OPEN_LIMIT);
      this.opened = (message) => {
        clearTimeout(timer);
        resolve(message);
      };
      this.bridge.post('realtime_open', { requestId, port: true });
    });
    return answer.ok === true && this.port !== null;
  }

  /** Espera a conexão do canal. Diz se ela veio. */
  private async connected(): Promise<boolean> {
    if (this.state !== 'open') {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, OPEN_LIMIT);
        this.settled = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.settled = null;
    }
    return this.state === 'open';
  }

  async open(): Promise<Link> {
    if (!CallDoor.fits(this.bridge)) throw new NetError('old-host');
    this.link = null;
    const isOpen = (this.port !== null || (await this.ask())) && (await this.connected());
    const { port } = this;
    if (!isOpen || !port) throw new NetError((await this.isGone()) ? 'no-room' : 'offline');
    const send = (channel: 'fast' | 'reliable', bytes: Uint8Array<ArrayBuffer>) => {
      if (this.link === link) port.postMessage({ type: 'game:realtime_send', to: 'game', channel, data: bytes.buffer }, [bytes.buffer]);
    };
    const link: Link = {
      send: (message) => send('reliable', encoder.encode(JSON.stringify(message))),
      // Uma cópia: o módulo usa a mesma memória no próximo pacote, e esta vai embora.
      sendFast: (bytes) => {
        if (bytes.length <= MOST_FAST) send('fast', bytes.slice());
      },
      onMessage: () => {},
      onFast: () => {},
      onClose: () => {},
      close: () => {
        if (this.link === link) this.link = null;
      },
    };
    this.link = link;
    return link;
  }

  /** O canal recusa do mesmo jeito uma queda e uma sala que acabou: quem sabe a diferença é o servidor. */
  private async isGone(): Promise<boolean> {
    try {
      await this.bridge.readRoom();
      return false;
    } catch (error) {
      return error instanceof ApiError && error.code === 'game_room_not_found';
    }
  }

  update(): void {}

  close(): void {
    this.link = null;
    this.port?.postMessage({ type: 'game:realtime_close' });
    this.forgetPort();
    this.settled?.();
  }
}

function parse(data: ArrayBuffer): unknown {
  try {
    return JSON.parse(decoder.decode(data));
  } catch {
    return null;
  }
}
