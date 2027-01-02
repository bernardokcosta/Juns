import { SIM_HZ } from '@juns/engine';
import { NetError, type Door, type Link } from '../net/link';
import type { Line, Message, Veyvox, VeyvoxError } from './veyvox';

/** Quanto se espera pela conexão antes de dizer que não há. O Veyvox continua tentando, e a próxima espera aproveita. */
const OPEN_LIMIT = 8000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** O que a porta usa do Veyvox. */
export type Server = Pick<Veyvox, 'connect' | 'state'>;

/**
 * A sala no servidor do Veyvox, que calcula a partida com o mesmo módulo desta página.
 *
 * A conexão é uma só. Depois de uma queda o Veyvox volta sozinho na mesma `Line`, e pedir outra desfaria a volta
 * dele: só se pede quando ele diz que acabou.
 */
export class CallDoor implements Door {
  readonly code = '';
  /** Na chamada ninguém tem um botão de entrar: o jogo continua tentando. */
  readonly patience = Infinity;
  private line: Line | null = null;
  private coming: Promise<void> | null = null;
  /** De onde vem a hora. Fica depois do fim da conexão: a rodada na tela ainda precisa dela. */
  private clock: Line | null = null;
  private link: Link | null = null;
  private settled: (() => void) | null = null;
  private closed = false;

  constructor(private readonly veyvox: Server) {}

  now(): number {
    return (this.clock?.time ?? 0) / 1000;
  }

  /** O que uma entrada leva para chegar, contado a partir de um retrato, e um passo de folga. */
  lead(): number | null {
    const { clock } = this;
    return clock && (clock.roundTrip + 2 * clock.jitter) / 1000 + 1 / SIM_HZ;
  }

  private use(line: Line): void {
    if (this.closed) return line.close();
    this.line = this.clock = line;
    line.on('message', (message) => this.receive(message));
    line.on('open', () => this.settled?.());
    line.on('away', () => this.drop());
    line.on('close', () => {
      this.line = null;
      this.drop();
      this.settled?.();
    });
  }

  private receive({ data, from, reliable }: Message): void {
    const { link } = this;
    if (!link || from !== 'game' || !(data instanceof ArrayBuffer)) return;
    if (reliable) link.onMessage(parse(data));
    else link.onFast(new Uint8Array(data));
  }

  /** O que era garantido pode ter se perdido no meio: a conversa com a sala recomeça do zero. */
  private drop(): void {
    const { link } = this;
    this.link = null;
    link?.onClose();
  }

  /** A conexão, se ela vier a tempo. */
  private async connected(): Promise<Line | null> {
    const late = new Promise<void>((resolve) => void setTimeout(resolve, OPEN_LIMIT));
    if (!this.line) {
      this.coming ??= this.veyvox
        .connect()
        .then((line) => this.use(line), () => {})
        .finally(() => (this.coming = null));
      await Promise.race([this.coming, late]);
    } else if (!this.line.isOpen) {
      await Promise.race([new Promise<void>((resolve) => (this.settled = resolve)), late]);
      this.settled = null;
    }
    return this.line?.isOpen ? this.line : null;
  }

  async open(): Promise<Link> {
    this.link = null;
    const line = await this.connected();
    if (!line) throw new NetError((await this.isGone()) ? 'no-room' : 'offline');
    const link: Link = {
      // Em bytes, como o módulo os lê.
      send: (message) => send(encoder.encode(JSON.stringify(message)), true),
      sendFast: (bytes) => send(bytes, false),
      onMessage: () => {},
      onFast: () => {},
      onClose: () => {},
      close: () => {
        if (this.link === link) this.link = null;
      },
    };
    const send = (bytes: Uint8Array, reliable: boolean) => {
      if (this.link === link) line.send(bytes, { reliable });
    };
    this.link = link;
    return link;
  }

  /** A conexão recusa do mesmo jeito uma queda e uma sala que acabou: quem sabe a diferença é o servidor. */
  private async isGone(): Promise<boolean> {
    try {
      await this.veyvox.state();
      return false;
    } catch (error) {
      return (error as Partial<VeyvoxError>).code === 'game_room_not_found';
    }
  }

  update(): void {}

  close(): void {
    this.closed = true;
    this.link = null;
    this.line?.close();
  }
}

function parse(data: ArrayBuffer): unknown {
  try {
    return JSON.parse(decoder.decode(data));
  } catch {
    return null;
  }
}
